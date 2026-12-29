/*
  Vault Sync — бесплатный zero-knowledge бэкенд на Cloudflare Workers.
  Хранит ТОЛЬКО зашифрованный сейф (шифротекст). Сервер не видит паролей и ключей.
  Развёртывание — см. SYNC-SETUP.md.

  Нужен KV-namespace, привязанный как переменная окружения VAULT.
*/
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,PUT,DELETE,OPTIONS",
  "Access-Control-Allow-Headers": "Authorization,Content-Type",
  "Access-Control-Max-Age": "86400",
};
async function sha256hex(s) {
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return [...b].map(x => x.toString(16).padStart(2, "0")).join("");
}
// Максимальный размер зашифрованного сейфа на этом сервере
const MAX_VAULT = 20 * 1024 * 1024;
// ---------- Защита от злоупотреблений (лимиты считаются в памяти воркера, без лишних записей в хранилище) ----------
// С одного IP: не больше 120 запросов в минуту, 30 сохранений в минуту и 10 новых сейфов в час.
// Мусорные id/токены и слишком большие сейфы отклоняются до обращения к хранилищу — квоты Cloudflare не тратятся.
const RL = new Map();
function rateHit(key, limit, windowMs) {
  const now = Date.now();
  let r = RL.get(key);
  if (!r || now - r.t > windowMs) { r = { t: now, n: 0 }; RL.set(key, r); }
  r.n++;
  if (RL.size > 20000) for (const [k, v] of RL) { if (now - v.t > 3600000) RL.delete(k); } // уборка старых счётчиков
  return r.n > limit;
}
// IPv6 считаем по сети /64: провайдер выдаёт её одному абоненту целиком, иначе лимиты обходятся сменой адреса
const clientIp = req => {
  const ip = req.headers.get("CF-Connecting-IP") || "unknown";
  if (!ip.includes(":")) return ip;
  if (ip.includes(".")) return ip.slice(ip.lastIndexOf(":") + 1); // IPv4 внутри IPv6
  const [h, t] = ip.split("::"), a = h ? h.split(":") : [], b = t ? t.split(":") : [];
  if (t !== undefined) while (a.length + b.length < 8) a.push("0");
  return a.concat(b).slice(0, 4).map(x => parseInt(x, 16).toString(16)).join(":") + "::/64";
};
const tooMany = () => new Response(JSON.stringify({ error: "rate" }), { status: 429, headers: { ...CORS, "Content-Type": "application/json", "Retry-After": "60" } });
const tooBig = () => new Response(JSON.stringify({ error: "too large", max: MAX_VAULT }), { status: 413, headers: { ...CORS, "Content-Type": "application/json" } });
function guard(req) {
  const ip = clientIp(req);
  if (rateHit("a:" + ip, 120, 60000)) return tooMany();
  if (req.method === "PUT" && rateHit("p:" + ip, 30, 60000)) return tooMany();
  const len = +req.headers.get("Content-Length") || 0;
  if (len > MAX_VAULT + 4096) return tooBig();
  return null;
}
// id и токен выводятся из фразы (HKDF) — у настоящих клиентов они ровно такой длины
const validIds = (id, auth) => /^[A-Za-z0-9_-]{22}$/.test(id) && /^[A-Za-z0-9_-]{43}$/.test(auth);
async function readVaultBody(req) {
  const text = await req.text();
  if (text.length > MAX_VAULT + 4096) return { err: tooBig() };
  let body; try { body = JSON.parse(text); } catch { return { err: new Response("bad body", { status: 400, headers: CORS }) }; }
  if (!body || !body.vault || typeof body.vault !== "object") return { err: new Response("bad body", { status: 400, headers: CORS }) };
  if (typeof body.name === "string" && body.name.length > 2048) body.name = "";
  return { body };
}
const newVaultLimited = req => rateHit("n:" + clientIp(req), 10, 3600000);

// Одноразовые ссылки «Поделиться»: зашифрованная запись лежит здесь, пока её не откроют один раз.
// Ключ расшифровки остаётся в ссылке после «#» и сюда не попадает. Положить может только владелец сейфа.
const SHARE_MAX = 100 * 1024, SHARE_TTL_MAX = 7 * 86400;
const shareJson = (o, status) => new Response(JSON.stringify(o), { status: status || 200, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
async function shareRoute(req, env, url) {
  const sid = (url.searchParams.get("s") || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  if (sid.length < 16) return shareJson({ error: "bad id" }, 400);
  if (req.method === "GET") {
    const rec = await shareTake(env, sid); // прочитать и сразу удалить
    if (!rec || (rec.exp && rec.exp < Date.now())) return shareJson({ gone: true }, 404);
    return shareJson({ data: rec.data });
  }
  if (req.method === "PUT") {
    const id = (url.searchParams.get("id") || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
    const auth = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!id || !auth || !(await shareOwnerOk(env, id, await sha256hex(auth)))) return shareJson({ error: "forbidden" }, 403);
    if (rateHit("s:" + id, 20, 3600000) || rateHit("si:" + clientIp(req), 40, 3600000)) return tooMany();
    const text = await req.text(); if (text.length > SHARE_MAX) return shareJson({ error: "too large" }, 413);
    let body; try { body = JSON.parse(text); } catch { return shareJson({ error: "bad body" }, 400); }
    if (!body || !body.data) return shareJson({ error: "bad body" }, 400);
    const ttl = Math.max(60, Math.min(SHARE_TTL_MAX, Math.floor(+body.ttl || 86400)));
    await sharePut(env, sid, { data: body.data, exp: Date.now() + ttl * 1000 }, ttl);
    return shareJson({ ok: true });
  }
  return shareJson({ error: "method" }, 405);
}
async function shareOwnerOk(env, id, authHash) { const r = await env.VAULT.get("v:" + id, { type: "json" }); return !!(r && r.a === authHash); }
async function sharePut(env, sid, rec, ttl) { await env.VAULT.put("s:" + sid, JSON.stringify(rec), { expirationTtl: ttl }); }
async function shareTake(env, sid) { const r = await env.VAULT.get("s:" + sid, { type: "json" }); if (r) await env.VAULT.delete("s:" + sid); return r; }

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    { const g = guard(req); if (g) return g; }
    { const u0 = new URL(req.url); if (u0.pathname === "/s") { try { return await shareRoute(req, env, u0); } catch { return new Response("error", { status: 500, headers: CORS }); } } }
    const url = new URL(req.url);
    const id = (url.searchParams.get("id") || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
    const auth = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!validIds(id, auth)) return new Response("bad request", { status: 400, headers: CORS });
    const authHash = await sha256hex(auth);
    const key = "v:" + id;
    try {
      if (req.method === "GET") {
        const rec = await env.VAULT.get(key, { type: "json" });
        if (!rec) return new Response("{}", { status: 404, headers: { ...CORS, "Content-Type": "application/json" } });
        if (rec.a !== authHash) return new Response("forbidden", { status: 403, headers: CORS });
        return new Response(JSON.stringify({ v: rec.v, vault: rec.vault, name: rec.name }), { headers: { ...CORS, "Content-Type": "application/json" } });
      }
      if (req.method === "PUT") {
        const rb = await readVaultBody(req); if (rb.err) return rb.err; const body = rb.body;
        const existing = await env.VAULT.get(key, { type: "json" });
        if (!existing && newVaultLimited(req)) return tooMany(); // много новых сейфов с одного адреса — похоже на скрипт
        if (existing && existing.a !== authHash) return new Response("forbidden", { status: 403, headers: CORS });
        if (existing && typeof body.v === "number" && typeof existing.v === "number" && body.v < existing.v)
          return new Response(JSON.stringify({ conflict: true, v: existing.v }), { status: 409, headers: { ...CORS, "Content-Type": "application/json" } });
        await env.VAULT.put(key, JSON.stringify({ a: authHash, v: body.v || Date.now(), vault: body.vault, name: body.name || "" }));
        return new Response("ok", { headers: CORS });
      }
      if (req.method === "DELETE") { // владелец удаляет свой сейф
        const rec = await env.VAULT.get(key, { type: "json" });
        if (rec && rec.a !== authHash) return new Response("forbidden", { status: 403, headers: CORS });
        if (rec) await env.VAULT.delete(key);
        return new Response("ok", { headers: CORS });
      }
      return new Response("method not allowed", { status: 405, headers: CORS });
    } catch (e) {
      return new Response("error", { status: 500, headers: CORS });
    }
  },
};
