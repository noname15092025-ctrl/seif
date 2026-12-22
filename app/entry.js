"use strict";
/* SHUT · Форма записи */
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
// Выбранные файлы → вложения {имя, тип, размер, данные}; больше 1 МБ не берём. Форма записи и заметки.
async function readFiles(input) {
  const out = [];
  for (const f of [...input.files]) {
    if (f.size > ATT_MAX) { toast(T("Файл больше 1 МБ: ", "File over 1 MB: ") + f.name); continue; }
    const d = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });
    out.push({ n: f.name, t: f.type || "application/octet-stream", s: f.size, d });
  }
  input.value = ""; return out;
}
if ($("e-att")) $("e-att").onchange = async e => {
  const got = await readFiles(e.target); if (got.length) { formAtt.push(...got); formDirty = true; }
  renderAttList();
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
if ($("b-menu")) $("b-menu").onclick = () => { $("v-vault").classList.toggle("nav-open"); mxMenu(); };
$("v-vault").addEventListener("click", e => { if (e.target.classList.contains("nav-backdrop")) $("v-vault").classList.remove("nav-open"); });

$("detail").addEventListener("click", e => { if (e.target === $("detail")) { if (!$("form-card").classList.contains("hidden")) closeForm(); else if (noteBackBtn()) noteDismiss(); else closeDetail(); } });
function closeDetail() { mxMorph(selectedId, false, () => { $("detail-view").classList.remove("hidden"); $("v-vault").classList.remove("show-detail"); }); }
// Окно заметки закрываем так же, как кнопкой «Назад»: сохраняем написанное, а пустой черновик убираем
function noteBackBtn() { return view === "notes" && $("v-vault").classList.contains("show-detail") ? document.querySelector("#note-editor [data-note-back]") : null; }
document.addEventListener("click", e => { if (e.target.closest("[data-detail-back]")) { $("form-card").classList.contains("hidden") ? closeDetail() : closeForm(); } });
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
