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
