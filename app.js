"use strict";
// Защита от кликджекинга: не отрисовываемся внутри чужого фрейма (CSP frame-ancestors нельзя задать через <meta>).
if (self !== top) { try { top.location = self.location.href; } catch { document.documentElement.innerHTML = ""; throw new Error("framed"); } }
/* =====================================================================
   Vault — zero-knowledge менеджер паролей
   Схема ключей:
   - энтропия 128 бит → 12 слов (BIP39)
   - фраза → seed (PBKDF2-SHA512, 2048 итераций, стандарт BIP39) → vaultKey (HKDF-SHA256)
   - vaultKey шифрует все записи (AES-256-GCM)
   - мастер-пароль → wrapKey (Argon2id: 19 МиБ, 2 прохода) → шифрует vaultKey на устройстве
   В localStorage лежат только зашифрованные данные. Ключи живут лишь в памяти вкладки.
   ===================================================================== */

const STORE = "seif.v2";
const KDF = { alg: "argon2id", m: 47104, t: 2, p: 1 }; // 46 МиБ: дороже для подбора мастер-пароля; каждый профиль хранит свои параметры, старые открываются как прежде
let LOCK_IDLE_MS = 5 * 60 * 1000; const LOCK_HIDDEN_MS = 60 * 1000;
try { const _al = localStorage.getItem("vault.autolock"); if (_al != null) LOCK_IDLE_MS = +_al; } catch {}
const stayOn = () => { try { return (localStorage.getItem("vault.stay") ?? "1") === "1"; } catch { return true; } }; // по умолчанию обновление страницы не выкидывает из сейфа; просроченную вкладку закрывает tryResume
const enc = new TextEncoder(), dec = new TextDecoder();
const C = crypto.subtle;
let WORDS = null;

const $ = id => document.getElementById(id);
const b64 = u8 => { let s = ""; const a = new Uint8Array(u8); for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const rand = n => crypto.getRandomValues(new Uint8Array(n));
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ---------------- Язык ---------------- */
let lang = (() => { try { return localStorage.getItem("vault.lang") || (window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform() && !/^(ru|be|uk|kk|ky|uz|tg|hy|az)\b/i.test(navigator.language || "") ? "en" : "ru"); } catch { return "ru"; } })();
const T = (ru, en) => lang === "en" ? en : ru;
function applyLang() {
  document.documentElement.lang = lang;
  document.querySelectorAll("[data-en]").forEach(el => {
    if (el.dataset.ru === undefined) el.dataset.ru = el.textContent;
    el.textContent = lang === "en" ? el.dataset.en : el.dataset.ru;
  });
  document.querySelectorAll("[data-en-html]").forEach(el => { // только статичный текст из разметки
    if (el.dataset.ruHtml === undefined) el.dataset.ruHtml = el.innerHTML;
    el.innerHTML = lang === "en" ? el.dataset.enHtml : el.dataset.ruHtml;
  });
  document.querySelectorAll("[data-en-ph]").forEach(el => {
    if (el.dataset.ruPh === undefined) el.dataset.ruPh = el.placeholder;
    el.placeholder = lang === "en" ? el.dataset.enPh : el.dataset.ruPh;
  });
  document.querySelectorAll("[data-lang-toggle]").forEach(b => b.textContent = lang === "en" ? "RU" : "EN");
  $("guide-ru").classList.toggle("hidden", lang === "en");
  $("guide-en").classList.toggle("hidden", lang !== "en");
  document.title = T("SHUT — хранилище", "SHUT — storage");
  applyTypeLabels();
  if (vaultKey) { renderNav(); render(); }
  if (!$("v-unlock").classList.contains("hidden")) renderProfiles();
}
const toggleLang = () => { lang = lang === "en" ? "ru" : "en"; try { localStorage.setItem("vault.lang", lang); } catch {} applyLang(); };
document.querySelectorAll("[data-lang-toggle]").forEach(b => b.onclick = toggleLang);

/* ---------------- Тема ---------------- */
let theme = "dark"; // единый тёмный режим
function applyTheme() {
  document.documentElement.dataset.theme = theme;
  document.querySelectorAll("[data-theme-toggle]").forEach(b => b.textContent = theme === "dark" ? "☀" : "☾");
  document.querySelector('meta[name="theme-color"]').content = theme === "dark" ? "#0A0A0A" : "#ffffff";
  nativeStatusBar();
}
const toggleTheme = () => { theme = theme === "dark" ? "light" : "dark"; try { localStorage.setItem("vault.theme", theme); } catch {} applyTheme(); };
document.querySelectorAll("[data-theme-toggle]").forEach(b => b.onclick = toggleTheme);

/* ---------------- Модальные окна и уведомления ---------------- */
let modalDismiss = null; // закрыть открытый вопрос без ответа (блокировка сейфа)
function modal(text, buttons) {
  return new Promise(res => {
    modalDismiss = () => { modalDismiss = null; $("modal").classList.add("hidden"); $("modal-text").textContent = ""; res(null); };
    $("modal-text").textContent = text;
    $("modal-btns").innerHTML = "";
    buttons.forEach(([label, value, cls]) => {
      const b = document.createElement("button"); b.textContent = label; if (cls) b.className = cls;
      b.onclick = () => { modalDismiss = null; $("modal").classList.add("hidden"); res(value); };
      $("modal-btns").appendChild(b);
    });
    $("modal").classList.remove("hidden");
  });
}
const confirmBox = (text, ok, danger) => modal(text, [[ok || T("Да", "Yes"), true, danger ? "danger" : ""], [T("Отмена", "Cancel"), false, "ghost"]]);
const alertBox = text => modal(text, [["OK", true, ""]]);
let toastTimer;
function toast(text) { const t = $("toast"); t.textContent = text; t.classList.remove("hidden"); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add("hidden"), 1800); }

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

/* ---------------- Хранилище ---------------- */
let vaultKey = null, entries = [], currentId = null, pendingPhrase = null, pendingKey = null, verifyIdx = [];
const store = {
  all() { try { return JSON.parse(localStorage.getItem(STORE)) || []; } catch { return []; } },
  save(a) { localStorage.setItem(STORE, JSON.stringify(a)); },
  get() { return this.all().find(p => p.id === currentId) || null; },
  set(p) { const a = this.all(); const i = a.findIndex(x => x.id === p.id); if (i < 0) a.push(p); else a[i] = p; this.save(a); },
  remove(id) { this.save(this.all().filter(x => x.id !== id)); }
};
try { // перенос из первой версии
  const old = JSON.parse(localStorage.getItem("seif.v1"));
  if (old && !store.all().some(p => p.id === old.id)) { old.name = "Мой профиль"; store.set(old); }
  localStorage.removeItem("seif.v1");
} catch {}

function migrateEntry(x) {
  if (x.title === undefined) x.title = x.site || "";
  delete x.site;
  x.type = x.type || "login";
  x.created = x.created || x.t || Date.now(); delete x.t;
  x.updated = x.updated || x.created;
  x.pwChanged = x.pwChanged || x.created;
  return x;
}
async function persist() {
  const s = store.get();
  const plain = JSON.stringify(entries), box = await seal(vaultKey, enc.encode(plain));
  if (dec.decode(await open(vaultKey, box)) !== plain) throw new Error("vault verify failed"); // не сохраняем то, что не читается обратно
  s.vault = box; s.dirty = 1; // dirty — есть правки, ещё не отправленные в облако (сделаны без сети)
  store.set(s);
  if (typeof schedulePush === "function") schedulePush();
  if (typeof calScheduleNative === "function") calScheduleNative(); // iOS: перепланировать уведомления о событиях
}
async function setupDevice(key, pw, vaultBox, name) {
  const id = await vaultId(key);
  const prev = store.all().find(p => p.id === id);
  const w = await wrapVaultKey(key, pw);
  store.set({ v: 3, id, name: name || (prev && prev.name) || T("Профиль", "Profile"), ...w, fails: 0, lockUntil: 0,
              vault: vaultBox || await seal(key, enc.encode("[]")) });
  currentId = id;
  try { const raw = new Uint8Array(await C.exportKey("raw", key)); await ensureSyncIds(store.get(), raw); raw.fill(0); if (syncUrl()) syncPush(store.get()).catch(() => {}); } catch {}
}

/* ---------------- Надёжность пароля ---------------- */
const COMMON = ["password", "qwerty", "123456", "12345678", "111111", "iloveyou", "admin", "welcome", "letmein", "monkey", "dragon", "football", "пароль", "йцукен", "qwertyuiop", "abc123", "1q2w3e", "zaq12wsx"];
function strength(pw) {
  if (!pw) return { score: 0, label: "" };
  let pool = 0;
  if (/[a-z]/.test(pw)) pool += 26; if (/[A-Z]/.test(pw)) pool += 26; if (/[0-9]/.test(pw)) pool += 10;
  if (/[а-яё]/.test(pw)) pool += 33; if (/[А-ЯЁ]/.test(pw)) pool += 33; if (/[^a-zA-Z0-9а-яёА-ЯЁ]/.test(pw)) pool += 33;
  let bits = pw.length * Math.log2(Math.max(pool, 2));
  const low = pw.toLowerCase();
  if (COMMON.some(c => low.includes(c))) bits -= 30;
  if (/(.)\1{2,}/.test(pw)) bits -= 10;
  if (/(0123|1234|2345|3456|4567|5678|6789|abcd|qwer|asdf|йцук)/i.test(pw)) bits -= 15;
  if (new Set(pw).size < pw.length / 3) bits -= 15;
  const score = bits < 40 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4;
  const label = [, T("Слабый", "Weak"), T("Средний", "Fair"), T("Хороший", "Good"), T("Отличный", "Strong")][score];
  return { score, label, bits: Math.max(0, Math.round(bits)) };
}
function bindMeter(inputId) {
  const upd = () => {
    const s = strength($(inputId).value), bar = $(inputId + "-bar");
    bar.style.width = (s.score * 25) + "%"; bar.dataset.s = s.score;
    $(inputId + "-text").textContent = s.label ? s.label + " · ~" + s.bits + T(" бит", " bits") : "";
  };
  $(inputId).addEventListener("input", upd); return upd;
}
const meterPw1 = bindMeter("pw1"), meterCp = bindMeter("cp-new1"), meterEntry = bindMeter("e-pass");
function checkNewPassword(p1, p2) {
  if (p1.length < 12) return T("Минимум 12 символов", "At least 12 characters");
  if (strength(p1).score < 3) return T("Пароль слабоват. Добавьте длины, слов или символов", "Password is too weak. Add length, words or symbols");
  if (p1 !== p2) return T("Пароли не совпадают", "Passwords do not match");
  return null;
}

/* ---------------- Экраны ---------------- */
const views = ["start", "phrase", "verify", "setpw", "restore", "unlock", "vault", "settings", "audit", "import", "guide", "generator", "export", "loading"];
function show(v) { views.forEach(x => $("v-" + x).classList.toggle("hidden", x !== v)); scrollTo(0, 0); }
const busy = (btn, on, label) => { btn.disabled = on; if (label !== undefined) { if (on) { btn.dataset.l = btn.textContent; btn.textContent = label; } else if (btn.dataset.l) btn.textContent = btn.dataset.l; } };

const initial = s => ([...(s || "?").trim()][0] || "?").toUpperCase();
function renderProfiles() {
  const list = store.all();
  if (!list.some(p => p.id === currentId)) {
    let last = null; try { last = localStorage.getItem("vault.last"); } catch {}
    currentId = (list.find(p => p.id === last) || list[0] || {}).id || null;
  }
  $("profiles").innerHTML = list.map(p => {
    const when = p.lastLogin ? T("Последний вход ", "Last sign-in ") + new Date(p.lastLogin).toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "long" }) : "";
    return `<button type="button" class="prof${p.id === currentId ? " active" : ""}" data-pid="${esc(p.id)}">
      <span class="avatar${p.id === currentId ? " accent-bg" : ""}">${esc(initial(p.name))}</span>
      <span class="who">${esc(p.name || T("Профиль", "Profile"))}${when ? `<br><small>${esc(when)}</small>` : ""}</span></button>`;
  }).join("");
}
// Всегда сначала показываем лендинг; вход — по кнопке «Войти».
function home() { landing(); }
function landing() { $("b-signin").hidden = !store.all().length; show("start"); }
function gotoUnlock(noAuto) {
  if (!store.all().length) return landing();
  renderProfiles(); $("unlock-err").textContent = ""; show("unlock");
  // В iOS-приложении с включённым Face ID сразу спрашиваем лицо, клавиатуру не открываем
  if (typeof pkUpdateBtn === "function") pkUpdateBtn();
  updateBioBtn(noAuto !== true).then(asked => { if (!asked && !(NATIVE && noAuto === true)) setTimeout(() => $("unlock-pw").focus(), 50); });
}
$("profiles").onclick = e => {
  const b = e.target.closest("[data-pid]"); if (!b) return;
  currentId = b.dataset.pid; renderProfiles(); $("unlock-err").textContent = ""; updateBioBtn(false); if (typeof pkUpdateBtn === "function") pkUpdateBtn(); $("unlock-pw").focus();
};
$("b-signin").onclick = gotoUnlock;
$("b-new3") && ($("b-new3").onclick = () => $("b-new").click());
$("b-new2").onclick = () => $("b-new").click();
document.querySelectorAll("[data-home]").forEach(a => a.onclick = () => { if (WORDS) { cancelToHome(true); } });
document.querySelectorAll("[data-home-lock]").forEach(a => a.onclick = e => { e.preventDefault(); if (typeof vaultKey !== "undefined" && vaultKey) { $("v-vault").classList.remove("nav-open", "show-detail"); setView("home"); scrollTo(0, 0); } }); // логотип в меню сейфа — на Главную
if ($("sec-tiles")) $("sec-tiles").innerHTML = Array.from({ length: 12 }, (_, i) => `<span><i>${i + 1}</i>••••</span>`).join("");

function cancelToHome(toLanding) {
  pendingPhrase = null; pendingKey = null; verifyIdx = [];
  $("words").innerHTML = ""; $("verify-fields").innerHTML = "";
  ["pw1", "pw2", "p-name", "restore-words", "unlock-pw", "cp-old", "cp-new1", "cp-new2"].forEach(id => $(id).value = "");
  $("restore-file").value = ""; $("print-kit").innerHTML = ""; meterPw1(); meterCp();
  if (vaultKey) lock(); else if (toLanding === true) landing(); else home();
}
document.querySelectorAll("[data-cancel]").forEach(b => b.onclick = () => cancelToHome());
let guideFrom = "start";
document.querySelectorAll("[data-guide]").forEach(b => b.onclick = () => { guideFrom = vaultKey ? "vault" : "start"; show("guide"); });
document.addEventListener("click", e => { if (e.target.closest("[data-guide-back]")) { if (guideFrom === "vault" && vaultKey) show("vault"); else cancelToHome(); } });
document.querySelectorAll("[data-back-vault]").forEach(b => b.onclick = () => vaultKey ? openVaultView() : home());

/* ---------------- Создание профиля ---------------- */
$("b-new").onclick = async () => {
  pendingPhrase = await entropyToMnemonic(rand(16));
  $("words").innerHTML = pendingPhrase.split(" ").map((w, i) => `<div><span>${i + 1}</span>${esc(w)}</div>`).join("");
  show("phrase");
};
$("b-phrase-ok").onclick = () => {
  const set = new Set(); const r = new Uint8Array(1);
  while (set.size < 3) { crypto.getRandomValues(r); if (r[0] < 252) set.add(r[0] % 12); }
  verifyIdx = [...set].sort((a, b) => a - b);
  $("verify-fields").innerHTML = verifyIdx.map(i => `<label>${T("Слово №", "Word #")}${i + 1}</label><input data-i="${i}" autocomplete="off" spellcheck="false">`).join("");
  $("verify-err").textContent = ""; show("verify");
};
$("b-print-kit").onclick = () => {
  if (!pendingPhrase) return;
  const words = pendingPhrase.split(" ");
  $("print-kit").innerHTML = `<h1>SHUT — ${T("памятка восстановления", "recovery sheet")}</h1>
    <p>${T("Эти 12 слов — единственный способ восстановить ваш сейф. Храните этот лист в надёжном месте. Никому не показывайте и не фотографируйте.", "These 12 words are the only way to restore your vault. Keep this sheet somewhere safe. Never show or photograph it.")}</p>
    <ol class="pk-words">${words.map(w => `<li>${esc(w)}</li>`).join("")}</ol>
    <p class="pk-note">${T("Создано", "Created")}: ${new Date().toLocaleDateString()} · noname15092025-ctrl.github.io/seif</p>
    <p class="pk-warn">${T("Мастер-пароль сюда НЕ записывайте — держите его только в памяти.", "Do NOT write your master password here — keep it only in your memory.")}</p>`;
  printKit("SHUT");
};
$("b-back-phrase").onclick = () => show("phrase");
$("b-verify").onclick = async () => {
  const w = pendingPhrase.split(" ");
  const ok = [...$("verify-fields").querySelectorAll("input")].every(inp => inp.value.trim().toLowerCase() === w[+inp.dataset.i]);
  if (!ok) { $("verify-err").textContent = T("Слова не совпадают. Проверьте записанную фразу.", "The words don't match. Check your written phrase."); return; }
  pendingKey = await phraseToVaultKey(pendingPhrase);
  pendingKey._vaultBox = null;
  pendingPhrase = null; $("words").innerHTML = "";
  setSetpwBtn("Создать сейф", "Create vault"); $("setpw-err").textContent = ""; show("setpw");
};
function setSetpwBtn(ru, en) { const b = $("b-setpw"); b.dataset.ru = ru; b.dataset.en = en; b.textContent = (typeof lang !== "undefined" && lang === "en") ? en : ru; }
$("b-setpw").onclick = async e => {
  const p1 = $("pw1").value, p2 = $("pw2").value, pname = $("p-name").value.trim();
  const bad = checkNewPassword(p1, p2); if (bad) { $("setpw-err").textContent = bad; return; }
  busy(e.target, true, T("Шифрую…", "Encrypting…"));
  try {
    await setupDevice(pendingKey, p1, pendingKey._vaultBox || null, pname);
    const raw = new Uint8Array(await C.exportKey("raw", pendingKey));
    vaultKey = await importVaultKey(raw); saveSession(raw, currentId);
    const bioRaw = raw.slice(); raw.fill(0); pendingKey = null;
    entries = JSON.parse(dec.decode(await open(vaultKey, store.get().vault))).map(migrateEntry);
    $("pw1").value = $("pw2").value = $("p-name").value = ""; meterPw1();
    openVaultView();
    bioOffer(bioRaw, currentId).finally(() => bioRaw.fill(0));
  } catch (err) { $("setpw-err").textContent = T("Ошибка: ", "Error: ") + err.message; }
  busy(e.target, false, "");
};

/* ---------------- Восстановление ---------------- */
$("b-restore").onclick = $("b-forgot").onclick = () => { $("restore-err").textContent = ""; show("restore"); };
document.addEventListener("click", e => { if (e.target.id === "b-restore-hint") { e.preventDefault(); $("b-restore").click(); } });
$("b-restore-go").onclick = async e => {
  const phrase = normalizePhrase($("restore-words").value);
  const bad = await validateMnemonic(phrase);
  if (bad) { $("restore-err").textContent = bad; return; }
  busy(e.target, true);
  try {
    const key = await phraseToVaultKey(phrase), id = await vaultId(key);
    let box = null;
    const f = $("restore-file").files[0];
    if (f) {
      const backup = JSON.parse(await f.text());
      if (backup.id !== id) throw new Error(T("Эта резервная копия от другой фразы", "This backup belongs to a different phrase"));
      box = backup.vault;
    } else { const s = store.all().find(p => p.id === id); if (s) box = s.vault; }
    if (!box && syncUrls().length) {
      try {
        const d = await deriveSync(new Uint8Array(await C.exportKey("raw", key)));
        const best = await syncFetchLatest(d.id, d.auth);
        if (best && best.vault) { await open(key, best.vault); box = best.vault; const nm = await syncNameDecode(best.name, key); if (nm && !$("p-name").value) $("p-name").value = nm; }
      } catch {}
    }
    if (box) await open(key, box);
    key._vaultBox = box; pendingKey = key;
    $("restore-words").value = ""; $("restore-file").value = "";
    setSetpwBtn("Открыть сейф", "Open the vault"); $("setpw-err").textContent = ""; show("setpw");
  } catch (err) { $("restore-err").textContent = err.name === "OperationError" ? T("Не удалось расшифровать", "Could not decrypt") : err.message; }
  busy(e.target, false);
};

/* ---------------- Вход с ограничением попыток ---------------- */
$("b-unlock").onclick = async e => {
  const s = store.get(); if (!s) { $("unlock-err").textContent = T("Выберите профиль", "Choose a profile"); return; }
  const now = Date.now();
  if (s.lockUntil && s.lockUntil > now) {
    $("unlock-err").textContent = T("Слишком много попыток. Подождите ", "Too many attempts. Wait ") + Math.ceil((s.lockUntil - now) / 1000) + T(" с", " s"); return;
  }
  busy(e.target, true, T("Проверяю…", "Checking…"));
  let authed = false;
  try {
    const pw = $("unlock-pw").value;
    const wk = await wrapKeyFrom(pw, s);
    const raw = await open(wk, s.wrapped);
    vaultKey = await importVaultKey(raw);
    entries = JSON.parse(dec.decode(await open(vaultKey, s.vault))).map(migrateEntry);
    authed = true;
    s.fails = 0; s.lockUntil = 0; s.lastLogin = Date.now();
    saveSession(raw, s.id); try { localStorage.setItem("vault.last", s.id); } catch {}
    try { await ensureSyncIds(s, raw); } catch {}
    if (syncUrl()) setTimeout(() => { const cur = store.get(); if (cur && vaultKey) syncPull(cur).catch(() => {}); }, 200);
    // Переход на текущие параметры Argon2id — НЕ критично для входа: любая ошибка здесь
    // не должна приводить к «Неверный пароль». Новую обёртку применяем, только если она
    // реально открывается тем же паролем (защита от порчи профиля).
    if (!s.kdf || s.kdf.alg !== "argon2id" || s.kdf.m !== KDF.m || s.kdf.t !== KDF.t) {
      try {
        const nw = await wrapVaultKeyRaw(raw, pw);
        const back = await open(await wrapKeyFrom(pw, nw), nw.wrapped);
        if (back.length === raw.length && back.every((b, i) => b === raw[i])) { Object.assign(s, nw); delete s.iters; }
        back.fill(0);
      } catch {}
    }
    const bioRaw = raw.slice();
    raw.fill(0);
    store.set(s);
    $("unlock-pw").value = ""; $("unlock-err").textContent = ""; $("ldial-turn").style.transform = "";
    openVaultView();
    bioOffer(bioRaw, s.id).finally(() => bioRaw.fill(0));
  } catch (err) {
    if (authed) { try { store.set(s); } catch {} $("unlock-err").textContent = ""; try { openVaultView(); } catch {} busy(e.target, false, ""); return; }
    s.fails = (s.fails || 0) + 1;
    if (s.fails >= 3) s.lockUntil = Date.now() + Math.min(2 ** (s.fails - 3) * 30000, 3600000); // 30 с, 1 мин, 2 мин… до часа
    store.set(s);
    $("unlock-err").textContent = T("Неверный пароль", "Wrong password") + (s.fails >= 3 ? T(". Следующая попытка через ", ". Next attempt in ") + Math.ceil((s.lockUntil - Date.now()) / 1000) + T(" с", " s") : "");
  }
  busy(e.target, false, "");
};
$("unlock-pw").addEventListener("keydown", e => { if (e.key === "Enter") $("b-unlock").click(); });
$("unlock-pw").addEventListener("input", e => { $("ldial-turn").style.transform = "rotate(" + (e.target.value.length * 37) + "deg)"; });

/* ---------------- Генератор ---------------- */
function randInt(n) { const lim = Math.floor(4294967296 / n) * n, r = new Uint32Array(1); do crypto.getRandomValues(r); while (r[0] >= lim); return r[0] % n; }
function genPassword(o) {
  o = o || { mode: document.querySelector('input[name="gmode"]:checked').value, len: +$("g-len").value, up: $("g-up").checked, low: $("g-low").checked, dig: $("g-dig").checked, sym: $("g-sym").checked };
  const mode = o.mode, len = o.len;
  if (mode === "pin") { let p = ""; for (let i = 0; i < len; i++) p += randInt(10); return p; }
  if (mode === "pron") { // произносимый: чередование согласная/гласная + цифры
    const Cs = "bcdfghjkmnprstvwz", Vs = "aeiou"; let p = "";
    for (let i = 0; i < Math.max(len - 2, 6); i++) { const set = i % 2 ? Vs : Cs; p += set[randInt(set.length)]; }
    return p.charAt(0).toUpperCase() + p.slice(1) + randInt(100);
  }
  if (mode === "words") {
    const n = Math.max(3, Math.min(10, Math.round(len / 5))), w = [], sep = o.sep || "-";
    for (let i = 0; i < n; i++) { let word = WORDS[randInt(2048)]; w.push(word.replace(/^./, c => c.toUpperCase())); }
    return w.join(sep) + sep + randInt(100);
  }
  const sets = [];
  if (o.up) sets.push("ABCDEFGHJKLMNPQRSTUVWXYZ");
  if (o.low) sets.push("abcdefghijkmnopqrstuvwxyz");
  if (o.dig) sets.push("23456789");
  if (o.sym) sets.push("!@#$%^&*-_=+?");
  if (!sets.length) sets.push("abcdefghijkmnopqrstuvwxyz");
  const all = sets.join(""), out = sets.map(s => s[randInt(s.length)]); // хотя бы один символ каждого вида
  while (out.length < len) out.push(all[randInt(all.length)]);
  for (let i = out.length - 1; i > 0; i--) { const j = randInt(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out.join("");
}
$("b-gen").onclick = () => { pwTrailPush($("e-pass").value); $("e-pass").value = genPassword(); meterEntry(); formDirty = true; renderPwTrail(); };
// Предыдущие пароли прямо в форме: исходный (сохранённый), сгенерированные в этом сеансе и история записи.
// Живёт только в памяти, пока открыта форма; в запись попадает как обычная история при сохранении.
let pwTrail = [];
const pwTrailDate = ts => new Date(ts).toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "short", year: "numeric" });
function pwTrailInit(x) {
  pwTrail = [];
  if (x && x.pass) pwTrail.push({ v: x.pass, l: T("Сохранённый сейчас", "Currently saved") });
  if (x && x.history) x.history.forEach(h => { if (h.pass && !pwTrail.some(t => t.v === h.pass)) pwTrail.push({ v: h.pass, l: T("Был до ", "Used until ") + pwTrailDate(h.at) }); });
  renderPwTrail();
}
function pwTrailPush(v) {
  if (!v || pwTrail.some(t => t.v === v)) return;
  pwTrail.unshift({ v, l: T("Был в поле ", "Was in the field at ") + new Date().toLocaleTimeString(lang === "en" ? "en-GB" : "ru-RU", { hour: "2-digit", minute: "2-digit" }) });
  renderPwTrail();
}
function renderPwTrail() {
  const el = $("pw-trail"); if (!el) return;
  const cur = $("e-pass").value;
  const list = pwTrail.filter(t => t.v !== cur);
  el.classList.toggle("hidden", !list.length);
  if (!list.length) { el.innerHTML = ""; return; }
  const wasOpen = el.querySelector("details")?.open;
  el.innerHTML = `<details${wasOpen ? " open" : ""}><summary>${T("Предыдущие пароли", "Previous passwords")} (${list.length})</summary>` +
    list.map(t => { const i = pwTrail.indexOf(t); return `<div class="pwt-row"><span class="pwt-v mono" data-pwt-v="${i}">••••••••••</span><small class="pwt-l">${esc(t.l)}</small>` +
      `<button type="button" class="ib" data-pwt-show="${i}" title="${T("Показать", "Show")}" aria-label="${T("Показать", "Show")}"><svg class="ic"><use href="#i-eye"/></svg></button>` +
      `<button type="button" class="ib" data-pwt-copy="${i}" title="${T("Скопировать", "Copy")}" aria-label="${T("Скопировать", "Copy")}"><svg class="ic"><use href="#i-copy"/></svg></button>` +
      `<button type="button" class="ghost pwt-back" data-pwt-back="${i}">${T("Вернуть", "Restore")}</button></div>`; }).join("") + `</details>`;
}
if ($("pw-trail")) $("pw-trail").onclick = e => {
  const s = e.target.closest("[data-pwt-show]"), c = e.target.closest("[data-pwt-copy]"), b = e.target.closest("[data-pwt-back]");
  if (s) { const i = +s.dataset.pwtShow, sp = $("pw-trail").querySelector(`[data-pwt-v="${i}"]`); if (!sp) return;
    if (sp.classList.toggle("open")) sp.textContent = pwTrail[i].v; else sp.textContent = "••••••••••"; return; }
  if (c) { copySecret(pwTrail[+c.dataset.pwtCopy].v); return; }
  if (b) { const v = pwTrail[+b.dataset.pwtBack].v; pwTrailPush($("e-pass").value); $("e-pass").value = v; meterEntry(); formDirty = true; renderPwTrail(); toast(T("Пароль возвращён — не забудьте сохранить", "Password restored — remember to save")); }
};
$("e-pass").addEventListener("change", () => renderPwTrail());
$("b-gen-opts").onclick = () => $("gen-opts").classList.toggle("hidden");
const updGenUi = () => {
  const words = document.querySelector('input[name="gmode"]:checked').value === "words";
  $("g-len-v").textContent = words ? Math.max(3, Math.round($("g-len").value / 5)) + T(" слов", " words") : $("g-len").value;
  document.querySelector(".chars-opts").classList.toggle("hidden", words);
};
$("g-len").oninput = updGenUi; document.querySelectorAll('input[name="gmode"]').forEach(r => r.onchange = updGenUi);

/* ---------------- Страница генератора ---------------- */
let gpMode = "chars", gpValue = "", gpSep = "-";
function gpOpts() { return { mode: gpMode, len: +$("gp-len").value, up: $("gp-up").checked, low: $("gp-low").checked, dig: $("gp-dig").checked, sym: $("gp-sym").checked, sep: gpSep }; }
function gpRun() {
  const o = gpOpts();
  $("gp-len-v").textContent = gpMode === "words" ? Math.max(3, Math.min(10, Math.round(o.len / 5))) + T(" слов", " words") : o.len;
  $("gp-sets").classList.toggle("hidden", gpMode !== "chars");
  $("gp-wordopts").classList.toggle("hidden", gpMode !== "words");
  gpValue = genPassword(o); decryptInto($("gp-out"), gpValue);
  if (gpValue && gpHist[0] !== gpValue) { gpHist.unshift(gpValue); gpHist = gpHist.slice(0, 6); gpRenderHist(); }
  const st = strength(gpValue); $("gp-bar").dataset.s = st.score; $("gp-label").textContent = st.label + " · ~" + st.bits + T(" бит", " bits");
}
$("b-generator").onclick = () => { show("generator"); gpRun(); };
$("gp-again").onclick = gpRun;
$("gp-copy").onclick = () => copySecret(gpValue);
$("gp-len").oninput = gpRun;
["gp-up", "gp-low", "gp-dig", "gp-sym"].forEach(id => $(id).onchange = gpRun);
$("gp-wordopts").onclick = e => { const b = e.target.closest("[data-sep]"); if (!b) return; gpSep = b.dataset.sep; $("gp-wordopts").querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t === b)); gpRun(); };
$("gp-mode").onclick = e => {
  const b = e.target.closest("[data-mode]"); if (!b) return; gpMode = b.dataset.mode;
  $("gp-mode").querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t === b));
  if (gpMode === "pin" && +$("gp-len").value > 12) $("gp-len").value = 6;
  if (gpMode !== "pin" && +$("gp-len").value < 8) $("gp-len").value = 20;
  gpRun();
};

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
async function tickTotp() {
  if (!vaultKey || $("v-vault").classList.contains("hidden")) return;
  for (const el of document.querySelectorAll("[data-totp]")) {
    const x = entries.find(y => y.id === el.dataset.totp), cfg = x && parseTotp(x.totp);
    if (!cfg) continue;
    const r = await totpCode(cfg);
    el.querySelector(".code").textContent = r.code.replace(/(\d{3})(?=\d)/, "$1 ");
    el.querySelector(".left").textContent = r.left + T(" с", " s");
  }
}
setInterval(tickTotp, 1000);

/* ---------------- Типы записей с дополнительными полями ---------------- */
// k — ключ, s — секрет (скрыт, кнопки показать/копировать), m — многострочное, d — дата, c — можно копировать
const EXTRA = {
  doc: [{ k: "kind", ru: "Вид документа", en: "Document type", ph: ["Паспорт, СНИЛС, ИНН, права…", "Passport, ID, driver's license…"] },
        { k: "fio", ru: "ФИО", en: "Full name", c: 1 }, { k: "number", ru: "Серия и номер", en: "Number", s: 1 },
        { k: "issuer", ru: "Кем выдан", en: "Issued by" }, { k: "issued", ru: "Дата выдачи", en: "Issue date", d: 1 },
        { k: "expires", ru: "Действует до", en: "Valid until", d: 1 }],
  crypto: [{ k: "network", ru: "Сеть", en: "Network", ph: ["Bitcoin, Ethereum, TON…", "Bitcoin, Ethereum, TON…"] },
        { k: "address", ru: "Адрес кошелька", en: "Wallet address", c: 1, mono: 1 },
        { k: "seed", ru: "Сид-фраза", en: "Seed phrase", s: 1, m: 1, mono: 1 },
        { k: "wpass", ru: "Пароль кошелька", en: "Wallet password", s: 1 }],
  key: [{ k: "product", ru: "Программа или сервис", en: "Product or service" }, { k: "key", ru: "Ключ", en: "Key", s: 1, m: 1, mono: 1 },
        { k: "email", ru: "Зарегистрирован на", en: "Registered to", c: 1 }, { k: "expires", ru: "Действует до", en: "Valid until", d: 1 }],
  bank: [{ k: "holder", ru: "Получатель", en: "Account holder", c: 1 }, { k: "account", ru: "Номер счёта", en: "Account number", s: 1 },
        { k: "bik", ru: "БИК", en: "BIC / SWIFT", c: 1 }, { k: "corr", ru: "Корр. счёт", en: "Correspondent account", c: 1 },
        { k: "inn", ru: "ИНН", en: "Tax ID", c: 1 }],
  contact: [{ k: "relation", ru: "Кем приходится", en: "Relationship" }, { k: "phone", ru: "Телефон", en: "Phone", c: 1 },
        { k: "email", ru: "Email", en: "Email", c: 1 }, { k: "address", ru: "Адрес", en: "Address", m: 1 }],
  loyalty: [{ k: "num", ru: "Номер карты", en: "Card number", c: 1, mono: 1, ph: ["Введите или отсканируйте", "Type or scan"] },
        { k: "holder", ru: "Владелец (необязательно)", en: "Holder (optional)" }]
};
const exLabel = f => lang === "en" ? f.en : f.ru;
function renderExtraForm(values) {
  const fs = EXTRA[formType];
  $("e-extra").innerHTML = fs ? fs.map(f => `<label for="ex-${f.k}">${esc(exLabel(f))}</label>` + (f.m
    ? `<textarea id="ex-${f.k}" class="field${f.mono ? " mono" : ""}" autocomplete="off" spellcheck="false"></textarea>`
    : `<input id="ex-${f.k}" class="field${f.mono ? " mono" : ""}" ${f.d ? 'type="date"' : 'autocomplete="off"'}${f.ph ? ` placeholder="${esc(lang === "en" ? f.ph[1] : f.ph[0])}"` : ""}>`)).join("") : "";
  if (fs && values) fs.forEach(f => { $("ex-" + f.k).value = values[f.k] || ""; });
}
function expiryOf(x) {
  if (x.deletedAt) return null;
  if (x.type === "card" && /^\s*(\d{1,2})\s*\/\s*(\d{2,4})\s*$/.test(x.exp || "")) {
    const [, mm, yy] = x.exp.match(/(\d{1,2})\s*\/\s*(\d{2,4})/); const y = yy.length === 2 ? 2000 + +yy : +yy;
    return new Date(y, +mm, 0, 23, 59);
  }
  const e = x.f && x.f.expires; if (e && /^\d{4}-\d{2}-\d{2}$/.test(e)) return new Date(e + "T23:59:00");
  return null;
}
const EXPIRE_SOON_MS = 90 * 864e5;
const expiringSoon = x => { const d = expiryOf(x); return d && d - Date.now() < EXPIRE_SOON_MS; };
const live = () => entries.filter(x => !x.deletedAt);
const pwEntries = () => live().filter(x => x.type !== "page" && x.type !== "task" && x.type !== "event");
const notesList = () => live().filter(x => x.type === "page" && !x.draft); // черновик новой заметки не виден в списке, пока не нажали «Готово»
const curNote = () => entries.find(y => y.type === "page" && y.id === selectedId && !y.deletedAt);
const tasksList = () => live().filter(x => x.type === "task");
const debounce = (fn, ms) => { let t; const f = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; f.cancel = () => clearTimeout(t); return f; };

/* ---------------- Облачная синхронизация (zero-knowledge, несколько бэкендов) ---------------- */
const SYNC_URL_KEY = "vault.sync.url";
// Общие серверы синхронизации по умолчанию — работают у ВСЕХ пользователей из коробки.
// Запись идёт на первый доступный; если он недоступен или упёрся в лимит — на следующий.
// Чтение опрашивает все и берёт самую свежую версию. Добавляйте сюда резервные воркеры.
const DEFAULT_SYNC_URLS = ["https://vault-sync-d1.noname15092025.workers.dev", "https://vault.noname15092025.workers.dev"];
const syncUrls = () => {
  try { const o = (localStorage.getItem(SYNC_URL_KEY) || "").trim();
    const list = o ? o.split(/[\s,]+/).filter(Boolean) : DEFAULT_SYNC_URLS;
    return [...new Set(list.map(u => u.replace(/\/+$/, "")))];
  } catch { return DEFAULT_SYNC_URLS; }
};
const syncUrl = () => syncUrls()[0] || "";
async function deriveSync(raw) {
  const hk = await C.importKey("raw", raw, "HKDF", false, ["deriveBits"]);
  const bits = n => C.deriveBits({ name: "HKDF", hash: "SHA-256", salt: enc.encode("seif-sync-v1"), info: enc.encode(n) }, hk, 256);
  const b64u = b => b64(new Uint8Array(b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return { id: b64u(await bits("id")).slice(0, 22), auth: b64u(await bits("auth")) };
}
async function ensureSyncIds(s, raw) {
  if (s.syncId && s.syncAuth) return true;
  if (!raw) return false;
  const d = await deriveSync(raw); s.syncId = d.id; s.syncAuth = d.auth; store.set(s); return true;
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
// Название профиля в облаке хранится зашифрованным: "e1:" + {iv,ct}. Старые записи без шифрования читаются как есть.
async function syncNameEncode(name) { if (!vaultKey) return ""; return "e1:" + JSON.stringify(await seal(vaultKey, enc.encode(name || ""))); }
async function syncNameDecode(v, key) { if (!v) return ""; if (!String(v).startsWith("e1:")) return String(v); try { return dec.decode(await open(key, JSON.parse(String(v).slice(3)))); } catch { return ""; } }
async function syncPull(s) {
  const urls = syncUrls(); if (!urls.length || !s.syncId || !vaultKey) return { ok: false };
  const best = await syncFetchLatest(s.syncId, s.syncAuth, urls);
  if (!best) { if (s.dirty) schedulePush(); return { ok: true, empty: true }; }
  // Раньше при «той же» версии в облаке слияние пропускалось — и записи, которых нет в облаке, могли так и не уйти. Теперь сливаем всегда (сейф небольшой).
  const fresh = JSON.parse(dec.decode(await open(vaultKey, best.vault))).map(migrateEntry);
  if (!vaultKey) return { ok: false }; // пока расшифровывали, сейф заблокировали
  // Слияние по записям (merge.js): локальные правки, сделанные без сети, больше не теряются
  const lastSync = s.syncAt || s.syncV || 0;
  const m = mergeEntries(entries, fresh, lastSync);
  const sigOf = a => a.map(x => x.id + ":" + mgStamp(x) + ":" + (x.deletedAt || 0)).sort().join("|"), changed = sigOf(entries) !== sigOf(m.entries);
  entries = m.entries; s.syncV = best.v; s.syncAt = Date.now(); { const nm = await syncNameDecode(best.name, vaultKey); if (nm) s.name = nm; }
  if (m.needPush) { s.vault = await seal(vaultKey, enc.encode(JSON.stringify(entries))); store.set(s); schedulePush(); }
  else { s.vault = best.vault; store.set(s); }
  // Перерисовываем только если что-то пришло; пока человек правит запись или заметку — не мешаем (обновим счётчики, список — при закрытии)
  if (changed) { try { renderNav(); if (!syncUserBusy()) render(); } catch {} }
  if (m.conflicts.length) syncConflictsDialog(m.conflicts);
  return { ok: true, pulled: true, merged: m.needPush, conflicts: m.conflicts.length };
}
// Одну и ту же запись изменили на двух устройствах — спрашиваем, что оставить
async function syncConflictsDialog(conflicts) {
  const when = x => new Date(Math.max(+x.updated || 0, +x.deletedAt || 0)).toLocaleString(lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const ov = document.createElement("div"); ov.className = "cal-pop-ov";
  const choice = {}; conflicts.forEach(c => choice[c.id] = c.picked);
  ov.innerHTML = `<div class="cal-pop sc-pop" role="dialog" aria-modal="true">
    <div class="cp-top"><b class="nh-h">${T("Изменения на двух устройствах", "Changes on two devices")}</b></div>
    <p class="sc-sub">${T("Эти записи меняли и здесь, и на другом устройстве с прошлой синхронизации. Выберите, что оставить. Пока вы не выбрали, сохранена более свежая версия.", "These entries were changed both here and on another device since the last sync. Choose what to keep. Until you do, the newer version is kept.")}</p>
    ${conflicts.map(c => `<div class="sc-item" data-sc="${esc(c.id)}"><b>${esc(c.local.title || c.remote.title || T("Без названия", "Untitled"))}</b><small>${esc(TYPE_NAME(c.local.type))}${c.local.deletedAt && !c.remote.deletedAt ? T(" · здесь удалена", " · deleted here") : !c.local.deletedAt && c.remote.deletedAt ? T(" · удалена на другом устройстве", " · deleted on the other device") : ""}</small>
      <div class="sc-opts"><button type="button" class="sc-o${choice[c.id] === "local" ? " on" : ""}" data-sco="local">${T("Эта", "This one")}<i>${esc(when(c.local))}</i></button><button type="button" class="sc-o${choice[c.id] === "remote" ? " on" : ""}" data-sco="remote">${T("С другого устройства", "From other device")}<i>${esc(when(c.remote))}</i></button><button type="button" class="sc-o" data-sco="both">${T("Обе", "Both")}<i>${T("копия рядом", "copy alongside")}</i></button></div></div>`).join("")}
    <div class="cp-actions"><span></span><button type="button" class="cp-save" data-sc-ok>${T("Готово", "Done")}</button></div></div>`;
  document.body.appendChild(ov);
  ov.onclick = async e => {
    const o = e.target.closest("[data-sco]");
    if (o) { const it = o.closest("[data-sc]"); choice[it.dataset.sc] = o.dataset.sco; it.querySelectorAll(".sc-o").forEach(b => b.classList.toggle("on", b === o)); return; }
    if (e.target.closest("[data-sc-ok]")) {
      entries = mergeResolve(entries, conflicts, choice, T(" (копия)", " (copy)"), () => b64(rand(9)));
      ov.remove(); await persist(); renderNav(); render(); toast(T("Сохранено", "Saved"));
    }
  };
}
async function syncPush(s, retried) {
  const urls = syncUrls(); if (!urls.length || !s.syncId || cloudWiping) return;
  // Метка версии всегда больше последней известной из облака: если часы устройств расходятся,
  // облако не отклонит запись как «старую» (раньше такой отказ молча считался успехом, и записи не доходили).
  const v = Math.max(Date.now(), (+s.syncV || 0) + 1); s.syncV = v; store.set(s); // syncAt (момент синхронизации) ставим только после успешной отправки
  const body = JSON.stringify({ v, vault: s.vault, name: await syncNameEncode(s.name) }); // название профиля — зашифровано
  let lastErr = null, ok = false, conflict = false;
  // Пишем на ВСЕ серверы: иначе на запасном остаётся старая копия, и другое устройство может взять её
  await Promise.all(urls.map(async url => {
    try {
      const r = await fetch(url + "/v?id=" + s.syncId, { method: "PUT", headers: { Authorization: "Bearer " + s.syncAuth, "Content-Type": "application/json" }, body, referrerPolicy: "no-referrer" });
      if (r.ok) { ok = true; return; }
      if (r.status === 409) { conflict = true; return; }
      lastErr = new Error("HTTP " + r.status);
    } catch (e) { lastErr = e; }
  }));
  // В облаке версия новее нашей — забираем её, сливаем с локальными записями и отправляем ещё раз
  if (conflict) {
    if (retried) throw new Error("HTTP 409");
    await syncPull(store.get());
    return syncPush(store.get(), true);
  }
  if (!ok && lastErr) throw lastErr;
  if (ok) { const cur = store.get(); if (cur && cur.id === s.id && cur.syncV === v) { cur.dirty = 0; cur.syncAt = v; store.set(cur); } }
}
// Ошибку синхронизации показываем, но не чаще раза в 10 минут; без сети — молчим (сохранится при следующей правке)
let syncErrShown = 0;
function syncErrToast(e) {
  const m = String(e && e.message || "");
  if (!/HTTP (413|429|5\d\d)/.test(m) || Date.now() - syncErrShown < 600000) return;
  syncErrShown = Date.now();
  toast(/413/.test(m) ? T("Сейф слишком большой для облака — уменьшите вложения. На устройстве всё сохранено.", "Vault is too large for the cloud — reduce attachments. Everything is saved on this device.")
    : /429/.test(m) ? T("Облако просит подождать минуту — синхронизация повторится позже.", "The cloud asks to wait a minute — sync will retry later.")
    : T("Облако временно недоступно. На устройстве всё сохранено.", "Cloud is temporarily unavailable. Everything is saved on this device."));
}
const schedulePush = debounce(() => { const s = store.get(); if (s && vaultKey && syncUrls().length) syncPush(s).catch(syncErrToast); }, 1500);
// Сеть вернулась — отправляем всё, что накопилось без интернета (а сначала забираем чужие правки и сливаем)
// ---- Живая синхронизация: изменения с других устройств подтягиваются сами ----
// Пока сейф открыт и окно на экране — проверяем облако каждые 8 с; сразу — при возврате в приложение и при появлении сети.
// Свои правки уходят через ~1,5 с после изменения (schedulePush); без сети копятся (dirty) и уходят, как только сеть вернётся.
function syncUserBusy() {
  const ae = document.activeElement;
  return !$("form-card").classList.contains("hidden") || $("v-vault").classList.contains("show-detail") || !!(ae && (/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) || ae.isContentEditable) && ae.id !== "search");
}
let syncLiveBusy = false;
async function syncLive(reason) {
  const s = store.get();
  if (syncLiveBusy || !s || !vaultKey || !s.syncId || !syncUrls().length || navigator.onLine === false) return;
  syncLiveBusy = true;
  try { await syncPull(s); const c = store.get(); if (c && c.dirty) await syncPush(c); } catch (e) { if (reason === "online") schedulePush(); }
  finally { syncLiveBusy = false; }
}
addEventListener("online", () => syncLive("online"));
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") syncLive("visible"); });
addEventListener("focus", () => syncLive("focus"));
setInterval(() => { if (document.visibilityState === "visible") syncLive("poll"); }, 8000);
function attentionSet() {
  const withPass = live().filter(x => x.pass && x.type !== "card");
  const counts = {}; withPass.forEach(x => counts[x.pass] = (counts[x.pass] || 0) + 1);
  return new Set(withPass.filter(x => strength(x.pass).score < 3 || counts[x.pass] > 1 || breached.get(x.id) > 0 ||
    Date.now() - (x.pwChanged || x.created) > 365 * 864e5).map(x => x.id));
}
const TRASH_DAYS = 30;
function purgeTrash() {
  const before = entries.length;
  entries = entries.filter(x => !x.deletedAt || Date.now() - x.deletedAt < TRASH_DAYS * 864e5);
  return entries.length !== before;
}

/* ---------------- Форма записи ---------------- */
let formType = "login", editingId = null;
const TYPE_LABELS = () => ({
  login: { title: T("Сайт / название", "Site / name"), login: T("Логин", "Login"), pass: T("Пароль", "Password") },
  note: { title: T("Название заметки", "Note title") },
  card: { title: T("Название карты (банк)", "Card name (bank)"), login: T("Владелец карты", "Cardholder"), pass: T("PIN-код", "PIN") },
  wifi: { title: T("Название сети (SSID)", "Network name (SSID)"), pass: T("Пароль Wi-Fi", "Wi-Fi password") },
  doc: { title: T("Название", "Name") }, crypto: { title: T("Название кошелька", "Wallet name") },
  key: { title: T("Название", "Name") }, bank: { title: T("Банк", "Bank") }, contact: { title: T("Имя", "Name") },
  loyalty: { title: T("Магазин", "Store") },
  custom: { title: T("Название записи", "Entry name") }
});
function applyTypeLabels() {
  const L = TYPE_LABELS()[formType];
  document.querySelectorAll("[data-f]").forEach(el => { if (L[el.dataset.f]) el.textContent = L[el.dataset.f]; });
  document.querySelectorAll("#form-card [data-show]").forEach(el => el.classList.toggle("hidden", !el.dataset.show.split(" ").includes(formType)));
  document.querySelectorAll("#type-tabs .tab").forEach(b => b.classList.toggle("active", b.dataset.type === formType));
  const keepVals = {}; (EXTRA[formType] || []).forEach(f => { const el = $("ex-" + f.k); if (el) keepVals[f.k] = el.value; });
  renderExtraForm(keepVals);
  loyaltyFormSetup();
  $("form-title").textContent = editingId ? T("Редактирование", "Editing") : T("Новая запись", "New entry");
  $("b-add").textContent = T("Сохранить", "Save");
}
document.querySelectorAll("#type-tabs .tab").forEach(b => b.onclick = () => { formType = b.dataset.type; applyTypeLabels(); if (formType === "custom" && !$("cf-list").children.length) cfAddRow(); });
const FIELDS = { title: "e-title", login: "e-login", url: "e-url", pass: "e-pass", totp: "e-totp", category: "e-cat", note: "e-note", number: "e-number", exp: "e-exp", cvv: "e-cvv" };
function clearForm() {
  Object.values(FIELDS).forEach(id => $(id).value = ""); $("e-fav").checked = false; $("e-extra").innerHTML = ""; $("cf-list").innerHTML = "";
  formAtt = []; renderAttList();
  pwTrailInit(null); editingId = null; loyaltyFmt = "auto"; $("form-err").textContent = ""; $("gen-opts").classList.add("hidden"); meterEntry(); applyTypeLabels();
}
// Свои (произвольные) поля записи — любые пары «название: значение», можно пометить секретными
function cfAddRow(k = "", v = "", sec = false) {
  const row = document.createElement("div"); row.className = "cf-row";
  row.innerHTML = `<input class="field cf-k" maxlength="40" placeholder="${T("Название", "Label")}"><input class="field cf-v" placeholder="${T("Значение", "Value")}"><label class="chk"><input type="checkbox" class="cf-s"> ${T("Скрыть", "Hide")}</label><button class="ib cf-del" type="button" aria-label="×">✕</button>`;
  row.querySelector(".cf-k").value = k; row.querySelector(".cf-v").value = v; row.querySelector(".cf-s").checked = sec;
  row.querySelector(".cf-del").onclick = () => row.remove();
  $("cf-list").appendChild(row);
}
$("b-cf-add").onclick = () => cfAddRow();
function collectCustom() {
  return [...$("cf-list").querySelectorAll(".cf-row")].map(r => ({ k: r.querySelector(".cf-k").value.trim(), v: r.querySelector(".cf-v").value, s: r.querySelector(".cf-s").checked })).filter(c => c.k || c.v.trim());
}
// Вложения: файлы хранятся в записи как data-URL и шифруются вместе со всем остальным
let formAtt = [];
const ATT_MAX = 1024 * 1024;
function fmtSize(n) { return n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(0) + " KB" : (n / 1048576).toFixed(1) + " MB"; }
function renderAttList() {
  const el = $("att-list"); if (!el) return;
  el.innerHTML = formAtt.map((a, i) => `<div class="att-row"><span class="att-ic">${ci(a.t && a.t.startsWith("image/") ? "image" : "clip")}</span><span class="att-n">${esc(a.n)}</span><span class="att-s">${fmtSize(a.s)}</span><button class="ib att-del" type="button" data-att-del="${i}" aria-label="×">✕</button></div>`).join("");
}
if ($("e-att")) $("e-att").onchange = async e => {
  for (const f of [...e.target.files]) {
    if (f.size > ATT_MAX) { toast(T("Файл больше 1 МБ: ", "File over 1 MB: ") + f.name); continue; }
    const d = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });
    formAtt.push({ n: f.name, t: f.type || "application/octet-stream", s: f.size, d }); formDirty = true;
  }
  e.target.value = ""; renderAttList();
};
if ($("att-list")) $("att-list").onclick = e => { const b = e.target.closest("[data-att-del]"); if (!b) return; formAtt.splice(+b.dataset.attDel, 1); formDirty = true; renderAttList(); };
function attBytes(a) { const b64 = a.d.split(",")[1]; const bin = atob(b64); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return u8; }
function attDownload(a) { try { download(new Blob([attBytes(a)], { type: a.t }), a.n); } catch { toast(T("Не удалось открыть файл", "Could not open file")); } }
let detailBlobUrls = [];
function attBlobUrl(a) { try { const url = URL.createObjectURL(new Blob([attBytes(a)], { type: a.t })); detailBlobUrls.push(url); return url; } catch { return ""; } }
// Просмотр картинки из вложений на весь экран. Закрывается крестиком, нажатием мимо, Esc или «Назад» на телефоне.
function attView(a) {
  if (!a) return;
  let url = ""; try { url = URL.createObjectURL(new Blob([attBytes(a)], { type: a.t })); } catch { return; }
  const ov = document.createElement("div"); ov.className = "cal-pop-ov att-viewer"; ov.tabIndex = -1;
  ov.innerHTML = `<div class="av-top"><span class="av-n">${esc(a.n)}</span><button type="button" class="av-b" data-av-dl aria-label="${T("Скачать", "Download")}"><svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 19h14"/></svg></button><button type="button" class="av-b" data-av-x aria-label="${T("Закрыть", "Close")}"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div><img class="av-img" alt="" src="${url}">`;
  document.body.appendChild(ov); ov.focus();
  const close = () => { ov.remove(); URL.revokeObjectURL(url); document.removeEventListener("keydown", onKey); };
  const onKey = e => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  document.addEventListener("keydown", onKey);
  ov.onclick = e => { if (e.target.closest("[data-av-dl]")) { attDownload(a); return; } if (e.target === ov || e.target.closest("[data-av-x]")) close(); };
}
// Шаринг одной записи самодостаточной ссылкой: шифротекст и ключ живут в #-фрагменте,
// сервер их никогда не видит и ничего не хранит (zero-knowledge, без бэкенда). Вложения не включаются.
// once = одноразовая: шифротекст кладётся на сервер синхронизации и удаляется при первом открытии; ключ остаётся только в ссылке.
// В приложениях (iPhone, Android, ПК) адрес страницы внутренний — capacitor://localhost, app:// и т. п., получатель его не откроет. Там ссылка ведёт на сайт.
const SITE_URL = "https://noname15092025-ctrl.github.io/seif/";
const shareBase = () => location.protocol === "https:" && location.hostname !== "localhost" ? new URL("s.html", location.href.split("#")[0]).href.split("?")[0] : SITE_URL + "s.html";
async function makeShareLink(x, expMs, once) {
  const kb = rand(32);
  const sk = await C.importKey("raw", kb, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  const payload = { t: x.title, ty: x.type, login: x.login || "", url: x.url || "", pass: x.pass || "", totp: x.totp || "", note: x.note || "", f: x.f || null, custom: x.custom || null, exp: expMs ? Date.now() + expMs : 0 };
  if (x.type === "event") payload.ev = { allDay: !!x.allDay, start: x.start, end: x.end, repeat: x.repeat || "none", until: x.until || "", meet: x.meet || "", location: x.location || "" };
  const box = await seal(sk, enc.encode(JSON.stringify(payload)));
  let obj = { k: b64(kb), iv: box.iv, ct: box.ct };
  if (once) {
    const st = store.get(), sid = b64(rand(18)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    if (!st.syncId || !st.syncAuth) throw new Error("nosync");
    let w = "";
    for (const u of syncUrls()) {
      try { const r = await fetch(u + "/s?id=" + st.syncId + "&s=" + sid, { method: "PUT", headers: { Authorization: "Bearer " + st.syncAuth, "Content-Type": "application/json" }, body: JSON.stringify({ data: box, ttl: Math.round(expMs / 1000) }), referrerPolicy: "no-referrer" }); if (r.ok) { w = u; break; } } catch {}
    }
    if (!w) throw new Error("noserver");
    obj = { o: 1, k: obj.k, w, s: sid };
  }
  const data = btoa(JSON.stringify(obj)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return shareBase() + "#" + data;
}
// iPhone может не дать скопировать после долгого ожидания сервера — тогда просим нажать кнопку ещё раз, а не пишем, что всё скопировано
async function copyShareLink(link) {
  try { await navigator.clipboard.writeText(link); }
  catch {
    if (!await modal(T("Ссылка готова. Нажмите, чтобы скопировать.", "The link is ready. Tap to copy it."), [[T("Скопировать", "Copy"), true]])) return;
    try { await navigator.clipboard.writeText(link); } catch { return; }
  }
  toast(T("Ссылка скопирована", "Link copied"));
}
async function shareFlow(x) {
  const exp = await modal(T("Срок действия ссылки:", "Link expires in:"), [["1 " + T("час", "hour"), 36e5], [T("1 день", "1 day"), 864e5], [T("7 дней", "7 days"), 7 * 864e5, "ghost"], [T("Отмена", "Cancel"), null, "ghost"]]);
  if (!exp) return;
  const lim = shutFree(), once = lim && !plusTell() ? "multi" : await modal(T("Какую ссылку сделать?", "What kind of link?"), [[T("Одноразовая (сгорает после первого открытия)", "One-time (burns after first open)") + (lim ? " · Plus" : ""), "once"], [T("Обычная (до конца срока)", "Regular (until it expires)"), "multi", "ghost"], [T("Отмена", "Cancel"), null, "ghost"]]);
  if (!once) return;
  if (once === "once" && lim) return needPlus();
  let link;
  try { link = await makeShareLink(x, exp, once === "once"); }
  catch (e) { alertBox(e && e.message === "nosync" ? T("Для одноразовой ссылки нужна синхронизация: включите её в Настройках.", "One-time links need sync: turn it on in Settings.") : T("Не удалось сохранить ссылку на сервере. Возможно, воркер синхронизации нужно обновить (см. SYNC-SETUP.md).", "Could not store the link on the server. The sync worker may need updating (see SYNC-SETUP.md).")); return; }
  if (once === "once") { await copyShareLink(link); await alertBox(T("Одноразовая ссылка скопирована. Её можно открыть только один раз, потом она сгорит.", "One-time link copied. It can be opened only once, then it burns.") + "\n\n" + link); return; }
  await copyShareLink(link);
  await alertBox(T("Ссылка скопирована. Любой, у кого есть ссылка, увидит эту запись до истечения срока. Отправьте её по защищённому каналу.", "Link copied. Anyone with the link can view this entry until it expires. Send it over a secure channel.") + "\n\n" + link);
}
// Открыть внешнюю ссылку в новой вкладке. Не через window.open: глобальная функция расшифровки
// open() в этом файле — функция расшифровки, она перекрывает window.open, поэтому используем обычную ссылку.
function openExternal(u) { const a = document.createElement("a"); a.href = u; a.target = "_blank"; a.rel = "noopener noreferrer"; document.body.appendChild(a); a.click(); a.remove(); }
function safeUrl(u) {
  u = (u || "").trim(); if (!u) return "";
  if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = "https://" + u;
  try { const x = new URL(u); return (x.protocol === "https:" || x.protocol === "http:") ? x.href : ""; } catch { return ""; }
}
$("b-add").onclick = async () => {
  const d = {}; for (const [k, id] of Object.entries(FIELDS)) d[k] = $(id).value.trim();
  d.pass = $("e-pass").value; // пробелы в пароле сохраняем
  if (!d.title) { $("form-err").textContent = T("Укажите название", "Enter a name"); return; }
  if (formType === "login" && d.url && !safeUrl(d.url)) { $("form-err").textContent = T("Некорректный адрес сайта", "Invalid website address"); return; }
  if (formType === "login" && d.totp && !parseTotp(d.totp)) { $("form-err").textContent = T("Некорректный ключ 2FA", "Invalid 2FA key"); return; }
  if (window.limSave && limSave(formType, d.totp)) return;
  const keep = { login: ["title", "login", "url", "pass", "totp"], note: ["title"], card: ["title", "login", "number", "exp", "cvv", "pass"], wifi: ["title", "pass"] }[formType] || ["title"];
  const now = Date.now();
  const base = { type: formType, category: d.category, note: d.note, fav: $("e-fav").checked };
  keep.forEach(k => base[k] = d[k]);
  if (formType === "login") base.url = safeUrl(d.url);
  if (EXTRA[formType]) { base.f = {}; EXTRA[formType].forEach(f => { const v = $("ex-" + f.k).value; if (v.trim()) base.f[f.k] = f.s || f.m ? v : v.trim(); }); }
  if (formType === "loyalty") {
    if (!base.f.num) { $("form-err").textContent = T("Укажите номер карты", "Enter the card number"); return; }
    base.f.num = base.f.num.replace(/\s+/g, ""); base.f.fmt = barcodeFormat(base.f.num, loyaltyFmt);
  }
  const custom = collectCustom(); if (custom.length) base.custom = custom;
  if (formAtt.length) base.att = formAtt;
  let id;
  if (editingId) {
    const i = entries.findIndex(x => x.id === editingId), old = entries[i]; id = old.id;
    // история: старый пароль сохраняется при смене (до 10 версий)
    let history = old.history || [];
    if (old.pass && old.pass !== base.pass) history = [{ pass: old.pass, at: now }, ...history].slice(0, 10);
    entries[i] = { ...base, id, created: old.created, used: old.used, updated: now, history, pwChanged: old.pass !== base.pass ? now : old.pwChanged };
  } else {
    id = b64(rand(9)); entries.push({ ...base, id, created: now, updated: now, pwChanged: now });
  }
  await persist(); formDirty = false; clearForm(); selectedId = id; renderNav(); render(); showDetail(); toast(T("Сохранено", "Saved"));
};
$("b-edit-cancel").onclick = () => closeForm();
let formDirty = false;
function showForm() { $("detail-view").classList.add("hidden"); $("form-card").classList.remove("hidden"); $("v-vault").classList.add("show-detail"); $("detail").scrollTop = 0; formDirty = false; setTimeout(() => $("e-title").focus(), 50); }
$("form-card").addEventListener("input", () => formDirty = true);
$("form-card").addEventListener("change", () => formDirty = true);
async function closeForm() {
  if (!$("form-card").classList.contains("hidden") && formDirty) {
    if (!await confirmBox(T("Закрыть без сохранения? Изменения не сохранятся.", "Close without saving? Your changes will be lost."), T("Закрыть", "Close"), true)) return false;
  }
  formDirty = false; clearForm(); $("form-card").classList.add("hidden"); $("detail-view").classList.remove("hidden"); $("v-vault").classList.remove("show-detail"); renderDetail(); return true;
}
function showDetail() { $("form-card").classList.add("hidden"); $("detail-view").classList.remove("hidden"); renderDetail(); }
$("b-new-entry").onclick = () => { if (view === "notes") return newNote(); if (view === "tasks") return taskNewPop(); if (view === "calendar") return calNew(); if (view !== "vault") { view = "vault"; filter = "all"; setViewChrome("vault"); renderNav(); render(); } clearForm(); showForm(); };
if ($("b-menu")) $("b-menu").onclick = () => $("v-vault").classList.toggle("nav-open");
$("v-vault").addEventListener("click", e => { if (e.target.classList.contains("nav-backdrop")) $("v-vault").classList.remove("nav-open"); });

$("detail").addEventListener("click", e => { if (e.target === $("detail")) { if (!$("form-card").classList.contains("hidden")) closeForm(); else if (noteBackBtn()) noteDismiss(); else { $("detail-view").classList.remove("hidden"); $("v-vault").classList.remove("show-detail"); } } });
// Окно заметки закрываем так же, как кнопкой «Назад»: сохраняем написанное, а пустой черновик убираем
function noteBackBtn() { return view === "notes" && $("v-vault").classList.contains("show-detail") ? document.querySelector("#note-editor [data-note-back]") : null; }
document.addEventListener("click", e => { if (e.target.closest("[data-detail-back]")) { closeForm(); } });
function startEdit(x) {
  editingId = x.id; formType = x.type;
  pwTrailInit(x);
  for (const [k, id] of Object.entries(FIELDS)) $(id).value = x[k] || "";
  $("e-fav").checked = !!x.fav; meterEntry();
  $("e-extra").innerHTML = ""; applyTypeLabels(); renderExtraForm(x.f || {}); loyaltyFmt = (x.f && x.f.fmt) || "auto"; loyaltyFormSetup();
  $("cf-list").innerHTML = ""; (x.custom || []).forEach(c => cfAddRow(c.k, c.v, c.s));
  formAtt = x.att ? x.att.map(a => ({ ...a })) : []; renderAttList(); renderPwTrail();
  showForm();
}

/* ---------------- Список ---------------- */
let filter = "all", selectedId = null, view = "vault", listMode = "list", recentMode = "list", notesViewMode = "list", catsExpanded = false;
const navOpen = new Set();
function renderNav() {
  const L = pwEntries(), cats = [...new Set(L.map(x => x.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  $("cat-list").innerHTML = cats.map(c => `<option value="${esc(c)}">`).join("");
  const n = f => L.filter(f).length, att = attentionSet();
  const top = [["all", T("Все записи", "All entries"), L.length], ["fav", T("Избранное", "Favorites"), n(x => x.fav)],
    ["recent", T("Недавние", "Recent"), Math.min(n(x => x.used || x.updated !== x.created), 20)]];
  const types = [["t:login", T("Логины", "Logins"), 1], ["t:loyalty", T("Скидочные карты", "Loyalty cards"), 1], ["t:card", T("Карты", "Cards"), 1], ["t:note", T("Заметки", "Notes"), 1],
    ["t:wifi", "Wi-Fi"], ["t:doc", T("Документы", "Documents")], ["totp", T("Коды 2FA", "2FA codes")], ["t:crypto", T("Криптокошельки", "Crypto wallets")],
    ["t:key", T("Ключи и лицензии", "Keys & licenses")], ["t:bank", T("Банковские счета", "Bank accounts")], ["t:contact", T("Контакты", "Contacts")]]
    .map(([v, l, always]) => [v, l, v === "totp" ? n(x => x.type === "login" && parseTotp(x.totp)) : n(x => x.type === v.slice(2)), always])
    .filter(([v, , c, always]) => always || c > 0 || filter === v);
  const checks = [["attention", T("Требуют внимания", "Need attention"), att.size, "warn"], ["expiring", T("Скоро истекают", "Expiring soon"), n(expiringSoon), "warn"],
    ["nocat", T("Без категории", "Uncategorized"), n(x => !x.category)]].filter(([v, , c]) => c > 0 || filter === v || v === "attention");
  const trash = entries.filter(x => x.deletedAt).length;
  const VT = ["login", "card", "loyalty", "note", "wifi", "doc", "crypto", "key", "bank", "contact", "custom"];
  const valid = new Set([...top, ...types, ...checks].map(i => i[0]).concat(VT.map(t => "t:" + t)).concat(cats.map(c => "c:" + c), ["trash"]));
  if (!valid.has(filter)) filter = "all";
  const link = ([v, l, c, w]) => `<a class="nav-item${v === filter && view === "vault" ? " active" : ""}${v === "trash" ? " trash" : ""}" data-filter="${esc(v)}">${esc(l)}<span${w === "warn" && c ? ' class="badge-warn"' : ""}>${c}</span></a>`;
  const activeTasks = tasksList().filter(t => !t.done).length;
  const ico = d => `<svg class="ic wsico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const ws = `<a class="nav-item ws${view === "home" ? " active" : ""}" data-view="home">${ico('<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>')} ${T("Главная", "Home")}<span></span></a>`
    + `<div class="nav-vault${navOpen.has("vt") || (view === "vault" && filter.startsWith("t:")) ? " open" : ""}"><a class="nav-item ws${view === "vault" && filter === "all" ? " active" : ""}" data-filter="all">${ico('<rect x="4" y="10" width="16" height="10" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>')} ${T("Сейф", "Vault")}<span>${L.length || ""}</span></a><button type="button" class="nav-vt" data-vt-toggle aria-label="${T("Типы записей", "Entry types")}"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></button><div class="nav-vsub">${VT.map(t => `<a class="nav-vi${view === "vault" && filter === "t:" + t ? " active" : ""}" data-filter="t:${t}"><span>${esc(TYPE_NAME(t))}</span><em>${n(x => x.type === t) || ""}</em></a>`).join("")}</div></div>`
    + `<a class="nav-item ws${view === "tasks" ? " active" : ""}" data-view="tasks">${ico('<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/>')} ${T("Задачи", "Tasks")}<span>${activeTasks || ""}</span></a>`
    + `<a class="nav-item ws${view === "calendar" ? " active" : ""}" data-view="calendar">${ico('<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/>')} ${T("Календарь", "Calendar")}<span>${calTodayCount() || ""}</span></a>`
    + `<a class="nav-item ws${view === "notes" ? " active" : ""}" data-view="notes">${ico('<path d="M6 3h9l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5"/>')} ${T("Заметки", "Notes")}<span>${notesList().length || ""}</span></a>`;  const topK = new Set(top.map(i => i[0])), typeK = new Set(types.map(i => i[0])), checkK = new Set(checks.map(i => i[0]));
  const activeSec = view === "vault" ? (topK.has(filter) ? "pw" : typeK.has(filter) ? "types" : checkK.has(filter) ? "checks" : filter.startsWith("c:") ? "cats" : null) : null;
  const isOpen = k => navOpen.has(k) || k === activeSec;
  const chev = `<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>`;
  const sec = (k, title, items) => `<div class="nav-sec${isOpen(k) ? " open" : ""}" data-sec="${k}"><button type="button" class="nav-head" data-sec-toggle="${k}"><span>${title}</span>${chev}</button><div class="nav-items">${items}</div></div>`;
  $("nav").innerHTML = ws +
    sec("pw", T("ПАРОЛИ", "PASSWORDS"), top.map(link).join("")) +
    sec("types", T("ТИПЫ", "TYPES"), types.map(link).join("")) +
    sec("checks", T("ПРОВЕРКА", "CHECKS"), checks.map(link).join("")) +
    (cats.length ? sec("cats", T("КАТЕГОРИИ", "CATEGORIES"), cats.map(c => link(["c:" + c, c, n(x => x.category === c)])).join("")) : "") +
    link(["trash", T("Корзина", "Trash"), trash]);
}
$("nav").onclick = e => {
  const st = e.target.closest("[data-sec-toggle]");
  const vt = e.target.closest("[data-vt-toggle]"); if (vt) { const w = vt.closest(".nav-vault"); if (w.classList.toggle("open")) navOpen.add("vt"); else navOpen.delete("vt"); return; }
  if (st) { const k = st.dataset.secToggle, secEl = st.closest(".nav-sec"); if (secEl.classList.toggle("open")) navOpen.add(k); else navOpen.delete(k); return; }
  $("v-vault").classList.remove("nav-open");
  const w = e.target.closest("[data-view]"); if (w) { setView(w.dataset.view); scrollTo(0, 0); return; }
  const a = e.target.closest("[data-filter]"); if (!a) return;
  if (view !== "vault") setViewChrome("vault");
  view = "vault"; filter = a.dataset.filter; renderNav(); render(); scrollTo(0, 0);
};
function maskCard(n) { const d = (n || "").replace(/\D/g, ""); return d ? "•••• " + d.slice(-4) : ""; }
const subline = x => {
  const f = x.f || {};
  if (x.deletedAt) return T("Удалится ", "Deleted for good on ") + new Date(x.deletedAt + TRASH_DAYS * 864e5).toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "long" });
  if (expiringSoon(x)) { const d = expiryOf(x); return (d < Date.now() ? T("Истёк ", "Expired ") : T("Истекает ", "Expires ")) + d.toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "short", year: "numeric" }); }
  switch (x.type) {
    case "card": return maskCard(x.number) || TYPE_NAME(x.type);
    case "note": return TYPE_NAME("note"); case "wifi": return "Wi-Fi";
    case "doc": return f.kind || TYPE_NAME("doc");
    case "crypto": return f.network || (f.address ? f.address.slice(0, 6) + "…" + f.address.slice(-4) : TYPE_NAME("crypto"));
    case "key": return f.product || TYPE_NAME("key");
    case "bank": return f.account ? "•••• " + f.account.replace(/\s/g, "").slice(-4) : TYPE_NAME("bank");
    case "contact": return f.relation || f.phone || f.email || TYPE_NAME("contact");
    case "event": return x.allDay ? (x.start || "") : (x.start || "").replace("T", " ");
    case "loyalty": return f.num ? T("Карта · ", "Card · ") + f.num.slice(-4) : TYPE_NAME("loyalty");
    case "custom": return (x.custom && x.custom[0] && x.custom[0].k) || TYPE_NAME("custom");
    case "page": return T("Заметка", "Note");
    case "task": return x.done ? T("Выполнено", "Done") : T("Задача", "Task");
    default: return x.login || (x.url || "").replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") || TYPE_NAME(x.type);
  }
};
function visibleList() {
  const q = $("search").value.toLowerCase(), sort = $("sort").value;
  const searchable = x => [x.title, x.login, x.note, x.category, x.url, ...Object.entries(x.f || {}).filter(([k]) => !["seed", "wpass", "key", "account", "number"].includes(k)).map(e => e[1]), ...(x.custom || []).filter(c => !c.s).flatMap(c => [c.k, c.v])].join(" ").toLowerCase();
  let list = (filter === "trash" ? entries.filter(x => x.deletedAt) : pwEntries()).filter(x => searchable(x).includes(q));
  if (filter === "fav") list = list.filter(x => x.fav);
  else if (filter === "recent") return list.filter(x => x.used || x.updated !== x.created).sort((a, b) => Math.max(b.used || 0, b.updated) - Math.max(a.used || 0, a.updated)).slice(0, 20);
  else if (filter === "attention") { const a = attentionSet(); list = list.filter(x => a.has(x.id)); }
  else if (filter === "expiring") return list.filter(expiringSoon).sort((a, b) => expiryOf(a) - expiryOf(b));
  else if (filter === "nocat") list = list.filter(x => !x.category);
  else if (filter === "totp") list = list.filter(x => x.type === "login" && parseTotp(x.totp));
  else if (filter === "trash") return list.sort((a, b) => b.deletedAt - a.deletedAt);
  else if (filter.startsWith("t:")) list = list.filter(x => x.type === filter.slice(2));
  else if (filter.startsWith("c:")) list = list.filter(x => x.category === filter.slice(2));
  const cmp = { title: (a, b) => a.title.localeCompare(b.title), updated: (a, b) => b.updated - a.updated, used: (a, b) => (b.used || 0) - (a.used || 0), created: (a, b) => b.created - a.created }[sort];
  return list.sort((a, b) => (b.fav ? 1 : 0) - (a.fav ? 1 : 0) || cmp(a, b));
}
function render() {
  if (view === "home") return renderHome();
  if (view === "notes") return renderNotes();
  if (view === "tasks") return renderTasks();
  if (view === "calendar") return renderCalendar();
  $("note-editor").classList.add("hidden");
  const vcx = $("vault-chips"); if (vcx) vcx.classList.add("hidden");
  const list = visibleList();
  if (!list.some(x => x.id === selectedId)) selectedId = null;
  if (!selectedId && list.length && filter !== "t:loyalty" && matchMedia("(min-width:1100px)").matches && $("form-card").classList.contains("hidden")) { selectedId = list[0].id; $("detail-view").classList.remove("hidden"); }
  $("list-count").textContent = list.length + " " + T(plural(list.length, "запись", "записи", "записей"), list.length === 1 ? "entry" : "entries");
  const att = attentionSet();
  // ---- Hero «Записи» (стиль ShutRecords v2): заголовок, переключатель, карточки-фильтры ----
  const head = $("ws-head");
  if (head) {
    head.classList.remove("hidden");
    const pw = pwEntries();
    const cAll = filter === "trash" ? entries.filter(x => x.deletedAt).length : pw.length;
    const cFav = pw.filter(x => x.fav).length, cAtt = att.size;
    const cRec = pw.filter(x => x.used || x.updated !== x.created).length;
    const pill = (k, label, n) => `<a class="g2-pill${filter === k ? " on" : ""}" data-filter="${k}">${label}${n ? ` <i>· ${n}</i>` : ""}</a>`;
    const title = filter === "trash" ? T("Корзина", "Trash") : filter === "t:loyalty" && !document.documentElement.classList.contains("is-ios") ? T("Скидочные карты", "Loyalty cards") : T("Сейф", "Vault");
    head.innerHTML = `<section class="g2-hero">
      <div class="g2-hero-top">
        <div class="g2-hero-l"><span class="g2-sub">${cAll} ${T(plural(cAll, "запись", "записи", "записей"), cAll === 1 ? "entry" : "entries")} · ${T("зашифровано", "encrypted")}</span><h1 class="g2-h1">${title}</h1></div>
        <div class="g2-seg"><button class="${listMode === "list" ? "on" : ""}" data-listmode="list">${T("Список", "List")}</button><button class="${listMode === "tiles" ? "on" : ""}" data-listmode="tiles">${T("Плитка", "Tiles")}</button></div>
      </div>
      <div class="g2-pills">${document.documentElement.classList.contains("is-ios") && typeof iosTypePills === "function" ? iosTypePills(pw, pill, cAtt) : pill("all", T("Все", "All")) + pill("fav", T("Избранное", "Favorites"), cFav) + pill("attention", T("Внимание", "Attention"), cAtt) + pill("recent", T("Недавние", "Recent"))}</div>
    </section>`;
  }  // ---- Строки / плитки ----
  const empty = `<div class="empty">${filter === "trash" ? T("Корзина пуста", "Trash is empty") : filter === "attention" ? T("Всё в порядке — проблемных паролей нет", "All good — no problem passwords") : live().length ? T("Ничего не найдено", "Nothing found") : T("Сейф пока пуст. Нажмите «+ Добавить».", "The safe is empty. Click “+ Add”.")}</div>`;
  const listEl = $("list");
  listEl.classList.toggle("tiles-mode", listMode === "tiles");
  if (!list.length && filter !== "t:loyalty") { listEl.innerHTML = empty; if ($("form-card").classList.contains("hidden")) renderDetail(); return; }
  if ((filter === "t:loyalty" || filter === "t:card") && document.documentElement.classList.contains("is-ios") && typeof iosWallet === "function") { iosWallet(list, listEl); return; }
  if (document.documentElement.classList.contains("is-ios") && listMode === "tiles" && filter !== "trash" && typeof iosWallet === "function") { iosWallet(list, listEl, subline); return; }
  if (filter === "t:loyalty") { // «Кошелёк»: карты магазинов плитками в фирменных цветах
    listEl.classList.remove("tiles-mode");
    listEl.innerHTML = `<div class="lc-grid">${list.slice().sort((a, b) => (b.used || 0) - (a.used || 0) || a.title.localeCompare(b.title)).map(x => `<a class="lc-tile${x.id === selectedId ? " active" : ""}" data-id="${esc(x.id)}" data-brand="${esc(x.title)}"><span class="lc-name">${esc(x.title)}</span><span class="lc-num">${esc(((x.f || {}).num || "").slice(-4))}</span></a>`).join("")}<button class="lc-tile lc-new" data-act-new><span class="lc-plus">+</span>${T("Добавить карту", "Add card")}</button></div>`;
    paintBrands(listEl);
    if ($("form-card").classList.contains("hidden")) renderDetail();
    return;
  }
  if (listMode === "tiles") {
    listEl.innerHTML = list.map(x => {
      const sg = strengthTag(x);
      return `<a class="tile${x.id === selectedId ? " active" : ""}" data-id="${esc(x.id)}">
        <span class="tile-glow${sg.cls === "weak" ? " warn" : ""}"></span>
        <span class="tile-top"><span class="tile-ava">${esc(initial(x.title))}</span><span class="tile-type">${esc(TYPE_NAME(x.type))}</span></span>
        <span class="tile-mid"><span class="tile-n">${esc(x.title)}</span><span class="tile-u">${esc(subline(x))}</span></span>
        <span class="tile-bot">${sg.label ? `<span class="pill-str ${sg.cls}">${sg.label}</span>` : "<span></span>"}<span class="tile-d">${esc(relTime(x.updated))}</span></span>
      </a>`;
    }).join("") + `<button class="tile tile-new" data-act-new><span class="tile-plus">+</span>${T("Новая запись", "New entry")}</button>`;
  } else {
    const rows = list.map(x => {
      const sg = strengthTag(x);
      return `<a class="g2-row${x.id === selectedId ? " active" : ""}" data-id="${esc(x.id)}">
        <span class="g2-ava">${esc(initial(x.title))}</span>
        <span class="g2-t"><span class="g2-n">${esc(x.title)}</span><span class="g2-u${expiringSoon(x) ? " exp-soon" : ""}">${esc(subline(x))}</span></span>
        <span class="g2-type">${esc(TYPE_NAME(x.type))}</span>
        <span class="g2-str ${sg.cls}">${sg.label ? sg.label.toLowerCase() : ""}</span>
        <span class="g2-d">${esc(relTime(x.updated))}</span>
        <span class="g2-act">${x.login ? `<button type="button" class="ib" data-copy-login title="${T("Скопировать логин", "Copy login")}"><svg class="ic"><use href="#i-copy"/></svg></button>` : ""}</span>
      </a>`;
    }).join("");    const head = `<div class="rec-head"><span></span><span>${T("НАЗВАНИЕ", "NAME")}</span><span>${T("ТИП", "TYPE")}</span><span>${T("НАДЁЖНОСТЬ", "STRENGTH")}</span><span>${T("ИЗМЕНЕНО", "CHANGED")}</span><span></span></div>`;
    const weakList = filter === "trash" || (filter.startsWith("t:") && filter !== "t:login" && document.documentElement.classList.contains("is-ios")) ? [] : pwEntries().filter(x => x.pass && x.type !== "card" && strength(x.pass).score < 3);
    const alert = weakList.length ? `<div class="rec-alert"><span class="rec-alert-glow"></span><span class="rec-alert-v">${weakList.length}</span><span class="rec-alert-t"><span class="rec-alert-h">${plural(weakList.length, "слабый пароль", "слабых пароля", "слабых паролей")}</span><span class="rec-alert-s">${esc(weakList.slice(0, 3).map(x => x.title).join(", "))}${weakList.length > 3 ? "…" : ""} — ${T("замените их сгенерированными", "replace them with generated ones")}</span></span><button class="rec-alert-btn" data-fix-weak>${T("Проверить", "Review")}</button></div>` : "";
    listEl.innerHTML = `<div class="g2-list">${rows}</div>${alert}`;
  }
  listEl.querySelectorAll(".g2-row, .tile").forEach((r, i) => r.style.animationDelay = Math.min(i, 8) * 0.04 + "s");
  if ($("form-card").classList.contains("hidden")) renderDetail();
  tickTotp();
}
// Метка надёжности для строки/плитки
function strengthTag(x) {
  if (!x.pass || x.type === "card") return { label: "", cls: "" };
  const s = strength(x.pass).score;
  return s < 3 ? { label: T("Слабый", "Weak"), cls: "weak" } : { label: T("Надёжный", "Strong"), cls: "ok" };
}
function plural(n, one, few, many) { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many; }
$("top-brand") && ($("top-brand").onclick = e => { e.preventDefault(); $("search").value = ""; $("v-vault").classList.remove("nav-open"); setView("home"); scrollTo(0, 0); });
$("vault-chips") && ($("vault-chips").onclick = e => { const b = e.target.closest("[data-chip]"); if (!b) return; filter = b.dataset.chip; renderNav(); render(); scrollTo(0, 0); });
const hsPop = (() => { const d = document.createElement("div"); d.id = "hs-pop"; d.className = "hs-pop hidden"; $("search").after(d); return d; })();
const hsHide = () => hsPop.classList.add("hidden");
const hsKind = x => x.type === "page" ? ["notes", T("Заметка", "Note")] : x.type === "task" ? ["tasks", T("Задача", "Task")] : x.type === "event" ? ["calendar", T("Событие", "Event")] : ["vault", TYPE_NAME(x.type)];
const hsOpen = id => {
  const x = live().find(e => e.id === id); if (!x) return; const [v] = hsKind(x);
  hsHide(); setView(v); if (v === "vault") filter = "all";
  render(); const el = $("list").querySelector(`[data-id="${CSS.escape(id)}"]`); if (el) { el.click(); el.scrollIntoView({ block: "center" }); }
};
const hsRender = () => {
  const q = $("search").value.trim().toLowerCase(); if (view !== "home" || !q) { hsHide(); return; }
  const res = live().filter(x => ((x.title || "") + " " + (x.type === "page" || x.type === "task" || x.type === "event" ? "" : subline(x))).toLowerCase().includes(q)).slice(0, 8);
  hsPop.innerHTML = res.length ? res.map(x => { const [, k] = hsKind(x); return `<button type="button" class="hs-item" data-hs="${esc(x.id)}"><span class="hs-ava">${esc(initial(x.title || "?"))}</span><span class="hs-t"><b>${esc(x.title || T("Без названия", "Untitled"))}</b><small>${esc(k)}</small></span><span class="hs-go">›</span></button>`; }).join("") : `<div class="hs-empty">${T("Ничего не найдено", "Nothing found")}</div>`;
  hsPop.classList.remove("hidden");
};
hsPop.addEventListener("mousedown", e => { const b = e.target.closest("[data-hs]"); if (b) { e.preventDefault(); hsOpen(b.dataset.hs); } });
$("search").addEventListener("blur", () => setTimeout(hsHide, 150));
$("search").addEventListener("focus", () => { if (view === "home") hsRender(); });
$("search").addEventListener("keydown", e => { if (view !== "home") return; if (e.key === "Escape") hsHide(); if (e.key === "Enter") { const f = hsPop.querySelector("[data-hs]"); if (f) { e.preventDefault(); hsOpen(f.dataset.hs); } } });
$("search").oninput = () => { if (view === "home") { hsRender(); return; } render(); };
$("sort").onchange = render;
$("list").onclick = async e => {
  if (view === "calendar") { calClick(e); return; }
  if (view === "home") {
    const rm = e.target.closest("[data-recentmode]"); if (rm) { recentMode = rm.dataset.recentmode; try { localStorage.setItem("vault.recentmode", recentMode); } catch {} renderHome(); return; }
    if (e.target.closest("[data-cats-more]")) { catsExpanded = !catsExpanded; renderHome(); return; }
    const ho = e.target.closest("[data-home-occ]"); if (ho) { const f = calFindOcc(ho.dataset.homeOcc); if (f) { if (document.documentElement.classList.contains("is-app")) { calOpenPop(f.e, f); return; } setView("calendar"); calDate = cDayStart(f.s); if (calView === "month") calView = "week"; renderCalendar(); calOpenPop(f.e, f); } return; }
    if (e.target.closest("[data-home-search]")) { $("search").focus(); return; } if (e.target.closest("[data-home-new]")) { $("b-new-entry").click(); return; } if (e.target.closest("[data-home-gen]")) { $("b-generator").click(); return; }
    const dv = e.target.closest("[data-view]"); if (dv) { setView(dv.dataset.view); return; }
    const df = e.target.closest("[data-filter]"); if (df) { view = "vault"; filter = df.dataset.filter; setViewChrome("vault"); renderNav(); render(); scrollTo(0, 0); return; }
    const op = e.target.closest("[data-open]"); if (op) {
      const id = op.dataset.open, ent = entries.find(y => y.id === id); if (!ent) return;
      if (ent.type === "task") { setView("tasks"); return; }
      if (ent.type === "page") { view = "notes"; selectedId = id; noteMode = "preview"; setViewChrome("notes"); renderNav(); renderNotes(); $("v-vault").classList.add("show-detail"); $("detail").scrollTop = 0; return; }
      view = "vault"; filter = "all"; selectedId = id; setViewChrome("vault"); renderNav(); render(); clearForm(); showDetail(); $("v-vault").classList.add("show-detail"); $("detail").scrollTop = 0; return;
    }
    return;
  }
  if (view === "tasks") {
    const row = e.target.closest(".task-row"); if (!row) return;
    const x = tasksList().find(t => t.id === row.dataset.id); if (!x) return;
    if (e.target.closest("[data-task-toggle]")) { await taskToggle(x); }
    else if (e.target.closest("[data-task-rep]")) { await taskCycleRepeat(x); }
    else if (e.target.closest("[data-task-del]")) { x.deletedAt = Date.now(); await persist(); renderNav(); renderTasks(); }
    else if (e.target.closest("[data-task-pri]")) { x.priority = ((x.priority || 0) + 1) % 4; x.updated = Date.now(); await persist(); renderTasks(); }
    else if (e.target.closest("[data-task-cal]")) { const di = row.querySelector(".task-date"); di.showPicker ? di.showPicker() : di.focus(); }
    else if (e.target.closest(".task-text")) { startRenameTask(row, x); }
    return;
  }
  if (view === "notes") {
    if (e.target.closest("[data-new-note]")) { newNote(); return; }
    const r = e.target.closest(".note-row, .tile"); if (!r || !r.dataset.id) return;
    selectedId = r.dataset.id; $("v-vault").classList.add("show-detail"); $("detail").scrollTop = 0; renderNotes();
    return;
  }
  if (e.target.closest("[data-fix-weak]")) { $("b-audit").click(); return; }
  if (e.target.closest("[data-act-new]")) { clearForm(); if (filter === "t:loyalty") { formType = "loyalty"; applyTypeLabels(); } showForm(); return; }
  const r = e.target.closest(".g2-row, .rrow, .tile, .lc-tile, .deck-card"); if (!r || !r.dataset.id) return;
  if (e.target.closest("[data-copy-totp]")) { const xt = entries.find(y => y.id === r.dataset.id); const cfg = xt && parseTotp(xt.totp); if (cfg) totpCode(cfg).then(rr => { copySecret(rr.code); markUsed(xt); }); return; }
  if (e.target.closest("[data-copy-login]")) { const xi = entries.find(y => y.id === r.dataset.id); if (xi && xi.login) { copySecret(xi.login); markUsed(xi); } return; }
  if (e.target.closest("[data-copy-pass]")) { const xp = entries.find(y => y.id === r.dataset.id); if (xp && xp.pass) { copySecret(xp.pass); markUsed(xp); } return; }
  if (e.target.closest("[data-fav]")) { const xf = entries.find(y => y.id === r.dataset.id); if (xf) { xf.fav = !xf.fav; xf.updated = Date.now(); await persist(); renderNav(); render(); } return; }
  selectedId = r.dataset.id; clearForm(); showDetail();
  { const xs = entries.find(y => y.id === selectedId); if (xs && xs.type === "loyalty") markUsed(xs); } // карту открыли — значит, пользуются
  $("list").querySelectorAll(".g2-row, .rrow, .tile, .lc-tile").forEach(x => x.classList.toggle("active", x.dataset.id === selectedId));
  $("v-vault").classList.add("show-detail"); $("detail").scrollTop = 0;
};
const ib = (act, icon, label) => `<button type="button" class="ib" data-act="${act}" aria-label="${esc(label)}" title="${esc(label)}"><svg class="ic"><use href="#${icon}"/></svg></button>`;
function field(label, valueHtml, actions = "", cls = "") { return `<div class="d-pair ${cls}"><p class="d-label">${label}</p><div class="d-field ${cls}"><span>${valueHtml}</span>${actions}</div></div>`; }
function renderDetail() {
  const x = entries.find(y => y.id === selectedId), box = $("detail-view");
  if (!x) {
    box.innerHTML = `<div class="d-empty"><svg class="ic accent"><use href="#i-logo"/></svg><div>${entries.length ? T("Выберите запись слева", "Select an entry") : T("Добавьте первую запись — она будет зашифрована на этом устройстве.", "Add your first entry — it will be encrypted on this device.")}</div>${entries.length ? "" : `<button data-act="new">${T("+ Добавить", "+ Add")}</button>`}</div>`;
    return;
  }
  detailBlobUrls.forEach(u => URL.revokeObjectURL(u)); detailBlobUrls = [];
  const show = T("Показать", "Show"), copy = T("Скопировать", "Copy"), dots = '<span class="dots">••••••••••••</span>';
  const changed = new Date(x.updated || x.created).toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "long", year: "numeric" });
  let h = `<div class="d-head"><button class="ib back" data-detail-back aria-label="${T("Назад", "Back")}"><svg class="ic"><use href="#i-back"/></svg></button>
    <span class="ava">${esc(initial(x.title))}</span><div><h2 class="d-title">${esc(x.title)}</h2><span class="d-meta">${TYPE_NAME(x.type)} · ${T("Изменено ", "Changed ")}${changed}</span></div><!--dhact--></div>`;
  if (x.type === "loyalty" && x.f && x.f.num) {
    const svg = barcodeSvg(x.f.num, x.f.fmt);
    h += `<div class="lc-card" data-brand="${esc(x.title)}"><span class="lc-card-n">${esc(x.title)}</span>${x.f.holder ? `<span class="lc-card-h">${esc(x.f.holder)}</span>` : ""}</div>
      <button type="button" class="lc-code" data-act="lc-full" aria-label="${T("Показать на весь экран", "Show full screen")}">${svg || `<span class="lc-qr-note">${T("QR-код: покажите номер кассиру", "QR code: show the number to the cashier")}</span>`}<span class="lc-code-num mono">${esc(x.f.num)}</span></button>
      <p class="lc-hint">${T("Нажмите на штрихкод, чтобы открыть его крупно для кассы", "Tap the barcode to show it large at the checkout")}</p>`;
  }
  if (x.login) h += field(x.type === "card" ? T("Владелец", "Cardholder") : T("Логин", "Login"), esc(x.login), ib("copy-login", "i-copy", copy));
  if (x.type === "card" && x.number) {
    h += field(T("Номер карты", "Card number"), `<span data-secret="number">${esc(maskCard(x.number))}</span>`, ib("show", "i-eye", show) + ib("copy-number", "i-copy", copy));
    if (x.exp || x.cvv) h += `<div class="two">${x.exp ? `<div>${field(T("Срок", "Expiry"), esc(x.exp))}</div>` : ""}${x.cvv ? `<div>${field("CVV", `<span data-secret="cvv">•••</span>`)}</div>` : ""}</div>`;
  }
  if (x.pass) {
    const st = strength(x.pass);
    h += field(x.type === "card" ? "PIN" : T("Пароль", "Password"), `<span data-secret="pass">${dots}</span>`, ib("show", "i-eye", show) + ib("copy", "i-copy", copy));
    if (x.type !== "card") h += `<div class="d-strength"><span class="bar"><span data-s="${st.score}"></span></span>${st.label}</div>`;
  }
  const cfg = x.type === "login" && parseTotp(x.totp);
  if (cfg) h += field(T("Код 2FA", "2FA code"), `<span data-totp="${esc(x.id)}"><span class="totp-code code">··· ···</span></span>`, `<span class="totp-left left" data-totp-left></span>` + ib("copy-totp", "i-copy", copy));
  if (x.url) h += field(T("Сайт", "Website"), `<a data-act="open">${esc(x.url.replace(/^https?:\/\//, "").replace(/\/$/, ""))}</a>`, ib("open", "i-ext", T("Открыть", "Open")));
  (EXTRA[x.type] || []).forEach(f => {
    const v = (x.f || {})[f.k]; if (!v) return;
    if (f.s) h += field(exLabel(f), `<span data-secret="f:${f.k}">${dots}</span>`, ib("show", "i-eye", show) + ib("copy-f:" + f.k, "i-copy", copy), f.m ? "note" : "");
    else if (f.d) { const dt = new Date(v + "T12:00:00"), soon = f.k === "expires" && expiringSoon(x);
      h += field(exLabel(f), `<span${soon ? ' class="exp-soon"' : ""}>${esc(dt.toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "long", year: "numeric" }))}${soon ? (dt < Date.now() ? T(" · истёк", " · expired") : T(" · скоро истекает", " · expires soon")) : ""}</span>`); }
    else h += field(exLabel(f), esc(v), f.c ? ib("copy-f:" + f.k, "i-copy", copy) : "", (f.m ? "note " : "") + (f.mono ? "mono" : ""));
  });
  if (x.type === "card" && expiringSoon(x)) h += `<p class="trash-note">${expiryOf(x) < Date.now() ? T("Срок действия карты истёк.", "This card has expired.") : T("Срок действия карты скоро закончится.", "This card expires soon.")}</p>`;
  if (x.note) h += field(T("Заметки", "Notes"), esc(x.note), "", "note");
  (x.custom || []).forEach((c, i) => {
    if (c.s) h += field(esc(c.k), `<span data-secret="c:${i}">${dots}</span>`, ib("show", "i-eye", show) + ib("copy-c:" + i, "i-copy", copy));
    else h += field(esc(c.k), esc(c.v), ib("copy-c:" + i, "i-copy", copy));
  });
  if (x.att && x.att.length) {
    h += `<p class="d-label">${T("Вложения", "Attachments")}</p>`;
    x.att.forEach((a, i) => {
      const isImg = a.t && a.t.startsWith("image/");
      h += `<div class="d-field att-view">${isImg ? `<img class="att-img" src="${attBlobUrl(a)}" alt="${esc(a.n)}">` : `<span class="att-ic">${ci("clip")}</span>`}<span class="att-n">${esc(a.n)}</span><span class="att-s">${fmtSize(a.s)}</span>${ib("att:" + i, "i-copy", T("Скачать", "Download"))}</div>`;
    });
  }
  if (x.history && x.history.length) h += `<details class="hist"><summary>${T("История паролей", "Password history")} (${x.history.length})</summary>` +
    x.history.map((hh, i) => `<div class="d-field"><span data-secret="h:${i}">${dots}</span><small>${esc(new Date(hh.at).toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU"))}</small>${ib("show", "i-eye", show)}${ib("copy-h:" + i, "i-copy", copy)}</div>`).join("") + `</details>`;
  if (x.category) h += `<span class="d-tag">${esc(x.category)}</span>`;
  if (x.deletedAt) {
    h += `<p class="trash-note">${T("Запись в корзине. Она удалится навсегда ", "This entry is in the trash. It will be deleted for good on ")}${new Date(x.deletedAt + TRASH_DAYS * 864e5).toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "long" })}.</p>` +
      `<div class="d-btns"><button data-act="restore">${T("Восстановить", "Restore")}</button><button class="danger" data-act="purge">${T("Удалить навсегда", "Delete forever")}</button></div>`;
  } else {
  h = h.replace("<!--dhact-->", `<div class="d-hact"><button class="ghost" data-act="edit">${T("Изменить", "Edit")}</button>${x.pass && x.type !== "card" ? `<button class="g2-primary" data-act="copypass">${T("Копировать пароль", "Copy password")}</button>` : ""}</div>`);
  h += `<div class="d-btns"><button class="ghost" data-act="share">${T("Поделиться", "Share")}</button><button class="ghost" data-act="fav">${x.fav ? (document.documentElement.classList.contains("is-ios") ? T("Убрать ★", "Unfavorite") : T("Убрать из избранного", "Unfavorite")) : T("В избранное", "Favorite")}</button><button class="danger" data-act="del">${T("В корзину", "Move to trash")}</button></div>`;
  }
  const cp = $("copied"); $("detail").appendChild(cp); cp.classList.add("hidden");
  box.innerHTML = h;
  // таймер TOTP пишет в .code и .left: привязываем элемент обратного отсчёта
  const t = box.querySelector("[data-totp]"); if (t) { t.appendChild(box.querySelector("[data-totp-left]")); }
  paintBrands(box);
  tickTotp();
}
function decryptInto(el, text) {
  el.innerHTML = ""; el.classList.add("revealed");
  [...text].forEach((ch, i) => { const sp = document.createElement("span"); sp.className = "dc"; sp.textContent = ch; sp.style.animationDelay = Math.min(i, 24) * 0.05 + "s"; el.appendChild(sp); });
}
async function copySecret(text) {
  try { await navigator.clipboard.writeText(text); } catch { toast(T("Не удалось скопировать", "Copy failed")); return; }
  const box = $("copied"), tm = $("copy-timer");
  if (!$("v-vault").classList.contains("hidden") && !$("detail-view").classList.contains("hidden")) {
    // плашка с таймером над карточкой
    $("detail-view").querySelector(".d-head")?.after(box);
    box.classList.remove("hidden"); tm.classList.remove("run"); void tm.getBoundingClientRect(); tm.classList.add("run");
  } else toast(T("Скопировано. Буфер очистится через 30 с", "Copied. Clipboard clears in 30 s"));
  clearTimeout(copySecret.t);
  copySecret.t = setTimeout(() => { navigator.clipboard.writeText("").catch(() => {}); box.classList.add("hidden"); tm.classList.remove("run"); }, 30000);
}
async function markUsed(x) { x.used = Date.now(); await persist(); }
$("detail-view").onclick = async e => {
  const btn = e.target.closest("[data-act]"); if (!btn) return;
  const act = btn.dataset.act;
  if (act === "new") { clearForm(); showForm(); return; }
  const x = entries.find(y => y.id === selectedId); if (!x) return;
  if (act === "copypass") { if (x.pass) { copySecret(x.pass); markUsed(x); } return; }
  if (act === "show") {
    const box = btn.closest(".d-field"), s = box.querySelector("[data-secret]");
    const open = s.dataset.open === "1"; s.dataset.open = open ? "" : "1";
    if (s.dataset.secret === "pass") { if (open) s.innerHTML = '<span class="dots">••••••••••••</span>'; else decryptInto(s, x.pass); }
    const sk = s.dataset.secret;
    if (sk.startsWith("f:") || sk.startsWith("h:") || sk.startsWith("c:")) {
      const val = sk.startsWith("f:") ? (x.f || {})[sk.slice(2)] : sk.startsWith("h:") ? x.history[+sk.slice(2)].pass : (x.custom || [])[+sk.slice(2)].v;
      if (open) s.innerHTML = '<span class="dots">••••••••••••</span>'; else decryptInto(s, val);
    }
    if (s.dataset.secret === "number") {
      if (open) s.textContent = maskCard(x.number); else decryptInto(s, x.number);
      const c = $("detail-view").querySelector('[data-secret="cvv"]'); if (c) c.textContent = open ? "•••" : x.cvv;
    }
  }
  if (act === "copy") { await copySecret(x.pass); markUsed(x); }
  if (act === "copy-login") await copySecret(x.login);
  if (act.startsWith("copy-f:")) { await copySecret((x.f || {})[act.slice(7)]); markUsed(x); }
  if (act.startsWith("copy-h:")) await copySecret(x.history[+act.slice(7)].pass);
  if (act.startsWith("att:")) attDownload(x.att[+act.slice(4)]);
  if (act === "share") return shareFlow(x);
  if (act.startsWith("copy-c:")) { await copySecret((x.custom || [])[+act.slice(7)].v); markUsed(x); }
  if (act === "restore") { delete x.deletedAt; await persist(); filter = "all"; renderNav(); render(); toast(T("Запись восстановлена", "Entry restored")); }
  if (act === "purge" && await confirmBox(T("Удалить «", "Delete “") + x.title + T("» навсегда? Это нельзя отменить.", "” forever? This cannot be undone."), T("Удалить навсегда", "Delete forever"), true)) {
    entries = entries.filter(y => y !== x); selectedId = null; await persist(); renderNav(); render(); $("v-vault").classList.remove("show-detail");
  }
  if (act === "copy-number") await copySecret(x.number.replace(/\s/g, ""));
  if (act === "copy-totp") { const r = await totpCode(parseTotp(x.totp)); await copySecret(r.code); markUsed(x); }
  if (act === "open") { const u = safeUrl(x.url); if (u) { openExternal(u); markUsed(x); } }
  if (act === "fav") { x.fav = !x.fav; await persist(); renderNav(); render(); }
  if (act === "edit") startEdit(x);
  if (act === "lc-full") { showBarcodeFull(x); markUsed(x); return; }
  if (act === "del") {
    x.deletedAt = Date.now(); selectedId = null; await persist(); renderNav(); render(); $("v-vault").classList.remove("show-detail");
    toast(T("Перемещено в корзину на 30 дней", "Moved to trash for 30 days"));
  }
};

function openVaultView() {
  const s = store.get();
  $("vault-name").textContent = s.name || T("Профиль", "Profile");
  $("vault-avatar").textContent = initial(s.name);
  view = "home"; setViewChrome("home");
  if (typeof calScheduleNative === "function") calScheduleNative();
  clearForm(); $("form-card").classList.add("hidden"); $("detail-view").classList.remove("hidden"); $("note-editor").classList.add("hidden"); $("v-vault").classList.remove("show-detail");
  if (purgeTrash()) persist();
  renderNav(); render(); show("vault"); lastAct = Date.now(); hiddenAt = 0; resetIdle();
  if (pendingDeepView) { const v = pendingDeepView; pendingDeepView = null; setView(v); } // открыли из виджета
}

/* ---------------- Заметки и Задачи (воркспейс в стиле Notion) ---------------- */
function setViewChrome(v) {
  $("b-new-entry").textContent = v === "notes" ? T("+ Заметка", "+ Note") : v === "tasks" ? T("+ Задача", "+ Task") : v === "calendar" ? T("+ Событие", "+ Event") : T("+ Добавить", "+ Add");
  $("sort").classList.toggle("hidden", v !== "vault");
  $("search").placeholder = v === "notes" ? T("Поиск заметок", "Search notes") : v === "tasks" ? T("Поиск задач", "Search tasks") : v === "calendar" ? T("Поиск событий", "Search events") : T("Поиск по хранилищу", "Search the vault");
  const head = $("ws-head"); if (head) head.classList.toggle("hidden", !(v === "notes" || v === "tasks"));
  const vc = $("vault-chips"); if (vc) vc.classList.toggle("hidden", v !== "vault");
  if (v !== "notes") $("list").classList.remove("tiles-mode"); // плитки — только у заметок, иначе календарь/задачи сжимаются в одну колонку
  const vv = $("v-vault"); if (vv) { vv.classList.remove("ws-notes", "ws-tasks", "ws-home", "ws-cal", "ws-vault"); if (v === "vault") vv.classList.add("ws-vault"); if (v === "calendar") vv.classList.add("ws-cal"); if (v === "notes") vv.classList.add("ws-notes"); else if (v === "tasks") vv.classList.add("ws-tasks"); else if (v === "home") vv.classList.add("ws-home"); }
}
function setView(v) {
  if (view === "notes" && v !== "notes" && entries.some(x => isBlankDraft(x) || x.draft)) { const leave = async () => { try { saveNote.cancel(); await saveNoteCore(); } catch {} return dropBlankNotes(null, true); }; leave().then(ok => { if (ok) renderNav(); }).catch(() => {}); }
  view = v; selectedId = null; $("search").value = ""; setViewChrome(v);
  if (v !== "vault") { $("detail-view").classList.add("hidden"); $("form-card").classList.add("hidden"); }
  renderNav(); render();
}
/* Hero-панель раздела в стиле «Дизайн 34»: светлая карточка, крупный заголовок, чипы */
let taskFilter = "all";
function wsHero(title, sub, chips) {
  const h = $("ws-head"); if (!h) return;
  h.innerHTML = `<section class="g2-hero"><div class="g2-hero-top"><div class="g2-hero-l"><span class="g2-sub">${sub}</span><h1 class="g2-h1">${title}</h1></div></div>${chips ? `<div class="g2-pills ws-chips">${chips}</div>` : ""}</section>`;
}
$("ws-head") && $("ws-head").addEventListener("click", e => {
  const lm = e.target.closest("[data-listmode]"); if (lm) { listMode = lm.dataset.listmode; try { localStorage.setItem("vault.listmode", listMode); } catch {} render(); return; }
  const nm = e.target.closest("[data-notesmode]"); if (nm) { notesViewMode = nm.dataset.notesmode; try { localStorage.setItem("vault.notesmode", notesViewMode); } catch {} renderNotes(); return; }
  const df = e.target.closest("[data-filter]"); if (df) { filter = df.dataset.filter; renderNav(); render(); scrollTo(0, 0); return; }
  const c = e.target.closest("[data-task-filter]"); if (!c) return;
  taskFilter = c.dataset.taskFilter; renderTasks();
});
try { const lm = localStorage.getItem("vault.listmode"); if (lm) listMode = lm; const rm = localStorage.getItem("vault.recentmode"); if (rm) recentMode = rm; const nm = localStorage.getItem("vault.notesmode"); if (nm) notesViewMode = nm; } catch {}
/* ---------------- Домашний экран «Обзор» (стиль 34) ---------------- */
function greet() { const h = new Date().getHours(); return h < 6 ? T("Доброй ночи", "Good night") : h < 12 ? T("Доброе утро", "Good morning") : h < 18 ? T("Добрый день", "Good afternoon") : T("Добрый вечер", "Good evening"); }
function relTime(ts) { if (!ts) return ""; const d = new Date(ts), now = new Date(); if (d.toDateString() === now.toDateString()) return T("сегодня", "today"); if (d.toDateString() === new Date(now - 864e5).toDateString()) return T("вчера", "yesterday"); return d.toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "short" }); }
function scoreData() {
  const wp = live().filter(x => x.pass && x.type !== "card");
  const c = {}; wp.forEach(x => c[x.pass] = (c[x.pass] || 0) + 1);
  const weak = wp.filter(x => strength(x.pass).score < 3), reused = wp.filter(x => c[x.pass] > 1);
  const oldp = wp.filter(x => Date.now() - (x.pwChanged || x.created) > 365 * 864e5), leaked = wp.filter(x => (breached.get(x.id) || 0) > 0);
  const bad = new Set([...weak, ...reused, ...oldp, ...leaked]).size;
  return { score: wp.length ? Math.round(100 * (1 - bad / wp.length)) : 100, total: pwEntries().length, weak: weak.length, leaked: leaked.length };
}
function renderHome() {
  $("note-editor").classList.add("hidden"); $("detail-view").classList.add("hidden"); $("form-card").classList.add("hidden"); $("v-vault").classList.remove("show-detail");
  const s = store.get(), d = scoreData(), L = live();
  const dateStr = new Date().toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { weekday: "long", day: "numeric", month: "long" });
  const name = (s.name || "").trim();
  const cnt = t => L.filter(x => x.type === t).length;
  // 4 основных плитки + остальные (типы с записями, пользовательские категории) под стрелкой
  const mainCats = [
    { n: T("Пароли", "Passwords"), k: pwEntries().length, f: "all" },
    { n: T("Скидочные карты", "Loyalty cards"), k: cnt("loyalty"), f: "t:loyalty" },
    { n: T("Заметки", "Notes"), k: notesList().length, v: "notes" },
    { n: T("Задачи", "Tasks"), k: tasksList().filter(t => !t.done).length, v: "tasks" },
    { n: T("Календарь", "Calendar"), k: eventsList().length, v: "calendar" }
  ];
  const moreCats = [];
  [["login", T("Логины", "Logins")], ["card", T("Карты", "Cards")], ["wifi", "Wi-Fi"], ["doc", T("Документы", "Documents")], ["crypto", T("Крипто", "Crypto")], ["key", T("Ключи", "Keys")], ["bank", T("Счета", "Accounts")], ["contact", T("Контакты", "Contacts")]].forEach(([t, label]) => { const c = cnt(t); if (c) moreCats.push({ n: label, k: c, f: "t:" + t }); });
  [...new Set(L.map(x => x.category).filter(Boolean))].forEach(cat => moreCats.push({ n: cat, k: L.filter(x => x.category === cat).length, f: "c:" + cat }));
  moreCats.push({ n: T("Корзина", "Trash"), k: entries.filter(x => x.deletedAt).length, f: "trash" });
  const shapes = ["40% 60% 50% 50%", "60% 40% 30% 70%", "50% 50% 60% 40%", "35% 65% 45% 55%", "55% 45% 40% 60%", "45% 55% 65% 35%"];
  const catTile = (c, i) => `<a class="dash-cat" ${c.v ? `data-view="${c.v}"` : `data-filter="${esc(c.f)}"`}><span class="dash-cat-blob sh${i % shapes.length}"></span><span class="dash-cat-top"><span class="dash-cat-n">${esc(c.n)}</span><span class="dash-cat-k">${c.k} ${T("шт.", "items")}</span></span><span class="dash-cat-go">›</span></a>`;
  const catHtml = (catsExpanded ? mainCats.concat(moreCats) : mainCats).map(catTile).join("");
  const catsHead = `<div class="dash-cats-head"><h2 class="dash-h2">${T("Категории", "Categories")}</h2>${moreCats.length ? `<button class="cats-more${catsExpanded ? " open" : ""}" data-cats-more>${catsExpanded ? T("Свернуть", "Collapse") : T("Ещё", "More") + " " + moreCats.length}<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>` : ""}</div>`;
  const recent = L.filter(x => x.used || x.updated !== x.created).sort((a, b) => Math.max(b.used || 0, b.updated) - Math.max(a.used || 0, a.updated)).slice(0, 5);
  const tLabel = x => x.type === "page" ? T("Заметка", "Note") : x.type === "task" ? T("Задача", "Task") : TYPE_NAME(x.type);
  const recentHtml = recent.length ? recent.map(x => `<a class="dash-rec" data-open="${esc(x.id)}"><span class="dash-rec-ava">${esc(initial(x.title))}</span><span class="dash-rec-n">${esc(x.title)}</span><span class="dash-rec-u">${esc(subline(x))}</span><span class="dash-rec-t">${esc(relTime(Math.max(x.used || 0, x.updated)))}</span></a>`).join("") : `<div class="dash-empty">${T("Пока пусто", "Nothing yet")}</div>`;
  const recentTiles = recent.length ? recent.map(x => { const sg = strengthTag(x); return `<a class="tile" data-open="${esc(x.id)}"><span class="tile-glow${sg.cls === "weak" ? " warn" : ""}"></span><span class="tile-top"><span class="tile-ava">${esc(initial(x.title))}</span><span class="tile-type">${esc(tLabel(x))}</span></span><span class="tile-mid"><span class="tile-n">${esc(x.title)}</span><span class="tile-u">${esc(subline(x))}</span></span><span class="tile-bot">${sg.label ? `<span class="pill-str ${sg.cls}">${sg.label}</span>` : "<span></span>"}<span class="tile-d">${esc(relTime(Math.max(x.used || 0, x.updated)))}</span></span></a>`; }).join("") : `<div class="dash-empty">${T("Пока пусто", "Nothing yet")}</div>`;
  const recentBlock = `<div class="dash-recent-head"><h2 class="dash-h2">${T("Недавние", "Recent")}</h2><div class="rec-toggle sm"><button class="rec-seg${recentMode === "list" ? " on" : ""}" data-recentmode="list">${T("Список", "List")}</button><button class="rec-seg${recentMode === "tiles" ? " on" : ""}" data-recentmode="tiles">${T("Плитка", "Tiles")}</button></div></div>` + (recentMode === "tiles" ? `<div class="rec-tiles-grid">${recentTiles}</div>` : `<div class="dash-recent">${recentHtml}</div>`);
  const door = svDoor("g2-door-in");
  const now = new Date();
  const occ = typeof occInRangeAll === "function" ? occInRangeAll(now, cAddDays(cDayStart(now), 2)).sort((a, b) => a.s - b.s).slice(0, 3) : [];
  const tm = dt => dt.toLocaleTimeString(lang === "en" ? "en-GB" : "ru-RU", { hour: "2-digit", minute: "2-digit" });
  const agenda = occ.map(o => `<button type="button" class="g2-ag" data-home-occ="${esc(occKey(o))}"><span class="g2-ag-t"><span>${esc(o.e.title || T("Без названия", "(No title)"))}</span><i>${T("событие", "event")}</i></span><span class="g2-ag-v">${cSameDay(o.s, now) ? (o.e.allDay ? T("весь день", "all day") : tm(o.s)) : T("завтра", "tomorrow")}</span></button>`)
    .concat(tasksList().filter(x => !x.done).slice(0, (document.documentElement.classList.contains("is-ios") ? 7 : 4) - Math.min(occ.length, 3)).map(x => `<button type="button" class="g2-ag g2-ag-task pri-${x.priority || 0}" data-home-task="${esc(x.id)}"><span class="g2-ag-chk" data-home-done title="${T("Отметить выполненной", "Mark done")}"></span><span class="g2-ag-t"><span>${esc(x.title || "")}</span><i${x.due && x.due < new Date().toISOString().slice(0, 10) ? ' class="late"' : ""}>${x.due ? T("до ", "by ") + new Date(x.due + "T12:00").toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "short" }) : T("задача", "task")}</i></span><span class="g2-ag-v">›</span></button>`)).join("")
    || `<div class="g2-ag-empty">${T("На сегодня ничего не запланировано", "Nothing planned for today")}</div>`;
  const agMore = document.documentElement.classList.contains("is-ios") ? Math.max(0, tasksList().filter(x => !x.done).length - (7 - Math.min(occ.length, 3))) : 0;
  const calendarAgenda = occ.length ? occ.slice(0, 2).map(o => `<button type="button" class="g2-cal-event" data-home-occ="${esc(occKey(o))}"><span>${esc(o.e.title || T("Без названия", "(No title)"))}</span><small>${cSameDay(o.s, now) ? (o.e.allDay ? T("весь день", "all day") : tm(o.s)) : T("завтра", "tomorrow")}</small></button>`).join("") : `<div class="g2-cal-empty">${T("Нет ближайших событий", "No upcoming events")}</div>`;
  const ic = p => `<i class="g2-tile-i"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${p}</svg></i>`;
  const pc = p => Math.max(0, Math.min(10, Math.round(p / 10)));
  const tile = (k, v, attr, warn, sub, icon, pct, lbl) => `<a class="g2-tile${warn ? " warn" : ""}" ${attr}><span class="g2-tile-h"><span>${k}</span>${icon}</span><b>${v}</b>${sub ? `<small class="g2-tile-s">${sub}</small>` : ""}<span class="g2-tile-bar"><em class="g2-p${pc(pct)}"></em></span><small class="g2-tile-m">${lbl}</small></a>`;
  const nm = a => a.map(x => esc(x.title || T("Без названия", "Untitled"))).join(", ");
  const pwL = pwEntries(), weakL = L.filter(x => attentionSet().has(x.id));
  const lastNote = notesList().slice().sort((a, b) => b.updated - a.updated)[0];
  const openT = tasksList().filter(x => !x.done);
  const subPw = pwL.length ? `${T("Последний", "Latest")}: ${nm(pwL.slice().sort((a, b) => b.created - a.created).slice(0, 1))}` : T("Добавьте первый пароль", "Add your first password");
  const subWeak = weakL.length ? nm(weakL.slice(0, 3)) : T("Все пароли в порядке", "All passwords are fine");
  const subNote = lastNote ? `${T("Последняя", "Latest")}: ${nm([lastNote])}` : T("Заметок пока нет", "No notes yet");
  const subTask = openT.length ? `${T("Дальше", "Next")}: ${nm(openT.slice(0, 1))}` : T("Всё сделано", "All done");
  const allT = tasksList(), doneT = allT.length - openT.length;
  const pwN = pwL.length, notesN = notesList().length, wk = Date.now() - 7 * 864e5;
  const notesWk = notesList().filter(x => (x.updated || 0) > wk).length;
  const pStrong = pwN ? Math.round((pwN - Math.min(d.weak, pwN)) / pwN * 100) : 0, pWeak = pwN ? Math.round(Math.min(d.weak, pwN) / pwN * 100) : 0;
  const pNotes = notesN ? Math.round(notesWk / notesN * 100) : 0, pTasks = allT.length ? Math.round(doneT / allT.length * 100) : 0;
  const words = n => T(plural(n, "запись", "записи", "записей"), n === 1 ? "entry" : "entries");
  $("list").innerHTML = backupBannerHtml() + `
    <section class="g2-home">
      <div class="g2-home-top">
        <div class="g2-hero-l"><span class="g2-sub">${esc(dateStr)}</span><h1 class="g2-h1 g2-greet">${esc(greet())}${name ? ",<br>" + esc(name) : ""}</h1></div>
        <div class="g2-prot"><span>${T("Защита", "Protection")}</span><b>${d.score}%</b></div>
        <span class="g2-hero-door" aria-hidden="true">${svDoor("g2-door-hero")}</span>
      </div>
      <div class="g2-home-grid">
        <a class="g2-vaultcard" data-filter="all">${door}<span class="g2-vc-txt"><span class="g2-vc-badge"><i></i>${T("Заперт · шифрование на устройстве", "Locked · on-device encryption")}</span><span class="g2-vc-main"><span class="g2-sub">${T("Сейф", "Vault")}</span><b>${d.total}</b><span class="g2-vc-s">${words(d.total)} · ${T("всё зашифровано", "all encrypted")}</span></span><span class="g2-vc-stats"><span><em>${pwEntries().length}</em>${T("паролей", "passwords")}</span><span><em>${d.score}%</em>${T("надёжность", "strength")}</span><span${d.weak ? ' class="w"' : ""}><em>${d.weak}</em>${T("стоит обновить", "to update")}</span></span><span class="g2-vc-meter"><i class="p${Math.round(d.score / 10)}"></i></span><span class="g2-vc-cta">${T("Открыть сейф", "Open vault")} →</span></span></a>
        <div class="g2-card g2-today"><div class="g2-card-h"><span class="g2-sub">${T("Сегодня", "Today")}</span><button type="button" class="g2-link" data-view="calendar">${T("Календарь", "Calendar")} ›</button></div>${agenda}${agMore ? `<button type="button" class="g2-ag g2-ag-more" data-view="calendar"><span class="g2-ag-t"><span>${T("Ещё ", "")}${agMore}${T(" в Плане", " more in Plan")}</span></span><span class="g2-ag-v">›</span></button>` : ""}</div>
        <div class="g2-card g2-calendar"><div class="g2-card-h"><span class="g2-sub">${T("Календарь", "Calendar")}</span><button type="button" class="g2-link" data-view="calendar">${T("Открыть", "Open")} ›</button></div><div class="g2-cal-date">${now.toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { weekday:"long", day:"numeric", month:"long" })}</div>${calendarAgenda}</div>
      </div>
      <div class="g2-tiles">
        ${tile(T("Пароли", "Passwords"), pwN, 'data-filter="all"', false, subPw, ic('<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M15 8l2 2"/>'), pStrong, `${pStrong}% ${T("надёжных", "strong")}`)}
        ${tile(T("Стоит обновить", "Need update"), d.weak, 'data-filter="attention"', d.weak > 0, subWeak, ic('<path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17h.01"/>'), pWeak, `${pWeak}% ${T("от всех паролей", "of all passwords")}`)}
        ${tile(T("Заметки", "Notes"), notesN, 'data-view="notes"', false, subNote, ic('<path d="M6 3h9l4 4v14H6z"/><path d="M9 12h7M9 16h5"/>'), pNotes, `${notesWk} ${T("изменено за неделю", "edited this week")}`)}
        ${tile(T("Задачи", "Tasks"), openT.length, 'data-view="tasks"', false, subTask, ic('<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8.5 12l2.5 2.5 4.5-5"/>'), pTasks, `${doneT} ${T("из", "of")} ${allT.length} ${T("выполнено", "done")}`)}
      </div>
      ${recent.length ? `<div class="g2-card g2-recent"><div class="g2-card-h"><span class="g2-sub">${T("Недавние", "Recent")}</span></div>${recent.map(x => `<a class="g2-row" data-open="${esc(x.id)}"><span class="g2-ava">${esc(initial(x.title))}</span><span class="g2-t"><span class="g2-n">${esc(x.title)}</span><span class="g2-u">${esc(subline(x))}</span></span><span class="g2-d">${esc(relTime(Math.max(x.used || 0, x.updated)))}</span></a>`).join("")}</div>` : ""}
    </section>`;
}
/* Markdown для заметок — в md.js (mdToHtml, mdInline, mdTasks, mdToggleTask, mdTags, mdLinks) */
/* Заметки — тип "page": заголовок + текст (Markdown), автосохранение, режимы правки/просмотра */
let noteMode = "preview";
// Текст заметки без разметки — для строки под названием: галочки знаком, дефисы внутри слов на месте
const notePlain = b => String(b || "").split("\n").map(l => l.replace(/^\s*(?:[-*+]|\d+[.)])\s+\[[xXхХ]\]\s*/, "✓ ").replace(/^\s*(?:[-*+]|\d+[.)])\s+\[ ?\]\s*/, "○ ").replace(/^\s*(?:#{1,6}|>|[-*+])\s+/, "").replace(/[*`\[\]]/g, "")).join(" ").replace(/\s+/g, " ").trim();
function renderNotes() {
  const all = notesList(), q = $("search").value.toLowerCase();
  const list = notesFilter(all.filter(x => (x.title + " " + (x.body || "") + " " + (x.folder || "")).toLowerCase().includes(q))).sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updated - a.updated);
  if (!list.some(x => x.id === selectedId) && !(curNote() || {}).draft) selectedId = null;
  // запись выбирается кликом — модалка не открывается автоматически
  const cnt = all.length + " " + T(plural(all.length, "заметка", "заметки", "заметок"), all.length === 1 ? "note" : "notes");
  $("list-count").textContent = cnt;
  const toggle = `<div class="rec-toggle sm"><button class="rec-seg${notesViewMode === "list" ? " on" : ""}" data-notesmode="list">${T("Список", "List")}</button><button class="rec-seg${notesViewMode === "tiles" ? " on" : ""}" data-notesmode="tiles">${T("Плитка", "Tiles")}</button></div>`;
  wsHero(T("Заметки", "Notes"), all.length ? cnt : T("Зашифрованы на устройстве", "Encrypted on device"), toggle);
  notesChipsRender(all);
  const preview = x => esc(notePlain(x.body).slice(0, 70)) || T("Пустая заметка", "Empty note");
  $("list").classList.toggle("tiles-mode", notesViewMode === "tiles");
  if (!list.length) { $("list").innerHTML = `<div class="empty">${all.length ? T("Ничего не найдено", "Nothing found") : T("Заметок пока нет. Нажмите «+ Заметка».", "No notes yet. Click “+ Note”.")}</div>`; renderNoteEditor(); return; }
  if (notesViewMode === "tiles") {
    $("list").innerHTML = list.map(x => `<a class="tile${x.id === selectedId ? " active" : ""}" data-id="${esc(x.id)}"><span class="tile-glow"></span><span class="tile-top"><span class="tile-ava">${esc(initial(x.title || "?"))}</span><span class="tile-type">${T("Заметка", "Note")}</span></span><span class="tile-mid"><span class="tile-n">${esc(x.title || T("Без названия", "Untitled"))}</span><span class="tile-u">${preview(x)}</span></span><span class="tile-bot"><span></span><span class="tile-d">${esc(relTime(x.updated))}</span></span></a>`).join("") + `<button class="tile tile-new" data-new-note><span class="tile-plus">+</span>${T("Новая заметка", "New note")}</button>`;
  } else {
    $("list").innerHTML = list.map(x => `
    <div class="note-row${x.id === selectedId ? " active" : ""}" data-id="${esc(x.id)}">
      <b>${x.pinned ? `<span class="ico-in">${ci("pinmark")}</span>` : ""}${esc(x.title || T("Без названия", "Untitled"))}</b>
      <small>${preview(x)}</small>${noteRowMeta(x)}
    </div>`).join("");
  }
  renderNoteEditor();
}
// Пустая заметка, которую создали и закрыли, ничего не написав, не должна оставаться в списке.
// Убираем только «нетронутые» черновики: без названия, текста и файлов, ни разу не изменённые.
const isBlankDraft = x => x.type === "page" && !x.deletedAt && !(x.title || "").trim() && !(x.body || "").trim() && !(x.att && x.att.length) && (x.updated || 0) === (x.created || 0);
async function dropBlankNotes(keepId, leaving) {
  // Пустые черновики убираем; черновик С ТЕКСТОМ, который закрыли не через «Готово» (ушли на другую вкладку и т. п.), — сохраняем как обычную заметку
  let fin = 0; const openId = keepId || (!leaving && $("v-vault").classList.contains("show-detail") ? selectedId : null);
  entries.forEach(x => { if (x.type === "page" && x.draft && x.id !== openId && !isBlankDraft(x) && ((x.title || "").trim() || (x.body || "").trim() || (x.att && x.att.length))) { delete x.draft; x.updated = Date.now(); fin++; } });
  const before = entries.length;
  entries = entries.filter(x => !(x.type === "page" && (isBlankDraft(x) || (x.draft && !(x.title || "").trim() && !(x.body || "").trim()))) || x.id === openId);
  if (entries.length === before && !fin) return false;
  if (selectedId && !entries.some(x => x.id === selectedId)) selectedId = null;
  await persist(); return true;
}
async function newNote() {
  await dropBlankNotes();
  const now = Date.now(), id = b64(rand(9));
  entries.push({ type: "page", id, title: "", body: "", created: now, updated: now, draft: true, folder: notesFolderSel && notesFolderSel !== "*" ? notesFolderSel : "" });
  selectedId = id; noteMode = "edit"; await persist(); renderNav(); renderNotes();
  $("v-vault").classList.add("show-detail"); setTimeout(() => $("note-title") && $("note-title").focus(), 60);
}
async function saveNoteCore() {
  const x = curNote(); if (!x) return;
  const nt = $("note-title") ? $("note-title").value : x.title, nb = $("note-body") ? $("note-body").value : x.body;
  if (nt === x.title && nb === x.body) return; // ничего не поменялось
  notePushHistory(x);
  x.title = nt; x.body = nb;
  x.updated = Date.now(); await persist();
  const b = $("list").querySelector(`.note-row[data-id="${CSS.escape(selectedId)}"] b`); if (b) b.textContent = x.title || T("Без названия", "Untitled");
  const st = $("note-saved"); if (st) st.textContent = T("Сохранено", "Saved");
}
const saveNote = debounce(saveNoteCore, 400);
// Нажали мимо окна заметки (или Esc): если текст меняли — спрашиваем, сбросить ли его. «Да» — откат (новая заметка исчезает), «Нет» — остаёмся.
let noteSnap = null;
async function noteDismiss() {
  const x = curNote();
  const close = async () => { noteSnap = null; $("v-vault").classList.remove("show-detail"); await dropBlankNotes(); renderNav(); renderNotes(); };
  if (!x) return close();
  const nt = $("note-title") ? $("note-title").value : x.title, nb = $("note-body") ? $("note-body").value : x.body;
  const s = noteSnap && noteSnap.id === x.id ? noteSnap : { title: x.title || "", body: x.body || "" };
  const changed = (nt || "") !== s.title || (nb || "") !== s.body;
  if (!changed && !x.draft) return close();
  if (changed) {
    const ok = await modal(T("Вы точно хотите сбросить текст?", "Discard your text?"), [[T("Да", "Yes"), true, "danger"], [T("Нет", "No"), false, "ghost"]]);
    if (!ok) return;
  }
  if (saveNote.cancel) saveNote.cancel();
  if (x.draft) entries = entries.filter(y => y.id !== x.id);
  else if (changed) { x.title = s.title; x.body = s.body; }
  if (selectedId === x.id && x.draft) selectedId = null;
  await persist(); return close();
}
function renderNoteEditor() {
  { const x = curNote(); if (x && (!noteSnap || noteSnap.id !== x.id)) noteSnap = { id: x.id, title: x.title || "", body: x.body || "" }; }
  const ed = $("note-editor"); ed.classList.remove("hidden");
  $("detail-view").classList.add("hidden"); $("form-card").classList.add("hidden");
  const x = curNote();
  if (!x && notesViewMode === "tiles") $("v-vault").classList.remove("show-detail"); // плитки: без выбранной заметки пустое окно не показываем
  if (!x) { ed.innerHTML = `<div class="d-empty"><svg class="ic accent"><use href="#i-logo"/></svg><div>${notesList().length ? T("Выберите заметку слева", "Select a note") : T("Создайте первую заметку — она будет зашифрована.", "Create your first note — it will be encrypted.")}</div>${notesList().length ? "" : `<button data-new-note>${T("+ Заметка", "+ Note")}</button>`}</div>`; return; }
  const edit = noteMode === "edit";
  ed.innerHTML = `<div class="note-ed">
    <div class="note-bar">
      <button class="ib back" data-note-back aria-label="${T("Назад", "Back")}"><svg class="ic"><use href="#i-back"/></svg></button>
      <div class="note-modes"><button class="seg${edit ? " on" : ""}" data-note-mode="edit">${T("Правка", "Edit")}</button><button class="seg${edit ? "" : " on"}" data-note-mode="preview">${T("Просмотр", "Preview")}</button></div>
      <button class="seg-done" data-note-done>${T("Готово", "Done")}</button>${noteBarExtra(x)}<button class="ib danger-text" data-note-del>${T("Удалить", "Delete")}</button>
    </div>
    <input id="note-title" class="note-title" maxlength="120" autocomplete="off" spellcheck="false" placeholder="${T("Без названия", "Untitled")}">
    ${noteMetaRow(x)}
    ${edit ? `<textarea id="note-body" class="note-body" placeholder="${T("Пишите здесь… Поддерживается Markdown: # заголовок, **жирный**, - список, - [ ] задача", "Write here… Markdown supported: # heading, **bold**, - list, - [ ] task")}" spellcheck="true"></textarea>`
      : `<div class="note-view md" id="note-view">${mdToHtml(x.body, { noteExists: noteByTitle }) || `<p class="muted">${T("Пусто. Нажмите «Правка».", "Empty. Click “Edit”.")}</p>`}</div>`}
    <div class="note-att">
      ${(x.att || []).map((a, i) => { const img = a.t && a.t.startsWith("image/") && a.t !== "image/svg+xml"; return `<div class="att-row${img ? " att-img" : ""}">${img ? `<img class="att-thumb" src="${attBlobUrl(a)}" alt="" data-note-att-view="${i}">` : `<span class="att-ic">${ci("clip")}</span>`}<span class="att-n"${img ? ` data-note-att-view="${i}"` : ""}>${esc(a.n)}</span><span class="att-s">${fmtSize(a.s)}</span><button class="ib" type="button" data-note-att-dl="${i}" title="${T("Скачать", "Download")}"><svg class="ic" viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 19h14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button><button class="ib att-del" type="button" data-note-att-del="${i}" aria-label="×">✕</button></div>`; }).join("")}
      <label class="ghost cf-add att-add"><span>${T("+ Прикрепить файл", "+ Attach file")}</span><input type="file" id="note-att-input" multiple hidden></label>
    </div>
    ${noteBacklinksHtml(x)}
    <div class="note-foot"><span class="muted small" id="note-saved">${T("Изменено ", "Edited ") + new Date(x.updated).toLocaleString()}</span></div>
    <div class="note-acts"><button type="button" class="ghost" data-note-cancel>${T("Отмена", "Cancel")}</button><button type="button" class="cp-save" data-note-done>${T("Сохранить", "Save")}</button></div>
  </div>`;
  $("note-title").value = x.title; $("note-title").oninput = saveNote;
  if (edit) { $("note-body").value = x.body || ""; $("note-body").oninput = saveNote; noteEditorBind($("note-body")); }
  const ai = $("note-att-input"); if (ai) ai.onchange = async ev => {
    for (const f of [...ev.target.files]) {
      if (f.size > ATT_MAX) { toast(T("Файл больше 1 МБ: ", "File over 1 MB: ") + f.name); continue; }
      const d = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });
      (x.att = x.att || []).push({ n: f.name, t: f.type || "application/octet-stream", s: f.size, d });
    }
    ev.target.value = ""; x.updated = Date.now(); await persist(); renderNoteEditor();
  };
}
$("note-editor").addEventListener("click", async e => {
  if (e.target.closest("[data-new-note]")) return newNote();
  if (await noteEditorClick(e)) return; // ссылки [[…]], теги, спойлеры, история, экспорт, папка
  const av = e.target.closest("[data-note-att-view]"); if (av) { const x = curNote(); if (x && x.att) attView(x.att[+av.dataset.noteAttView]); return; }
  const adl = e.target.closest("[data-note-att-dl]"); if (adl) { const x = curNote(); if (x && x.att) attDownload(x.att[+adl.dataset.noteAttDl]); return; }
  const adel = e.target.closest("[data-note-att-del]"); if (adel) { const x = curNote(); if (x && x.att) { x.att.splice(+adel.dataset.noteAttDel, 1); x.updated = Date.now(); await persist(); renderNoteEditor(); } return; }
  if (e.target.closest("[data-note-cancel]")) return noteDismiss();
  if (e.target.closest("[data-note-back],[data-note-done]")) { await saveNoteCore(); const x = curNote(); if (x && x.draft && !isBlankDraft(x)) { delete x.draft; x.updated = Date.now(); await persist(); } noteSnap = null; $("v-vault").classList.remove("show-detail"); await dropBlankNotes(); renderNav(); renderNotes(); return; }
  const mb = e.target.closest("[data-note-mode]"); if (mb) { noteMode = mb.dataset.noteMode; renderNoteEditor(); return; }
  const box = e.target.closest(".md-box"); // клик по чекбоксу в режиме просмотра — переключает в тексте
  if (box) {
    const x = curNote(); if (!x) return;
    if (box.dataset.cb == null || box.dataset.cb === "") return;
    notePushHistory(x); x.body = mdToggleTask(x.body, +box.dataset.cb);
    x.updated = Date.now(); await persist(); renderNoteEditor(); return;
  }
  if (e.target.closest("[data-note-del]")) {
    const x = curNote(); if (!x) return;
    if (await confirmBox(T("Удалить заметку?", "Delete this note?"), T("Удалить", "Delete"), true)) { x.deletedAt = Date.now(); selectedId = null; await persist(); renderNav(); renderNotes(); $("v-vault").classList.remove("show-detail"); }
  }
});

/* Задачи — тип "task": текст, галочка, приоритет, срок */
const PRI = () => [{ l: "", c: "" }, { l: T("Низкий", "Low"), c: "low" }, { l: T("Средний", "Medium"), c: "med" }, { l: T("Высокий", "High"), c: "high" }];
function renderTasks() {
  $("detail-view").classList.add("hidden"); $("form-card").classList.add("hidden"); $("note-editor").classList.add("hidden");
  $("v-vault").classList.remove("show-detail");
  const all = tasksList(), q = $("search").value.toLowerCase();
  const list = all.filter(x => (x.title || "").toLowerCase().includes(q)).sort((a, b) =>
    (a.done ? 1 : 0) - (b.done ? 1 : 0) || (b.priority || 0) - (a.priority || 0) ||
    ((a.due || "9999") < (b.due || "9999") ? -1 : (a.due || "9999") > (b.due || "9999") ? 1 : 0) || b.created - a.created);
  const done = all.filter(x => x.done).length, pr = PRI();
  const subc = (all.length - done) + " " + T("активных", "active") + (done ? ` · ${done} ${T("выполнено", "done")}` : "");
  $("list-count").textContent = subc;
  const chip = (k, ru, en) => `<button class="ws-chip${taskFilter === k ? " on" : ""}" data-task-filter="${k}">${T(ru, en)}</button>`;
  wsHero(T("Задачи", "Tasks"), subc, chip("all", "Все", "All") + chip("today", "Сегодня", "Today") + chip("done", "Выполненные", "Done"));
  const todayISO = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  const shown = taskFilter === "done" ? list.filter(x => x.done)
    : taskFilter === "today" ? list.filter(x => !x.done && x.due === todayISO) : list;
  // Группы по сроку: Просрочено, Сегодня, Завтра, На неделе, Позже, Без срока, Выполнено
  const grp = taskFilter === "all";
  const shownG = grp ? shown.slice().sort((a, b) => taskGroup(a, todayISO) - taskGroup(b, todayISO)) : shown;
  $("list").innerHTML = `<div class="task-add"><input id="task-new" class="field" maxlength="200" placeholder="${T("Новая задача… «молоко завтра»", "New task… “milk tomorrow”")}"><div class="task-hint" id="task-hint"></div></div>` +
    (shownG.length ? shownG.map((x, i, shown) => {
      const g = taskGroup(x, todayISO), divider = grp && (i === 0 || taskGroup(shown[i - 1], todayISO) !== g) ? `<div class="task-divider${g === 0 ? " overdue" : ""}">${TASK_GROUPS()[g]}</div>` : "";
      return divider + (() => {
      const p = pr[x.priority || 0], overdue = !x.done && x.due && new Date(x.due + "T23:59") < Date.now();
      return `<div class="task-row${x.done ? " done" : ""}" data-id="${esc(x.id)}">
        <button class="task-check" data-task-toggle aria-label="${T("Готово", "Done")}">${x.done ? "✓" : ""}</button>
        <button class="task-pri ${p.c}" data-task-pri title="${T("Приоритет", "Priority")}: ${p.l || T("нет", "none")}">${ci("flag")}</button>
        <span class="task-text">${esc(x.title)}</span>${taskSubsBadge(x)}${x.repeat && x.repeat !== "none" ? `<button class="task-rep" data-task-rep title="${T("Повтор: ", "Repeat: ")}${esc(taskRepLabel(x))}" aria-label="${T("Повтор: ", "Repeat: ")}${esc(taskRepLabel(x))}">↻</button>` : ""}
        <button class="task-cal" data-task-cal title="${T("Срок", "Due date")}">${x.due ? `<span class="task-due${overdue ? " overdue" : ""}">${new Date(x.due + "T12:00").toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "short" })}</span>` : `<svg class="ic"><use href="#i-cal"/></svg>`}</button>
        <input type="date" class="task-date" value="${esc(x.due || "")}">
        <button class="ib task-del" data-task-del aria-label="×">✕</button>
      </div>${taskSubsHtml(x)}`;
      })();
    }).join("") : `<div class="empty">${all.length ? T("Ничего не найдено", "Nothing found") : T("Задач пока нет. Напишите задачу и нажмите Enter.", "No tasks yet. Type one and press Enter.")}</div>`);
  const inp = $("task-new");
  inp.onkeydown = async e => {
    if (e.key === "Enter" && inp.value.trim()) {
      // Быстрый ввод: «Купить молоко пт», «Отчёт каждый понедельник», «Созвон завтра в 15:00» (со временем — событие в календаре)
      const p = taskQuickParse(inp.value);
      const x = await qaCreate(p);
      if (x && x.type === "event") toast(T("Добавлено в календарь: ", "Added to calendar: ") + qaDescribe(p).replace(/^[^:]*:\s*/, ""));
      renderTasks(); setTimeout(() => $("task-new") && $("task-new").focus(), 30);
    }
  };
  inp.oninput = () => { const h = $("task-hint"); if (!h) return; const v = inp.value.trim(); const p = v ? taskQuickParse(v) : null;
    h.textContent = p && (p.date || p.time || (p.repeat && p.repeat !== "none")) ? "→ " + qaDescribe(p) + (p.kind === "task" && p.repeat && p.repeat !== "none" ? " · ↻ " + taskRepLabel(p) : "") : ""; };
  $("list").querySelectorAll(".task-date").forEach(di => di.onchange = async () => {
    const x = tasksList().find(t => t.id === di.closest(".task-row").dataset.id); if (!x) return;
    x.due = di.value; x.updated = Date.now(); await persist(); renderTasks();
  });
  if (taskFilter !== "done") $("list").insertAdjacentHTML("beforeend", noteTasksSection());
}
function startRenameTask(row, x) {
  const span = row.querySelector(".task-text");
  const inp = document.createElement("input"); inp.className = "task-rename"; inp.value = x.title; inp.maxLength = 200;
  span.replaceWith(inp); inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length);
  const save = async () => { const v = inp.value.trim(); if (v && v !== x.title) { x.title = v; x.updated = Date.now(); await persist(); } renderTasks(); };
  inp.onkeydown = e => { if (e.key === "Enter") inp.blur(); if (e.key === "Escape") { inp.value = x.title; inp.blur(); } };
  inp.onblur = save;
}

/* ---------------- Настройки: смена пароля, имя ---------------- */
$("b-settings").onclick = () => { $("rename").value = store.get().name || ""; $("cp-err").textContent = ""; show("settings"); refreshBioSetting(); if (typeof pkRefreshSetting === "function") pkRefreshSetting(); };
$("b-switch").onclick = () => lock();
$("b-cp").onclick = async e => {
  const s = store.get(), oldPw = $("cp-old").value, p1 = $("cp-new1").value, p2 = $("cp-new2").value;
  const bad = checkNewPassword(p1, p2); if (bad) { $("cp-err").textContent = bad; return; }
  busy(e.target, true, T("Проверяю…", "Checking…"));
  try {
    const raw = await open(await wrapKeyFrom(oldPw, s), s.wrapped); // проверка текущего пароля и получение ключа заново
    Object.assign(s, await wrapVaultKeyRaw(raw, p1)); raw.fill(0); store.set(s);
    ["cp-old", "cp-new1", "cp-new2"].forEach(id => $(id).value = ""); meterCp();
    toast(T("Пароль изменён", "Password changed")); openVaultView();
  } catch { $("cp-err").textContent = T("Текущий пароль неверный", "Current password is wrong"); }
  busy(e.target, false, "");
};
$("b-rename").onclick = () => { const s = store.get(), n = $("rename").value.trim(); if (!n) return; s.name = n; store.set(s); toast(T("Сохранено", "Saved")); openVaultView(); };

/* ---------------- Аудит ---------------- */
let breached = new Map();
function audit() {
  const withPass = live().filter(x => x.pass && x.type !== "card");
  const counts = {}; withPass.forEach(x => counts[x.pass] = (counts[x.pass] || 0) + 1);
  const weak = withPass.filter(x => strength(x.pass).score < 3);
  const reused = withPass.filter(x => counts[x.pass] > 1);
  const old = withPass.filter(x => Date.now() - (x.pwChanged || x.created) > 365 * 864e5);
  const leaked = withPass.filter(x => breached.get(x.id) > 0);
  const bad = new Set([...weak, ...reused, ...old, ...leaked].map(x => x.id)).size;
  const score = withPass.length ? Math.round(100 * (1 - bad / withPass.length)) : 100;
  const label = score >= 90 ? T("Хорошее состояние", "Good condition") : score >= 60 ? T("Нужно внимание", "Needs attention") : T("Слабое состояние", "Poor condition");
  const dialCls = score >= 90 ? "s-good" : score >= 60 ? "s-mid" : "s-bad";
  const names = list => list.slice(0, 3).map(x => esc(x.title)).join(", ") + (list.length > 3 ? ` +${list.length - 3}` : "");
  const cards = [
    { n: leaked.length, t: T("Найдены в утечках", "Found in breaches"), d: leaked.length ? names(leaked) : "", col: "g-red", id: leaked[0] && leaked[0].id },
    { n: weak.length, t: T("Слабые пароли", "Weak passwords"), d: weak.length ? names(weak) : "", col: "g-amber", id: weak[0] && weak[0].id },
    { n: reused.length, t: T("Повторяются", "Reused"), d: reused.length ? names(reused) : "", col: "g-lime", id: reused[0] && reused[0].id },
    { n: old.length, t: T("Старше года", "Older than a year"), d: old.length ? names(old) : "", col: "g-olive", id: old[0] && old[0].id },
  ].filter(c => c.n);
  const issues = cards.length
    ? cards.map(c => `<div class="au-card"><span class="au-glow ${c.col}"></span><span class="au-num">${c.n}</span><span class="au-txt"><b>${c.t}</b><small>${c.d}</small></span><button class="au-fix" data-audit-edit="${esc(c.id)}">${T("Исправить", "Fix")}</button></div>`).join("")
    : `<div class="au-card au-ok"><span class="au-glow g-lime"></span><span class="au-num">✓</span><span class="au-txt"><b>${T("Всё в порядке", "All good")}</b><small>${T("Слабых, повторных и устаревших паролей нет", "No weak, reused or outdated passwords")}</small></span></div>`;
  $("audit-body").innerHTML = `
    <div class="au-hero">
      <div class="au-hero-txt"><span>${T("Проверка на этом устройстве", "Checked on this device")}</span><b>${T("Аудит паролей", "Password audit")}</b></div>
      <button class="au-recheck" id="au-recheck">${T("Проверить снова", "Check again")}</button>
    </div>
    <div class="au-grid">
      <section class="au-dial-card">
        <div class="au-dial ${dialCls}"><span class="au-dial-blob"></span><svg class="au-ring" viewBox="0 0 200 200" aria-hidden="true"><circle class="au-ring-track" cx="100" cy="100" r="88"></circle><circle class="au-ring-val" cx="100" cy="100" r="88" pathLength="100" stroke-dasharray="${Math.max(score, 0.5)} 100"></circle></svg><div class="au-dial-num"><b>${score}</b><small>${T("из 100", "of 100")}</small></div></div>
        <span class="au-label">${label}</span>
        <span class="au-sub">${bad ? T("Записей к исправлению: ", "Entries to fix: ") + bad : T("Всё безопасно", "All safe")}</span>
      </section>
      <div class="au-col">
        ${issues}
        <div class="au-stats">
          <div class="au-stat"><span class="au-glow"></span><span class="au-stat-txt"><small>${T("Надёжных", "Strong")}</small><b>${withPass.length - bad}</b></span></div>
          <div class="au-stat"><span class="au-glow"></span><span class="au-stat-txt"><small>${T("Всего паролей", "Total passwords")}</small><b>${withPass.length}</b></span></div>
          <div class="au-stat"><span class="au-glow"></span><span class="au-stat-txt"><small>${T("Старше года", "Older than a year")}</small><b>${old.length}</b></span></div>
        </div>
      </div>
    </div>`;
  $("au-recheck").onclick = () => audit();
}
$("b-audit").onclick = () => { audit(); show("audit"); };
$("audit-body").onclick = e => { const id = e.target.dataset.auditEdit; if (!id) return; openVaultView(); selectedId = id; render(); startEdit(entries.find(x => x.id === id)); };
$("b-hibp").onclick = async e => {
  const list = live().filter(x => x.pass && x.type !== "card");
  if (!list.length) return;
  if (!await confirmBox(T("Для проверки будут отправлены первые 5 символов SHA-1-хеша каждого пароля на api.pwnedpasswords.com. Сами пароли не отправляются. Продолжить?",
    "The first 5 characters of the SHA-1 hash of each password will be sent to api.pwnedpasswords.com. The passwords themselves are not sent. Continue?"), T("Проверить", "Check"))) return;
  busy(e.target, true, T("Проверяю…", "Checking…"));
  try {
    const cache = new Map();
    for (const x of list) {
      const h = [...new Uint8Array(await C.digest("SHA-1", enc.encode(x.pass)))].map(b => b.toString(16).padStart(2, "0")).join("").toUpperCase();
      const pre = h.slice(0, 5), suf = h.slice(5);
      if (!cache.has(pre)) {
        const r = await fetch("https://api.pwnedpasswords.com/range/" + pre, { headers: { "Add-Padding": "true" }, referrerPolicy: "no-referrer", credentials: "omit" });
        if (!r.ok) throw new Error("HTTP " + r.status);
        cache.set(pre, await r.text());
      }
      const line = cache.get(pre).split("\n").find(l => l.startsWith(suf));
      breached.set(x.id, line ? parseInt(line.split(":")[1], 10) || 0 : 0);
    }
    audit(); renderNav(); toast(T("Проверка завершена", "Check complete"));
  } catch (err) { alertBox(T("Не удалось проверить: ", "Check failed: ") + err.message); }
  busy(e.target, false, "");
};

/* ---------------- Резервная копия ---------------- */
// Возвращает true, если файл сохранён (на сайте — если браузер начал загрузку).
// В приложении WebView скачивать не умеет: файл отдаём системному окну «Сохранить» / «Поделиться» (плагин ShutFile).
async function download(blob, name) {
  const F = isNative() && capPlugin("ShutFile");
  if (F) {
    try {
      const data = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(",")[1] || ""); fr.onerror = no; fr.readAsDataURL(blob); });
      const r = await F.save({ name, type: (blob.type || "application/octet-stream").split(";")[0], data });
      return !!(r && r.saved);
    } catch { toast(T("Не удалось сохранить файл", "Could not save the file")); return false; }
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return true;
}
// Печать содержимого #print-kit; после закрытия окна печати оно очищается
async function printKit(name) {
  const clear = () => { $("print-kit").innerHTML = ""; };
  const F = isNative() && capPlugin("ShutFile");
  if (F) { try { await F.print({ name }); } catch { toast(T("Печать недоступна", "Printing is unavailable")); } clear(); return; }
  addEventListener("afterprint", clear, { once: true });
  window.print();
}
const fileSafe = s => (s || "profile").replace(/[^\p{L}\p{N}_-]+/gu, "_");
async function backupSave() {
  const s = store.get();
  if (!await download(new Blob([JSON.stringify({ v: 1, id: s.id, vault: s.vault }, null, 1)], { type: "application/json" }), "vault-backup-" + new Date().toISOString().slice(0, 10) + ".json")) return false;
  try { localStorage.setItem("vault.backup." + s.id, String(Date.now())); localStorage.removeItem("vault.backup.snooze." + s.id); } catch {}
  return true;
}
$("b-export").onclick = backupSave;

/* ---------------- Excel: выгрузка ---------------- */
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xFFFFFFFF; for (const b of u8) c = CRC_T[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zip(files) {
  const parts = [], central = []; let off = 0;
  const le = (n, len) => { const a = new Uint8Array(len); for (let i = 0; i < len; i++) a[i] = (n >>> (8 * i)) & 255; return a; };
  for (const [name, text] of files) {
    const nm = enc.encode(name), data = enc.encode(text), crc = crc32(data);
    const common = [le(20, 2), le(0x800, 2), le(0, 2), le(0, 2), le(0x21, 2), le(crc, 4), le(data.length, 4), le(data.length, 4), le(nm.length, 2), le(0, 2)];
    const local = [le(0x04034b50, 4), ...common, nm, data];
    central.push([le(0x02014b50, 4), le(20, 2), ...common, le(0, 2), le(0, 2), le(0, 2), le(0, 4), le(off, 4), nm]);
    parts.push(...local); off += local.reduce((s, x) => s + x.length, 0);
  }
  const cd = central.flat(), cdSize = cd.reduce((s, x) => s + x.length, 0);
  parts.push(...cd, le(0x06054b50, 4), le(0, 2), le(0, 2), le(files.length, 2), le(files.length, 2), le(cdSize, 4), le(off, 4), le(0, 2));
  return new Blob(parts, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
const xmlEsc = v => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function buildXlsx(rows, widths) {
  const col = i => String.fromCharCode(65 + i);
  const sheetRows = rows.map((r, ri) => `<row r="${ri + 1}">` + r.map((v, ci) =>
    `<c r="${col(ci)}${ri + 1}" t="inlineStr"${ri === 0 ? ' s="1"' : ""}><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`).join("") + "</row>").join("");
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  return zip([
    ["[Content_Types].xml", X + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
    ["_rels/.rels", X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ["xl/workbook.xml", X + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="SHUT" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ["xl/_rels/workbook.xml.rels", X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
    ["xl/styles.xml", X + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>'],
    ["xl/worksheets/sheet1.xml", X + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' +
      widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("") + '</cols><sheetData>' + sheetRows + '</sheetData></worksheet>']
  ]);
}
const TYPE_NAME = t => ({ login: T("Пароль", "Password"), note: T("Заметка", "Note"), page: T("Заметка", "Note"), task: T("Задача", "Task"), card: T("Карта", "Card"), wifi: "Wi-Fi", doc: T("Документ", "Document"),
  crypto: T("Криптокошелёк", "Crypto wallet"), key: T("Ключ", "Key"), bank: T("Счёт", "Bank account"), contact: T("Контакт", "Contact"), custom: T("Своё", "Custom"),
  loyalty: T("Скидочная", "Loyalty"), event: T("Событие", "Event") }[t] || t);
/* Выгрузка: выбор записей и колонок */
const EX_COLS = () => [
  ["type", T("Тип", "Type"), 10, x => TYPE_NAME(x.type)], ["title", T("Название", "Name"), 28, x => x.title],
  ["login", T("Логин", "Login"), 26, x => x.login], ["pass", T("Пароль / PIN", "Password / PIN"), 24, x => x.pass],
  ["url", T("Сайт", "Website"), 30, x => x.url], ["category", T("Категория", "Category"), 14, x => x.category],
  ["note", T("Заметки", "Notes"), 40, x => x.note], ["card", T("Данные карты", "Card details"), 28, x => [x.number, x.exp, x.cvv && "CVV " + x.cvv].filter(Boolean).join(" · ")],
  ["totp", T("Ключ 2FA", "2FA key"), 22, x => x.totp], ["extra", T("Доп. поля", "Extra fields"), 40, x => (EXTRA[x.type] || []).filter(f => (x.f || {})[f.k]).map(f => exLabel(f) + ": " + x.f[f.k]).join("\n")],
  ["custom", T("Свои поля", "Custom fields"), 40, x => (x.custom || []).map(c => c.k + ": " + c.v).join("\n")],
  ["event", T("Событие", "Event"), 40, x => x.type !== "event" ? "" : [evWhenText(x),
    x.repeat && x.repeat !== "none" ? T("Повтор: ", "Repeats: ") + x.repeat + (x.until ? T(" до ", " until ") + x.until : "") : "",
    x.meet && T("Встреча: ", "Call: ") + x.meet, x.location && T("Место: ", "Location: ") + x.location, x.guests && T("Гости: ", "Guests: ") + x.guests].filter(Boolean).join("\n")],
  ["dates", T("Даты", "Dates"), 22, x => T("Добавлено ", "Added ") + new Date(x.created).toLocaleDateString() + (x.updated !== x.created ? "\n" + T("Изменено ", "Changed ") + new Date(x.updated).toLocaleDateString() : "")]
];
let exSel = new Set(), exTypes = new Set(), exCats = new Set(), exCols = new Set(["type", "title", "login", "pass", "url", "category", "note", "card", "extra", "custom", "event"]);
const exAll = () => pwEntries().concat(typeof eventsList === "function" ? eventsList() : []);
function exPool() { return exAll().filter(x => (!exTypes.size || exTypes.has(x.type)) && (!exCats.size || exCats.has(x.category || "\u0000"))); }
function renderExport() {
  const L = exAll(), types = [...new Set(L.map(x => x.type))], cats = [...new Set(L.map(x => x.category || "\u0000"))];
  const chip = (group, v, label, count, on) => `<button type="button" class="chip-t${on ? " on" : ""}" data-g="${group}" data-v="${esc(v)}">${esc(label)}${count !== undefined ? ` <span>${count}</span>` : ""}</button>`;
  $("ex-types").innerHTML = chip("t", "*", T("Все типы", "All types"), undefined, !exTypes.size) + types.map(t => chip("t", t, TYPE_NAME(t), L.filter(x => x.type === t).length, exTypes.has(t))).join("");
  $("ex-cats").innerHTML = cats.length > 1 || cats[0] !== "\u0000" ? chip("c", "*", T("Все категории", "All categories"), undefined, !exCats.size) +
    cats.map(c => chip("c", c, c === "\u0000" ? T("Без категории", "Uncategorized") : c, L.filter(x => (x.category || "\u0000") === c).length, exCats.has(c))).join("") : "";
  const q = $("ex-search").value.toLowerCase(), pool = exPool();
  $("ex-list").innerHTML = pool.filter(x => (x.title + " " + (x.login || "")).toLowerCase().includes(q)).sort((a, b) => a.title.localeCompare(b.title)).map(x =>
    `<label class="ex-item"><input type="checkbox" data-id="${esc(x.id)}"${exSel.has(x.id) ? " checked" : ""}><span class="t">${esc(x.title)}<small>${esc(subline(x))}</small></span><span class="k">${esc(TYPE_NAME(x.type))}</span></label>`).join("")
    || `<p class="muted small">${T("Нет записей под выбранные условия", "No entries match")}</p>`;
  $("ex-cols").innerHTML = EX_COLS().map(([k, l]) => chip("col", k, l, undefined, exCols.has(k))).join("");
  const n = pool.filter(x => exSel.has(x.id)).length;
  $("ex-go").textContent = n ? T("Выгрузить ", "Export ") + n + " " + T(plural(n, "запись", "записи", "записей"), n === 1 ? "entry" : "entries") : T("Выберите записи", "Select entries");
  $("ex-go").disabled = !n || !exCols.size;
}
$("b-xlsx").onclick = () => {
  if (!live().length) { alertBox(T("В профиле пока нет записей.", "This profile has no entries yet.")); return; }
  exTypes = new Set(); exCats = new Set(); exSel = new Set(live().map(x => x.id)); $("ex-search").value = "";
  renderExport(); show("export");
};
$("v-export").addEventListener("click", e => {
  const b = e.target.closest(".chip-t"); if (!b) return;
  const g = b.dataset.g, v = b.dataset.v;
  if (g === "col") { exCols.has(v) ? exCols.delete(v) : exCols.add(v); }
  else {
    const set = g === "t" ? exTypes : exCats;
    if (v === "*") set.clear(); else set.has(v) ? set.delete(v) : set.add(v);
    exSel = new Set(exPool().map(x => x.id)); // при смене фильтра выбираем всё, что под него попало
  }
  renderExport();
});
$("ex-list").addEventListener("change", e => { const id = e.target.dataset.id; if (!id) return; e.target.checked ? exSel.add(id) : exSel.delete(id); renderExport(); });
$("ex-search").oninput = renderExport;
$("ex-all").onclick = () => { exPool().forEach(x => exSel.add(x.id)); renderExport(); };
$("ex-none").onclick = () => { exSel.clear(); renderExport(); };
$("ex-go").onclick = () => {
  const cols = EX_COLS().filter(c => exCols.has(c[0])), list = exPool().filter(x => exSel.has(x.id)).sort((a, b) => a.title.localeCompare(b.title));
  if (!list.length || !cols.length) return;
  const rows = [cols.map(c => c[1]), ...list.map(x => cols.map(c => c[3](x) || ""))];
  download(buildXlsx(rows, cols.map(c => c[2])), "vault-" + fileSafe(store.get().name) + "-" + new Date().toISOString().slice(0, 10) + ".xlsx");
  toast(T("Файл скачан. Удалите его после использования", "File downloaded. Delete it after use"));
};

/* ---------------- Импорт CSV / Excel ---------------- */
function parseCsv(text) {
  text = text.replace(/^﻿/, "");
  const first = text.split(/\r?\n/)[0] || "", delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ";" : (first.includes("\t") && !first.includes(",") ? "\t" : ",");
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(v => v.trim()));
}
async function unzip(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf), files = {};
  let eocd = u8.length - 22; while (eocd >= 0 && dv.getUint32(eocd, true) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error("Not a zip");
  let p = dv.getUint32(eocd + 16, true); const n = dv.getUint16(eocd + 10, true);
  for (let i = 0; i < n; i++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), loff = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    const dstart = loff + 30 + dv.getUint16(loff + 26, true) + dv.getUint16(loff + 28, true), data = u8.subarray(dstart, dstart + csize);
    if (/^xl\/(sharedStrings|worksheets\/sheet1)\.xml$/.test(name)) {
      files[name] = method === 0 ? dec.decode(data) : await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
    }
    p += 46 + nlen + xlen + clen;
  }
  return files;
}
async function parseXlsx(buf) {
  const f = await unzip(buf), P = new DOMParser();
  const ss = f["xl/sharedStrings.xml"] ? [...P.parseFromString(f["xl/sharedStrings.xml"], "application/xml").getElementsByTagName("si")].map(si => [...si.getElementsByTagName("t")].map(t => t.textContent).join("")) : [];
  const sheet = P.parseFromString(f["xl/worksheets/sheet1.xml"] || "", "application/xml");
  return [...sheet.getElementsByTagName("row")].map(r => {
    const out = [];
    for (const c of r.getElementsByTagName("c")) {
      const ref = c.getAttribute("r") || "", ci = ref ? [...ref.replace(/\d+/g, "")].reduce((s, ch) => s * 26 + ch.charCodeAt(0) - 64, 0) - 1 : out.length;
      const t = c.getAttribute("t"), v = c.getElementsByTagName("v")[0];
      out[ci] = t === "s" ? ss[+v?.textContent] ?? "" : t === "inlineStr" ? [...c.getElementsByTagName("t")].map(x => x.textContent).join("") : v?.textContent ?? "";
    }
    return Array.from(out, x => x ?? "");
  }).filter(r => r.some(v => String(v).trim()));
}
const SYN = {
  title: ["name", "title", "account", "название", "сайт / название", "имя"],
  login: ["username", "login", "login_username", "login name", "user name", "email", "логин", "пользователь"],
  pass: ["password", "login_password", "пароль", "пароль / pin", "password / pin"],
  url: ["url", "login_uri", "web site", "website", "uri", "адрес", "адрес сайта", "сайт"],
  note: ["note", "notes", "comments", "extra", "заметки", "заметка", "описание"],
  category: ["folder", "group", "grouping", "category", "категория", "папка"],
  totp: ["totp", "login_totp", "otp", "otpauth", "2fa"],
  fav: ["favorite", "fav", "избранное"],
  type: ["type", "тип"], number: ["card number", "cardnumber", "номер карты"], exp: ["expiry", "exp", "срок"], cvv: ["cvv", "code"]
};
let importRows = [];
function mapRows(rows) {
  const head = rows[0].map(h => String(h).trim().toLowerCase()), map = {};
  for (const [k, syn] of Object.entries(SYN)) { const i = head.findIndex(h => syn.includes(h)); if (i >= 0) map[k] = i; }
  if (map.title === undefined && map.url !== undefined) map.title = map.url;
  if (map.pass === undefined && map.title === undefined) throw new Error(T("Не найдены колонки с названием или паролем", "No name or password columns found"));
  const TYPE_ALIASES = { note: ["note", "заметка", "securenote", "secure note", "2"], card: ["card", "карта", "3"], wifi: ["wi-fi", "wifi"],
    doc: ["document", "документ", "identity", "4"], crypto: ["crypto", "crypto wallet", "криптокошелёк", "криптокошелек"], key: ["key", "ключ", "license"],
    bank: ["bank", "bank account", "счёт", "счет"], contact: ["contact", "контакт"] };
  const typeOf = v => { v = String(v || "").trim().toLowerCase(); for (const [t, a] of Object.entries(TYPE_ALIASES)) if (a.includes(v)) return t; return "login"; };
  return rows.slice(1).map(r => {
    const g = k => map[k] !== undefined ? String(r[map[k]] ?? "").trim() : "";
    let url = g("url"), title = g("title");
    if (title === url && url) { try { title = new URL(safeUrl(url)).hostname.replace(/^www\./, ""); } catch {} }
    return { type: typeOf(g("type")), title: title || T("Без названия", "Untitled"), login: g("login"), pass: map.pass !== undefined ? String(r[map.pass] ?? "") : "", url: safeUrl(url),
      note: g("note"), category: g("category"), totp: g("totp"), fav: ["1", "true", "да", "yes"].includes(g("fav").toLowerCase()), number: g("number"), exp: g("exp"), cvv: g("cvv") };
  }).filter(x => x.pass || x.login || x.note || x.number);
}
$("b-import").onclick = () => $("import-file").click();
$("import-file").onchange = async () => {
  const f = $("import-file").files[0]; $("import-file").value = ""; if (!f) return;
  $("import-err").textContent = "";
  try {
    const rows = /\.xlsx$/i.test(f.name) ? await parseXlsx(await f.arrayBuffer()) : parseCsv(await f.text());
    if (rows.length < 2) throw new Error(T("Файл пуст", "File is empty"));
    importRows = mapRows(rows);
    const keys = new Set(entries.map(x => x.title + "\u0000" + x.login + "\u0000" + x.pass));
    const dup = importRows.filter(x => keys.has(x.title + "\u0000" + x.login + "\u0000" + x.pass)).length;
    $("import-body").innerHTML = `<p>${T("Файл: ", "File: ")}<b>${esc(f.name)}</b></p><p>${T("Найдено записей: ", "Entries found: ")}<b>${importRows.length}</b>${dup ? T(", из них уже есть: ", ", already present: ") + dup + T(" (будут пропущены)", " (will be skipped)") : ""}</p>` +
      `<div class="preview">${importRows.slice(0, 5).map(x => `<div class="mini"><div><b>${esc(x.title)}</b><small>${esc(x.login)}</small></div></div>`).join("")}${importRows.length > 5 ? `<p class="muted small">${T("и ещё ", "and ")}${importRows.length - 5}${T("…", " more…")}</p>` : ""}</div>` +
      `<div class="note-box">${T("Поддерживаются CSV из Chrome, Edge, Firefox, Bitwarden, KeePass, 1Password и Excel-выгрузка из SHUT. После импорта удалите исходный файл — он не зашифрован.", "Supports CSV from Chrome, Edge, Firefox, Bitwarden, KeePass, 1Password and SHUT's Excel export. Delete the source file after import — it is not encrypted.")}</div>`;
    show("import");
  } catch (err) { alertBox(T("Не удалось прочитать файл: ", "Could not read the file: ") + err.message); }
};
$("b-import-go").onclick = async () => {
  const keys = new Set(entries.map(x => x.title + "\u0000" + x.login + "\u0000" + x.pass)), now = Date.now(); let n = 0;
  for (const x of importRows) {
    const k = x.title + "\u0000" + x.login + "\u0000" + x.pass; if (keys.has(k)) continue; keys.add(k);
    entries.push({ ...x, id: b64(rand(9)), created: now, updated: now, pwChanged: now }); n++;
  }
  importRows = []; await persist(); filter = "all"; openVaultView(); toast(T("Импортировано: ", "Imported: ") + n);
};

/* ---------------- Выход, удаление, автоблокировка ---------------- */
// Блокировка убирает всё, что открыто поверх страницы: иначе поиск, карточки и QR остаются видны на экране входа
function closeOverlays() {
  document.querySelectorAll(".scan-ov .scan-close").forEach(b => b.click()); // сканер сам выключает камеру
  if (typeof voice !== "undefined") voice.stop();
  if (typeof qaEl !== "undefined") qaEl = null;
  [...document.body.children].forEach(el => { if (/(^|\s)(cal-pop-ov|qa-ov|scan-ov|wiki-pop|sub-bd|sub-sheet|dp-pop|tp-pop|lc-full|tour-ov)(\s|$)/.test(el.className || "")) el.remove(); });
  if (typeof hsPop !== "undefined") { hsPop.innerHTML = ""; hsPop.classList.add("hidden"); }
  const ub = $("undo-bar"); if (ub) ub.remove();
  if (modalDismiss) modalDismiss();
  $("print-kit").innerHTML = ""; $("toast").classList.add("hidden");
  ["cp-old", "cp-new1", "cp-new2", "dl-pw", "pk-pw"].forEach(id => { if ($(id)) $(id).value = ""; });
  $("note-editor").innerHTML = ""; noteSnap = null; $("ex-list").innerHTML = "";
  gpHist = []; gpValue = ""; $("gp-out").textContent = ""; gpRenderHist();
}
function lock() {
  clearSession(); closeOverlays();
  vaultKey = null; entries = []; selectedId = null; view = "vault"; breached = new Map(); totpKeys.clear();
  $("list").innerHTML = ""; $("detail-view").innerHTML = ""; $("search").value = ""; $("audit-body").innerHTML = ""; $("import-body").innerHTML = ""; importRows = [];
  clearForm();
  // замок: сразу экран ввода мастер-пароля этого профиля (и на сайте, и в приложении), а не стартовая страница
  if (store.all().length) gotoUnlock(true); else home();
}
$("b-logout").onclick = lock;
$("b-wipe").onclick = async () => {
  if (await confirmBox(T("Удалить профиль «", "Delete profile “") + (store.get().name || "") + T("» с этого устройства? Восстановить можно будет только по секретной фразе и резервной копии.", "” from this device? It can only be restored with the secret phrase and a backup."), T("Удалить", "Delete"), true)) { bioForget(currentId); if (typeof calCancelNative === "function") calCancelNative(); store.remove(currentId); currentId = null; lock(); }
};
// Полное удаление: сначала копия на всех серверах синхронизации, потом профиль на устройстве. Если сервер не подтвердил — с устройства не удаляем.
let cloudWiping = false;
async function cloudDelete(s) {
  if (!s.syncId || !s.syncAuth) return true; // в облако ничего не отправлялось
  const res = await Promise.all(syncUrls().map(u => fetch(u + "/v?id=" + s.syncId, { method: "DELETE", headers: { Authorization: "Bearer " + s.syncAuth }, referrerPolicy: "no-referrer" }).then(r => r.ok, () => false)));
  return res.every(Boolean);
}
$("b-wipe-all").onclick = async () => {
  const s = store.get(); if (!s || !vaultKey) return;
  if (!await confirmBox(T("Удалить сейф «", "Delete vault “") + (s.name || "") + T("» навсегда — с этого устройства и из облака?\n\nВосстановить его по 12 словам будет нельзя, только из скачанной резервной копии. На других ваших устройствах сейф останется, пока вы не удалите его и там: иначе они снова отправят его в облако.", "” forever — from this device and from the cloud?\n\nThe 12 words will not bring it back, only a downloaded backup will. Your other devices keep their copy until you delete it there too, otherwise they will upload it again."), T("Удалить навсегда", "Delete forever"), true)) return;
  cloudWiping = true; if (schedulePush.cancel) schedulePush.cancel();
  let ok = false; try { ok = await cloudDelete(s); } catch {}
  if (!ok) { cloudWiping = false; await modal(T("Облако не подтвердило удаление, поэтому сейф на устройстве не тронут. Проверьте интернет и попробуйте ещё раз.", "The cloud did not confirm the deletion, so the vault on this device was left as is. Check your connection and try again."), [["OK", true]]); return; }
  bioForget(currentId); if (typeof calCancelNative === "function") calCancelNative();
  store.remove(currentId); currentId = null; lock(); cloudWiping = false;
  toast(T("Сейф удалён с устройства и из облака", "Vault deleted from this device and the cloud"));
};
let idle, hiddenTimer, lastAct = Date.now(), hiddenAt = 0;
// Пока телефон или компьютер спит, таймеры стоят, поэтому сверяемся с часами: при возврате и при первом же действии.
function lockIfStale() {
  if (!vaultKey || LOCK_IDLE_MS <= 0) return false;
  const now = Date.now();
  if (now - lastAct < LOCK_IDLE_MS && !(hiddenAt && now - hiddenAt >= LOCK_HIDDEN_MS)) return false;
  lock(); return true;
}
function resetIdle() {
  if (lockIfStale()) return;
  lastAct = Date.now(); clearTimeout(idle);
  if (vaultKey && LOCK_IDLE_MS > 0) idle = setTimeout(lock, LOCK_IDLE_MS);
}
["click", "keydown", "mousemove", "touchstart", "scroll"].forEach(ev => addEventListener(ev, resetIdle, { passive: true }));
document.addEventListener("visibilitychange", () => {
  clearTimeout(hiddenTimer);
  if (document.hidden) { hiddenAt = Date.now(); touchSession(); if (vaultKey && LOCK_IDLE_MS > 0) hiddenTimer = setTimeout(lock, LOCK_HIDDEN_MS); }
  else { lockIfStale(); hiddenAt = 0; }
});
addEventListener("pageshow", () => lockIfStale());
setInterval(lockIfStale, 15000);
addEventListener("pagehide", () => touchSession());

/* ---------------- PWA ---------------- */
let installEvt = null;
addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvt = e; document.querySelectorAll("[data-install]").forEach(b => b.hidden = false); });
document.querySelectorAll("[data-install]").forEach(b => b.onclick = async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; document.querySelectorAll("[data-install]").forEach(x => x.hidden = true); });
// В приложении (Capacitor) файлы и так лежат внутри — кэш-воркер не нужен и может показывать старую версию после обновления
if ("serviceWorker" in navigator && (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform())) { navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => r.unregister())).catch(() => {}); try { caches.keys().then(ks => ks.forEach(k => caches.delete(k))); } catch {} }
else if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});

/* ---------------- Запуск ---------------- */
applyTheme();
const SESS_KEY = "vault.session";
function saveSession(raw, id) { if (!stayOn()) return; try { sessionStorage.setItem(SESS_KEY, JSON.stringify({ id, k: b64(raw), t: Date.now() })); } catch {} }
// отметка «когда последний раз были в сейфе» — чтобы восстановленная вкладка не открылась сама спустя часы
function touchSession() { try { const d = JSON.parse(sessionStorage.getItem(SESS_KEY) || "null"); if (d) { d.t = Date.now(); sessionStorage.setItem(SESS_KEY, JSON.stringify(d)); } } catch {} }
function clearSession() { try { sessionStorage.removeItem(SESS_KEY); } catch {} }
async function tryResume() {
  let d = null; try { d = JSON.parse(sessionStorage.getItem(SESS_KEY) || "null"); } catch {}
  if (!d || !d.k || !d.id) return false;
  if (!stayOn() || (LOCK_IDLE_MS > 0 && Date.now() - (+d.t || 0) > LOCK_IDLE_MS)) { clearSession(); return false; }
  const s = store.all().find(p => p.id === d.id);
  if (!s) { clearSession(); return false; }
  try {
    const raw = unb64(d.k);
    vaultKey = await importVaultKey(raw);
    entries = JSON.parse(dec.decode(await open(vaultKey, s.vault))).map(migrateEntry);
    raw.fill(0); currentId = s.id;
    openVaultView();
    return true;
  } catch { clearSession(); vaultKey = null; entries = []; return false; }
}
/* Настройки приложения: автоблокировка и сохранение сессии */
if ($("sync-url")) { const o = (() => { try { return localStorage.getItem(SYNC_URL_KEY) || ""; } catch { return ""; } })(); $("sync-url").value = o; }
if ($("b-sync-save")) $("b-sync-save").onclick = () => {
  const list = $("sync-url").value.split(/[\s,]+/).map(x => x.trim().replace(/\/+$/, "")).filter(Boolean);
  const bad = list.find(u => !/^https:\/\/[^\s]+\.[^\s]+$/.test(u));
  if (bad) { $("sync-status").textContent = T("Некорректный адрес: ", "Invalid URL: ") + bad; return; }
  try { localStorage.setItem(SYNC_URL_KEY, list.join("\n")); } catch {}
  $("sync-status").textContent = list.length ? T("Сохранено (" + list.length + "). Нажмите «Синхронизировать сейчас».", "Saved (" + list.length + "). Click \u201cSync now\u201d.") : T("Используются серверы по умолчанию.", "Using default servers.");
};
if ($("b-sync-now")) $("b-sync-now").onclick = async () => {
  const s = store.get(); if (!s || !vaultKey) return;
  if (!syncUrl()) { $("sync-status").textContent = T("Сначала укажите адрес сервера.", "Set the server URL first."); return; }
  if (!s.syncId) { $("sync-status").textContent = T("Перезайдите в сейф, чтобы включить синхронизацию.", "Re-open the vault to enable sync."); return; }
  $("sync-status").textContent = T("Синхронизирую…", "Syncing…");
  let err = "";
  try { await syncPull(store.get()); await syncPush(store.get()); renderNav(); render(); } catch (e) { err = e.message || String(e); }
  // Отчёт: что на этом устройстве и что лежит на каждом сервере — чтобы сравнить устройства между собой
  const cur = store.get(), isPw = x => !x.deletedAt && x.type !== "page" && x.type !== "task" && x.type !== "event";
  const fmt = v => v ? new Date(v).toLocaleString(lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
  const lines = [T("Код облака: ", "Cloud ID: ") + String(cur.syncId || "").slice(0, 6), T("На этом устройстве: ", "On this device: ") + entries.filter(isPw).length + T(" записей сейфа", " vault entries")];
  for (const u of syncUrls()) {
    const d = await fetchOne(u, cur.syncId, cur.syncAuth); let n = "?";
    if (d) { try { n = JSON.parse(dec.decode(await open(vaultKey, d.vault))).filter(isPw).length; } catch { n = T("не расшифровать", "can't decrypt"); } }
    lines.push(u.replace(/^https:\/\//, "").split(".")[0] + ": " + (d ? n + T(" записей, ", " entries, ") + fmt(d.v) : T("нет данных / недоступен", "no data / unreachable")));
  }
  $("sync-status").textContent = (err ? T("Ошибка: ", "Error: ") + err : T("Готово.", "Done.")) + "\n" + lines.join("\n");
  $("sync-status").classList.add("pre-line");
};
if ($("set-autolock")) {
  $("set-autolock").value = String(LOCK_IDLE_MS);
  $("set-autolock").onchange = e => { try { localStorage.setItem("vault.autolock", e.target.value); } catch {} LOCK_IDLE_MS = +e.target.value; resetIdle(); };
}
if ($("set-stay")) {
  $("set-stay").checked = stayOn();
  $("set-stay").onchange = e => { try { localStorage.setItem("vault.stay", e.target.checked ? "1" : "0"); } catch {} if (!e.target.checked) clearSession();  };
}

/* Горячие клавиши */
addEventListener("keydown", e => {
  const ae = document.activeElement, inField = ae && (/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) || ae.isContentEditable);
  const inVault = !$("v-vault").classList.contains("hidden");
  if (e.key === "Escape") { if (!$("form-card").classList.contains("hidden")) { closeForm(); } else if ($("v-vault").classList.contains("show-detail")) { if (noteBackBtn()) noteDismiss(); else $("v-vault").classList.remove("show-detail"); } return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && inVault) { e.preventDefault(); setView("home"); $("search").value = ""; $("search").focus(); return; }
  if (inField) return;
  if (e.key === "/" && inVault) { e.preventDefault(); $("search").focus(); }
  else if (e.key.toLowerCase() === "n" && inVault && view === "vault") { e.preventDefault(); $("b-new-entry").click(); }
  else if (e.key.toLowerCase() === "g" && inVault) { e.preventDefault(); $("b-generator").click(); }
  else if (e.key === "?" && inVault) { e.preventDefault(); toast(T("/ поиск · N новая · G генератор · Ctrl K на главную · Esc закрыть", "/ search · N new · G generator · Ctrl K home · Esc close")); }
});

/* Генератор: пресеты и история */
let gpHist = [];
function gpRenderHist() {
  const el = $("gp-history"); if (!el) return;
  el.classList.toggle("hidden", !gpHist.length);
  el.innerHTML = gpHist.map(v => `<button type="button" class="gp-hchip mono" data-hv="${esc(v)}" title="${T("Скопировать", "Copy")}">${esc(v)}</button>`).join("");
}
if ($("gp-history")) $("gp-history").onclick = e => { const b = e.target.closest("[data-hv]"); if (b) copySecret(b.dataset.hv); };
if ($("gp-presets")) $("gp-presets").onclick = e => {
  const b = e.target.closest("[data-preset]"); if (!b) return;
  const p = b.dataset.preset, set = (m, len) => { gpMode = m; $("gp-len").value = len; $("gp-mode").querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t.dataset.mode === m)); gpRun(); };
  $("gp-presets").querySelectorAll(".chip").forEach(c => c.classList.toggle("active", c === b));
  if (p === "max") set("chars", 24); else if (p === "words") set("words", 24); else if (p === "pin") set("pin", 6); else if (p === "pron") set("pron", 14);
};

/* ---------------- Напоминание о резервной копии ---------------- */
function backupBannerHtml() {
  const s = store.get(); if (!s) return "";
  let last = 0, snooze = 0; try { last = +localStorage.getItem("vault.backup." + s.id) || 0; snooze = +localStorage.getItem("vault.backup.snooze." + s.id) || 0; } catch {}
  const now = Date.now();
  if (snooze > now || live().length < 3) return "";
  if (last && now - last < 30 * 864e5) return "";
  const ago = last ? T("Последняя копия — ", "Last backup — ") + Math.floor((now - last) / 864e5) + T(" дн. назад.", " days ago.") : T("Вы ещё ни разу не скачивали резервную копию.", "You haven't downloaded a backup yet.");
  return `<div class="bk-banner"><span class="bk-ic">${typeof ci === "function" ? ci("download") : ""}</span><span class="bk-t"><b>${T("Сохраните резервную копию", "Save a backup")}</b><small>${ago} ${T("Файл зашифрован — открыть его можно только вашей фразой.", "The file is encrypted — only your phrase can open it.")}</small></span>
    <button type="button" class="bk-now" data-backup-now>${T("Скачать", "Download")}</button><button type="button" class="bk-later" data-backup-later>${T("Позже", "Later")}</button></div>`;
}
$("list").addEventListener("click", e => {
  if (e.target.closest("[data-backup-now]")) { backupSave().then(ok => { if (ok) { renderHome(); toast(T("Резервная копия скачана", "Backup downloaded")); } }); }
  else if (e.target.closest("[data-backup-later]")) { try { localStorage.setItem("vault.backup.snooze." + store.get().id, String(Date.now() + 30 * 864e5)); } catch {} renderHome(); }
});

/* ---------------- iOS-приложение (Capacitor): Face ID / Touch ID, статус-бар ----------------
   Ключ сейфа (не мастер-пароль!) кладётся в Keychain iPhone с доступом только по биометрии
   (плагин native/shut-keychain). На сайте всё это не активно: NATIVE = false. */
function isNative() { try { return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); } catch { return false; } }
function capPlugin(name) {
  const Cp = window.Capacitor; if (!Cp) return null;
  return (Cp.Plugins && Cp.Plugins[name]) || (Cp.registerPlugin ? Cp.registerPlugin(name) : null);
}
function nativeStatusBar() {
  if (!isNative()) return;
  const sb = capPlugin("StatusBar"); if (!sb) return;
  sb.setStyle({ style: theme === "dark" ? "DARK" : "LIGHT" }).catch(() => {});
  // Android: страница не залезает под статус-бар (у WebView там нет safe-area отступов)
  let android = false; try { android = window.Capacitor.getPlatform() === "android"; } catch {}
  const F = android && capPlugin("ShutFile"); // Android 15+: цвет полос сверху и снизу задаёт фон окна
  if (F) F.bars({ dark: theme === "dark", color: theme === "dark" ? "#050506" : "#F2F1EC" }).catch(() => {});
  if (android) { sb.setOverlaysWebView({ overlay: false }).catch(() => {}); sb.setBackgroundColor({ color: theme === "dark" ? "#121212" : "#F2F1EC" }).catch(() => {}); }
}
const NATIVE = isNative();
// приложение для компьютера (Electron, папка desktop/): как и мобильное — сразу экран входа, без стартовой страницы
const DESKTOP_APP = /Electron\//.test(navigator.userAgent);
const IS_ANDROID = (() => { try { return NATIVE && window.Capacitor.getPlatform() === "android"; } catch { return false; } })();
// Название места хранения ключа для текстов: iPhone Keychain или Android Keystore
const DEVICE_STORE = () => IS_ANDROID ? T("защищённом хранилище телефона (Android Keystore)", "the phone's secure Android Keystore") : T("защищённом хранилище iPhone (Keychain)", "the iPhone Keychain");
// Виджеты на главном экране (Android и iPhone) открывают приложение ссылкой shut://tasks, shut://calendar, shut://notes.
// Виджет не видит данных сейфа: он только открывает раздел. Если сейф заблокирован — раздел откроется сразу после входа.
let pendingDeepView = null;
function deepLinkView(url) { const m = /^shut:\/\/(?:open\/)?(tasks|calendar|notes)\b/i.exec(url || ""); return m ? m[1].toLowerCase() : null; }
function goDeepView(v) {
  if (vaultKey) { document.querySelectorAll(".cal-pop-ov, .qa-ov").forEach(o => o.remove()); $("v-vault").classList.remove("nav-open", "show-detail"); setView(v); }
  else pendingDeepView = v;
}
if (NATIVE) {
  const AppL = capPlugin("App");
  if (AppL) {
    AppL.addListener("appUrlOpen", e => { const v = deepLinkView(e && e.url); if (v) goDeepView(v); });
    if (AppL.getLaunchUrl) AppL.getLaunchUrl().then(r => { const v = deepLinkView(r && r.url); if (v) goDeepView(v); }).catch(() => {});
  }
}
// Android: системная кнопка «Назад» закрывает открытое окно, иначе сворачивает приложение
if (IS_ANDROID) {
  const AppP = capPlugin("App");
  if (AppP) AppP.addListener("backButton", () => {
    if (window.appBackStep && window.appBackStep()) return; // окно → запись → страница → меню → прошлый раздел (app-mode.js)
    AppP.minimizeApp().catch(() => {}); // с главной, когда возвращаться некуда, — свернуть
  });
}
const KC = NATIVE ? capPlugin("ShutKeychain") : null;
const BIO_NO = "vault.bio.no."; // + id профиля: пользователь отказался от предложения
let bioType = "faceId";
const bioName = () => bioType === "touchId" ? "Touch ID" : bioType === "biometric" ? T("биометрии", "biometrics") : "Face ID";
async function bioStatus(id) {
  if (!KC) return { available: false, has: false };
  try { const r = await KC.status({ id: id || "" }); if (r.type && r.type !== "none") bioType = r.type; return r; }
  catch { return { available: false, has: false }; }
}
// После входа по паролю: предложить Face ID (raw — копия ключа, вызывающий затирает её сам)
async function bioOffer(raw, id) {
  if (!KC || !id) return;
  const st = await bioStatus(id); if (!st.available || st.has) return;
  let no = false; try { no = localStorage.getItem(BIO_NO + id) === "1"; } catch {}
  if (no) return;
  const ok = await confirmBox(T("Открывать сейф по ", "Unlock the vault with ") + bioName() + T("? Ключ сейфа сохранится в ", "? The vault key is kept in ") + DEVICE_STORE() + T(" и откроется только вашим лицом или пальцем. Мастер-пароль не сохраняется.", " and opens only with your face or finger. The master password is never stored."), T("Включить", "Turn on"));
  if (ok === null) return; // сейф заблокировался раньше, чем ответили — спросим в следующий раз
  if (!ok) { try { localStorage.setItem(BIO_NO + id, "1"); } catch {} return; }
  try { await KC.save({ id, key: b64(raw) }); toast(T("Вход по ", "Sign-in with ") + bioName() + T(" включён", " is on")); }
  catch (e) { if (e && e.code === "cancel") return; alertBox(T("Не удалось включить ", "Could not turn on ") + bioName() + ": " + (e && e.code === "nopasscode" ? (IS_ANDROID ? T("на телефоне не настроены блокировка экрана или отпечаток.", "no screen lock or fingerprint is set up on this phone.") : T("на iPhone не задан код-пароль.", "no passcode is set on this iPhone.")) : (e && e.message) || "")); }
}
function bioForget(id) { if (KC && id) KC.remove({ id }).catch(() => {}); }
// Кнопка «Войти по Face ID» на экране входа. auto=true — сразу запросить лицо. Возвращает true, если запросили.
async function updateBioBtn(auto) {
  const btn = $("b-bio"); if (!btn) return false;
  const st = KC && currentId ? await bioStatus(currentId) : { has: false };
  const on = !!(st.available && st.has);
  btn.classList.toggle("hidden", !on); btn.textContent = T("Войти по ", "Sign in with ") + bioName();
  if (on && auto) { bioUnlock(); return true; }
  return false;
}
let bioBusy = false;
async function bioUnlock() {
  const s = store.get(); if (!KC || !s || bioBusy || vaultKey) return;
  bioBusy = true;
  let raw = null;
  try {
    const r = await KC.load({ id: s.id, reason: T("Открыть сейф", "Open the vault") });
    raw = unb64(r.key);
  } catch (e) {
    bioBusy = false;
    if (e && e.code === "notfound") { // биометрию на телефоне меняли — запись Keychain стала недействительной
      $("unlock-err").textContent = T("Вход по ", "Sign-in with ") + bioName() + T(" сброшен: войдите по паролю, и его можно будет включить снова.", " was reset: sign in with your password to turn it on again.");
      try { localStorage.removeItem(BIO_NO + s.id); } catch {}
      updateBioBtn(false);
    }
    setTimeout(() => $("unlock-pw").focus(), 50);
    return;
  }
  try {
    vaultKey = await importVaultKey(raw);
    entries = JSON.parse(dec.decode(await open(vaultKey, s.vault))).map(migrateEntry);
  } catch {
    raw.fill(0); vaultKey = null; entries = []; bioBusy = false;
    bioForget(s.id); updateBioBtn(false);
    $("unlock-err").textContent = T("Сохранённый ключ не подошёл — войдите по паролю.", "The saved key didn't fit — sign in with your password.");
    return;
  }
  s.fails = 0; s.lockUntil = 0; s.lastLogin = Date.now();
  saveSession(raw, s.id); try { localStorage.setItem("vault.last", s.id); } catch {}
  try { await ensureSyncIds(s, raw); } catch {}
  raw.fill(0);
  store.set(s);
  if (syncUrl()) setTimeout(() => { const cur = store.get(); if (cur && vaultKey) syncPull(cur).catch(() => {}); }, 200);
  $("unlock-pw").value = ""; $("unlock-err").textContent = "";
  bioBusy = false;
  openVaultView();
}
if ($("b-bio")) $("b-bio").onclick = () => bioUnlock();
// Вернулись в приложение на экран входа — сразу спросить лицо
if (NATIVE) document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !vaultKey && !$("v-unlock").classList.contains("hidden") && !$("b-bio").classList.contains("hidden")) bioUnlock();
});
// Настройки: переключатель Face ID (виден только в iOS-приложении с биометрией)
async function refreshBioSetting() {
  const row = $("bio-row"); if (!row) return;
  const st = await bioStatus(currentId);
  row.classList.toggle("hidden", !st.available);
  $("bio-label").textContent = T("Вход по ", "Sign in with ") + bioName();
  $("set-bio").checked = !!st.has;
}
if ($("set-bio")) $("set-bio").onchange = async e => {
  if (!e.target.checked) { bioForget(currentId); try { localStorage.setItem(BIO_NO + currentId, "1"); } catch {} toast(T("Вход по ", "Sign-in with ") + bioName() + T(" выключен", " is off")); return; }
  e.target.checked = false; // ключ не извлекается из памяти — включаем при следующем входе по паролю
  try { localStorage.removeItem(BIO_NO + currentId); } catch {}
  alertBox(T("Заблокируйте сейф и войдите по мастер-паролю — приложение предложит включить ", "Lock the vault and sign in with your master password — the app will offer to turn on ") + bioName() + ".");
};
nativeStatusBar();

initWords().then(async () => { applyLang(); clearForm(); updGenUi(); if (!(await tryResume())) { if ((NATIVE || DESKTOP_APP) && store.all().length) gotoUnlock(); else home(); } })
  .catch(err => { $("loading-msg").textContent = "Ошибка: " + err.message + ". Обновите страницу."; });
function taskNewPop() {
  const pr = PRI();
  const ov = document.createElement("div"); ov.className = "cal-pop-ov";
  ov.innerHTML = `<div class="cal-pop" role="dialog" aria-modal="true">
    <div class="cp-top"><span class="cp-grip"></span><button type="button" class="cp-x" data-tp-close aria-label="${T("Закрыть", "Close")}">✕</button></div>
    <input class="cp-title" id="tp-title" maxlength="200" placeholder="${T("Название задачи", "Task title")}">
    <div class="cp-row"><span class="cp-ic">${ci("clock")}</span><div class="cp-f"><input type="date" id="tp-due" class="field"></div></div>
    <div class="cp-row"><span class="cp-ic">${ci("flag")}</span><div class="cp-f"><select id="tp-pri" class="field">${pr.map((p, i) => `<option value="${i}">${esc(i ? p.l : T("Без приоритета", "No priority"))}</option>`).join("")}</select></div></div>
    <div class="cp-row"><span class="cp-ic">${ci("text")}</span><div class="cp-f"><textarea id="tp-note" class="field" rows="3" placeholder="${T("Описание", "Description")}"></textarea></div></div>
    <div class="err" id="tp-err"></div>
    <div class="cp-actions"><span></span><button type="button" class="ghost" data-tp-close>${T("Отмена", "Cancel")}</button><button type="button" class="cp-save" data-tp-save>${T("Создать", "Create")}</button></div>
  </div>`;
  document.body.appendChild(ov);
  const onKey = e => { if (e.key === "Escape") close(); if (e.key === "Enter" && e.target.id === "tp-title") save(); };
  const close = () => { ov.remove(); document.removeEventListener("keydown", onKey); };
  const save = async () => {
    const t = $("tp-title").value.trim(); if (!t) { $("tp-err").textContent = T("Введите название", "Enter a title"); $("tp-title").focus(); return; }
    const now = Date.now(), note = $("tp-note").value.trim();
    const x = { type: "task", id: b64(rand(9)), title: t, done: false, priority: +$("tp-pri").value || 0, due: $("tp-due").value || "", created: now, updated: now };
    if (note) x.note = note;
    entries.push(x); close(); await persist(); renderNav(); renderTasks();
  };
  document.addEventListener("keydown", onKey);
  ov.addEventListener("click", e => { if (e.target === ov || e.target.closest("[data-tp-close]")) close(); else if (e.target.closest("[data-tp-save]")) save(); });
  setTimeout(() => $("tp-title").focus(), 30);
}
function svDoor(cls) {
  const bolts = Array.from({ length: 12 }, (_, i) => `<span class="sv-bs sv-r${i}"><span class="sv-b"></span></span>`).join("");
  return `<span class="sv ${cls || ""}" aria-hidden="true"><span class="sv-hg sv-hg1"></span><span class="sv-hg sv-hg2"></span><span class="sv-ring"></span><span class="sv-pit"></span>${bolts}<span class="sv-face"><span class="sv-grooves"></span><span class="sv-in"></span><span class="sv-sheen"></span><span class="sv-lamp"></span></span><span class="sv-wheel"><span class="sv-rim"></span><span class="sv-sp"></span><span class="sv-sp sv-s1"></span><span class="sv-sp sv-s2"></span><span class="sv-hub"></span><span class="sv-hub2"></span></span></span>`;
}
document.querySelectorAll(".g-door-in").forEach(el => { el.outerHTML = svDoor("sv-land"); });
document.querySelectorAll("#v-vault > .g-door").forEach(el => { el.outerHTML = `<div class="vbg" aria-hidden="true"><span class="ring"></span><span class="bolts"></span><span class="face"></span><span class="wheel"><i></i><i class="w2"></i><i class="w3"></i></span><span class="hub"></span><span class="sheen"></span><span class="lamp"></span></div>`; });
