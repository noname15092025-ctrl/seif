"use strict";
(() => {
  const $ = id => document.getElementById(id), W = self.BIP39_WORDS || [], T = (r, e) => document.documentElement.lang === "en" ? e : r;
  const rnd = n => { const lim = Math.floor(4294967296 / n) * n, r = new Uint32Array(1); do crypto.getRandomValues(r); while (r[0] >= lim); return r[0] % n; };
  const SETS = { up: "ABCDEFGHJKLMNPQRSTUVWXYZ", low: "abcdefghijkmnopqrstuvwxyz", dig: "23456789", sym: "!@#$%^&*-_=+?" }; // без похожих знаков: 0 и O, 1 и l
  const LIM = { chars: [8, 64, 20], words: [4, 10, 6], pin: [4, 12, 6] };
  const mode = () => document.querySelector("input[name=mode]:checked").value;
  function make() {
    const m = mode(), n = +$("len").value; let p, bits;
    if (m === "pin") { p = Array.from({ length: n }, () => rnd(10)).join(""); bits = n * Math.log2(10); }
    else if (m === "words") { p = Array.from({ length: n }, () => W[rnd(W.length)]).join("-"); bits = n * Math.log2(W.length); }
    else {
      const s = Object.keys(SETS).filter(k => $(k).checked).map(k => SETS[k]), all = s.join(""), out = s.map(x => x[rnd(x.length)]);
      while (out.length < n) out.push(all[rnd(all.length)]);
      for (let i = out.length - 1; i > 0; i--) { const j = rnd(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
      p = out.join(""); bits = n * Math.log2(all.length);
    }
    $("out").textContent = p; $("len-v").textContent = n; $("msg").textContent = "";
    $("str").textContent = m === "pin" ? T("Только для экрана блокировки и карт: число попыток там ограничено", "Only for lock screens and cards, where attempts are limited")
      : bits >= (m === "words" ? 65 : 75) ? T("Надёжный", "Strong") : bits >= 55 ? T("Средний: лучше длиннее", "Medium: longer is better") : T("Слабый: сделайте длиннее", "Weak: make it longer");
    $("str").className = "small " + (m === "pin" ? "" : bits >= (m === "words" ? 65 : 75) ? "good" : "mid");
  }
  const setMode = () => { const l = LIM[mode()]; $("len").min = l[0]; $("len").max = l[1]; $("len").value = l[2]; $("sets").hidden = mode() !== "chars"; make(); };
  document.querySelectorAll("input[name=mode]").forEach(r => { r.onchange = setMode; });
  $("len").oninput = make; $("new").onclick = make; addEventListener("lang", make);
  document.querySelectorAll("#sets input").forEach(c => { c.onchange = () => { if (!document.querySelector("#sets input:checked")) c.checked = true; make(); }; }); // хотя бы один вид знаков
  $("copy").onclick = async () => {
    try { await navigator.clipboard.writeText($("out").textContent); $("msg").textContent = T("Скопировано", "Copied"); }
    catch { getSelection().selectAllChildren($("out")); $("msg").textContent = T("Не получилось скопировать. Пароль выделен, скопируйте его вручную", "Could not copy. The password is selected, copy it manually"); }
  };
  setMode();
})();
