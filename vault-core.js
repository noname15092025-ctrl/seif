"use strict";
/* ======================================================================
   SHUT · Ядро сейфа: ключи, шифрование, чтение облачной копии, коды 2FA.
   Здесь нет ни интерфейса, ни localStorage: файл один и тот же у приложения и у расширения браузера.
   Функция T() (язык) объявлена в app/core.js, а в расширении — в ext.js.
   ====================================================================== */
const KDF = { alg: "argon2id", m: 47104, t: 2, p: 1 }; // 46 МиБ: дороже для подбора мастер-пароля; каждый профиль хранит свои параметры, старые открываются как прежде

const enc = new TextEncoder(), dec = new TextDecoder();
const C = crypto.subtle;
let WORDS = null;

const b64 = u8 => { let s = ""; const a = new Uint8Array(u8); for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const rand = n => crypto.getRandomValues(new Uint8Array(n));

/* ---------------- Argon2id в фоновом потоке ---------------- */
let worker = null, wid = 0; const pending = new Map();
function argon2(password, salt, p = KDF) {
  if (!worker) {
    worker = new Worker("argon2-worker.js");
    worker.onmessage = e => { const cb = pending.get(e.data.id); pending.delete(e.data.id); e.data.error ? cb.rej(new Error(e.data.error)) : cb.res(e.data.tag); };
  }
  return new Promise((res, rej) => { const id = ++wid; pending.set(id, { res, rej }); worker.postMessage({ id, password: enc.encode(password), salt, t: p.t, m: p.m, p: p.p }); });
}

/* ---------------- BIP39 ---------------- */
async function initWords() {
  const list = self.BIP39_WORDS;
  const h = [...new Uint8Array(await C.digest("SHA-256", enc.encode(list.join("\n") + "\n")))].map(b => b.toString(16).padStart(2, "0")).join("");
  if (h !== "2f5eed53a4727b4bf8880d8f3f199efc90e58503646d9ff8eff3a2ed3b24dbda") throw new Error("Словарь повреждён");
  WORDS = list;
  const t = await entropyToMnemonic(new Uint8Array(16));
  if (t !== Array(11).fill("abandon").concat("about").join(" ")) throw new Error("Самопроверка BIP39 не пройдена");
  if (!self.Argon2.argon2SelfTest()) throw new Error("Самопроверка Argon2id не пройдена");
  if (!self.XChaCha || !self.XChaCha.selfTest()) throw new Error("Самопроверка XChaCha20-Poly1305 не пройдена");
}
async function entropyToMnemonic(ent) {
  const hash = new Uint8Array(await C.digest("SHA-256", ent));
  let bits = [...ent].map(b => b.toString(2).padStart(8, "0")).join("");
  bits += hash[0].toString(2).padStart(8, "0").slice(0, ent.length / 4);
  const out = [];
  for (let i = 0; i < bits.length; i += 11) out.push(WORDS[parseInt(bits.slice(i, i + 11), 2)]);
  return out.join(" ");
}
const normalizePhrase = s => s.normalize("NFKD").toLowerCase().trim().split(/\s+/).join(" ");
async function validateMnemonic(phrase) {
  const words = phrase.split(" ");
  if (![12, 15, 18, 21, 24].includes(words.length)) return T("Нужно 12 слов (сейчас ", "12 words required (now ") + words.length + ")";
  let bits = "";
  for (const w of words) {
    const i = WORDS.indexOf(w);
    if (i < 0) return T("Неизвестное слово: «", "Unknown word: “") + w + T("»", "”");
    bits += i.toString(2).padStart(11, "0");
  }
  const csLen = words.length / 3, entBits = bits.length - csLen;
  const ent = new Uint8Array(entBits / 8);
  for (let i = 0; i < ent.length; i++) ent[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  const hash = new Uint8Array(await C.digest("SHA-256", ent));
  if (hash[0].toString(2).padStart(8, "0").slice(0, csLen) !== bits.slice(entBits)) return T("Ошибка контрольной суммы. Проверьте порядок и написание слов", "Checksum error. Check the order and spelling of the words");
  return null;
}

/* ---------------- Ключи и шифрование ---------------- */
async function phraseToVaultKey(phrase) {
  const base = await C.importKey("raw", enc.encode(phrase), "PBKDF2", false, ["deriveBits"]);
  const seed = await C.deriveBits({ name: "PBKDF2", hash: "SHA-512", salt: enc.encode("mnemonic"), iterations: 2048 }, base, 512);
  const hk = await C.importKey("raw", seed, "HKDF", false, ["deriveKey"]);
  const key = await C.deriveKey({ name: "HKDF", hash: "SHA-256", salt: enc.encode("seif-vault-v1"), info: enc.encode("vault-key") },
    hk, { name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const raw = new Uint8Array(await C.exportKey("raw", key)); await regL2(key, raw); raw.fill(0);
  return key;
}
async function vaultId(key) { return b64(await C.digest("SHA-256", await C.exportKey("raw", key))).slice(0, 16); }
async function wrapKeyFrom(pw, prof) {
  if (prof.kdf && prof.kdf.alg === "argon2id") {
    const tag = await argon2(pw, unb64(prof.salt), prof.kdf);
    const k = await C.importKey("raw", tag, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]); tag.fill(0); return k;
  }
  // старые профили (PBKDF2) — после входа автоматически переводятся на Argon2id
  const base = await C.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveKey"]);
  return C.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: unb64(prof.salt), iterations: prof.iters || 600000 }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
/* Двойное шифрование (v2): AES-256-GCM внутри, XChaCha20-Poly1305 снаружи, у слоёв независимые ключи (HKDF).
   Второй ключ есть только у ключа хранилища; ключи-обёртки пароля остаются одним слоем. Старые коробки (без v) читаются как раньше. */
const L2 = new WeakMap();
async function regL2(key, raw) {
  const hk = await C.importKey("raw", raw, "HKDF", false, ["deriveBits"]);
  L2.set(key, new Uint8Array(await C.deriveBits({ name: "HKDF", hash: "SHA-256", salt: enc.encode("seif-vault-l2"), info: enc.encode("xchacha20-poly1305") }, hk, 256)));
  return key;
}
const L2_AAD = enc.encode("seif-v2");
async function seal(key, bytes) {
  const iv = rand(12), inner = new Uint8Array(await C.encrypt({ name: "AES-GCM", iv }, key, bytes)), k2 = L2.get(key);
  if (!k2) return { iv: b64(iv), ct: b64(inner) };
  const n = rand(24);
  return { v: 2, iv: b64(iv), n: b64(n), ct: b64(self.XChaCha.seal(k2, n, inner, L2_AAD)) };
}
async function open(key, box) {
  let ct = unb64(box.ct);
  if (box.v === 2) { const k2 = L2.get(key); if (!k2) throw new Error("no layer-2 key"); ct = self.XChaCha.open(k2, unb64(box.n), ct, L2_AAD); }
  return new Uint8Array(await C.decrypt({ name: "AES-GCM", iv: unb64(box.iv) }, key, ct));
}
async function wrapVaultKeyRaw(raw, pw) {
  const salt = rand(16), prof = { salt: b64(salt), kdf: { ...KDF } };
  const wk = await wrapKeyFrom(pw, prof);
  prof.wrapped = await seal(wk, raw);
  return prof;
}
async function wrapVaultKey(key, pw) {
  const raw = new Uint8Array(await C.exportKey("raw", key));
  const prof = await wrapVaultKeyRaw(raw, pw); raw.fill(0);
  return prof;
}
// Боевой ключ сессии делаем НЕИЗВЛЕКАЕМЫМ: даже при выполнении кода в странице его нельзя выгрузить.
async function importVaultKey(raw) { return regL2(await C.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]), raw); }

async function deriveSync(raw) {
  const hk = await C.importKey("raw", raw, "HKDF", false, ["deriveBits"]);
  const bits = n => C.deriveBits({ name: "HKDF", hash: "SHA-256", salt: enc.encode("seif-sync-v1"), info: enc.encode(n) }, hk, 256);
  const b64u = b => b64(new Uint8Array(b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return { id: b64u(await bits("id")).slice(0, 22), auth: b64u(await bits("auth")) };
}

// Прочитать запись из одного бэкенда (вернуть {v,vault,name} или null)
async function fetchOne(url, id, auth) {
  try {
    const r = await fetch(url + "/v?id=" + id, { headers: { Authorization: "Bearer " + auth }, cache: "no-store", referrerPolicy: "no-referrer" });
    if (!r.ok) return null; const d = await r.json(); return (d && d.vault) ? d : null;
  } catch { return null; }
}
// Выбрать самую свежую версию среди всех бэкендов
async function syncFetchLatest(id, auth, urls) {
  const all = await Promise.all((urls || syncUrls()).map(u => fetchOne(u, id, auth)));
  return all.filter(Boolean).sort((a, b) => (b.v || 0) - (a.v || 0))[0] || null;
}

/* ---------------- TOTP (коды 2FA) ---------------- */
function parseTotp(s) {
  s = (s || "").trim(); if (!s) return null;
  let secret = s, digits = 6, period = 30, algo = "SHA-1";
  if (/^otpauth:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      secret = u.searchParams.get("secret") || "";
      digits = +u.searchParams.get("digits") || 6; period = +u.searchParams.get("period") || 30;
      const a = (u.searchParams.get("algorithm") || "SHA1").toUpperCase(); algo = { SHA1: "SHA-1", SHA256: "SHA-256", SHA512: "SHA-512" }[a] || "SHA-1";
    } catch { return null; }
  }
  secret = secret.replace(/[\s=-]/g, "").toUpperCase();
  if (!/^[A-Z2-7]+$/.test(secret) || secret.length < 8) return null;
  return { secret, digits: Math.min(Math.max(digits, 6), 8), period: Math.max(period, 10), algo };
}
function base32(s) {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let bits = "", out = [];
  for (const c of s) bits += A.indexOf(c).toString(2).padStart(5, "0");
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return new Uint8Array(out);
}
const totpKeys = new Map();
async function totpCode(cfg) {
  const id = cfg.secret + cfg.algo;
  if (!totpKeys.has(id)) totpKeys.set(id, await C.importKey("raw", base32(cfg.secret), { name: "HMAC", hash: cfg.algo }, false, ["sign"]));
  const counter = Math.floor(Date.now() / 1000 / cfg.period), msg = new Uint8Array(8);
  let c = counter; for (let i = 7; i >= 0; i--) { msg[i] = c & 255; c = Math.floor(c / 256); }
  const h = new Uint8Array(await C.sign("HMAC", totpKeys.get(id), msg)), o = h[h.length - 1] & 15;
  const bin = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return { code: String(bin % 10 ** cfg.digits).padStart(cfg.digits, "0"), left: cfg.period - Math.floor(Date.now() / 1000) % cfg.period };
}
