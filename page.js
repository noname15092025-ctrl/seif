"use strict";
// Общее для отдельных страниц сайта: язык (тот же, что выбран в SHUT) и защита от чужого фрейма
(() => {
  if (self !== top) { document.documentElement.textContent = ""; return; } // чужой фрейм
  const H = document.documentElement, b = document.getElementById("lang"), get = () => { try { return localStorage.getItem("vault.lang"); } catch { return null; } };
  const set = l => { H.lang = l; b.textContent = l === "en" ? "RU" : "EN"; document.title = H.dataset[l]; dispatchEvent(new Event("lang")); };
  set(get() || (/^(ru|be|uk|kk|ky|uz|tg|hy|az)\b/i.test(navigator.language || "") ? "ru" : "en"));
  b.onclick = () => { const l = H.lang === "en" ? "ru" : "en"; try { localStorage.setItem("vault.lang", l); } catch {} set(l); };
})();
