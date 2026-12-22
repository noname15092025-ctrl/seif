"use strict";
/* SHUT · Главная страница сайта: «Войти», меню, «шифрование на глазах», клавиатура */
(() => {
  $("b-login").onclick = () => store.all().length ? gotoUnlock() : $("b-restore").click();

  // Ключ случайный, живёт только в памяти вкладки
  const inp = $("cf-in"), out = $("cf-out");
  let key = null, run = 0;
  const encrypt = async () => {
    const n = ++run, iv = rand(12);
    key = key || crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt"]);
    const c = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key, enc.encode(inp.value)));
    if (n === run) out.textContent = b64(iv) + b64(c);
  };
  inp.addEventListener("input", encrypt); encrypt();

  // Меню на узком экране
  const nav = document.querySelector(".l-nav"), bn = $("b-nav");
  const menu = on => { nav.classList.toggle("open", on); bn.setAttribute("aria-expanded", on); };
  document.addEventListener("click", e => menu(!!e.target.closest("#b-nav") && !nav.classList.contains("open")));
  document.addEventListener("keydown", e => { if (e.key === "Escape" && nav.classList.contains("open")) { menu(false); bn.focus(); } });

  // Ссылки-кнопки без адреса («Назад», «Отмена»…) доступны с клавиатуры
  document.querySelectorAll("a:not([href])").forEach(a => { a.tabIndex = 0; a.setAttribute("role", "button"); });
  document.addEventListener("keydown", e => { if ((e.key === "Enter" || e.key === " ") && e.target.matches("a[role=button]:not([href])")) { e.preventDefault(); e.target.click(); } });
  // «Скачать»: своё устройство — первым и ярче
  const ua = navigator.userAgent, os = /Android/.test(ua) ? "android" : /Windows/.test(ua) ? "windows" : /Macintosh/.test(ua) && navigator.maxTouchPoints < 2 ? "mac" : "";
  const mine = os && document.querySelector(`.dl[data-os=${os}]`);
  if (mine) { mine.classList.add("mine"); mine.parentElement.prepend(mine); }
})();

/* Живая главная: заголовки, веер экранов, свет в слове SHUT. Без движения (системная настройка, ?motion=0) и в приложениях не запускается. */
(() => {
  const root = document.documentElement, start = $("v-start");
  if (!root.classList.contains("mx") || root.matches(".is-app,.is-native") || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  root.classList.add("live");

  // Заголовки расшифровываются при появлении; для чтения с экрана текст всё время обычный
  const SET = "АБВГДЖЗКЛМНПРСТУФХЦЧабвгдежзиклмнопрстуфхцчя0123456789#%&", pick = () => SET[Math.random() * SET.length | 0];
  const decode = el => {
    if (el.dataset.en !== undefined && el.dataset.ru === undefined) el.dataset.ru = el.textContent; // чтобы смена языка не запомнила шифр
    if (el.dataset.enHtml !== undefined && el.dataset.ruHtml === undefined) el.dataset.ruHtml = el.innerHTML;
    const nodes = [], it = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); while (it.nextNode()) nodes.push([it.currentNode, it.currentNode.nodeValue]);
    const total = nodes.reduce((a, n) => a + n[1].length, 0), dur = Math.min(1100, 500 + total * 14), t0 = performance.now();
    el.setAttribute("aria-label", el.innerText.replace(/\s+/g, " ")); el.style.height = el.offsetHeight + "px"; // высота держится, страница не прыгает
    const step = t => {
      const done = Math.min(1, (t - t0) / dur) * (total + 6); let i = 0;
      nodes.forEach(([n, s]) => { n.nodeValue = [...s].map(c => { const k = i++; return k < done - 6 || /\s/.test(c) ? c : k < done + 4 ? pick() : "\u2007"; }).join(""); });
      if (t - t0 < dur) return requestAnimationFrame(step);
      nodes.forEach(([n, s]) => { n.nodeValue = s; }); el.style.height = ""; el.removeAttribute("aria-label");
    };
    requestAnimationFrame(step);
  };
  const seen = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { seen.unobserve(e.target); decode(e.target); } }), { threshold: .4 });
  start.querySelectorAll(".hero-h,.l-h2").forEach(h => seen.observe(h));

  // Экраны приложения раскрываются веером; свет в слове идёт за курсором, на телефоне — за прокруткой
  const shots = start.querySelector("#look .shots"), word = start.querySelector(".wordmark"), foot = start.querySelector(".l-foot");
  [...shots.children].forEach((f, i) => f.style.setProperty("--i", i - 1.5));
  const spot = (x, y) => { const r = word.getBoundingClientRect(); word.style.setProperty("--gx", (x - r.left | 0) + "px"); word.style.setProperty("--gy", (y - r.top | 0) + "px"); };
  const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const scroll = () => {
    wait = false;
    const r = shots.getBoundingClientRect(); if (!r.height) return;
    shots.style.setProperty("--p", Math.max(0, Math.min(1, (innerHeight * .95 - r.top) / (innerHeight * .6))).toFixed(3));
    if (!fine) { const w = word.getBoundingClientRect(); if (w.top < innerHeight) spot(w.left + w.width * Math.min(1, (innerHeight - w.top) / 220), w.top + w.height / 2); }
  };
  let wait = false;
  addEventListener("scroll", () => { if (!wait) { wait = true; requestAnimationFrame(scroll); } }, { passive: true });
  if (fine) foot.addEventListener("pointermove", e => spot(e.clientX, e.clientY), { passive: true });
  new ResizeObserver(scroll).observe(shots);
})();
