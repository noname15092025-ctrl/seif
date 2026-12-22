"use strict";
/* SHUT · Выход, автоблокировка, запуск, приложение на телефоне */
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
  const cp = $("copied"); $("detail").appendChild(cp); cp.classList.add("hidden"); // плашка «Скопировано» живёт внутри карточки: спасаем её до очистки, иначе после входа записи не откроются
  $("list").innerHTML = ""; $("detail-view").innerHTML = ""; $("search").value = ""; $("audit-body").innerHTML = ""; $("import-body").innerHTML = ""; importRows = [];
  clearForm();
  // замок: сразу экран ввода мастер-пароля этого профиля (и на сайте, и в приложении), а не стартовая страница
  if (store.all().length) gotoUnlock(true); else home();
}
$("b-logout").onclick = lock;
$("b-wipe").onclick = async () => {
  if (await confirmBox(T("Удалить профиль «", "Delete profile “") + (store.get().name || "") + T("» с этого устройства? Восстановить можно будет только по секретной фразе и резервной копии.", "” from this device? It can only be restored with the secret phrase and a backup."), T("Удалить", "Delete"), true)) { if (widgetMine()) widgetOff(); bioForget(currentId); if (typeof calCancelNative === "function") calCancelNative(); store.remove(currentId); currentId = null; lock(); }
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
  bioForget(currentId); if (typeof calCancelNative === "function") calCancelNative(); if (widgetMine()) widgetOff();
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
// Виджет заметок на iPhone: shut://note/<id>. Прочитать сейф виджет не может, ссылка только открывает нужное место. Если сейф заблокирован — раздел откроется сразу после входа.
let pendingDeepView = null;
function deepLinkView(url) {
  const n = /^shut:\/\/note\/([\w%.~+\/=-]{4,80})$/i.exec(url || ""); if (n) { try { return "note:" + decodeURIComponent(n[1]); } catch { return "notes"; } }
  const m = /^shut:\/\/(?:open\/)?(tasks|calendar|notes|new-task|new-note|new-entry)\b/i.exec(url || ""); return m ? m[1].toLowerCase() : null;
}
function openDeep(v) { if (/^(new-|note:)/.test(v)) widgetAction(v); else setView(v); }
function goDeepView(v) {
  if (vaultKey) { document.querySelectorAll(".cal-pop-ov, .qa-ov").forEach(o => o.remove()); $("v-vault").classList.remove("nav-open", "show-detail", "prof-open"); openDeep(v); }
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
  pullSoon();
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
