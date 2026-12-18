"use strict";
(() => {
  if (self !== top) { document.documentElement.textContent = ""; return; } // чужой фрейм
  const $ = id => document.getElementById(id), H = document.documentElement;
  const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const en = () => H.lang === "en", T = (r, e) => en() ? e : r;
  const setLang = l => {
    H.lang = l; $("lang").textContent = l === "en" ? "RU" : "EN"; document.title = T("SHUT — помощь", "SHUT — help");
    document.querySelectorAll("[data-ru]").forEach(o => { o.textContent = en() ? o.dataset.en : o.dataset.ru; });
  };
  setLang(get("vault.lang") || (/^(ru|be|uk|kk|ky|uz|tg|hy|az)\b/i.test(navigator.language || "") ? "ru" : "en"));
  $("lang").onclick = () => { const l = en() ? "ru" : "en"; try { localStorage.setItem("vault.lang", l); } catch {} setLang(l); dispatchEvent(new Event("shut-lang")); };

  let fresh = false;
  const title = () => { document.title = (fresh ? T("● Новый ответ — ", "● New reply — ") : "") + T("SHUT — помощь", "SHUT — help"); };
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { fresh = false; title(); } });

  supportChat(document, { onReply: () => { if (document.hidden) { fresh = true; title(); } } });
})();

// Ссылка вида help.html#ext сразу раскрывает нужный ответ на выбранном языке
(() => {
  const go = () => {
    const id = location.hash.slice(1), d = id && document.getElementById(document.documentElement.lang === "en" ? id + "-en" : id);
    if (d && d.tagName === "DETAILS") { d.open = true; d.scrollIntoView(); }
  };
  go(); addEventListener("hashchange", go);
})();
