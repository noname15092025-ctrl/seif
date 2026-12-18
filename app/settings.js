"use strict";
/* SHUT · Настройки и проверка паролей */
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
