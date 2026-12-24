"use strict";
// Защита от кликджекинга: не отрисовываемся внутри чужого фрейма (CSP frame-ancestors нельзя задать через <meta>).
if (self !== top) { try { top.location = self.location.href; } catch { document.documentElement.innerHTML = ""; throw new Error("framed"); } }
/* =====================================================================
   Vault — zero-knowledge менеджер паролей
   Схема ключей:
   - энтропия 128 бит → 12 слов (BIP39)
   - фраза → seed (PBKDF2-SHA512, 2048 итераций, стандарт BIP39) → vaultKey (HKDF-SHA256)
   - vaultKey шифрует все записи (AES-256-GCM)
   - мастер-пароль → wrapKey (Argon2id: 46 МиБ, 2 прохода) → шифрует vaultKey на устройстве
   В localStorage лежат только зашифрованные данные. Ключи живут лишь в памяти вкладки.
   Исключение — настройка «Оставаться в сейфе после обновления страницы» (по умолчанию выключена): тогда ключ сейфа до блокировки лежит в sessionStorage.
   ===================================================================== */

const STORE = "seif.v2";
let LOCK_IDLE_MS = 5 * 60 * 1000; const LOCK_HIDDEN_MS = 60 * 1000;
try { const _al = localStorage.getItem("vault.autolock"); if (_al != null) LOCK_IDLE_MS = +_al; } catch {}
const stayOn = () => { try { return (localStorage.getItem("vault.stay") ?? "0") === "1"; } catch { return false; } }; // по умолчанию выключено: ключ сейфа не должен лежать в sessionStorage. Если включено — просроченную вкладку закрывает tryResume
const $ = id => document.getElementById(id);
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
  document.title = T("SHUT — менеджер паролей с шифрованием на устройстве", "SHUT — zero-knowledge password manager");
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
