"use strict";
/* SHUT · Генератор паролей */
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
