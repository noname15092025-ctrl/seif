"use strict";
/* SHUT · Облачная синхронизация */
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
// Сразу после входа подтянуть изменения с других устройств
function pullSoon() { if (syncUrl()) setTimeout(() => { const cur = store.get(); if (cur && vaultKey) syncPull(cur).catch(() => {}); }, 200); }
async function ensureSyncIds(s, raw) {
  if (s.syncId && s.syncAuth) return true;
  if (!raw) return false;
  const d = await deriveSync(raw); s.syncId = d.id; s.syncAuth = d.auth; store.set(s); return true;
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
