"use strict";
/* ======================================================================
   SHUT · Расширение: состояние сейфа. Общий файл окна (popup.js) и фона (background.js).
   Сейф открывается только на чтение: расширение ничего не меняет и не отправляет.
   storage.local   — профиль: зашифрованный сейф и ключ, запертый мастер-паролем.
   storage.session — открытый ключ. Только в памяти: пропадает при блокировке и закрытии браузера, страницам сайтов недоступен.
   ====================================================================== */
let lang = /^(ru|be|uk|kk|ky|uz|tg|hy|az)\b/i.test(navigator.language || "") ? "ru" : "en";
const T = (ru, en) => lang === "en" ? en : ru;
const SITE = "https://noname15092025-ctrl.github.io/seif/";
const SERVERS = ["https://vault-sync-d1.noname15092025.workers.dev", "https://vault.noname15092025.workers.dev"];
const LOCK_MIN = 15, PULL_MS = 3 * 60000;

const local = { get: async k => (await chrome.storage.local.get(k))[k], set: (k, v) => chrome.storage.local.set({ [k]: v }), del: k => chrome.storage.local.remove(k) };
const session = { get: async k => (await chrome.storage.session.get(k))[k], set: (k, v) => chrome.storage.session.set({ [k]: v }), del: k => chrome.storage.session.remove(k) };
const profile = () => local.get("profile");

/* ---------- замок ---------- */
async function unlockedKey() {
  const s = await session.get("key"); if (!s) return null;
  if (Date.now() - s.at > LOCK_MIN * 60000) { await lockVault(); return null; }
  const raw = unb64(s.k), key = await importVaultKey(raw); raw.fill(0); return key;
}
const touch = async () => { const s = await session.get("key"); if (s) await session.set("key", { ...s, at: Date.now() }); };
const lockVault = () => session.del("key");
async function unlockVault(pw) { // null — открыто, иначе текст ошибки
  const p = await profile(), now = Date.now();
  if (p.lockUntil > now) return T("Слишком много попыток. Подождите ", "Too many attempts. Wait ") + Math.ceil((p.lockUntil - now) / 1000) + T(" с", " s");
  let raw; try { raw = await open(await wrapKeyFrom(pw, p), p.wrapped); }
  catch {
    p.fails = (p.fails || 0) + 1; if (p.fails >= 3) p.lockUntil = now + Math.min(2 ** (p.fails - 3) * 30000, 3600000);
    await local.set("profile", p); return T("Неверный пароль. Если вы меняли его в SHUT, подключите сейф заново.", "Wrong password. If you changed it in SHUT, connect the vault again.");
  }
  const { id, auth } = await deriveSync(raw);
  await local.set("profile", { ...p, fails: 0, lockUntil: 0, syncId: id, syncAuth: auth });
  await session.set("key", { k: b64(raw), at: now }); raw.fill(0); return null;
}

/* ---------- записи ---------- */
async function logins() { // null — сейф закрыт
  const key = await unlockedKey(); if (!key) return null;
  let p = await profile(); if (!p) return null;
  if (Date.now() - (p.pulled || 0) > PULL_MS) p = await pull(key, p);
  return JSON.parse(dec.decode(await open(key, p.vault))).filter(x => !x.deletedAt && (x.type || "login") === "login").map(x => ({ id: x.id, title: x.title || x.site || "", login: x.login || "", pass: x.pass || "", url: x.url || "", totp: x.totp || "" }));
}
async function pull(key, p) { // свежая копия из облака; без сети остаётся прежняя
  const best = await syncFetchLatest(p.syncId, p.syncAuth, p.servers && p.servers.length ? p.servers : SERVERS);
  let vault = p.vault; if (best) try { await open(key, best.vault); vault = best.vault; } catch {} // чужую или битую копию не берём
  const cur = await profile(); if (!cur || cur.id !== p.id) return p; // пока ждали, подключили другой сейф
  const next = { ...cur, vault, pulled: Date.now() }; await local.set("profile", next); return next;
}

/* ---------- какой записи принадлежит страница ---------- */
function hostOf(u) { // адрес из записи; без схемы считаем сайтом https
  u = String(u || "").trim(); if (!u) return "";
  try { const x = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(u) ? u : "https://" + u); return /^https?:$/.test(x.protocol) ? x.hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "") : ""; } catch { return ""; }
}
// Подходит тот же сайт и его поддомены: запись example.com видна на login.example.com, но не наоборот и не на example.com.evil.ru
function fits(entryUrl, pageUrl) {
  let pg; try { pg = new URL(pageUrl); } catch { return false; }
  if (pg.protocol !== "https:" && pg.hostname !== "localhost") return false; // без https пароль можно подсмотреть
  const page = hostOf(pageUrl), saved = hostOf(entryUrl);
  return !!saved && (page === saved || (saved.includes(".") && !/^[\d.]+$/.test(saved) && page.endsWith("." + saved)));
}
