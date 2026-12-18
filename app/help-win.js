"use strict";
/* SHUT · Помощь, чат с поддержкой, «Как устроена защита» и «Конфиденциальность» окнами приложения.
   Тексты берём из help.html, security.html и privacy.html: они лежат в самом приложении, и править их нужно только там.
   На сайте окна открываются внутри сейфа, а с главной страницы ссылки ведут на сами страницы. */
(() => {
  const PAGES = { "help.html": ["Помощь и связь", "Help and contact"], "privacy.html": ["Конфиденциальность", "Privacy"], "security.html": ["Как устроена защита", "How protection works"] };
  const own = href => { try { const u = new URL(href, location.href), f = u.pathname.split("/").pop(); return PAGES[f] && (u.origin === location.origin || u.href.startsWith(SITE_URL)) ? f : ""; } catch { return ""; } };
  const L = () => lang === "en" ? "en" : "ru";
  const ic = d => `<svg class="hw-i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const CHAT = ic('<path d="M5 5h14a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 17h-7l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 5z"/>');
  const LOCK = ic('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>');
  const DOC = ic('<path d="M6 3h9l4 4v14H6z"/><path d="M9 12h7M9 16h5"/>');

  // Страница из приложения: оставляем только выбранный язык, чужие ссылки открываем в браузере
  async function load(page) {
    const r = await fetch(page); if (!r.ok) throw 0;
    const d = new DOMParser().parseFromString(await r.text(), "text/html"), main = document.adoptNode(d.querySelector("main"));
    main.querySelectorAll(`[lang="${L() === "en" ? "ru" : "en"}"], header, nav, h1`).forEach(x => x.remove());
    main.querySelectorAll(".d > a[href^='#']:only-child").forEach(x => x.parentNode.remove()); // переход к другому языку
    main.querySelectorAll("[data-ru]").forEach(o => { o.textContent = L() === "en" ? o.dataset.en : o.dataset.ru; });
    main.querySelectorAll("a[href]").forEach(a => { if (!own(a.href)) { a.target = "_blank"; a.rel = "noopener noreferrer"; } });
    return main;
  }
  // Окна ложатся стопкой: крестик и жест «Назад» закрывают верхнее, под ним остаётся предыдущее
  function win(title, cls) {
    const from = document.activeElement, close = () => { ov.remove(); if (from && from.isConnected) from.focus({ preventScroll: true }); };
    const ov = document.createElement("div"); ov.className = "cal-pop-ov ps-ov hw-ov";
    ov.innerHTML = `<div class="cal-pop ps-pop hw-pop ${cls || ""}" tabindex="-1" role="dialog" aria-modal="true" aria-label="${title}"><div class="hw-top"><h3>${title}</h3><button type="button" class="cp-x" data-hw-x aria-label="${T("Закрыть", "Close")}"></button></div><div class="hw-body"></div></div>`;
    ov.addEventListener("click", e => { if (e.target === ov || e.target.closest("[data-hw-x]")) { e.stopPropagation(); close(); } });
    ov.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); close(); } });
    document.body.appendChild(ov); ov.firstChild.focus({ preventScroll: true }); return ov.querySelector(".hw-body");
  }

  function drawHelp(body, main) {
    const row = (k, i, t, s) => `<button type="button" class="ps-row" data-hw="${k}">${i}<span class="ps-l"><b>${t}</b>${s ? `<small>${s}</small>` : ""}</span><span class="ps-ch">›</span></button>`;
    body.innerHTML = `<div class="ps-list">${row("chat", CHAT, T("Написать в поддержку", "Write to support"), T("Ответ придёт в этот чат", "The reply comes to this chat"))}</div><h4>${T("Частые вопросы", "Common questions")}</h4><div class="hw-faq"></div><div class="ps-list hw-more">${row("security.html", LOCK, T("Как устроена защита", "How protection works"))}${row("privacy.html", DOC, T("Конфиденциальность", "Privacy"))}</div>`;
    const faq = body.querySelector(".hw-faq"); faq.append(...main.querySelectorAll("details"));
    faq.addEventListener("toggle", e => { if (e.target.open) faq.querySelectorAll("details[open]").forEach(d => { if (d !== e.target) d.open = false; }); }, true); // открыт один ответ
    body.addEventListener("click", e => { const b = e.target.closest("[data-hw]"); if (b) b.dataset.hw === "chat" ? openChat() : openPage(b.dataset.hw); });
  }
  async function openChat() {
    const body = win(T("Поддержка", "Support"), "hw-chat");
    try {
      const main = await load("help.html");
      body.append(...["#chat", ".warn", "#other", "#form"].map(s => main.querySelector(s)));
      body.querySelector("#wait").textContent = T("Ответ появится здесь сам. Окно можно закрыть и вернуться позже.", "The reply will appear here by itself. You can close this window and come back later.");
      supportChat(body, { confirm: t => confirmBox(t, T("Удалить", "Delete"), true) });
    } catch { body.textContent = T("Не удалось открыть. Попробуйте ещё раз.", "Could not open. Please try again."); }
  }
  async function openPage(page) {
    const body = win(T(PAGES[page][0], PAGES[page][1]), page === "help.html" ? "" : "hw-doc");
    try {
      const main = await load(page);
      if (page === "help.html") drawHelp(body, main); else body.append(...main.childNodes);
    } catch { body.textContent = T("Не удалось открыть. Попробуйте ещё раз.", "Could not open. Please try again."); }
  }

  document.addEventListener("click", e => {
    // на сайте окно — только внутри открытого сейфа: с главной и из нового окна (Ctrl, средняя кнопка) открывается страница
    if (!document.documentElement.classList.contains("is-app") && !vaultKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const a = e.target.closest && e.target.closest("a[href]"), p = a && own(a.href); if (!p) return;
    e.preventDefault(); openPage(p);
  });
})();
