"use strict";
/* SHUT · Движение и отклик (стили — css/motion.css). Только вид: данные и логика здесь не меняются.
   Сравнить с прежним видом: ?motion=0 в адресе. Системная настройка «меньше движения» отключает всё, кроме проявления. */
(() => {
  window.mxCopied = window.mxOpen = window.mxDone = window.mxWin = window.mxMenu = () => {};
  window.mxMorph = (id, open, update) => update();
  if (/[?&]motion=0\b/.test(location.search)) return;
  const root = document.documentElement, EASE = "cubic-bezier(.22,1,.36,1)", mq = matchMedia("(prefers-reduced-motion: reduce)");
  root.classList.add("mx");
  const go = (el, frames, o) => el && el.animate && !mq.matches ? el.animate(frames, { easing: EASE, ...o }) : null;

  // Ошибка: поле коротко вздрагивает. Текст ошибки остаётся, движение его только подчёркивает.
  const FIELD = { "unlock-err": "unlock-pw", "dl-err": "dl-pw", "pk-err": "pk-pw", "restore-err": "restore-words" };
  const shake = err => { const f = document.getElementById(FIELD[err.id]); go(f && (f.closest(".input-group") || f) || err, { translate: ["0", "-8px", "8px", "-4px", "4px", "0"] }, { duration: 350, easing: "ease-out" }); };
  const errs = new MutationObserver(ms => new Set(ms.map(m => m.target)).forEach(t => { if (t.textContent.trim()) shake(t); }));
  document.querySelectorAll(".err").forEach(e => errs.observe(e, { childList: true }));

  // Окна растут из места нажатия; открыли с клавиатуры — из середины
  let tap = null, last = null;
  document.addEventListener("pointerdown", e => { tap = { x: e.clientX, y: e.clientY, t: Date.now() }; }, true);
  document.addEventListener("keydown", () => { tap = null; }, true);
  document.addEventListener("click", e => { last = e.target.closest && e.target.closest("button, a"); }, true);
  const origin = box => {
    if (!box || !tap || Date.now() - tap.t > 1000) { if (box) { box.style.removeProperty("--ox"); box.style.removeProperty("--oy"); } return; }
    const r = box.getBoundingClientRect(); box.style.setProperty("--ox", Math.round(tap.x - r.left) + "px"); box.style.setProperty("--oy", Math.round(tap.y - r.top) + "px");
  };
  new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => {
    if (n.nodeType !== 1) return;
    if (n.matches(".cal-pop-ov")) { origin(n.querySelector(".cal-pop")); n.querySelectorAll(".err").forEach(e => errs.observe(e, { childList: true })); }
    else if (n.matches(".dp-pop, .sub-sheet")) origin(n);
  }))).observe(document.body, { childList: true });
  const modalEl = document.getElementById("modal");
  if (modalEl) new MutationObserver(() => { if (!modalEl.classList.contains("hidden")) origin(modalEl.firstElementChild); }).observe(modalEl, { attributes: true, attributeFilter: ["class"] });

  // Карточка записи превращается в её страницу и обратно: у карточки, значка и названия одинаковые view-transition-name с двух сторон
  let vt = null, named = [];
  const unname = () => { named.forEach(el => { el.style.viewTransitionName = ""; }); named = []; };
  const name = (box, ava, title) => [[box, "mx-card"], [box && box.querySelector(ava), "mx-ava"], [box && box.querySelector(title), "mx-title"]].forEach(([el, n]) => { if (el) { el.style.viewTransitionName = n; named.push(el); } });
  window.mxMorph = (id, open, update) => {
    if (!document.startViewTransition || mq.matches || root.classList.contains("is-app")) return update();
    if (vt) vt.skipTransition();
    const card = () => name(document.querySelector(`#list [data-id="${CSS.escape(id || "")}"]`), ".g2-ava, .tile-ava", ".g2-n, .tile-n, .lc-name");
    const page = () => name(document.getElementById("detail-view"), ".d-head .ava", ".d-title");
    unname(); open ? card() : page();
    const t = vt = document.startViewTransition(() => { unname(); update(); open ? page() : card(); });
    t.ready.catch(() => {}); t.finished.finally(() => { if (vt === t) { vt = null; unname(); } });
  };
  // Меню растёт из своей кнопки, пункты появляются по очереди
  window.mxMenu = () => {
    const side = document.querySelector("#v-vault .side"), b = document.getElementById("b-menu").getBoundingClientRect();
    side.style.setProperty("--mx", Math.round(b.left + b.width / 2 - side.offsetLeft) + "px"); side.style.setProperty("--my", Math.round(b.top + b.height / 2 - side.offsetTop) + "px");
    if (root.classList.contains("is-app") || !document.getElementById("v-vault").classList.contains("nav-open")) return;
    [...side.querySelectorAll(".side-brand, .side-foot, .nav-item")].filter(el => el.offsetHeight).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
      .forEach((el, i) => go(el, { opacity: [0, 1], translate: ["0 14px", "0 0"] }, { duration: 260, delay: 140 + i * 35, fill: "backwards" }));
  };

  // Скопировали: значок на секунду становится галочкой
  window.mxCopied = () => {
    const b = last, u = b && b.isConnected && b.querySelector('use[href="#i-copy"]'); if (!u) return;
    u.setAttribute("href", "#i-done"); go(u.closest("svg"), { scale: [.6, 1.15, 1] }, { duration: 220 });
    setTimeout(() => u.setAttribute("href", "#i-copy"), 1200);
  };
  // Открыли сейф: плитки и строки входят по очереди. Только при входе — переключение разделов остаётся мгновенным.
  window.mxOpen = () => [...document.querySelectorAll("#v-vault .g2-tile, #v-vault #list .g2-row, #v-vault #list .tile")].slice(0, 8)
    .forEach((el, i) => go(el, { opacity: [0, 1], translate: ["0 10px", "0 0"] }, { duration: 220, delay: i * 25, fill: "backwards" }));
  // Задача выполнена: галочка пружинит
  window.mxDone = id => go(document.querySelector(`.task-row[data-id="${CSS.escape(id)}"] .task-check`), { scale: [.8, 1.2, 1] }, { duration: 240 });
  // Конец долгого пути (сейф создан): одна отметка, ничего не перекрывает для нажатий
  window.mxWin = text => {
    const d = document.createElement("div"); d.className = "mx-win"; d.setAttribute("role", "status");
    d.innerHTML = '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="28"/><path d="M20 33l8.5 8.5L45 25"/></svg>'; d.append(text);
    document.body.appendChild(d);
    go(d, { opacity: [0, 1], scale: [.92, 1.03, 1] }, { duration: 320 });
    const p = d.querySelector("path"), n = p.getTotalLength(); p.style.strokeDasharray = n;
    go(p, { strokeDashoffset: [n, 0] }, { duration: 320, delay: 160, fill: "backwards" });
    setTimeout(() => { const a = go(d, { opacity: [1, 0] }, { duration: 180, fill: "forwards" }); if (a) a.onfinish = () => d.remove(); else d.remove(); }, 1600);
  };

  // Главная: карточки входят по очереди, когда до них долистали, и слегка наклоняются к курсору
  if (window.IntersectionObserver) {
    const io = new IntersectionObserver(es => es.filter(e => e.isIntersecting).forEach((e, i) => {
      io.unobserve(e.target); go(e.target, { opacity: [0, 1], translate: ["0 16px", "0 0"] }, { duration: 320, delay: Math.min(i, 7) * 40, fill: "backwards" });
    }));
    document.querySelectorAll(".bento .tile, .dls .dl, #look figure").forEach(el => io.observe(el));
  }
  if (matchMedia("(hover: hover) and (pointer: fine)").matches) document.querySelectorAll(".bento .tile").forEach(el => {
    const tilt = (x, y) => { el.style.setProperty("--rx", x + "deg"); el.style.setProperty("--ry", y + "deg"); };
    el.addEventListener("pointermove", e => { const r = el.getBoundingClientRect(); tilt(((r.top + r.height / 2 - e.clientY) / r.height * 5).toFixed(2), ((e.clientX - r.left - r.width / 2) / r.width * 5).toFixed(2)); });
    el.addEventListener("pointerleave", () => tilt(0, 0));
  });
})();
