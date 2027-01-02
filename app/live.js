"use strict";
/* SHUT · Живой сейф: раздача карточек, полёт выбранной наверх, расшифровка пароля, блик. Стили — css/motion.css.
   Только вид: перерисовку и нажатия делает прежний код, здесь — движение до и после неё. ?motion=0 и «меньше движения» отключают всё. */
(() => {
  const root = document.documentElement, mq = matchMedia("(prefers-reduced-motion: reduce)");
  if (!root.classList.contains("mx") || typeof window.render !== "function") return;
  const app = root.classList.contains("is-ios"), EASE = "cubic-bezier(.22,1,.36,1)", $$ = s => [...document.querySelectorAll(s)];
  const go = (el, frames, o) => el && !mq.matches ? el.animate(frames, { easing: EASE, fill: "backwards", ...o }) : null;
  const STACK = "#list .wl-stack .wl-card, #list.nstack > .tile[data-id]";
  const CARDS = app ? STACK : "#list .g2-row, #list .tile:not(.tile-new), #list .lc-tile:not(.lc-new)";

  // Блик проходит по карточке один раз и убирает себя сам
  const glint = (el, delay = 0) => {
    if (!el || mq.matches || el.querySelector(":scope > .lv-glint")) return;
    const g = document.createElement("i"); g.className = "lv-glint"; g.setAttribute("aria-hidden", "true"); g.style.setProperty("--d", delay + "ms");
    g.addEventListener("animationend", () => g.remove()); el.append(g);
  };
  // Колесо двери за карточками (телефон): спиц шесть, пол-оборота возвращают его в тот же вид
  const wheel = back => go(document.querySelector(".ios-art .ia-door .wheel"), { rotate: ["0deg", back ? "-180deg" : "180deg"] }, { duration: 1100, easing: "cubic-bezier(.6,0,.2,1)", fill: "none" });

  // Раздел или вкладка сменились: карточки поднимаются на место по очереди
  const deal = () => {
    const seen = $$(CARDS).map(c => [c, c.getBoundingClientRect()]).filter(([, r]) => r.height && r.top < innerHeight).slice(0, 10);
    seen.forEach(([c, r], i) => {
      if (app) go(c, { translate: ["0 40px", "0 0"] }, { duration: 340, delay: i * 22 });
      else go(c, { opacity: [0, 1], translate: ["0 26px", "0 0"], scale: [.97, 1] }, { duration: 420, delay: i * 40 });
    });
  };

  // Выбрали или закрыли карточку (телефон): она летит со своего места на новое, остальные расступаются
  const spots = id => {
    const m = new Map(); $$(STACK).forEach(c => m.set(c.dataset.wl || c.dataset.id, c));
    const b = document.querySelector("#list .wl-card.big"); if (b && id) m.set(id, b);
    return m;
  };
  const fly = (from, opened) => {
    const stack = document.querySelector("#list .wl.has-sel .wl-stack"), box = document.querySelector("#list .wl-sel");
    if (box) { box.style.animation = "none"; box.style.position = "relative"; box.style.zIndex = 6; }
    if (stack) go(stack, { overflow: ["visible", "visible"] }, { duration: 460, fill: "none" });
    let i = 0; const z = zoom($("list"));
    spots(wlSel).forEach((c, id) => {
      const a = from.get(id), b = c.getBoundingClientRect(); if (!a || !b.height) return;
      const big = c.classList.contains("big");
      go(c, { translate: [`${Math.round((a.left - b.left) / z)}px ${Math.round((a.top - b.top) / z)}px`, "0 0"] }, { duration: big ? 520 : 440, delay: big ? 0 : Math.min(i++, 6) * 18 });
      if (big) glint(c, 260);
    });
    if (opened) $$("#list .wl-acts .wl-b, #list .wl-code").forEach((b, k) => go(b, { opacity: [0, 1], translate: ["0 -14px", "0 0"] }, { duration: 320, delay: 200 + k * 60 }));
    wheel(!opened);
  };

  // Стопка (телефон): наверху карточки держит сам браузер (position: sticky в css/motion.css), поэтому листание не ждёт скрипта.
  // Здесь только прячем карточки, давно закрытые верхней: иначе телефон рисует десятки невидимых слоёв. Запас в 12 карточек (целый экран) — на резкий рывок назад.
  const zoom = el => el && el.offsetHeight ? el.getBoundingClientRect().height / el.offsetHeight : 1; // у приложения есть масштаб (zoom)
  let pile = null, hid = 0;
  const thin = () => {
    if (!pile || !pile.box.isConnected) return;
    const n = Math.max(0, Math.min(pile.cards.length, Math.floor((pile.pin - pile.box.getBoundingClientRect().top - pile.pad) / pile.step) - 12));
    for (; hid < n; hid++) pile.cards[hid].style.visibility = "hidden";
    while (hid > n) pile.cards[--hid].style.visibility = "";
  };
  const stack = () => {
    pile = null; hid = 0;
    const box = document.querySelector("#list .wl:not(.has-sel) > .wl-stack") || document.querySelector("#list.nstack:not(:has(.wl-sel))"); if (!box) return;
    const cards = [...box.children].filter(c => c.matches(".wl-card, .tile[data-id]")); if (cards.length < 16) return;
    const z = zoom(box), a = getComputedStyle(cards[0]), b = getComputedStyle(cards[1]);
    pile = { box, cards, step: (cards[0].offsetHeight + parseFloat(a.marginBottom) + parseFloat(b.marginTop)) * z, pin: parseFloat(a.top) * z, pad: parseFloat(getComputedStyle(box).paddingTop) * z };
    if (!(pile.step > 10 && pile.pin >= 0)) { pile = null; return; }
    thin();
  };
  if (app) addEventListener("scroll", thin, { passive: true });

  const key = () => [view, view === "notes" ? notesViewMode : filter + listMode].join();
  let was = null, sel = null;
  const base = window.render;
  window.render = function (...a) {
    const cards = view === "vault" || view === "notes", from = new Map();
    if (app && cards && !mq.matches && wlSel !== sel) spots(sel).forEach((c, id) => from.set(id, c.getBoundingClientRect()));
    const out = base.apply(this, a);
    const k = key();
    if (app) stack();
    if (!mq.matches && !$("v-vault").classList.contains("hidden")) {
      if (k !== was) { if (cards && !document.querySelector(".swp-ghost")) deal(); } // при листании пальцем экран уже едет сам
      else if (from.size && wlSel !== sel) fly(from, !!wlSel);
    }
    was = k; sel = wlSel;
    return out;
  };

  // Пароль проступает из шифра. Скрыли или перерисовали раньше — останавливаемся и ничего не дописываем
  const SET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789#%&@$", pick = () => SET[Math.random() * SET.length | 0];
  const reveal = (el, text) => {
    if (mq.matches) { el.textContent = text; return; }
    const s = [...String(text)], dur = Math.min(700, 320 + s.length * 16), t0 = performance.now();
    let mine = s.map(pick).join(""); el.textContent = mine;
    const step = t => {
      if (!el.isConnected || el.textContent !== mine) return;
      const n = Math.max(0, t - t0) / dur * s.length;
      mine = s.map((c, i) => i < n ? c : pick()).join(""); el.textContent = mine;
      if (n < s.length) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  window.decryptInto = (el, text) => { el.classList.add("revealed"); reveal(el, text); };
  let copyBtn = null;
  document.addEventListener("click", e => {
    copyBtn = e.target.closest("[data-wl-cp], [data-wl-note]");
    const b = e.target.closest("html.is-ios [data-wl-pw]"), v = b && b.querySelector(".wl-pw-v");
    if (v && b.classList.contains("on")) { reveal(v, v.textContent); glint(b.closest(".wl-card")); }
  }, true);

  // Скопировали: блик по карточке, на кнопке — «Скопировано»
  const copied = window.mxCopied;
  window.mxCopied = () => {
    copied();
    const b = copyBtn; if (!b || !b.isConnected || b.dataset.t) return;
    glint(document.querySelector("#list .wl-card.big"));
    b.dataset.t = b.textContent; b.textContent = T("Скопировано", "Copied"); go(b, { scale: [.94, 1.03, 1] }, { duration: 260 });
    setTimeout(() => { b.textContent = b.dataset.t; delete b.dataset.t; }, 1300);
  };
  if (!app && matchMedia("(hover: hover) and (pointer: fine)").matches) $("list").addEventListener("pointerover", e => {
    const c = e.target.closest(".tile:not(.tile-new), .lc-tile:not(.lc-new)"); if (c && !c.contains(e.relatedTarget)) glint(c);
  });
})();
