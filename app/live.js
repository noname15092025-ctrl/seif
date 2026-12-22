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

  // Раздел или вкладка сменились: карточки раздаются снизу по очереди
  const deal = () => {
    const seen = $$(CARDS).map(c => [c, c.getBoundingClientRect()]).filter(([, r]) => r.height && r.top < innerHeight).slice(0, 10);
    seen.forEach(([c, r], i) => {
      if (app) go(c, { translate: [`0 ${Math.round((innerHeight - r.top) / zoom($("list")))}px`, "0 0"], rotate: [(i % 2 ? 5 : -5) + "deg", "0deg"] }, { duration: 560, delay: i * 50 });
      else go(c, { opacity: [0, 1], translate: ["0 26px", "0 0"], scale: [.97, 1] }, { duration: 420, delay: i * 40 });
      glint(c, 380 + i * 70);
    });
    if (app) wheel();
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

  // Листание стопки (телефон): карточки расходятся гармошкой и пружинят, верхние складываются друг под друга.
  // x — растяжение пружины, pull — палец тянет, vel — скорость. Цикл живёт, только пока есть движение.
  let x = 0, vel = 0, pull = 0, top0 = null, box0 = null, running = false, prev = 0;
  const STEP = 70, PIN = 96, lim = (v, a, b) => Math.max(a, Math.min(b, v));
  // У списка в приложении есть масштаб (zoom): размеры на экране и в стилях отличаются в z раз
  const zoom = el => el && el.offsetHeight ? el.getBoundingClientRect().height / el.offsetHeight : 1;
  const pile = () => {
    const box = document.querySelector("#list .wl:not(.has-sel) > .wl-stack") || document.querySelector("#list.nstack");
    const all = box && !box.querySelector(".wl-sel") ? [...box.children] : [], cards = all.filter(c => c.matches(".wl-card, .tile[data-id]"));
    return cards.length > 1 ? { box, all, cards } : null;
  };
  const place = () => {
    const p = pile(); if (!p) { top0 = box0 = null; return; }
    const z = zoom(p.box), y0 = p.box.getBoundingClientRect().top / z, y = p.all.map(c => y0 + c.offsetTop - p.box.offsetTop); // места без сдвигов
    const lastY = y[p.cards.length - 1], pin = Math.min(PIN, lastY);
    if (box0 === p.box && top0 !== null) vel += lim(top0 - y0, -60, 60) * .16;
    top0 = y0; box0 = p.box;
    p.all.forEach((c, i) => {
      if (y[i] > innerHeight / z + 300) { if (c.style.translate) c.style.translate = c.style.scale = ""; return; }
      const card = i < p.cards.length, held = card ? Math.max(0, pin - y[i]) : 0, deep = Math.min(4, held / STEP);
      const s = held ? held - deep * 7 : x * lim((Math.min(y[i], lastY) - Math.max(pin, y[0])) / STEP, 0, 9);
      c.style.translate = Math.abs(s) > .2 ? `0 ${s.toFixed(1)}px` : ""; c.style.scale = deep > .01 ? (1 - deep * .035).toFixed(4) : "";
    });
    const b = document.querySelector(".ios-art .ia-door .bolts"); if (b) b.style.rotate = ((y[0] - x * 6) * -.12).toFixed(2) + "deg"; // дверь на фоне поворачивается вместе с листанием
  };
  const tick = t => {
    const dt = Math.min(2, (t - prev) / 16.7) || 1; prev = t;
    vel += (pull - x) * .09 * dt; vel *= Math.pow(.82, dt); x = lim(x + vel * dt, -22, 30);
    place();
    if (Math.abs(vel) > .03 || Math.abs(pull - x) > .1) requestAnimationFrame(tick);
    else { x = pull; vel = 0; running = false; place(); vel = 0; }
  };
  const kick = () => { if (!running && !mq.matches && pile()) { running = true; prev = performance.now(); requestAnimationFrame(tick); } };
  if (app) {
    let y1 = null;
    addEventListener("scroll", kick, { passive: true });
    document.addEventListener("touchstart", e => { y1 = e.touches.length === 1 && e.target.closest("#list") ? e.touches[0].clientY : null; }, { passive: true });
    document.addEventListener("touchmove", e => { if (y1 === null) return; const d = e.touches[0].clientY - y1; pull = 26 * Math.tanh(d / 260); kick(); }, { passive: true });
    for (const n of ["touchend", "touchcancel"]) document.addEventListener(n, () => { y1 = null; pull = 0; kick(); }, { passive: true });
    addEventListener("wheel", e => { if (document.scrollingElement.scrollHeight <= innerHeight + 2 && e.target.closest("#list")) { vel -= lim(e.deltaY, -60, 60) * .05; kick(); } }, { passive: true }); // мышь, когда листать нечего
  }

  const key = () => [view, view === "notes" ? notesViewMode : filter + listMode].join();
  let was = null, sel = null;
  const base = window.render;
  window.render = function (...a) {
    const cards = view === "vault" || view === "notes", from = new Map();
    if (app && cards && !mq.matches && wlSel !== sel) spots(sel).forEach((c, id) => from.set(id, c.getBoundingClientRect()));
    const out = base.apply(this, a);
    const k = key();
    if (app && cards && !mq.matches) { top0 = null; place(); }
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
