"use strict";
/* SHUT · Помощь, конфиденциальность и «Как устроена защита» внутри приложения.
   Эти страницы лежат в самом приложении, поэтому открываем их окном, а не в браузере телефона. На сайте ссылки работают как обычно. */
(() => {
  const PAGES = { "help.html": ["Помощь и связь", "Help and contact"], "privacy.html": ["Конфиденциальность", "Privacy"], "security.html": ["Как устроена защита", "How protection works"] };
  const own = href => { try { const u = new URL(href, location.href), f = u.pathname.split("/").pop(); return PAGES[f] && (u.origin === location.origin || u.href.startsWith(SITE_URL)) ? f + u.hash : ""; } catch { return ""; } };

  function openPage(page) {
    const old = document.querySelector(".help-ov"); if (old) old.remove();
    const ov = document.createElement("div"); ov.className = "cal-pop-ov help-ov"; // общий класс окон: закрывается при блокировке и жестом «Назад»
    ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true");
    ov.innerHTML = `<div class="help-bar"><button type="button" class="help-b" data-hw-back hidden aria-label="${T("Назад", "Back")}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><b></b><button type="button" class="help-b" data-hw-close aria-label="${T("Закрыть", "Close")}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div><iframe></iframe>`;
    const fr = ov.querySelector("iframe"), name = ov.querySelector("b"), back = ov.querySelector("[data-hw-back]");
    const close = () => ov.remove();
    const go = p => fr.contentWindow.location.replace(p);
    fr.addEventListener("load", () => {
      let d; try { d = fr.contentDocument; } catch {} if (!d || !d.body) return;
      const f = fr.contentWindow.location.pathname.split("/").pop(), t = PAGES[f]; if (!t) return;
      name.textContent = fr.title = T(t[0], t[1]); back.hidden = f === page.split("#")[0];
      const h = d.querySelector("header"); if (h) h.hidden = true; // своя шапка уже есть
      d.querySelectorAll("a[href]").forEach(a => { if (!a.getAttribute("href").startsWith("#") && !own(a.href) && a.origin !== location.origin) { a.target = "_blank"; a.rel = "noopener noreferrer"; } });
      d.addEventListener("click", e => {
        const a = e.target.closest && e.target.closest("a[href]"); if (!a || a.target === "_blank" || a.getAttribute("href").startsWith("#")) return;
        e.preventDefault(); const p = own(a.href); if (p) go(p); else close(); // ссылка на сам SHUT возвращает в приложение
      });
      d.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
      // пока человек читает и пишет здесь, сейф не должен считать, что им не пользуются
      ["click", "keydown", "touchstart", "scroll"].forEach(ev => fr.contentWindow.addEventListener(ev, resetIdle, { passive: true }));
      // жест «Назад» от левого края
      let x = -1, y = 0;
      d.addEventListener("touchstart", e => { const c = e.touches[0]; x = e.touches.length === 1 && c.clientX < 28 ? c.clientX : -1; y = c.clientY; }, { passive: true });
      d.addEventListener("touchend", e => { const c = e.changedTouches[0]; if (x >= 0 && c.clientX - x > 70 && Math.abs(c.clientY - y) < 70) back.hidden ? close() : go(page); x = -1; }, { passive: true });
    });
    ov.addEventListener("click", e => { if (e.target.closest("[data-hw-back]")) go(page); else if (e.target === ov || e.target.closest("[data-hw-close]")) close(); });
    ov.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
    fr.src = page; document.body.appendChild(ov); ov.querySelector("[data-hw-close]").focus();
  }

  document.addEventListener("click", e => {
    if (!document.documentElement.classList.contains("is-app")) return;
    const a = e.target.closest && e.target.closest("a[href]"), p = a && own(a.href); if (!p) return;
    e.preventDefault(); openPage(p);
  });
})();
