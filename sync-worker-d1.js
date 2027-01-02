/*
  Vault Sync (D1) — бесплатный zero-knowledge бэкенд на Cloudflare Workers + D1.
  Больше лимит записи, чем у KV (D1 free: ~100 000 записей строк/день).
  Хранит только зашифрованный сейф. Протокол тот же, что у KV-воркера.

  Нужна D1-база, привязанная как переменная окружения DB,
  и таблица (создать один раз в консоли D1):
    CREATE TABLE IF NOT EXISTS vaults (id TEXT PRIMARY KEY, a TEXT, v INTEGER, vault TEXT, name TEXT);
*/
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,PUT,POST,DELETE,OPTIONS",
  "Access-Control-Allow-Headers": "Authorization,Content-Type",
  "Access-Control-Max-Age": "86400",
};
async function sha256hex(s) {
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return [...b].map(x => x.toString(16).padStart(2, "0")).join("");
}
// Максимальный размер зашифрованного сейфа на этом сервере
const MAX_VAULT = 1900 * 1024;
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
const SHARE_MAX = 100 * 1024, SHARE_DAY = 40, SHARE_TTL_MAX = 7 * 86400;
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
    const text = await req.text(); if (text.length > SHARE_MAX) return shareJson({ error: "too large" }, 413);
    let body; try { body = JSON.parse(text); } catch { return shareJson({ error: "bad body" }, 400); }
    if (!body || !body.data) return shareJson({ error: "bad body" }, 400);
    const ttl = Math.max(60, Math.min(SHARE_TTL_MAX, Math.floor(+body.ttl || 86400)));
    if (await dayCount(env, "s" + id) > SHARE_DAY || await dayCount(env, "si" + await ipHash(env, req)) > SHARE_DAY * 2) return tooMany(); // чтобы ссылками нельзя было заполнить базу
    await sharePut(env, sid, { data: body.data, exp: Date.now() + ttl * 1000 }, ttl);
    return shareJson({ ok: true });
  }
  return shareJson({ error: "method" }, 405);
}
// хранится в той же таблице vaults: id "s~…", a = "share", v = срок, vault = шифротекст
async function shareOwnerOk(env, id, authHash) { const r = await env.DB.prepare("SELECT a FROM vaults WHERE id=?").bind(id).first(); return !!(r && r.a === authHash); }
async function sharePut(env, sid, rec) { await env.DB.prepare("INSERT OR REPLACE INTO vaults (id,a,v,vault,name) VALUES (?,?,?,?,?)").bind("s~" + sid, "share", rec.exp, JSON.stringify(rec.data), "").run(); }
async function shareTake(env, sid) {
  const r = await env.DB.prepare("DELETE FROM vaults WHERE id=? AND a='share' RETURNING v, vault").bind("s~" + sid).first();
  await env.DB.prepare("DELETE FROM vaults WHERE a='share' AND v < ?").bind(Date.now()).run(); // уборка просроченных
  return r ? { exp: r.v, data: JSON.parse(r.vault) } : null;
}


// ---------- Telegram-бот «Входящие»: пересылаете боту список дел или покупок — он появляется в SHUT ----------
// Переменные воркера (Settings → Variables): TG_TOKEN (секрет, токен от @BotFather), TG_SECRET (секрет, любая длинная строка),
// TG_BOT_NAME (имя бота без @). Бот видит пересланный текст (иначе не разобрать), но кладёт его в «ящик» уже зашифрованным
// ключом, который знает только этот сейф. Сам сейф и его ключ бот не видит никогда.
const TG_INBOX_MAX = 300, TG_ITEMS_MAX = 60;
// Строки ящика «i~<сейф>~…» берём точным диапазоном, а не LIKE: в LIKE знак «_» значит «любой символ»,
// и сейф с id из одних «_» получал чужие строки. "\x7f" — следующий символ после "~".
const inboxRange = box => ["i~" + box + "~", "i~" + box + "\x7f"];
const tgJson = (o, status) => new Response(JSON.stringify(o), { status: status || 200, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const b64e = u8 => btoa(String.fromCharCode(...new Uint8Array(u8)));
const b64d = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function tgSend(env, chat, text) {
  if (!env.TG_TOKEN) return;
  try { await fetch(`https://api.telegram.org/bot${env.TG_TOKEN}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }) }); } catch {}
}
function tgParse(text) {
  // пустые строки сохраняем как "" — по ним приложение делит список на разделы («В аптеке», «В миле»…)
  let lines = String(text || "").replace(/\r/g, "").split("\n").map(s => s.trim());
  while (lines.length && !lines[0]) lines.shift();
  let mode = "task";
  const KW = /^(купить|покупки|список покупок|shopping|buy)\s*(?:[:\-—]\s*|$)/i; // ключевое слово целиком, а не начало фразы
  if (lines.length && /^\/(buy|shop)\b/i.test(lines[0])) { mode = "shop"; lines[0] = lines[0].replace(/^\/\w+(@\w+)?\s*/, ""); }
  else if (lines.length && /^\/(task|todo)\b/i.test(lines[0])) { lines[0] = lines[0].replace(/^\/\w+(@\w+)?\s*/, ""); }
  else if (lines.length && KW.test(lines[0])) { mode = "shop"; lines[0] = lines[0].replace(KW, ""); }
  const nonEmpty = lines.filter(Boolean);
  if (nonEmpty.length === 1 && /[,;]/.test(nonEmpty[0]) && !/[:：]\s*$/.test(nonEmpty[0])) lines = nonEmpty[0].split(/[,;]/);
  const clean = s => s.replace(/^\s*(?:[-–—•*·▪✓✔☐☑]|\[[ xх]?\]|\d+[.)])\s*/i, "").replace(/^\[[ xх]?\]\s*/i, "").trim().slice(0, 200);
  const items = []; for (const l of lines) { const c = l ? clean(l) : ""; if (c || (items.length && items[items.length - 1] !== "")) items.push(c); }
  while (items.length && items[items.length - 1] === "") items.pop();
  return { mode, items: items.slice(0, TG_ITEMS_MAX) };
}
async function tgSeal(keyB64, obj) {
  const key = await crypto.subtle.importKey("raw", b64d(keyB64), "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
  return { iv: b64e(iv), ct: b64e(ct) };
}
async function tgWebhook(req, env) {
  if (!env.TG_SECRET || req.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.TG_SECRET) return new Response("forbidden", { status: 403 });
  let up; try { up = await req.json(); } catch { return new Response("ok"); }
  const m = up.message; if (!m || !m.chat) return new Response("ok"); // правку сообщения не добавляем второй раз
  const chat = String(m.chat.id), text = (m.text || m.caption || "").trim();
  if (rateHit("tg:" + chat, 30, 60000)) return new Response("ok");
  if (await supportReply(env, chat, m, text)) return new Response("ok");
  if (/^\/id(?:@\w+)?$/.test(text)) { await tgSend(env, chat, "Номер этого чата: " + chat); return new Response("ok"); }
  const st = text.match(/^\/start(?:@\w+)?\s+([A-Za-z0-9_-]{16,64})$/);
  if (st) {
    // Чат уже подключён к другому сейфу: молча не переключаем, иначе по чужой ссылке списки начали бы уходить чужому человеку
    const was = await env.DB.prepare("SELECT vault FROM vaults WHERE id=? AND a='tgchat'").bind("c~" + chat).first();
    const next = was && await env.DB.prepare("SELECT v, vault FROM vaults WHERE id=? AND a='tglink'").bind("l~" + st[1]).first();
    if (next && next.v >= Date.now() && JSON.parse(next.vault).box !== JSON.parse(was.vault).box) {
      await tgSend(env, chat, "Этот чат уже подключён к другому сейфу SHUT, поэтому ничего не изменилось.\n\nЕсли вы сами хотите сменить сейф: отправьте /stop и откройте ссылку ещё раз. Если ссылку прислал кто-то другой, не делайте этого: ваши списки попадут к нему.");
      return new Response("ok");
    }
    const l = await env.DB.prepare("DELETE FROM vaults WHERE id=? AND a='tglink' RETURNING v, vault").bind("l~" + st[1]).first();
    if (!l || l.v < Date.now()) { await tgSend(env, chat, "Ссылка устарела. Откройте в SHUT «Telegram-бот» и нажмите «Подключить» ещё раз."); return new Response("ok"); }
    const { box, key } = JSON.parse(l.vault);
    const old = await env.DB.prepare("SELECT vault FROM vaults WHERE id=?").bind("k~" + box).first();
    if (old && old.vault !== chat) await env.DB.prepare("DELETE FROM vaults WHERE id=?").bind("c~" + old.vault).run();
    await env.DB.prepare("INSERT OR REPLACE INTO vaults (id,a,v,vault,name) VALUES (?,?,?,?,?)").bind("c~" + chat, "tgchat", Date.now(), JSON.stringify({ box, key }), "").run();
    await env.DB.prepare("INSERT OR REPLACE INTO vaults (id,a,v,vault,name) VALUES (?,?,?,?,?)").bind("k~" + box, "tgbox", Date.now(), chat, "").run();
    await tgSend(env, chat, "✓ Подключено к SHUT.\n\nПересылайте сюда списки — каждый пункт с новой строки:\n• список придёт задачей в План, строки станут подзадачами;\n• строка с двоеточием («В аптеке:») или пустая строка начинает новую задачу.\n\nОтключить: /stop. Пароли сюда не отправляйте: бот видит текст сообщения.");
    return new Response("ok");
  }
  const row = await env.DB.prepare("SELECT vault FROM vaults WHERE id=? AND a='tgchat'").bind("c~" + chat).first();
  if (/^\/start\b/.test(text) || /^\/help\b/.test(text) || !row) {
    await tgSend(env, chat, row ? "Пришлите список — каждый пункт с новой строки. Строка с двоеточием или пустая строка начинает новую задачу. Отключить: /stop." : "Этот бот добавляет списки дел и покупок в SHUT.\n\nЧтобы подключить: откройте SHUT → профиль (или Настройки) → «Telegram-бот» → «Подключить».");
    return new Response("ok");
  }
  if (/^\/stop\b/.test(text)) {
    const { box } = JSON.parse(row.vault);
    await env.DB.prepare("DELETE FROM vaults WHERE id IN (?,?)").bind("c~" + chat, "k~" + box).run();
    await tgSend(env, chat, "Отключено. Подключить снова можно в SHUT → «Telegram-бот».");
    return new Response("ok");
  }
  const p = tgParse(text);
  const k = p.items.filter(Boolean).length;
  if (!k) { await tgSend(env, chat, "Не нашёл пунктов. Пришлите текст: каждая строка — отдельный пункт."); return new Response("ok"); }
  const { box, key } = JSON.parse(row.vault);
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM vaults WHERE id >= ? AND id < ? AND a='inbox'").bind(...inboxRange(box)).first();
  if (n && n.n >= TG_INBOX_MAX) { await tgSend(env, chat, "Ящик переполнен — откройте SHUT, чтобы забрать присланное."); return new Response("ok"); }
  const ts = Date.now(), sealed = await tgSeal(key, { mode: p.mode, items: p.items, ts });
  await env.DB.prepare("INSERT INTO vaults (id,a,v,vault,name) VALUES (?,?,?,?,?)").bind("i~" + box + "~" + ts + "~" + b64e(crypto.getRandomValues(new Uint8Array(6))).replace(/[^A-Za-z0-9]/g, ""), "inbox", ts, JSON.stringify(sealed), "").run();

  await tgSend(env, chat, `✓ Получено пунктов: ${k}. Появится в Плане SHUT.`);
  return new Response("ok");
}
async function tgRoute(req, env, url) {
  if (url.pathname === "/tg") return req.method === "POST" ? tgWebhook(req, env) : new Response("ok");
  if (url.pathname === "/tg/info") return tgJson({ bot: env.TG_BOT_NAME || "", on: !!(env.TG_TOKEN && env.TG_SECRET) });
  const id = (url.searchParams.get("id") || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  const auth = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!validIds(id, auth) || !(await shareOwnerOk(env, id, await sha256hex(auth)))) return tgJson({ error: "forbidden" }, 403);
  if (url.pathname === "/tg/link") {
    if (req.method === "PUT") {
      let b; try { b = await req.json(); } catch { return tgJson({ error: "bad body" }, 400); }
      if (!b || !/^[A-Za-z0-9_-]{16,64}$/.test(b.code || "") || !/^[A-Za-z0-9+/]{43}=$/.test(b.key || "")) return tgJson({ error: "bad body" }, 400);
      await env.DB.prepare("DELETE FROM vaults WHERE a='tglink' AND v < ?").bind(Date.now()).run();
      await env.DB.prepare("INSERT OR REPLACE INTO vaults (id,a,v,vault,name) VALUES (?,?,?,?,?)").bind("l~" + b.code, "tglink", Date.now() + 15 * 60000, JSON.stringify({ box: id, key: b.key }), "").run();
      return tgJson({ ok: true, bot: env.TG_BOT_NAME || "" });
    }
    if (req.method === "GET") { const r = await env.DB.prepare("SELECT vault FROM vaults WHERE id=? AND a='tgbox'").bind("k~" + id).first(); return tgJson({ linked: !!r }); }
    if (req.method === "DELETE") {
      const r = await env.DB.prepare("SELECT vault FROM vaults WHERE id=? AND a='tgbox'").bind("k~" + id).first();
      if (r) { await env.DB.prepare("DELETE FROM vaults WHERE id IN (?,?)").bind("c~" + r.vault, "k~" + id).run(); await tgSend(env, r.vault, "Бот отключён в приложении SHUT."); }
      return tgJson({ ok: true });
    }
  }
  if (url.pathname === "/tg/inbox") {
    if (req.method === "GET") {
      const r = await env.DB.prepare("SELECT id, vault FROM vaults WHERE id >= ? AND id < ? AND a='inbox' ORDER BY v LIMIT 100").bind(...inboxRange(id)).all();
      return tgJson({ items: (r.results || []).map(x => ({ k: x.id, data: JSON.parse(x.vault) })) });
    }
    if (req.method === "DELETE") {
      let b; try { b = await req.json(); } catch { return tgJson({ error: "bad body" }, 400); }
      const keys = (Array.isArray(b && b.keys) ? b.keys : []).filter(k => typeof k === "string" && k.startsWith("i~" + id + "~")).slice(0, 100);
      for (const k of keys) await env.DB.prepare("DELETE FROM vaults WHERE id=? AND a='inbox'").bind(k).run();
      return tgJson({ ok: true, n: keys.length });
    }
  }
  return tgJson({ error: "method" }, 405);
}
// ---------- SHUT Plus: покупки App Store ----------
// Приложение присылает запись о покупке, подписанную Apple (JWS). Проверяем цепочку сертификатов до корневого сертификата Apple,
// поэтому никаких ключей Apple серверу не нужно. Храним: номер покупки, номер сейфа и срок. Имени и платёжных данных в записи нет.
const APPLE_ROOT = "63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179"; // SHA-256 сертификата Apple Root CA - G3
const PLUS_BUNDLE = "app.shut.vault", PLUS_IDS = ["shut.plus.year", "shut.plus.month", "shut.plus.forever"];
const PLUS_FOREVER = 4102444800000, PLUS_GRACE = 3 * 864e5;
const b64u = s => b64d(s.replace(/-/g, "+").replace(/_/g, "/"));
function der(u, at) { // один элемент ASN.1: границы содержимого и конец
  let n = u[at + 1], p = at + 2;
  if (n & 128) { let k = n & 127; n = 0; if (k > 3) throw new Error("der"); while (k--) n = n * 256 + u[p++]; }
  if (n === undefined || p + n > u.length) throw new Error("der");
  return { tag: u[at], at, from: p, end: p + n };
}
const derKids = (u, e) => { const r = []; for (let p = e.from; p < e.end;) { const k = der(u, p); r.push(k); p = k.end; } return r; };
const hexOf = u => [...u].map(x => x.toString(16).padStart(2, "0")).join("");
function parseCert(u) {
  const [tbs, alg, sig] = derKids(u, der(u, 0)), f = derKids(u, tbs), i = f[0].tag === 0xa0 ? 1 : 0, spki = f[i + 5];
  return { tbs: u.slice(tbs.at, tbs.end), hash: hexOf(u.slice(alg.from, alg.end)).includes("2a8648ce3d040303") ? "SHA-384" : "SHA-256", sig: u.slice(sig.from + 1, sig.end), spki: u.slice(spki.at, spki.end), hex: hexOf(u) };
}
const certKey = c => { const p384 = hexOf(c.spki).includes("2b81040022"); return crypto.subtle.importKey("spki", c.spki, { name: "ECDSA", namedCurve: p384 ? "P-384" : "P-256" }, false, ["verify"]).then(key => ({ key, n: p384 ? 48 : 32 })); };
function rawSig(u, n) { // DER → r||s
  const out = new Uint8Array(2 * n);
  derKids(u, der(u, 0)).forEach((e, i) => { let v = u.slice(e.from, e.end); while (v.length > n && v[0] === 0) v = v.slice(1); if (v.length > n || i > 1) throw new Error("sig"); out.set(v, (i + 1) * n - v.length); });
  return out;
}
async function signedBy(c, issuer) { const { key, n } = await certKey(issuer); return crypto.subtle.verify({ name: "ECDSA", hash: c.hash }, key, rawSig(c.sig, n), c.tbs); }
async function appleJws(jws, root = APPLE_ROOT) {
  const [h, p, s] = jws.split("."), head = JSON.parse(new TextDecoder().decode(b64u(h)));
  if (head.alg !== "ES256" || !Array.isArray(head.x5c) || head.x5c.length !== 3) throw new Error("head");
  const der3 = head.x5c.map(b64d), [leaf, mid, top] = der3.map(parseCert);
  if (hexOf(new Uint8Array(await crypto.subtle.digest("SHA-256", der3[2]))) !== root) throw new Error("root");
  // метки Apple: подписывать покупки может только сертификат App Store, а не любой сертификат разработчика
  if (!leaf.hex.includes("060a2a864886f7636406" + "0b01") || !mid.hex.includes("060a2a864886f7636406" + "0201")) throw new Error("oid");
  if (!await signedBy(leaf, mid) || !await signedBy(mid, top)) throw new Error("chain");
  const { key } = await certKey(leaf);
  if (!await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, b64u(s), new TextEncoder().encode(h + "." + p))) throw new Error("sign");
  return JSON.parse(new TextDecoder().decode(b64u(p)));
}
function plusUntil(t) { // до какого времени действует покупка
  if (t.revocationDate) return 0;
  if (t.productId === "shut.plus.forever") return t.environment === "Production" ? PLUS_FOREVER : (+t.purchaseDate || 0) + 864e5; // пробные покупки — на сутки
  return (+t.expiresDate || 0) + (t.environment === "Production" ? PLUS_GRACE : 0);
}
async function plusRoute(req, env, url, root) {
  const id = (url.searchParams.get("id") || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  const auth = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!validIds(id, auth) || !(await shareOwnerOk(env, id, await sha256hex(auth)))) return tgJson({ error: "forbidden" }, 403);
  const mine = () => env.DB.prepare("SELECT v, vault FROM vaults WHERE id=? AND a='plus'").bind("p~" + id).first();
  if (req.method === "GET") { const r = await mine(); return tgJson({ until: r ? r.v : 0 }); }
  if (req.method !== "POST") return tgJson({ error: "method" }, 405);
  if (rateHit("b:" + clientIp(req), 20, 60000)) return tooMany();
  let b, t;
  try { b = await req.json(); if (typeof b.jws !== "string" || b.jws.length > 20000) throw 0; } catch { return tgJson({ error: "bad body" }, 400); }
  try { t = await appleJws(b.jws, root); } catch { return tgJson({ error: "signature" }, 400); }
  if (t.bundleId !== PLUS_BUNDLE || !PLUS_IDS.includes(t.productId) || !/^\d{1,30}$/.test(String(t.originalTransactionId))) return tgJson({ error: "product" }, 400);
  const own = "o~" + t.originalTransactionId, until = plusUntil(t), cur = await mine(), signed = +t.signedDate || 0;
  const o = await env.DB.prepare("SELECT v, vault, name FROM vaults WHERE id=? AND a='plusown'").bind(own).first();
  // запись старее уже известной (например, присланная снова после возврата денег) ничего не меняет
  if (o && signed < (+o.name || 0)) return tgJson({ until: cur ? cur.v : 0 });
  // возврат денег выключает Plus там, где эта покупка действует
  if (o && o.vault !== id && t.revocationDate) {
    await env.DB.prepare("DELETE FROM vaults WHERE id=? AND a='plus' AND vault=?").bind("p~" + o.vault, own).run();
    await env.DB.prepare("INSERT OR REPLACE INTO vaults (id,a,v,vault,name) VALUES (?,?,?,?,?)").bind(own, "plusown", 0, o.vault, String(signed)).run();
    return tgJson({ until: cur ? cur.v : 0 });
  }
  // одна покупка — один сейф; перенести её на другой можно кнопкой «Восстановить покупки»
  if (o && o.vault !== id) {
    if (!b.move || until <= Date.now()) return tgJson({ error: "other vault" }, 409);
    await env.DB.prepare("DELETE FROM vaults WHERE id=? AND a='plus' AND vault=?").bind("p~" + o.vault, own).run();
  }
  // более слабая покупка (например, месяц при купленном «навсегда») не укорачивает срок; возврат той же покупки — укорачивает
  if (cur && cur.vault !== own && cur.v >= until) return tgJson({ until: cur.v });
  const put = "INSERT OR REPLACE INTO vaults (id,a,v,vault,name) VALUES (?,?,?,?,?)";
  await env.DB.prepare(put).bind(own, "plusown", until, id, String(signed)).run();
  await env.DB.prepare(put).bind("p~" + id, "plus", until, own, t.productId).run();
  return tgJson({ until });
}
// ---------- Вопросы со страницы «Помощь» ----------
// Вопрос приходит владельцу в Telegram через того же бота. Владелец нажимает «Ответить» на сообщение — ответ появляется у человека на странице.
// SUPPORT_CHAT (переменная воркера) — номер чата владельца, его подскажет команда /id.
// Переписка: ht~<чат> — хеш ключа доступа, hm~<чат>~<время>~<случайное> — сообщения, hr~<номер сообщения в Telegram> — к какому чату оно относится.
// Ключ чата есть только в браузере человека. Через 90 дней без сообщений переписка удаляется.
const HELP_TTL = 90 * 864e5, HELP_MAX = 200;
const helpRange = t => ["hm~" + t + "~", "hm~" + t + "~~"];
const helpMsgId = t => "hm~" + t + "~" + Date.now() + "~" + b64e(crypto.getRandomValues(new Uint8Array(6))).replace(/[^A-Za-z0-9]/g, "");
async function helpDrop(env, t) {
  await env.DB.prepare("DELETE FROM vaults WHERE id >= ? AND id < ? AND a='helpmsg'").bind(...helpRange(t)).run();
  await env.DB.prepare("DELETE FROM vaults WHERE id >= 'hr~' AND id < 'hr~~' AND a='helpref' AND vault=?").bind(t).run();
  await env.DB.prepare("DELETE FROM vaults WHERE id=?").bind("ht~" + t).run();
}
async function supportRoute(req, env, url) {
  const on = !!(env.TG_TOKEN && env.SUPPORT_CHAT);
  const chat = url.searchParams.get("chat") || "", auth = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (req.method === "GET" && !chat) return tgJson({ on, chat: on });
  if (chat && !validIds(chat, auth)) return tgJson({ error: "forbidden" }, 403);
  const row = chat ? await env.DB.prepare("SELECT a FROM vaults WHERE id=?").bind("ht~" + chat).first() : null;
  const hash = chat ? await sha256hex(auth) : "";
  if (row && row.a !== hash) return tgJson({ error: "forbidden" }, 403);
  if (req.method === "GET") {
    if (!row) return tgJson({ items: [] });
    const r = await env.DB.prepare("SELECT v, vault FROM vaults WHERE id >= ? AND id < ? AND a='helpmsg' ORDER BY v LIMIT 500").bind(...helpRange(chat)).all();
    return tgJson({ items: (r.results || []).map(x => ({ at: x.v, ...JSON.parse(x.vault) })) });
  }
  if (req.method === "DELETE") { if (row) await helpDrop(env, chat); return tgJson({ ok: true }); }
  if (req.method !== "POST") return tgJson({ error: "method" }, 405);
  if (!on) return tgJson({ error: "off" }, 503);
  if ((+req.headers.get("Content-Length") || 0) > 16000) return tooBig();
  const raw = await req.text(); if (raw.length > 8000) return tooBig();
  let b; try { b = JSON.parse(raw); } catch { return tgJson({ error: "bad body" }, 400); }
  const s = (v, n) => (typeof v === "string" ? v : "").replace(/[\u0000-\u0009\u000B-\u001F\u202A-\u202E\u2066-\u2069]/g, " ").trim().slice(0, n);
  const text = s(b && b.text, 2000), contact = s(b && b.contact, 120).replace(/\n/g, " ");
  if (b && b.site) return tgJson({ ok: true }); // скрытое поле заполняют только роботы
  if (text.length < (row ? 1 : 5)) return tgJson({ error: "bad body" }, 400);
  if (rateHit("sp:" + clientIp(req), 12, 3600000) || rateHit("sp", 100, 3600000)) return tooMany();
  let mid = "";
  if (chat) {
    if (row) { const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM vaults WHERE id >= ? AND id < ? AND a='helpmsg'").bind(...helpRange(chat)).first(); if (n && n.n >= HELP_MAX) return tooMany(); }
    else { // заодно убираем переписки, где давно тихо
      const old = await env.DB.prepare("SELECT id FROM vaults WHERE id >= 'ht~' AND id < 'ht~~' AND v < ? LIMIT 20").bind(Date.now() - HELP_TTL).all();
      for (const o of old.results || []) await helpDrop(env, o.id.slice(3));
    }
    await env.DB.prepare("INSERT INTO vaults (id,a,v,vault,name) VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET v=excluded.v").bind("ht~" + chat, hash, Date.now(), "", "").run();
    mid = helpMsgId(chat);
    await env.DB.prepare("INSERT INTO vaults (id,a,v,vault,name) VALUES (?,?,?,?,?)").bind(mid, "helpmsg", Date.now(), JSON.stringify({ text }), "").run();
  }
  const topic = { q: "Вопрос", bug: "Не работает", pay: "Plus и оплата", idea: "Предложение" }[b.topic] || "Вопрос";
  const msg = `📩 SHUT · ${row ? "Продолжение" : topic} (${b.lang === "en" ? "en" : "ru"})${chat ? " #" + chat.slice(0, 4).replace(/-/g, "_") : ""}\n\n${text}\n${contact ? "\nКонтакт: " + contact : ""}\n${chat ? "Чтобы ответить, нажмите «Ответить» на это сообщение." : contact ? "" : "Контакт не указан."}`.trim();
  const r = await fetch(`https://api.telegram.org/bot${env.TG_TOKEN}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: String(env.SUPPORT_CHAT).trim(), text: msg, disable_web_page_preview: true }) }).catch(() => null);
  if (!r || !r.ok) { if (mid) await env.DB.prepare("DELETE FROM vaults WHERE id=?").bind(mid).run(); return tgJson({ error: "send" }, 502); }
  if (chat) {
    const j = await r.json().catch(() => null), n = j && j.result && j.result.message_id;
    if (n) await env.DB.prepare("INSERT OR REPLACE INTO vaults (id,a,v,vault,name) VALUES (?,?,?,?,?)").bind("hr~" + n, "helpref", Date.now(), chat, "").run();
  }
  return tgJson({ ok: true });
}
// Ответ владельца: true — сообщение обработано и в список дел не идёт
async function supportReply(env, chat, m, text) {
  if (!env.SUPPORT_CHAT || chat !== String(env.SUPPORT_CHAT).trim() || !m.reply_to_message) return false;
  const to = m.reply_to_message;
  const ref = await env.DB.prepare("SELECT vault FROM vaults WHERE id=? AND a='helpref'").bind("hr~" + to.message_id).first();
  if (!ref) { if (!/^(📩 SHUT|✓ Ответ отправлен в чат)/.test(to.text || "")) return false; await tgSend(env, chat, "Не отправлено. Нажмите «Ответить» на сам вопрос. Если не помогло, переписка удалена или вопрос пришёл без чата."); return true; }
  const t = ref.vault;
  if (!m.text) { await tgSend(env, chat, "Не отправлено: в чат поддержки можно ответить только текстом."); return true; }
  await env.DB.prepare("UPDATE vaults SET v=? WHERE id=?").bind(Date.now(), "ht~" + t).run();
  await env.DB.prepare("INSERT INTO vaults (id,a,v,vault,name) VALUES (?,?,?,?,?)").bind(helpMsgId(t), "helpmsg", Date.now(), JSON.stringify({ text: text.slice(0, 4000), us: 1 }), "").run();
  await env.DB.prepare("INSERT OR REPLACE INTO vaults (id,a,v,vault,name) VALUES (?,?,?,?,?)").bind("hr~" + m.message_id, "helpref", Date.now(), t, "").run();
  await tgSend(env, chat, "✓ Ответ отправлен в чат #" + t.slice(0, 4).replace(/-/g, "_"));
  return true;
}
// ---------- Письма гостям встречи ----------
// Приглашение, изменение и отмена уходят через Gmail владельца (скрипт gmail-script.js в script.google.com) или через Brevo.
// Переменные воркера: MAIL_FROM — адрес отправителя; для Gmail — MAIL_HOOK (адрес скрипта) и MAIL_KEY (секрет), для Brevo — BREVO_KEY (секрет).
// Отправить может только владелец сейфа. Адреса и встречи не сохраняются: в базе лежат счётчики за день (mq~) и хеши тех, кто отказался от писем (mx~).
const MAIL_DAY_VAULT = 30, MAIL_DAY_TO = 12, MAIL_DAY_IP = 30;
const mailHook = env => /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(String(env.MAIL_HOOK || "").trim()) && env.MAIL_KEY ? String(env.MAIL_HOOK).trim() : "";
const mailDay = env => mailHook(env) ? 95 : 280; // на всех пользователей: у Gmail 100 писем в день, у бесплатного Brevo 300
const mailOn = env => !!(env.MAIL_FROM && (mailHook(env) || env.BREVO_KEY));
const mailHtmlEsc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const icsText = s => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
function icsFoldLine(line) { // не длиннее 75 байт в строке, буквы не разрезаем
  const en = new TextEncoder(), out = []; let cur = "", n = 0;
  for (const ch of line) { const b = en.encode(ch).length; if (n + b > 73) { out.push(cur); cur = " "; n = 1; } cur += ch; n += b; }
  out.push(cur); return out.join("\r\n");
}
async function dayCount(env, key) { // счётчик за день; общий для всех копий воркера, в отличие от RL
  const r = await env.DB.prepare("INSERT INTO vaults (id,a,v,vault,name) VALUES (?,'mq',1,'','') ON CONFLICT(id) DO UPDATE SET v=v+1 RETURNING v").bind("mq~" + new Date().toISOString().slice(0, 10) + "~" + key).first();
  return r ? r.v : 1;
}
// Адрес в сети храним только хешем с солью и только до конца дня
const ipHash = async (env, req) => (await sha256hex(await mailSalt(env) + "|ip|" + clientIp(req))).slice(0, 32);
// Новый сейф: отметка о времени создания. Первые сутки он не может отправлять письма — иначе сейфы создают ради рассылки.
// У сейфов, созданных до появления отметки, её нет: они считаются старыми.
const NEW_DAY = 20, NEW_WAIT = 864e5;
async function newVault(env, req, id) { // false — с этого адреса сегодня создали слишком много сейфов
  if (await dayCount(env, "n" + await ipHash(env, req)) > NEW_DAY) return false;
  await env.DB.prepare("DELETE FROM vaults WHERE a='mq' AND id >= 'mq~' AND id < ?").bind("mq~" + new Date().toISOString().slice(0, 10)).run();
  await env.DB.prepare("DELETE FROM vaults WHERE a='new' AND id >= 'n~' AND id < 'n~~' AND v < ?").bind(Date.now() - NEW_WAIT).run();
  await env.DB.prepare("INSERT OR IGNORE INTO vaults (id,a,v,vault,name) VALUES (?,'new',?,'','')").bind("n~" + id, Date.now()).run();
  return true;
}
const isNew = async (env, id) => { const r = await env.DB.prepare("SELECT v FROM vaults WHERE id=? AND a='new'").bind("n~" + id).first(); return !!r && Date.now() - r.v < NEW_WAIT; };
async function mailSalt(env) { // случайная соль: по хешу нельзя проверить, чей это адрес
  const get = () => env.DB.prepare("SELECT vault FROM vaults WHERE id='mx~salt'").first();
  let r = await get();
  if (!r) { await env.DB.prepare("INSERT OR IGNORE INTO vaults (id,a,v,vault,name) VALUES ('mx~salt','mx',0,?,'')").bind(b64e(crypto.getRandomValues(new Uint8Array(24)))).run(); r = await get(); }
  return r.vault;
}
// Нажимаемой в письме бывает только ссылка на известный сервис видеозвонков: иначе письмом от SHUT заманивали бы на чужой сайт
const MEET = /^(meet\.google\.com|([a-z0-9-]+\.)?zoom\.us|teams\.(microsoft|live)\.com|telemost\.yandex\.ru|telemost\.360\.yandex\.ru|meet\.jit\.si|([a-z0-9-]+\.)?webex\.com|whereby\.com|facetime\.apple\.com|([a-z0-9-]+\.)?ktalk\.ru|jazz\.sber\.ru|salutejazz\.ru)$/;
// Проверка присланной встречи; null — данные неверные
function mailEvent(b) {
  const s = (v, n) => (typeof v === "string" ? v : "").replace(/[\u0000-\u001F\u007F\u2028\u2029\u202A-\u202E\u2066-\u2069]/g, " ").replace(/https?:\/\/\S*/gi, "").replace(/([\p{L}\d-])[.\u3002\uFF0E\uFF61](?=\p{L}{2})/gu, "$1. ").replace(/\s+/g, " ").trim().slice(0, n);
  const day = /^\d{4}-\d\d-\d\d$/, time = /^\d{4}-\d\d-\d\dT\d\d:\d\d$/, ok = v => typeof v === "string" && (b.allDay ? day : time).test(v) && !isNaN(Date.parse(b.allDay ? v : v + ":00Z"));
  if (!b || typeof b !== "object" || !["invite", "update", "cancel"].includes(b.kind)) return null;
  if (!ok(b.start) || !ok(b.end) || (b.rid && !ok(b.rid))) return null;
  if (typeof b.uid !== "string" || !/^[A-Za-z0-9+/=_-]{6,60}$/.test(b.uid)) return null;
  const tz = typeof b.tz === "string" && /^[A-Za-z0-9_+-]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(b.tz) && b.tz.length < 50 ? b.tz : "UTC";
  let meet = ""; try { const u = new URL(b.meet); if (u.protocol === "https:" && !u.username && !u.port && u.href.length < 500 && MEET.test(u.hostname) && !/redirect/i.test(u.pathname)) meet = u.href; } catch {}
  return {
    kind: b.kind, uid: b.uid + "@shut", seq: Math.max(0, Math.min(99999, Math.floor(+b.seq) || 0)), allDay: !!b.allDay, start: b.start, end: b.end, rid: b.rid || "", tz, off: Math.max(-840, Math.min(840, Math.round(+b.off) || 0)),
    repeat: ["daily", "weekdays", "weekly", "monthly", "yearly"].includes(b.repeat) ? b.repeat : "", every: Math.max(1, Math.min(99, Math.floor(+b.every) || 1)), until: day.test(b.until || "") ? b.until : "",
    ex: (Array.isArray(b.ex) ? b.ex : []).filter(d => typeof d === "string" && day.test(d)).slice(0, 200), title: s(b.title, 200) || (b.lang === "en" ? "Event" : "Встреча"), location: s(b.location, 300), meet, name: s(b.name, 40).replace(/[<>"@]/g, ""), en: b.lang === "en"
  };
}
function mailIcs(e, to, from) {
  const num = v => v.replace(/[-:]/g, ""), off = (e.off < 0 ? "-" : "+") + String(Math.floor(Math.abs(e.off) / 60)).padStart(2, "0") + String(Math.abs(e.off) % 60).padStart(2, "0");
  const dt = (n, v) => e.allDay ? `${n};VALUE=DATE:${num(v)}` : `${n};TZID=${e.tz}:${num(v)}00`;
  const L = ["BEGIN:VCALENDAR", "PRODID:-//SHUT//Calendar//RU", "VERSION:2.0", "CALSCALE:GREGORIAN", "METHOD:" + (e.kind === "cancel" ? "CANCEL" : "REQUEST")];
  if (!e.allDay) L.push("BEGIN:VTIMEZONE", "TZID:" + e.tz, "BEGIN:STANDARD", "DTSTART:19700101T000000", "TZOFFSETFROM:" + off, "TZOFFSETTO:" + off, "END:STANDARD", "END:VTIMEZONE");
  L.push("BEGIN:VEVENT", "UID:" + e.uid, "SEQUENCE:" + e.seq, "DTSTAMP:" + new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, ""), dt("DTSTART", e.start), dt("DTEND", e.end));
  if (e.rid) L.push(dt("RECURRENCE-ID", e.rid));
  else if (e.repeat) {
    const f = { daily: "DAILY", weekdays: "WEEKLY;BYDAY=MO,TU,WE,TH,FR", weekly: "WEEKLY", monthly: "MONTHLY", yearly: "YEARLY" }[e.repeat];
    const un = e.until ? ";UNTIL=" + (e.allDay ? num(e.until) : new Date(Date.parse(e.until + "T23:59:59Z") - e.off * 6e4).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "")) : "";
    L.push("RRULE:FREQ=" + f + (e.every > 1 && e.repeat !== "weekdays" ? ";INTERVAL=" + e.every : "") + un);
    e.ex.forEach(d => L.push(dt("EXDATE", e.allDay ? d : d + e.start.slice(10))));
  }
  L.push("SUMMARY:" + icsText(e.title), "STATUS:" + (e.kind === "cancel" ? "CANCELLED" : "CONFIRMED"), `ORGANIZER;CN="${e.name || "SHUT"}":mailto:${from}`, `ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=FALSE:mailto:${to}`);
  if (e.location) L.push("LOCATION:" + icsText(e.location));
  if (e.meet) L.push("URL:" + e.meet, "DESCRIPTION:" + icsText((e.en ? "Video call: " : "Видеовстреча: ") + e.meet));
  L.push("END:VEVENT", "END:VCALENDAR");
  return L.map(icsFoldLine).join("\r\n") + "\r\n";
}
function mailText(e) {
  const t = (r, n) => e.en ? n : r, D = v => new Date(v.length > 10 ? v + ":00Z" : v + "T00:00:00Z");
  const fmt = d => d.toLocaleDateString(e.en ? "en-GB" : "ru-RU", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const S = D(e.start), E = D(e.end), last = new Date(E - (e.allDay ? 864e5 : 0)), same = S.toISOString().slice(0, 10) === last.toISOString().slice(0, 10);
  const gmt = "GMT" + (e.off < 0 ? "−" : "+") + Math.floor(Math.abs(e.off) / 60) + (Math.abs(e.off) % 60 ? ":" + String(Math.abs(e.off) % 60).padStart(2, "0") : "");
  const when = e.allDay ? fmt(S) + (same ? "" : " – " + fmt(last)) : fmt(S) + ", " + e.start.slice(11) + "–" + (same ? "" : fmt(E) + ", ") + e.end.slice(11) + " (" + gmt + ")";
  const unit = { daily: t("каждый день", "daily"), weekdays: t("по будням", "on weekdays"), weekly: t("каждую неделю", "weekly"), monthly: t("каждый месяц", "monthly"), yearly: t("каждый год", "yearly") }[e.repeat];
  const step = { daily: t("раз в N дн.", "every N days"), weekly: t("раз в N нед.", "every N weeks"), monthly: t("раз в N мес.", "every N months"), yearly: t("раз в N г.", "every N years") }[e.repeat];
  const rep = e.repeat && !e.rid ? (e.every > 1 && step ? step.replace("N", e.every) : unit) + (e.until ? t(", до ", ", until ") + D(e.until).toLocaleDateString(e.en ? "en-GB" : "ru-RU", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }) : "") : "";
  const head = { invite: t("Приглашение на встречу", "Event invitation"), update: t("Встреча изменена", "Event updated"), cancel: t("Встреча отменена", "Event cancelled") }[e.kind];
  return { head, when, rep, subject: head + ": " + e.title };
}
function mailHtml(e, x, stop) {
  const t = (r, n) => e.en ? n : r, h = mailHtmlEsc, row = (k, v) => v ? `<tr><td style="padding:6px 16px 6px 0;color:#6b7078;vertical-align:top">${k}</td><td style="padding:6px 0;color:#15171a">${v}</td></tr>` : "", off = e.kind === "cancel";
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5"><div style="max-width:520px;margin:0 auto;padding:28px;background:#fff;border-radius:16px">
<p style="margin:0 0 6px;color:${off ? "#b3261e" : "#6b7078"}">${h(x.head)}</p><h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#15171a${off ? ";text-decoration:line-through" : ""}">${h(e.title)}</h1>
<table style="border-collapse:collapse;font-size:15px">${row(t("Когда", "When"), h(x.when))}${row(t("Повтор", "Repeats"), h(x.rep))}${row(t("Где", "Where"), h(e.location))}${row(t("Видеовстреча", "Video call"), e.meet && !off ? `<a href="${h(e.meet)}" style="color:#1a56db;word-break:break-all">${h(e.meet)}</a>` : "")}${row(t("Организатор", "Organizer"), e.name ? h(e.name) + `<br><span style="color:#6b7078;font-size:12px">${t("имя указал отправитель, SHUT его не проверяет", "name given by the sender, not verified by SHUT")}</span>` : "")}</table>
<p style="margin:20px 0 0;color:#6b7078;font-size:13px">${off ? t("Откройте вложение, чтобы убрать встречу из календаря.", "Open the attachment to remove the event from your calendar.") : t("Откройте вложение, чтобы добавить встречу в календарь.", "Open the attachment to add the event to your calendar.")} ${t("Чтобы ответить, напишите организатору напрямую: ответы на это письмо он не увидит.", "To reply, contact the organizer directly: they will not see replies to this email.")}</p>
<p style="margin:16px 0 0;padding-top:16px;border-top:1px solid #e5e7eb;color:#6b7078;font-size:12px">${t("Письмо отправлено из календаря SHUT по просьбе организатора. SHUT не просит в письмах пароли и секретную фразу.", "Sent from SHUT calendar at the organizer’s request. SHUT never asks for passwords or your secret phrase by email.")} <a href="${h(stop)}" style="color:#6b7078">${t("Больше не получать такие письма", "Stop receiving these emails")}</a></p></div></body></html>`;
}
const mailPage = (body, status) => new Response(`<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SHUT</title><style>body{font:17px/1.5 sans-serif;max-width:480px;margin:15vh auto;padding:0 20px;color:#15171a}button{font:inherit;padding:12px 22px;border:0;border-radius:99px;background:#15171a;color:#fff}</style>${body}</html>`,
  { status: status || 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" } });
async function mailRoute(req, env, url) {
  if (url.pathname === "/mail/info") return tgJson({ on: mailOn(env) });
  if (url.pathname === "/mail/stop") { // ссылка из письма; сам отказ — только по кнопке, чтобы почтовые проверки ссылок ничего не отключали
    const k = url.searchParams.get("k") || "";
    if (!/^[0-9a-f]{64}$/.test(k)) return mailPage("<p>Ссылка неверна. / The link is invalid.</p>", 400);
    if (req.method !== "POST") return mailPage(`<h1>SHUT</h1><p>Больше не присылать на этот адрес письма о встречах?<br>Stop sending event emails to this address?</p><form method="post"><button>Не присылать / Stop</button></form>`);
    if (rateHit("ms:" + clientIp(req), 10, 3600000)) return tooMany();
    await env.DB.prepare("INSERT OR IGNORE INTO vaults (id,a,v,vault,name) VALUES (?,'mx',?,'','')").bind("mx~" + k, Date.now()).run();
    return mailPage("<h1>SHUT</h1><p>Готово, писем больше не будет.<br>Done, you will not get these emails again.</p>");
  }
  if (url.pathname !== "/mail" || req.method !== "POST") return tgJson({ error: "method" }, 405);
  const id = url.searchParams.get("id") || "", auth = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!validIds(id, auth) || !(await shareOwnerOk(env, id, await sha256hex(auth)))) return tgJson({ error: "forbidden" }, 403);
  if (!mailOn(env)) return tgJson({ error: "off" }, 503);
  if ((+req.headers.get("Content-Length") || 0) > 40000) return tooBig();
  const raw = await req.text(); if (raw.length > 20000) return tooBig();
  let b; try { b = JSON.parse(raw); } catch { return tgJson({ error: "bad body" }, 400); }
  const e = mailEvent(b), to = [...new Set((Array.isArray(b && b.to) ? b.to : []).map(m => String(m).trim().toLowerCase()))];
  if (!e || !to.length || to.length > 20 || !to.every(m => m.length < 120 && /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(m))) return tgJson({ error: "bad body" }, 400);
  if (rateHit("ml:" + clientIp(req), 60, 3600000)) return tooMany();
  if (await isNew(env, id)) return tgJson({ res: Object.fromEntries(to.map(m => [m, "limit"])), wait: 1 }); // прежние версии приложения поймут как «лимит, попробуйте завтра»
  const from = String(env.MAIL_FROM).trim(), who = await ipHash(env, req), salt = await mailSalt(env), x = mailText(e), res = {};
  for (const m of to) {
    const k = await sha256hex(salt + "|" + m);
    if (await env.DB.prepare("SELECT id FROM vaults WHERE id=?").bind("mx~" + k).first()) { res[m] = "stop"; continue; }
    if (await dayCount(env, "v" + id) > MAIL_DAY_VAULT || await dayCount(env, "mi" + who) > MAIL_DAY_IP || await dayCount(env, "t" + k) > MAIL_DAY_TO) { res[m] = "limit"; continue; }
    const all = await dayCount(env, "all");
    if (all === 1) await env.DB.prepare("DELETE FROM vaults WHERE a='mq' AND id >= 'mq~' AND id < ?").bind("mq~" + new Date().toISOString().slice(0, 10)).run(); // вчерашние счётчики
    if (all > mailDay(env)) { res[m] = "limit"; continue; }
    const html = mailHtml(e, x, url.origin + "/mail/stop?k=" + k), ics = b64e(new TextEncoder().encode(mailIcs(e, m, from))), name = e.en ? "SHUT Calendar" : "Календарь SHUT", hook = mailHook(env);
    if (hook) { // скрипт отвечает через переадресацию, fetch проходит её сам
      const g = await fetch(hook, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: String(env.MAIL_KEY).trim(), to: m, subject: x.subject, name, html, text: [x.head, e.title, x.when, x.rep, e.location, e.kind === "cancel" ? "" : e.meet].filter(Boolean).join("\n"), ics }) }).catch(() => null);
      const j = g && g.ok ? await g.json().catch(() => null) : null;
      res[m] = j && j.ok ? "ok" : j && j.error === "limit" ? "limit" : "fail";
      if (res[m] === "fail") console.log("mail", g ? g.status : "network", j ? j.error : "ответ не от скрипта: проверьте адрес и доступ «Все»");
      continue;
    }
    const r = await fetch("https://api.brevo.com/v3/smtp/email", { method: "POST", headers: { "api-key": String(env.BREVO_KEY).trim(), "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({
      sender: { name, email: from }, to: [{ email: m }], subject: x.subject, htmlContent: html,
      attachment: [{ name: "invite.ics", content: ics }] }) }).catch(() => null);
    res[m] = r && r.ok ? "ok" : "fail";
    if (!r || !r.ok) console.log("mail", r ? r.status : "network", r ? (await r.text().catch(() => "")).slice(0, 300) : ""); // причина видна в журнале воркера, без адреса гостя
  }
  return tgJson({ res });
}
export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    { const g = guard(req); if (g) return g; }
    { const u0 = new URL(req.url); if (u0.pathname === "/tg" || u0.pathname.startsWith("/tg/")) { try { return await tgRoute(req, env, u0); } catch { return new Response("error", { status: 500, headers: CORS }); } } }
    { const u0 = new URL(req.url); if (u0.pathname === "/s") { try { return await shareRoute(req, env, u0); } catch { return new Response("error", { status: 500, headers: CORS }); } } }
    { const u0 = new URL(req.url); if (u0.pathname === "/plus") { try { return await plusRoute(req, env, u0); } catch { return new Response("error", { status: 500, headers: CORS }); } } }
    { const u0 = new URL(req.url); if (u0.pathname === "/mail" || u0.pathname.startsWith("/mail/")) { try { return await mailRoute(req, env, u0); } catch { return new Response("error", { status: 500, headers: CORS }); } } }
    { const u0 = new URL(req.url); if (u0.pathname === "/support") { try { return await supportRoute(req, env, u0); } catch { return new Response("error", { status: 500, headers: CORS }); } } }
    const url = new URL(req.url);
    const id = (url.searchParams.get("id") || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
    const auth = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!validIds(id, auth)) return new Response("bad request", { status: 400, headers: CORS });
    const authHash = await sha256hex(auth);
    try {
      if (req.method === "GET") {
        const row = await env.DB.prepare("SELECT a,v,vault,name FROM vaults WHERE id=?").bind(id).first();
        if (!row) return new Response("{}", { status: 404, headers: { ...CORS, "Content-Type": "application/json" } });
        if (row.a !== authHash) return new Response("forbidden", { status: 403, headers: CORS });
        return new Response(JSON.stringify({ v: row.v, vault: JSON.parse(row.vault), name: row.name }), { headers: { ...CORS, "Content-Type": "application/json" } });
      }
      if (req.method === "PUT") {
        const rb = await readVaultBody(req); if (rb.err) return rb.err; const body = rb.body;
        const existing = await env.DB.prepare("SELECT a,v FROM vaults WHERE id=?").bind(id).first();
        if (!existing && newVaultLimited(req)) return tooMany(); // много новых сейфов с одного адреса — похоже на скрипт
        if (existing && existing.a !== authHash) return new Response("forbidden", { status: 403, headers: CORS });
        if (!existing && !await newVault(env, req, id)) return tooMany();
        if (existing && typeof body.v === "number" && typeof existing.v === "number" && body.v < existing.v)
          return new Response(JSON.stringify({ conflict: true, v: existing.v }), { status: 409, headers: { ...CORS, "Content-Type": "application/json" } });
        await env.DB.prepare(
          "INSERT INTO vaults (id,a,v,vault,name) VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET a=excluded.a, v=excluded.v, vault=excluded.vault, name=excluded.name"
        ).bind(id, authHash, body.v || Date.now(), JSON.stringify(body.vault), body.name || "").run();
        return new Response("ok", { headers: CORS });
      }
      if (req.method === "DELETE") { // владелец удаляет свой сейф: сам сейф, привязку бота и непрочитанный ящик
        const row = await env.DB.prepare("SELECT a FROM vaults WHERE id=?").bind(id).first();
        if (row && row.a !== authHash) return new Response("forbidden", { status: 403, headers: CORS });
        if (row) {
          const bot = await env.DB.prepare("SELECT vault FROM vaults WHERE id=? AND a='tgbox'").bind("k~" + id).first();
          if (bot) await env.DB.prepare("DELETE FROM vaults WHERE id IN (?,?)").bind("c~" + bot.vault, "k~" + id).run();
          await env.DB.prepare("DELETE FROM vaults WHERE id >= ? AND id < ? AND a='inbox'").bind(...inboxRange(id)).run();
          await env.DB.prepare("DELETE FROM vaults WHERE id >= 'o~' AND id < 'o~~' AND a='plusown' AND vault=? AND v > 0").bind(id).run(); // покупки освобождаются для другого сейфа
          await env.DB.prepare("UPDATE vaults SET vault='' WHERE id >= 'o~' AND id < 'o~~' AND a='plusown' AND vault=?").bind(id).run(); // от возвращённых остаётся только отметка о возврате, без номера сейфа
          await env.DB.prepare("DELETE FROM vaults WHERE id=? AND a='plus'").bind("p~" + id).run();
          await env.DB.prepare("DELETE FROM vaults WHERE id=? AND a='new'").bind("n~" + id).run();
          await env.DB.prepare("DELETE FROM vaults WHERE id=? AND a=?").bind(id, authHash).run();
        }
        return new Response("ok", { headers: CORS });
      }
      return new Response("method not allowed", { status: 405, headers: CORS });
    } catch (e) {
      return new Response("error", { status: 500, headers: CORS });
    }
  },
};
