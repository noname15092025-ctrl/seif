"use strict";
/* ======================================================================
   SHUT · Режим мобильного приложения (Android / iPhone).
   Включается внутри приложения (Capacitor) и на сайте с телефона (экран уже 761px).
   На компьютере сайт прежний. Стартовый экран «как в приложении» — только в самом приложении
   (класс is-native), на сайте остаётся обычная стартовая страница.
   Для проверки приложения в браузере: index.html?app=1
   - нижняя панель вкладок: Главная · Сейф · Задачи · Календарь · Заметки;
   - вместо «+ Добавить» — круглая кнопка над панелью;
   - меню (генератор, аудит, настройки, блокировка) — по кнопке-аватару слева сверху;
   - окна выезжают снизу, нажатия дают отклик, без «сайтовых» эффектов наведения.
   ====================================================================== */
(() => {
  const forced = /[?&]app=1\b/.test(location.search);
  const native = (typeof NATIVE !== "undefined" && NATIVE) || forced;
  const mq = window.matchMedia ? matchMedia("(max-width: 760px)") : { matches: false };
  const H = document.documentElement;
  const applyMode = () => H.classList.toggle("is-app", !!native); // вид приложения — только в нативной сборке (или ?app=1), в браузере телефона — обычный сайт
  H.classList.toggle("is-native", native);
  // На сайте страницу можно увеличить пальцами (WCAG 1.4.4), в приложении масштаб закреплён
  if (native) { const vp = document.querySelector("meta[name=viewport]"); if (vp) vp.content += ", maximum-scale=1, user-scalable=no"; }
  try { const plat = window.Capacitor && Capacitor.getPlatform ? Capacitor.getPlatform() : ""; H.classList.toggle("is-ios", plat === "ios" || plat === "android" || /[?&](ios|android)=1\b/.test(location.search)); H.classList.toggle("is-android", plat === "android" || /[?&]android=1\b/.test(location.search)); } catch {}
  H.classList.add("is-glass"); // стеклянный стиль — и в приложении, и на сайте (на компьютере тоже)
  applyMode();
  if (!native && mq.addEventListener) mq.addEventListener("change", applyMode); // повернули/растянули окно — переключаемся
  const on = () => H.classList.contains("is-app");

  const vv = $("v-vault"); if (!vv) return;
  const ico = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const TABS = [
    ["home", T("Главная", "Home"), ico('<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>')],
    ["vault", T("Сейф", "Vault"), ico('<rect x="4" y="10" width="16" height="10" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>')],
    ["tasks", T("Задачи", "Tasks"), ico('<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/>')],
    ["calendar", T("Календарь", "Calendar"), ico('<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/>')],
    ["notes", T("Заметки", "Notes"), ico('<path d="M6 3h9l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5M8.5 13h7M8.5 17h5"/>')],
  ];
  const bar = document.createElement("nav");
  bar.className = "app-tabs"; bar.setAttribute("aria-label", T("Разделы", "Sections"));
  const IOS_PLAN = H.classList.contains("is-ios"); // iPhone: «Задачи» + «Календарь» = одна вкладка «План»
  const TABS2 = IOS_PLAN ? TABS.filter(t => t[0] !== "tasks").map(t => t[0] === "calendar" ? ["calendar", T("План", "Plan"), t[2]] : t) : TABS;
  bar.innerHTML = TABS2.map(([v, l, i]) => `<button type="button" class="app-tab" data-tab="${v}">${i}<span>${l}</span></button>`).join("");
  vv.appendChild(bar);

  const tap = () => { try { navigator.vibrate && navigator.vibrate(6); } catch {} };
  const sync = v => bar.querySelectorAll(".app-tab").forEach(b => b.classList.toggle("on", b.dataset.tab === v));

  bar.onclick = e => {
    const b = e.target.closest(".app-tab"); if (!b) return;
    tap();
    const v = b.dataset.tab;
    document.querySelectorAll(".cal-pop-ov, .qa-ov").forEach(o => o.remove());
    if (view === "notes" && v !== "notes" && typeof dropBlankNotes === "function") (async () => { try { saveNote.cancel(); await saveNoteCore(); } catch {} return dropBlankNotes(null, true); })().then(ok => { if (ok) renderNav(); }).catch(() => {});
    vv.classList.remove("nav-open", "show-detail");
    if (v === view && v !== "vault") { window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    if (v === "vault") { view = "vault"; filter = H.classList.contains("is-ios") ? "t:login" : "all"; selectedId = null; $("search").value = ""; setViewChrome("vault"); renderNav(); render(); }
    else setView(v);
    window.scrollTo(0, 0);
  };

  // Крупный заголовок раздела (как в приложениях iOS / Android) и кнопка поиска вместо постоянного поля
  const top = vv.querySelector(".list-top");
  const title = document.createElement("h1"); title.className = "app-title";
  top.after(title);
  const sBtn = document.createElement("button");
  sBtn.type = "button"; sBtn.className = "ib app-search-btn"; sBtn.setAttribute("aria-label", T("Поиск", "Search"));
  sBtn.innerHTML = ico('<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>');
  top.appendChild(sBtn);
  sBtn.onclick = () => {
    tap();
    if (H.classList.contains("is-ios") || view === "home") { qaOpen(); return; } // телефон и главная — единый «Поиск по всему»
    const on = !vv.classList.contains("app-search-on");
    vv.classList.toggle("app-search-on", on);
    if (on) setTimeout(() => $("search").focus(), 30);
    else if ($("search").value) { $("search").value = ""; render(); }
  };
  const NAMES = { home: "", vault: T("Сейф", "Vault"), tasks: T("Задачи", "Tasks"), calendar: H.classList.contains("is-ios") ? T("План", "Plan") : T("Календарь", "Calendar"), notes: T("Заметки", "Notes") };
  const setTitle = v => { title.textContent = NAMES[v] || ""; title.classList.toggle("hidden", !NAMES[v]); };

  // подсветка активной вкладки при любом переключении раздела (в том числе из меню и виджета)
  // История переходов между разделами: системная кнопка «Назад» на Android возвращает на прошлый раздел,
  // а из приложения выходит только с главной, когда возвращаться уже некуда.
  const navHist = []; let shownView = typeof view !== "undefined" ? view : "home", goingBack = false;
  const origChrome = setViewChrome;
  setViewChrome = function (v) {
    if (!goingBack && v !== shownView && shownView) { navHist.push(shownView); if (navHist.length > 30) navHist.shift(); }
    shownView = v;
    origChrome(v); sync(v); setTitle(v);
    if (!$("search").value) vv.classList.remove("app-search-on");
    placeSearch(v);
  };
  // В разделах поле поиска стоит прямо на странице под заголовком и фильтрами — как в веб-версии и на компьютере
  const sHold = document.createElement("div"); sHold.className = "app-vsearch";
  sHold.innerHTML = `<svg class="app-vsearch-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></svg>`;
  function placeSearch(v) {
    const s = $("search"), chips = $("vault-chips"), head = $("ws-head");
    if (H.classList.contains("is-ios")) { // телефон: единый «Поиск по всему» по кнопке-лупе, встроенной строки-фильтра нет
      if (s.parentNode !== top) { const nb = $("b-new-entry"); top.insertBefore(s, nb && nb.parentNode === top ? nb : sBtn); }
      sHold.remove(); vv.classList.remove("app-vsearch-on"); return;
    }
    const anchor = v === "vault" ? chips : (v === "tasks" || v === "notes") && head && !head.classList.contains("hidden") ? head : null;
    if (on() && (anchor || v === "calendar")) {
      if (H.classList.contains("is-ios") && (v === "vault" || v === "notes" || v === "calendar")) { const ls = document.querySelector("#v-vault .list-sub"); if (ls && sHold.parentNode !== ls) ls.prepend(sHold); } // телефон: лупа в строке «N записей»
      else if (anchor && v === "vault") { if (sHold.nextElementSibling !== anchor) anchor.before(sHold); } // в сейфе — над фильтрами, как в макете
      else if (anchor) { if (sHold.previousElementSibling !== anchor) anchor.after(sHold); }
      else if (sHold.nextElementSibling !== $("list")) $("list").before(sHold);
      if (s.parentNode !== sHold) sHold.appendChild(s);
      vv.classList.add("app-vsearch-on");
    } else {
      if (s.parentNode !== top) { const nb = $("b-new-entry"); top.insertBefore(s, nb && nb.parentNode === top ? nb : sBtn); }
      sHold.remove(); // без поля — не оставляем на странице одинокую лупу
      vv.classList.remove("app-vsearch-on");
    }
  }
  if (mq.addEventListener) mq.addEventListener("change", () => placeSearch(typeof view !== "undefined" ? view : "home"));
  placeSearch(typeof view !== "undefined" ? view : "home");
  // вызывается из обработчика «Назад» (app.js). true — шаг назад сделан, выходить из приложения не нужно
  window.appNavBack = () => {
    if (typeof vaultKey === "undefined" || !vaultKey || $("v-vault").classList.contains("hidden")) return false; // сейф закрыт — нечего листать
    if (shownView === "home") { navHist.length = 0; return false; } // с главной — свернуть приложение
    let prev = navHist.pop();
    while (prev && prev === shownView) prev = navHist.pop();
    if (!prev && shownView !== "home") prev = "home";
    if (!prev) return false;
    goingBack = true;
    try {
      if (prev === "vault") { view = "vault"; filter = "all"; selectedId = null; $("search").value = ""; setViewChrome("vault"); renderNav(); render(); }
      else setView(prev);
    } finally { goingBack = false; }
    window.scrollTo(0, 0);
    return true;
  };
  setTitle(typeof view !== "undefined" ? view : "home");
  sync(typeof view !== "undefined" ? view : "home");

  // Календарь: полоска дней недели над сеткой (как в календаре телефона) и листание свайпом
  if (typeof renderCalendar === "function") {
    const origCal = renderCalendar;
    renderCalendar = function () { origCal.apply(this, arguments); try { weekStrip(); } catch {} };
  }
  function weekStrip() {
    if (!on() || calView !== "day") return;
    const bar = document.querySelector(".cal-bar"); if (!bar) return;
    const d0 = cDayStart(calDate), mon = cAddDays(d0, -((d0.getDay() + 6) % 7)), today = cDayStart(new Date());
    let h = '<div class="app-week">';
    for (let i = 0; i < 7; i++) {
      const d = cAddDays(mon, i);
      h += `<button type="button" class="aw-d${+d === +d0 ? " on" : ""}${+d === +today ? " today" : ""}" data-aw="${i}"><span>${d.toLocaleDateString(cLoc(), { weekday: "short" }).replace(".", "")}</span><b>${d.getDate()}</b></button>`;
    }
    const tt = bar.querySelector(".cal-title"); if (tt) { // как в макете: мелко «Декабрь 2026», крупно «Суббота, 5»
      const my = d0.toLocaleDateString(cLoc(), { month: "long", year: "numeric" }).replace(" г.", ""), wd = d0.toLocaleDateString(cLoc(), { weekday: "long" });
      tt.innerHTML = `<small class="cal-my">${esc(my.charAt(0).toUpperCase() + my.slice(1))}</small>${esc(wd.charAt(0).toUpperCase() + wd.slice(1))}, ${d0.getDate()}`; }
    bar.insertAdjacentHTML("afterend", h + "</div>");
    bar.nextElementSibling.onclick = e => { const b = e.target.closest("[data-aw]"); if (!b) return; tap(); calDate = cAddDays(mon, +b.dataset.aw); renderCalendar(); };
  }
  let sx = 0, sy = 0;
  $("list").addEventListener("touchstart", e => { const t = e.touches[0]; sx = t.clientX; sy = t.clientY; }, { passive: true });
  $("list").addEventListener("touchend", e => {
    if (!on() || view !== "calendar" || document.querySelector(".cal-pop-ov") || !e.target.closest(".cal-v-month, .cal-v-week")) return;
    const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) { const b = document.querySelector(`[data-cal-step="${dx < 0 ? 1 : -1}"]`); if (b) b.click(); }
  }, { passive: true });

  // Задачи: нажатие на задачу открывает карточку-шторку (название, срок, приоритет, подзадачи).
  // Закрывается крестиком, нажатием мимо или системной кнопкой «Назад»; изменения сохраняются при закрытии.
  $("list").addEventListener("click", e => {
    if (view !== "tasks") return;
    const row = e.target.closest(".task-row"); if (!row || e.target.closest("button, input, a")) return;
    const x = tasksList().find(t => t.id === row.dataset.id); if (!x) return;
    e.stopPropagation(); e.preventDefault(); tap(); taskSheet(x);
  }, true);
  window.taskSheet = x => taskSheet(x); // и с Главной — быстрый просмотр
  function taskSheet(x) {
    const PR = [[0, T("Нет", "None")], [1, T("Низкий", "Low")], [2, T("Средний", "Medium")], [3, T("Высокий", "High")]];
    const subs = x.subs || [];
    const ov = document.createElement("div"); ov.className = "cal-pop-ov";
    ov.innerHTML = `<div class="cal-pop ts-pop" role="dialog" aria-modal="true">
      <div class="cp-top"><button type="button" class="ts-done${x.done ? " on" : ""}" data-ts-done>${x.done ? T("✓ Выполнена", "✓ Done") : T("Отметить выполненной", "Mark as done")}</button><button type="button" class="cp-x" data-ts-x aria-label="${T("Закрыть", "Close")}">✕</button></div>
      <textarea class="ts-title" rows="1" maxlength="200" placeholder="${T("Название задачи", "Task name")}">${esc(x.title || "")}</textarea>
      <label class="ts-l">${T("Срок", "Due date")}</label>
      <div class="ts-row"><input type="date" class="field ts-due" value="${esc(x.due || "")}"><button type="button" class="ghost ts-clear${x.due ? "" : " on"}" data-ts-nodue>${T("Без срока", "No date")}</button></div>
      <label class="ts-l">${T("Приоритет", "Priority")}</label>
      <div class="ts-pri">${PR.map(([v, l]) => `<button type="button" class="ts-p p${v}${(x.priority || 0) === v ? " on" : ""}" data-ts-pri="${v}">${l}</button>`).join("")}</div>
      ${subs.length ? `<label class="ts-l">${T("Подзадачи", "Subtasks")} · ${subs.filter(s => s.done).length}/${subs.length}</label><div class="ts-subs">${subs.map((s, i) => `<button type="button" class="ts-sub${s.done ? " on" : ""}" data-ts-sub="${i}"><i>${s.done ? "✓" : ""}</i><span>${esc(s.t || "")}</span></button>`).join("")}</div>` : ""}
      <div class="ts-foot"><button type="button" class="ghost ts-del" data-ts-del>${T("Удалить", "Delete")}</button><button type="button" class="cp-save" data-ts-x>${T("Готово", "Done")}</button></div>
    </div>`;
    document.body.appendChild(ov);
    { const p = ov.querySelector(".ts-pop"); p.addEventListener("scroll", () => p.classList.toggle("scrolled", p.scrollTop > 4), { passive: true }); } // подложка под шапкой — только когда список прокручен
    let pri = x.priority || 0, done = !!x.done, due = x.due || "", changed = false;
    const title = ov.querySelector(".ts-title"), dueI = ov.querySelector(".ts-due");
    dueI.onchange = () => { due = dueI.value; changed = true; ov.querySelector("[data-ts-nodue]").classList.toggle("on", !due); };
    const close = async del => {
      if (!document.body.contains(ov)) return;
      ov.remove();
      if (del) { x.deletedAt = Date.now(); }
      else {
        const t = title.value.trim();
        if (t && t !== x.title) { x.title = t; changed = true; }
        if (pri !== (x.priority || 0)) { x.priority = pri; changed = true; }
        if (done !== !!x.done) { x.done = done; changed = true; }
        if (due !== (x.due || "")) { x.due = due; changed = true; }
        if (!changed) return;
        x.updated = Date.now();
      }
      await persist(); renderNav(); if (view === "tasks") renderTasks(); else render(); // на Главной/в Плане — перерисовать текущий экран, а не список задач
    };
    ov.onclick = e => {
      if (e.target === ov || e.target.closest("[data-ts-x]")) return close(false);
      if (e.target.closest("[data-ts-del]")) return close(true);
      const d = e.target.closest("[data-ts-done]");
      if (d) { tap(); done = !done; d.classList.toggle("on", done); d.textContent = done ? T("✓ Выполнена", "✓ Done") : T("Отметить выполненной", "Mark as done"); return; }
      const p = e.target.closest("[data-ts-pri]");
      if (p) { tap(); pri = +p.dataset.tsPri; ov.querySelectorAll("[data-ts-pri]").forEach(b => b.classList.toggle("on", b === p)); return; }
      if (e.target.closest("[data-ts-nodue]")) { due = ""; dueI.value = ""; e.target.closest("[data-ts-nodue]").classList.add("on"); changed = true; return; }
      const s = e.target.closest("[data-ts-sub]");
      if (s) { tap(); const it = subs[+s.dataset.tsSub]; it.done = !it.done; changed = true; s.classList.toggle("on", it.done); s.querySelector("i").textContent = it.done ? "✓" : ""; }
    };
    ov.addEventListener("keydown", e => { if (e.key === "Escape") close(false); });
  }

  // События: нажатие на существующее событие открывает карточку просмотра, редактор — по кнопке «Изменить»
  if (typeof calOpenPop === "function") {
    const origPop = calOpenPop;
    calOpenPop = function (e, occ, ...rest) {
      if (!e || !e.id) return origPop.call(this, e, occ, ...rest); // новое событие — сразу редактор
      eventSheet(e, occ, () => origPop.call(this, e, occ, ...rest));
    };
  }
  function eventSheet(e, occ, edit) {
    let [S, E] = evBounds(e);
    if (occ && occ.s) { const dur = E - S; S = new Date(occ.s); E = new Date(S.getTime() + dur); }
    const today = cDayStart(new Date());
    const dayTxt = d => { const k = Math.round((cDayStart(d) - today) / 864e5); return k === 0 ? T("Сегодня", "Today") : k === 1 ? T("Завтра", "Tomorrow") : k === -1 ? T("Вчера", "Yesterday") : d.toLocaleDateString(cLoc(), { weekday: "short", day: "numeric", month: "long" }); };
    const when = e.allDay ? dayTxt(S) + T(", весь день", ", all day") : dayTxt(S) + ", " + cHm(S) + " – " + (cSameDay(S, E) ? "" : dayTxt(E) + ", ") + cHm(E);
    const REP = { daily: T("Каждый день", "Daily"), weekdays: T("По будням", "Weekdays"), weekly: T("Каждую неделю", "Weekly"), monthly: T("Каждый месяц", "Monthly"), yearly: T("Каждый год", "Yearly") };
    const row = (ic, txt) => `<div class="es-row"><span class="es-ic">${ic}</span><div>${txt}</div></div>`;
    const ov = document.createElement("div"); ov.className = "cal-pop-ov";
    ov.innerHTML = `<div class="cal-pop es-pop" role="dialog" aria-modal="true">
      <div class="cp-top"><span></span><button type="button" class="cp-x" data-es-x aria-label="${T("Закрыть", "Close")}">✕</button></div>
      <div class="es-head"><i class="es-dot c-${+e.color || 0}"></i><h2>${esc(e.title || T("Без названия", "(No title)"))}</h2></div>
      ${row(ico('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'), esc(when))}
      ${e.repeat && e.repeat !== "none" ? row(ico('<path d="M4 12a8 8 0 0 1 13.7-5.6L20 9M20 4v5h-5M20 12a8 8 0 0 1-13.7 5.6L4 15M4 20v-5h5"/>'), esc(REP[e.repeat] || e.repeat) + (e.until ? T(" до ", " until ") + esc(e.until) : "")) : ""}
      ${e.location ? row(ico('<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>'), esc(e.location)) : ""}
      ${e.guests ? row(ico('<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6M15.5 5.6a3.2 3.2 0 0 1 0 5.8M17.5 14.6c1.6.6 2.7 2 3 4.4"/>'), esc(e.guests)) : ""}
      ${e.meet ? `<button type="button" class="es-meet" data-es-meet>${T("Подключиться к встрече", "Join meeting")}</button>` : ""}
      ${e.note ? `<div class="es-note">${esc(e.note)}</div>` : ""}
      <div class="ts-foot"><span></span><button type="button" class="cp-save" data-es-edit>${T("Изменить", "Edit")}</button></div>
    </div>`;
    document.body.appendChild(ov);
    const close = () => ov.remove();
    ov.onclick = ev => {
      if (ev.target === ov || ev.target.closest("[data-es-x]")) return close();
      if (ev.target.closest("[data-es-edit]")) { tap(); close(); edit(); return; }
      if (ev.target.closest("[data-es-meet]")) { const u = safeUrl(e.meet); if (u) openExternal(u); }
    };
    ov.addEventListener("keydown", ev => { if (ev.key === "Escape") close(); });
  }


  /* ---------- Один шаг «назад»: и для кнопки Android, и для кнопки «Назад» браузера ----------
     По порядку: закрыть окно → закрыть запись/заметку → закрыть страницу (настройки, генератор…) →
     закрыть меню → вернуться на прошлый раздел. false — шагать некуда. */
  let backing = false;
  window.appBackStep = () => {
    backing = true;
    try {
      const ov = [...document.querySelectorAll(".att-viewer, .cal-pop-ov, .qa-ov")].pop();
      if (ov) {
        const esc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true });
        ov.dispatchEvent(esc); document.dispatchEvent(esc);
        if (document.body.contains(ov)) ov.click();
        if (document.body.contains(ov)) ov.remove();
        return true;
      }
      const md = $("modal"); if (md && !md.classList.contains("hidden")) { const b = [...md.querySelectorAll("#modal-btns button")].pop(); if (b) b.click(); return true; }
      if (vv.classList.contains("show-detail")) { const bk = [...vv.querySelectorAll("[data-note-back], [data-detail-back]")].find(b => b.offsetParent); if (bk) bk.click(); else vv.classList.remove("show-detail"); return true; }
      const pb = [...document.querySelectorAll("[data-back-vault], [data-guide-back]")].find(b => b.offsetParent); if (pb) { pb.click(); return true; }
      if (vv.classList.contains("nav-open")) { vv.classList.remove("nav-open"); return true; }
      return window.appNavBack ? window.appNavBack() : false;
    } finally { backing = false; }
  };

  /* ---------- Сайт: кнопка «Назад» браузера (и жест «назад» в Safari/Chrome) ----------
     Каждый «шаг вперёд» (раздел, открытая запись, окно, страница) кладёт запись в историю браузера,
     «Назад» браузера делает один шаг назад внутри SHUT, а не уходит с сайта. */
  if (!native && window.history && history.pushState) {
    const url = location.pathname + location.search; // без «#…»: якорь стартовой страницы больше не прилипает
    let depth = 0;
    const push = () => { if (backing || typeof vaultKey === "undefined" || !vaultKey) return; depth++; history.pushState({ shut: depth }, "", url); };
    // раздел
    const chrome2 = setViewChrome;
    let lastV = typeof view !== "undefined" ? view : "home";
    setViewChrome = function (v) { const was = lastV; lastV = v; chrome2(v); if (!backing && was !== v && vv && !vv.classList.contains("hidden")) push(); };
    // открытая запись/заметка, окна, страницы
    new MutationObserver(ms => {
      for (const m of ms) {
        if (m.type === "attributes" && m.target === vv && vv.classList.contains("show-detail") && !(m.oldValue || "").includes("show-detail")) push();
        else if (m.type === "attributes" && m.target !== vv && m.target.tagName === "SECTION" && !m.target.classList.contains("hidden") && (m.oldValue || "").includes("hidden") && m.target.querySelector("[data-back-vault]")) push();
        else if (m.type === "childList") m.addedNodes.forEach(n => { if (n.nodeType === 1 && n.matches(".cal-pop-ov, .qa-ov, .att-viewer")) push(); });
        // экраны входа/создания/восстановления (сейф закрыт): тоже шаг в истории — «Назад» вернёт на стартовую
        if (m.type === "attributes" && m.target.tagName === "SECTION" && m.target.classList.contains("center-page") && !m.target.classList.contains("hidden") && (m.oldValue || "").includes("hidden") && !backing && (typeof vaultKey === "undefined" || !vaultKey)) { depth++; history.pushState({ shut: depth, locked: 1 }, "", url); }
      }
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"], attributeOldValue: true });
    window.addEventListener("popstate", () => {
      if (depth > 0) depth--;
      // сейф закрыт и открыт экран входа/создания — «Назад» ведёт на стартовую страницу
      if (typeof vaultKey === "undefined" || !vaultKey) { const st = $("v-start"); if (st && st.classList.contains("hidden")) { backing = true; try { landing(); } finally { backing = false; } } return; }
      if (!window.appBackStep()) { /* внутри SHUT шагать некуда — браузер просто остаётся на месте */ }
    });
  }
  // отклик на нажатие для кнопок верхней панели
  ["b-new-entry", "b-menu"].forEach(id => { const el = $(id); if (el) el.addEventListener("click", tap); });
})();
// Заметки на телефоне по умолчанию плиткой в две колонки (как в макете), если человек сам не выбирал вид
try { if ((document.documentElement.classList.contains("is-app")) && !localStorage.getItem("vault.notesmode")) notesViewMode = "tiles"; } catch {}

/* iPhone: экран входа как в макете «Чёрное стекло» (GPLogin) — большая дверь, поле пароля со стрелкой */
(() => {
  const H = document.documentElement;
  if (!H.classList.contains("is-ios")) return;
  const u = document.getElementById("v-unlock"), pw = document.getElementById("unlock-pw"), go = document.getElementById("b-unlock");
  if (!u || !pw || !go || u.querySelector(".ios-door")) return;
  const top = document.createElement("div"); top.className = "ios-wm"; top.textContent = "SHUT";
  const door = document.createElement("div"); door.className = "ios-door"; door.setAttribute("aria-hidden", "true");
  try { if (typeof svDoor === "function") door.innerHTML = svDoor("g2-door-hero"); } catch {}
  u.prepend(top, door);
  const row = document.createElement("div"); row.className = "ios-pwrow";
  pw.before(row); row.append(pw, go);
  pw.placeholder = (typeof lang !== "undefined" && lang === "en") ? "Master password" : "Мастер-пароль";
  go.setAttribute("aria-label", go.textContent.trim());
  go.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
})();
(() => {
  if (!document.documentElement.classList.contains("is-ios")) return;
  const en = typeof lang !== "undefined" && lang === "en";
  const set = (sel, ru, e) => { const a = document.querySelector(sel); if (a) a.textContent = en ? e : ru; };
  set("#v-unlock #b-forgot", "По фразе", "By phrase"); set("#v-unlock [data-dl-start]", "По QR-коду", "By QR code"); set("#v-unlock #b-new2", "Новый профиль", "New profile");
})();

/* Телефон (iPhone и Android): тип записи — одна кнопка с выбранным типом, остальные в выпадающем списке */
(() => {
  const H = document.documentElement, dd = () => H.classList.contains("is-ios") || H.classList.contains("is-app");
  if (!dd()) return;
  const tt = document.getElementById("type-tabs"); if (!tt) return;
  tt.classList.add("ios-dd");
  tt.addEventListener("click", e => {
    const b = e.target.closest(".tab"); if (!b || !dd()) return;
    if (!tt.classList.contains("open")) { e.stopImmediatePropagation(); e.preventDefault(); tt.classList.add("open"); return; }
    setTimeout(() => tt.classList.remove("open"), 0); // выбор применяет обычный обработчик, затем список закрывается
  }, true);
  document.addEventListener("click", e => { if (!tt.contains(e.target)) tt.classList.remove("open"); }, true);
})();

/* iPhone: свой рисунок на фоне каждой вкладки, как в макете — дверь (Сейф), кольца (Задачи), циферблат (Календарь), листы (Заметки) */
(() => {
  /* фон вкладок — теперь и на ПК/вебе */
  const bg = document.getElementById("v-vault"); if (!bg || bg.querySelector(".ios-art")) return;
  const a = document.createElement("div"); a.className = "ios-art"; a.setAttribute("aria-hidden", "true");
  a.innerHTML =
    '<div class="ia-door"><div class="ring"></div><div class="bolts"></div><div class="face"></div><div class="wheel"><i></i><i class="r60"></i><i class="r120"></i></div><div class="hub"></div><div class="sheen"></div><div class="lamp"></div></div>' +
    '<div class="ia-rings"><div class="arc a1"></div><div class="arc a2"></div><div class="arc a3"></div><div class="arc a4"></div></div>' +
    '<div class="ia-dial"><span class="hd h1"></span><span class="hd h2"></span><span class="hd h3"></span><span class="pin"></span></div>' +
    '<div class="ia-sheets"><div class="sheet s1"><i class="w50"></i><i></i><i></i><i class="w70"></i></div><div class="sheet s2"><i class="w40"></i><i></i><i class="w80"></i></div></div>';
  bg.prepend(a);
})();

/* Телефон: на стартовом экране под текстом — три коротких преимущества, чтобы не было пустоты */
(() => {
  if (!document.documentElement.classList.contains("is-app")) return;
  const l = document.querySelector("#v-start .hero-left"), btns = l && l.querySelector(".hero-btns");
  if (!btns || l.querySelector(".st-feats")) return;
  const en = typeof lang !== "undefined" && lang === "en";
  const items = en
    ? [["Zero-knowledge", "We never see your data"], ["12-word key", "Only you can open the vault"], ["Works offline", "Syncs when you're back online"]]
    : [["Нулевое знание", "Мы не видим ваши данные"], ["Ключ из 12 слов", "Открыть сейф можете только вы"], ["Работает офлайн", "Синхронизация при появлении сети"]];
  const ul = document.createElement("ul"); ul.className = "st-feats";
  const ic = ['<path d="M12 3l7 3v6c0 4.2-3 7.6-7 9-4-1.4-7-4.8-7-9V6z"/><path d="M9 12l2 2 4-4"/>', '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M15 8l2 2"/>', '<path d="M3 13a9 9 0 0 1 18 0"/><path d="M7 13a5 5 0 0 1 10 0"/><circle cx="12" cy="17" r="1.6"/>'];
  items.forEach(([b, s], k) => { const li = document.createElement("li"); const i = document.createElement("i"); i.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ic[k] + "</svg>"; const d = document.createElement("div"); const bb = document.createElement("b"); bb.textContent = b; const ss = document.createElement("span"); ss.textContent = s; d.append(bb, ss); li.append(i, d); ul.append(li); });
  btns.before(ul);
})();

/* v232 · Телефон: вкладка «Профиль» в нижней панели вместо кнопки-гамбургера.
   Меню (профиль, блокировка, инструменты, настройки) открывается как отдельный экран над панелью. */
(() => {
  if (!document.documentElement.classList.contains("is-app")) return;
  const vv = document.getElementById("v-vault"), bar = vv && vv.querySelector(".app-tabs");
  if (!bar || bar.querySelector('[data-tab="me"]')) return;
  const b = document.createElement("button"); b.type = "button"; b.className = "app-tab"; b.dataset.tab = "me";
  b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1.2-3.6 4.1-5.5 7.5-5.5s6.3 1.9 7.5 5.5"/></svg><span>' + (typeof lang !== "undefined" && lang === "en" ? "Profile" : "Профиль") + "</span>";
  bar.appendChild(b);
  /* Экран «Профиль»: своя страница (а не выезжающее сбоку меню) — шапка с аватаром и сгруппированные настройки, как в приложениях iOS.
     Каждая строка нажимает на настоящую кнопку приложения, поэтому вся логика остаётся прежней. */
  const P = document.createElement("section"); P.className = "app-prof"; P.setAttribute("aria-label", T("Профиль", "Profile")); vv.appendChild(P);
  const I = {
    lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
    timer: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9v4l2.5 1.5M10 3h4"/>',
    shield: '<path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l2 2M14 9l2 2"/>',
    sync: '<path d="M4 12a8 8 0 0 1 13.7-5.6L20 9M20 4v5h-5M20 12a8 8 0 0 1-13.7 5.6L4 15M4 20v-5h5"/>',
    star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1.1 5.9-5.3-2.9-5.3 2.9 1.1-5.9-4.3-4.1 5.9-.8z"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
    trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>',
    globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.5 3.5 5.5 3.5 8.5s-1 6-3.5 8.5c-2.5-2.5-3.5-5.5-3.5-8.5s1-6 3.5-8.5z"/>',
    book: '<path d="M5 4.5h9a3 3 0 0 1 3 3V20H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h9"/>',
    help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.3c-.8.4-1.2.9-1.2 1.8M12 16.6v.1"/>',
    grid: '<rect x="4.5" y="4.5" width="15" height="15" rx="4"/><path d="M8.5 9.5h7M8.5 13h4"/>',
    swap: '<path d="M7 7h12l-3-3M17 17H5l3 3"/>',
  };
  const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const txt = sel => ((document.querySelector(sel) || {}).textContent || "").trim();
  const row = (act, ic, label, val, danger) => `<button type="button" class="pr-row${danger ? " danger" : ""}" data-pr="${act}"><span class="pr-ic">${svg(I[ic])}</span><span class="pr-l">${label}</span>${val ? `<span class="pr-v">${val}</span>` : ""}<span class="pr-ch">›</span></button>`;
  const draw = () => {
    const name = txt("#vault-name") || T("Профиль", "Profile");
    const live = (typeof entries !== "undefined" ? entries : []).filter(x => !x.deletedAt);
    const cnt = t => live.filter(x => t(x.type)).length;
    const pw = cnt(t => !["task", "page", "event"].includes(t)), tk = cnt(t => t === "task"), nt = cnt(t => t === "page");
    const trash = (typeof entries !== "undefined" ? entries : []).filter(x => x.deletedAt).length;
    const auto = txt("#b-autolock").replace(/^.*?через\s*/i, "").replace(/^⏱\s*/, "") || "—";
    const sync = txt("#sync-ind") || "—";
    const en = typeof lang !== "undefined" && lang === "en";
    P.innerHTML = `<div class="pr-art" aria-hidden="true"><svg viewBox="0 0 320 320"><circle cx="160" cy="160" r="150"/><circle cx="160" cy="160" r="122" stroke-dasharray="2 10"/><circle cx="160" cy="160" r="96"/><circle cx="160" cy="132" r="36"/><path d="M92 228c12-36 38-54 68-54s56 18 68 54"/></svg></div><div class="pr-fade" aria-hidden="true"></div><div class="pr-wrap">
      <header class="pr-head"><span class="pr-ava">${esc((name[0] || "?").toUpperCase())}</span><h1>${esc(name)}</h1>
        <p>${pw} ${T("в сейфе", "in vault")} · ${tk} ${T("задач", "tasks")} · ${nt} ${T("заметок", "notes")}</p>
        <div class="pr-acts"><button type="button" class="pr-btn main" data-pr="lock">${svg(I.lock)}${T("Заблокировать", "Lock")}</button><button type="button" class="pr-btn" data-pr="switch">${svg(I.swap)}${T("Сменить", "Switch")}</button></div></header>
      <h2>${T("Безопасность", "Security")}</h2><div class="pr-grp">
        ${row("autolock", "timer", T("Автоблокировка", "Auto-lock"), esc(auto))}
        ${row("audit", "shield", T("Аудит паролей", "Password audit"))}
        ${row("gen", "key", T("Генератор паролей", "Password generator"))}</div>
      <h2>${T("Данные", "Data")}</h2><div class="pr-grp">
        ${row("sync", "sync", T("Синхронизация", "Sync"), esc(sync.replace(/^Синхронизировано\s*·\s*/, "").replace(/^Synced\s*·\s*/, "")))}
        ${window.widgetInfo ? row("widget", "grid", T("Виджет", "Widget"), [widgetOn() ? T("дела", "plans") : "", widgetNotes().length ? T("заметки: ", "notes: ") + widgetNotes().length : ""].filter(Boolean).join(", ")) : ""}
        ${!window.tgAllowed || tgAllowed() ? row("tg", "sync", T("Telegram-бот", "Telegram bot")) : ""}
        ${window.plusShown && plusShown() ? row("plus", "star", "SHUT Plus", plusActive() ? T("включён", "on") : "") : ""}
        ${row("settings", "gear", T("Настройки и копии", "Settings & backups"))}
        ${row("trash", "trash", T("Корзина", "Trash"), trash ? String(trash) : "")}</div>
      <h2>${T("Ещё", "More")}</h2><div class="pr-grp">
        ${row("lang", "globe", T("Язык", "Language"), en ? "English" : "Русский")}
        ${row("guide", "book", T("Инструкция", "Guide"))}
        ${row("help", "help", T("Помощь и связь", "Help & contact"))}</div>
    </div>`;
  };
  const close = () => { vv.classList.remove("prof-open"); mark(); };
  P.addEventListener("click", e => {
    const r = e.target.closest("[data-pr]"); if (!r) return;
    try { navigator.vibrate && navigator.vibrate(6); } catch {}
    if (window.profAct && profAct(r.dataset.pr, close, draw)) return; // iPhone: окна поверх профиля
    const go = sel => { const el = document.querySelector(sel); if (el) el.click(); };
    switch (r.dataset.pr) {
      case "lock": close(); go("#b-logout"); break;
      case "switch": close(); go("#b-switch"); break;
      case "autolock": go("#b-autolock"); setTimeout(draw, 30); break;
      case "sync": go("#sync-ind"); setTimeout(draw, 600); break;
      case "lang": go(".side-foot [data-lang-toggle]"); setTimeout(draw, 60); break;
      case "audit": close(); go("#b-audit"); break;
      case "gen": close(); go("#b-generator"); break;
      case "settings": close(); go("#b-settings"); break;
      case "plus": plusSheet(); break;
      case "tg": if (typeof tgSheet === "function") tgSheet(); break;
      case "guide": close(); go("aside.side [data-guide]"); break;
      case "help": go("aside.side [data-help]"); break; // окно поверх профиля (help-win.js)
      case "trash": close(); go('#nav [data-filter="trash"]'); break;
    }
  });
  const mark = () => {
    const open = vv.classList.contains("prof-open");
    b.classList.toggle("on", open);
    bar.querySelectorAll('.app-tab:not([data-tab="me"])').forEach(x => x.classList.toggle("dim", open));
  };
  bar.addEventListener("click", e => {
    if (!e.target.closest('[data-tab="me"]')) { if (vv.classList.contains("prof-open")) close(); return; }
    e.stopImmediatePropagation(); e.preventDefault();
    try { navigator.vibrate && navigator.vibrate(6); } catch {}
    if (vv.classList.contains("prof-open")) { close(); return; }
    vv.classList.remove("show-detail", "nav-open"); draw(); P.scrollTop = 0; vv.classList.add("prof-open"); mark();
  }, true);
  // «Назад» (свайп / кнопка Android) сначала закрывает профиль
  const back0 = window.appBackStep;
  if (back0) window.appBackStep = () => { if (vv.classList.contains("prof-open")) { close(); return true; } return back0(); };
  new MutationObserver(mark).observe(vv, { attributes: true, attributeFilter: ["class"] });
  vv.classList.remove("nav-open", "prof-open"); mark(); // после входа профиль закрыт
})();

/* v232 · iPhone: свайп от левого края вправо — «Назад» (закрыть окно / запись / меню / вернуться в прошлый раздел) */
(() => {
  if (!document.documentElement.classList.contains("is-ios")) return;
  let sx = -1, sy = 0, st = 0;
  addEventListener("touchstart", e => { const t = e.touches[0]; if (e.touches.length === 1 && t.clientX < 28) { sx = t.clientX; sy = t.clientY; st = Date.now(); } else sx = -1; }, { passive: true });
  addEventListener("touchend", e => {
    if (sx < 0) return; const t = e.changedTouches[0], dx = t.clientX - sx, dy = Math.abs(t.clientY - sy); sx = -1;
    if (dx > 70 && dy < 70 && Date.now() - st < 800 && typeof window.appBackStep === "function") { try { navigator.vibrate && navigator.vibrate(6); } catch {} window.appBackStep(); }
  }, { passive: true });
})();

/* v232 · Телефон: в заметке редкие действия (закрепить, история, экспорт, в задачу, удалить) спрятаны под «⋯» */
(() => {
  if (!document.documentElement.classList.contains("is-app")) return;
  const add = () => {
    const bar = document.querySelector("#note-editor .note-bar"); if (!bar || bar.querySelector(".nb-more")) return;
    const m = document.createElement("button"); m.type = "button"; m.className = "ib nb-more"; m.setAttribute("aria-label", T("Ещё", "More"));
    m.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18" cy="12" r="1.6"/></svg>';
    const done = bar.querySelector("[data-note-done]"); bar.insertBefore(m, done);
    m.onclick = e => { e.stopPropagation(); if (document.documentElement.classList.contains("is-ios")) return noteMoreSheet(bar); bar.classList.toggle("more-on"); };
  };
  add(); new MutationObserver(add).observe(document.getElementById("note-editor") || document.body, { childList: true, subtree: true });
  document.addEventListener("click", e => { const bar = document.querySelector("#note-editor .note-bar.more-on"); if (bar && !e.target.closest(".nb-more")) setTimeout(() => bar.classList.remove("more-on"), 0); });
})();

/* v236 · Телефон: затемнение под шторкой карточки — нажатие мимо закрывает её (как у событий календаря) */
(() => {
  if (!document.documentElement.classList.contains("is-app")) return;
  const vv = document.getElementById("v-vault"); if (!vv || vv.querySelector(".sheet-bd")) return;
  const bd = document.createElement("div"); bd.className = "sheet-bd"; vv.appendChild(bd);
  bd.addEventListener("click", () => { if (typeof window.appBackStep === "function") window.appBackStep(); else vv.classList.remove("show-detail"); });
})();

/* v238 iOS: короткая подпись папки в карточке заметки */
if (document.documentElement.classList.contains("is-ios")) {
  const fixFolderPh = () => { const f = document.getElementById("note-folder"); const v = T("Папка", "Folder"); if (f && f.placeholder !== v) f.placeholder = v; };
  fixFolderPh(); new MutationObserver(fixFolderPh).observe(document.getElementById("note-editor") || document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["placeholder"] });
}

/* v242 iPhone: «+» по центру нижней панели; спрашивает, что добавить */
(() => {
  if (!document.documentElement.classList.contains("is-ios")) return;
  const nb = document.getElementById("b-new-entry"); if (!nb) return;
  const menu = opts => {
    const ov = document.createElement("div"); ov.className = "cal-pop-ov";
    const IC = { task: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/>', event: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/>', entry: '<rect x="5" y="10" width="14" height="10" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>', note: '<path d="M6 3h9l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5M8.5 13h7M8.5 17h5"/>' };
    ov.innerHTML = `<div class="cal-pop plan-new${opts.length > 2 ? " four" : ""}" role="dialog"><div class="pn-h">${T("Создать", "Create")}</div><div class="pn-grid">${opts.map(([k, b, i]) => `<button type="button" class="pn-b" data-pn="${k}"><span class="pn-ic"><svg viewBox="0 0 24 24" aria-hidden="true">${IC[k]}</svg></span><b>${b}</b><i>${i}</i></button>`).join("")}</div></div>`;
    document.body.appendChild(ov);
    ov.addEventListener("click", ev => {
      const b = ev.target.closest("[data-pn]"); if (b || ev.target === ov) ov.remove(); if (!b) return;
      const k = b.dataset.pn;
      if (k === "task") { if (typeof taskNewPop === "function") taskNewPop(); }
      else if (k === "event") calNew();
      else if (k === "note") { setView("notes"); newNote(); }
      else if (k === "entry") { view = "vault"; filter = "all"; setViewChrome("vault"); renderNav(); render(); clearForm(); showForm(); }
    });
  };
  const O = {
    task: ["task", T("Задача", "Task"), T("дело с галочкой", "a to-do")],
    event: ["event", T("Событие", "Event"), T("встреча на время", "at a set time")],
    entry: ["entry", T("Запись", "Item"), T("пароль, карта, документ", "password, card, doc")],
    note: ["note", T("Заметка", "Note"), T("текст и списки", "text and lists")],
  };
  const plus = () => {
    if (view === "calendar") return menu([O.task, O.event]);
    if (view === "home") return menu([O.task, O.event, O.entry, O.note]);
    nb.click();
  };
  window.appPlus = plus;
  nb.addEventListener("click", e => { if (view !== "calendar") return; e.stopImmediatePropagation(); e.preventDefault(); menu([O.task, O.event]); }, true);
  const add = () => {
    const bar = document.querySelector(".app-tabs"); if (!bar || bar.querySelector(".app-plus")) return;
    const b = document.createElement("button"); b.type = "button"; b.className = "app-plus"; b.setAttribute("aria-label", T("Добавить", "Add"));
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`;
    b.onclick = e => { e.stopPropagation(); try { navigator.vibrate && navigator.vibrate(6); } catch {} plus(); };
    const tabs = bar.querySelectorAll(".app-tab"); tabs[Math.floor(tabs.length / 2)].before(b);
  };
  add(); setTimeout(add, 500);
})();
/* v243 iPhone «План»: после создания/изменения задачи остаёмся в «Плане», а не в старом списке задач */
if (document.documentElement.classList.contains("is-ios") && typeof renderTasks === "function") {
  const rt = renderTasks;
  renderTasks = function () { if (view === "calendar" && typeof renderCalendar === "function") return renderCalendar(); return rt.apply(this, arguments); };
}
/* v243 iPhone: Профиль — аватарка вверху справа; в панели 4 вкладки и «+» ровно по центру */
(() => {
  const H = document.documentElement; if (!H.classList.contains("is-ios")) return;
  const vv = document.getElementById("v-vault"); if (!vv) return;
  const a = document.createElement("button"); a.type = "button"; a.className = "app-ava"; a.setAttribute("aria-label", T("Профиль", "Profile"));
  vv.appendChild(a);
  const letter = () => { const n = ((document.getElementById("vault-name") || {}).textContent || "").trim(); a.textContent = (n[0] || "?").toUpperCase(); };
  letter(); new MutationObserver(letter).observe(document.getElementById("vault-name") || document.body, { childList: true, characterData: true, subtree: true });
  a.onclick = () => {
    try { navigator.vibrate && navigator.vibrate(6); } catch {}
    if (vv.classList.contains("prof-open")) { const cur = document.querySelector(`.app-tabs .app-tab[data-tab="${view}"]`) || document.querySelector('.app-tabs .app-tab[data-tab="home"]'); cur && cur.click(); return; }
    document.querySelector('.app-tabs [data-tab="me"]')?.click();
  };
  const fix = () => { const bar = document.querySelector(".app-tabs"), p = bar && bar.querySelector(".app-plus"), c = bar && bar.querySelector('[data-tab="calendar"]'); if (p && c && p.nextElementSibling !== c) c.before(p); };
  fix(); setTimeout(fix, 600);
})();
/* v244 iPhone: Сейф разбит по типам — сначала «Пароли», дальше карты, скидочные и т.д. */
function iosTypePills(pw, pill, cAtt) { window.__cAtt = cAtt;
  const TYPES = [["t:login", T("Пароли", "Passwords")], ["t:wifi", "Wi-Fi"], ["t:loyalty", T("Скидочные", "Loyalty")], ["t:card", T("Карты", "Cards")], ["t:doc", T("Документы", "Docs")], ["t:bank", T("Счета", "Accounts")], ["t:crypto", T("Крипто", "Crypto")], ["t:key", T("Ключи", "Keys")], ["t:contact", T("Контакты", "Contacts")], ["t:note", T("Заметки", "Notes")], ["t:custom", T("Своё", "Custom")]];
  const n = t => pw.filter(x => x.type === t.slice(2)).length;
  return TYPES.map(([k, l]) => pill(k, l, n(k))).join(""); // v277: Избранное/Внимание/Все — в выпадающем списке рядом с «А → Я»
}
if (document.documentElement.classList.contains("is-ios") && typeof filter !== "undefined" && filter === "all") filter = "t:login";
/* v244 iPhone: карты как в «Кошельке» — стопка внизу, выбранная крупно сверху */
let wlSel = null;
function iosWallet(list, el, subline) {
  el.classList.remove("tiles-mode");
  const loy = filter === "t:loyalty", bank = filter === "t:card", gen = !loy && !bank;
  const items = gen ? list : list.slice().sort((a, b) => (b.used || 0) - (a.used || 0) || String(a.title).localeCompare(String(b.title))); // пароли — в порядке, выбранном в списке «А → Я»
  if (wlSel && !items.some(x => x.id === wlSel)) wlSel = null;
  const num = x => String((x.f || {}).num || x.num || x.number || "");
  const last4 = x => num(x).replace(/\s/g, "").slice(-4);
  const low = x => gen ? (subline ? subline(x) : "") : (loy ? "" : (last4(x) ? "•••• " + last4(x) : ""));
  const sel = items.find(x => x.id === wlSel);
  const rest = items.filter(x => x !== sel);
  const big = x => {
    const n = num(x), bc = loy && n && typeof barcodeSvg === "function" ? barcodeSvg(n, (x.f || {}).fmt) : "";
    return `<div class="wl-sel">
      <div class="wl-card big" data-brand="${esc(x.title)}" data-wl-close><span class="wl-n">${esc(x.title)}</span><span class="wl-num">${esc(loy ? n : low(x))}</span>${gen && x.pass ? `<button type="button" class="wl-pw" data-wl-pw="${esc(x.id)}" aria-label="${T("Показать пароль", "Show password")}"><span class="wl-pw-v">••••••••••</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg></button>` : ""}</div>
      ${bc ? `<div class="wl-code">${bc}<span class="mono">${esc(n)}</span></div>` : ""}
      <div class="wl-acts">${gen ? (x.login ? `<button type="button" class="wl-b" data-wl-cp="login" data-wl-id="${esc(x.id)}">${T("Копировать логин", "Copy login")}</button>` : "") + (x.pass ? `<button type="button" class="wl-b" data-wl-cp="pass" data-wl-id="${esc(x.id)}">${T("Копировать пароль", "Copy password")}</button>` : "") : n ? `<button type="button" class="wl-b" data-wl-copy="${esc(x.id)}">${T("Копировать номер", "Copy number")}</button>` : ""}<button type="button" class="wl-b" data-id="${esc(x.id)}">${T("Подробнее", "Details")}</button></div>
    </div>`;
  };
  el.innerHTML = `<div class="wl${gen ? " wl-gen" : ""}${sel ? " has-sel" : ""}">${sel ? big(sel) : ""}
    <div class="wl-stack">${rest.map(x => `<button type="button" class="wl-card" data-brand="${esc(x.title)}" data-wl="${esc(x.id)}"><span class="wl-n">${esc(x.title)}</span>${gen && x.login ? `<span class="wl-u">${esc(x.login)}</span>` : ""}<span class="wl-num">${esc(low(x))}</span></button>`).join("")}
      <button type="button" class="wl-add" data-act-new>+ ${loy ? T("Добавить карту", "Add card") : bank ? T("Добавить банковскую карту", "Add bank card") : T("Добавить", "Add")}</button></div></div>`;
  if (!gen && typeof paintBrands === "function") paintBrands(el);
}
/* Заметки: выбранная карточка крупно сверху, остальные стопкой внизу — те же классы и жесты, что в Сейфе */
function iosNoteCard(list, el, preview) {
  if (!document.documentElement.classList.contains("is-ios")) return false;
  const x = list.find(y => y.id === wlSel); if (!x) return false;
  const name = y => esc(y.title || T("Без названия", "Untitled"));
  const text = String(x.body || "").split("\n").map(notePlain).join("\n").trim();
  el.classList.remove("tiles-mode");
  el.innerHTML = `<div class="wl wl-gen wl-notes has-sel"><div class="wl-sel">
      <div class="wl-card big" data-wl-close><span class="wl-n">${name(x)}</span><span class="wl-date">${esc(relTime(x.updated))}</span><div class="wl-text">${esc(text) || T("Пустая заметка", "Empty note")}</div></div>
      <div class="wl-acts">${text ? `<button type="button" class="wl-b" data-wl-note="${esc(x.id)}">${T("Копировать текст", "Copy text")}</button>` : ""}<button type="button" class="wl-b" data-id="${esc(x.id)}">${T("Открыть", "Open")}</button></div></div>
    <div class="wl-stack">${list.filter(y => y !== x).map(y => `<button type="button" class="wl-card" data-wl="${esc(y.id)}"><span class="wl-n">${name(y)}</span><span class="wl-u">${preview(y)}</span></button>`).join("")}</div></div>`;
  return true;
}
// Нажали на заметку в стопке — поднимаем её карточку; «Открыть» на карточке показывает заметку целиком
document.addEventListener("click", e => {
  if (!document.documentElement.classList.contains("is-ios") || view !== "notes") return;
  const t = e.target.closest("#list.nstack > .tile[data-id]");
  if (t) { e.stopPropagation(); wlSel = t.dataset.id; try { navigator.vibrate && navigator.vibrate(6); } catch {} render(); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
  const c = e.target.closest("[data-wl-note]"), x = c && entries.find(y => y.id === c.dataset.wlNote);
  if (x) { e.stopPropagation(); copySecret(x.body); }
}, true);
document.addEventListener("click", e => {
  if (!document.documentElement.classList.contains("is-ios")) return;
  const c = e.target.closest("[data-wl]"); if (c) { e.stopPropagation(); wlSel = c.dataset.wl; try { navigator.vibrate && navigator.vibrate(6); } catch {} render(); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
  if (e.target.closest("[data-wl-pw]")) return;
  if (e.target.closest("[data-wl-close]")) { e.stopPropagation(); wlSel = null; render(); return; }
  const cp = e.target.closest("[data-wl-copy]"); if (cp) { e.stopPropagation(); const x = entries.find(y => y.id === cp.dataset.wlCopy); const n = String(((x || {}).f || {}).num || (x || {}).num || ""); navigator.clipboard && navigator.clipboard.writeText(n.replace(/\s/g, "")); toast(T("Номер скопирован", "Number copied")); }
}, true);
/* v250 iPhone: «⋯» в заметке — аккуратное меню-список (как у «+»), действия нажимают настоящие кнопки панели */
function noteMoreSheet(bar) {
  const btns = [...bar.querySelectorAll(".nb-btn, .danger-text")];
  const ov = document.createElement("div"); ov.className = "cal-pop-ov";
  ov.innerHTML = `<div class="cal-pop plan-new nm-pop" role="dialog"><div class="pn-grid">${btns.map((b, i) => `<button type="button" class="pn-b${b.classList.contains("danger-text") ? " nm-danger" : ""}" data-nm="${i}"><b>${esc(b.textContent.replace(/\s+/g, " ").trim() || b.title || "")}</b></button>`).join("")}</div></div>`;
  document.body.appendChild(ov);
  ov.addEventListener("click", e => { const k = e.target.closest("[data-nm]"); ov.remove(); if (k) btns[+k.dataset.nm].click(); });
}
/* v252 телефон: по умолчанию «Плитка» = колода карточек; «Список» = обычные строки */
try { if (document.documentElement.classList.contains("is-ios") && !localStorage.getItem("vault.listmode") && typeof listMode !== "undefined") listMode = "tiles"; } catch {}
/* v255 телефон: потянуть вниз — обновить (как в Instagram). Синхронизирует с облаком и перерисовывает экран */
(() => {
  const H = document.documentElement;
  if (!H.classList.contains("is-ios")) return;
  const ind = document.createElement("div"); ind.className = "ptr"; ind.setAttribute("aria-hidden", "true"); ind.innerHTML = "<i></i>";
  document.body.appendChild(ind);
  const MAX = 110, GO = 70; let y0 = null, d = 0, busy = false;
  const blocked = () => {
    const v = document.getElementById("v-vault");
    return !v || v.classList.contains("hidden") || v.classList.contains("show-detail") || v.classList.contains("prof-open") || document.querySelector(".cal-pop-ov, .sub-sheet, .tour-ov");
  };
  const set = (px, anim) => { ind.style.transition = anim ? "transform .3s cubic-bezier(.2,.8,.2,1), opacity .3s" : "none"; ind.style.transform = `translate(-50%, ${px - 50}px) rotate(${px * 3}deg)`; ind.style.opacity = Math.min(1, px / GO); };
  document.addEventListener("touchstart", e => { if (busy || blocked() || (window.scrollY || document.scrollingElement.scrollTop) > 0 || e.touches.length !== 1) { y0 = null; return; } y0 = e.touches[0].clientY; d = 0; }, { passive: true });
  document.addEventListener("touchmove", e => { if (y0 === null) return; const dy = e.touches[0].clientY - y0; if (dy <= 0) { d = 0; set(0); return; } d = Math.min(MAX, dy * 0.5); set(d); ind.classList.toggle("ready", d >= GO); }, { passive: true });
  document.addEventListener("touchend", async () => {
    if (y0 === null) return; y0 = null;
    if (d < GO) { set(0, true); return; }
    busy = true; ind.classList.add("spin"); set(GO, true);
    try { navigator.vibrate && navigator.vibrate(8); } catch {}
    const t0 = Date.now();
    const lim = new Promise(r => setTimeout(r, 6000)); /* не крутиться вечно, если сеть зависла */
    try { await Promise.race([lim, (async () => { if (typeof syncUrl === "function" && syncUrl() && typeof store !== "undefined" && store.get()) { await syncPull(store.get()); const c = store.get(); if (c && c.dirty) await syncPush(c); } })()]); } catch {}
    try { renderNav(); render(); } catch {}
    await new Promise(r => setTimeout(r, Math.max(0, 600 - (Date.now() - t0))));
    ind.classList.remove("spin", "ready"); set(0, true); busy = false;
  });
})();
/* v256: копирование логина/пароля из выбранной карточки и «Подробнее» */
document.addEventListener("click", e => {
  if (!document.documentElement.classList.contains("is-ios")) return;
  const b = e.target.closest("[data-wl-cp]"); if (b) { e.stopPropagation(); const x = entries.find(y => y.id === b.dataset.wlId); const v = x && x[b.dataset.wlCp]; if (v) { copySecret(v); if (typeof markUsed === "function") markUsed(x); } return; }
  const d = e.target.closest(".wl-acts .wl-b[data-id]"); if (d) { e.stopPropagation(); selectedId = d.dataset.id; if (view === "notes") { noteMode = "preview"; renderNotes(); document.getElementById("v-vault").classList.add("show-detail"); document.getElementById("detail").scrollTop = 0; return; } clearForm(); showDetail(); document.getElementById("v-vault").classList.add("show-detail"); document.getElementById("detail").scrollTop = 0; }
}, true);
/* v256: поиск-лупа раскрывается по нажатию */
(() => {
  const s = document.getElementById("search"); if (!s) return;
  const upd = () => { const h = s.closest(".app-vsearch"); if (h) h.classList.toggle("open", document.activeElement === s || !!s.value); };
  s.addEventListener("focus", upd); s.addEventListener("blur", () => setTimeout(upd, 80)); s.addEventListener("input", upd);
})();
/* v258 телефон: старый экран «Задачи» не показываем — задачи живут на Главной и в Плане */
(() => {
  if (!document.documentElement.classList.contains("is-ios") || typeof setView !== "function") return;
  const orig = setView;
  setView = function (v, ...a) {
    if (v === "tasks") { const cur = typeof view !== "undefined" && view !== "tasks" ? view : "home"; return orig.call(this, cur, ...a); }
    return orig.call(this, v, ...a);
  };
})();
/* v258: пароль на раскрытой карточке — скрыт, по нажатию показать/скрыть */
document.addEventListener("click", e => {
  const b = e.target.closest("html.is-ios [data-wl-pw]"); if (!b) return;
  e.stopPropagation(); e.preventDefault();
  const x = entries.find(y => y.id === b.dataset.wlPw), v = b.querySelector(".wl-pw-v"); if (!x || !v) return;
  const on = b.classList.toggle("on"); v.textContent = on ? x.pass : "••••••••••";
}, true);
/* v264 телефон: заметки плиткой — стопкой карточек, как в Сейфе */
(() => {
  if (!document.documentElement.classList.contains("is-ios") || typeof renderNotes !== "function") return;
  const orig = renderNotes;
  renderNotes = function (...a) {
    const r = orig.apply(this, a);
    const l = document.getElementById("list");
    if (l) l.classList.toggle("nstack", typeof notesViewMode !== "undefined" && notesViewMode === "tiles" && view === "notes");
    return r;
  };
})();
/* v273 телефон: «Список / Плитка» — круглой кнопкой рядом с лупой (один тап переключает) */
(() => {
  const H = document.documentElement; if (!H.classList.contains("is-ios")) return;
  const b = document.createElement("button"); b.type = "button"; b.className = "app-mode-btn"; b.setAttribute("aria-label", T("Список или плитка", "List or tiles"));
  const ICO = { tiles: '<rect x="4" y="5" width="16" height="6" rx="2"/><rect x="4" y="13" width="16" height="6" rx="2"/>', list: '<path d="M5 7h14M5 12h14M5 17h14"/>' };
  document.body.appendChild(b);
  const segs = () => [...document.querySelectorAll("#v-vault [data-listmode], #v-vault [data-notesmode]")].filter(x => x.offsetParent || x.closest(".g2-seg, .rec-toggle"));
  const cur = () => { const on = segs().find(x => x.classList.contains("on")); return on ? (on.dataset.listmode || on.dataset.notesmode) : null; };
  const sync = () => {
    const v = typeof view !== "undefined" ? view : "", vv = document.getElementById("v-vault");
    const show = (v === "vault" || v === "notes") && vv && !vv.classList.contains("hidden") && segs().length;
    b.classList.toggle("on", !!show);
    const m = cur(); b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${m === "list" ? ICO.list : ICO.tiles}</svg>`; // показываем текущий вид
  };
  b.onclick = () => { const m = cur(); const t = segs().find(x => (x.dataset.listmode || x.dataset.notesmode) !== m); if (t) { try { navigator.vibrate && navigator.vibrate(6); } catch {} t.click(); } setTimeout(sync, 60); };
  new MutationObserver(() => requestAnimationFrame(sync)).observe(document.getElementById("v-vault") || document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  sync();
})();
/* v290 телефон: листать разделы свайпом вбок, как в Telegram — соседний экран едет рядом с пальцем, без пустого места и паузы.
   Как только палец пошёл вбок: снимок текущего экрана (копия) едет с пальцем, а настоящий уже показывает соседний раздел. */
(() => {
  const H = document.documentElement; if (!H.classList.contains("is-ios")) return;
  const ORDER = ["home", "vault", "calendar", "notes"];
  const hScroll = el => { for (let e = el; e && e !== document.body; e = e.parentElement) { if (e.scrollWidth > e.clientWidth + 2) { const o = getComputedStyle(e).overflowX; if (o === "auto" || o === "scroll") return true; } } return false; }; // полоски, которые сами листаются вбок
  const V = () => document.getElementById("v-vault");
  const blocked = t => {
    const v = V();
    return !v || v.classList.contains("hidden") || v.classList.contains("show-detail") || v.classList.contains("prof-open") ||
      document.querySelector(".cal-pop-ov, .sub-sheet, .tour-ov, .plan-new, .qa-ov, .dp-pop") ||
      t.closest("input, textarea, [contenteditable], .vault-chips, .notes-chips, .g2-chips, .g2-pills, .ws-chips, [data-ntag], [data-nfolder], .wl-pw") || hScroll(t) ||
      (typeof view !== "undefined" && view === "calendar" && t.closest("#list .cal-v-month, #list .cal-v-week")); // в Плане свайп по сетке месяца листает месяцы
  };
  const put = (p, x, ms) => { if (!p) return; p.style.transition = ms ? `transform ${ms}ms cubic-bezier(.22,.8,.3,1)` : "none"; p.style.transform = x ? `translate3d(${x}px,0,0)` : ""; };
  let x0 = 0, y0 = 0, dx = 0, dir = 0, mode = null, pane = null, ghost = null, gp = null, from = "", sy = 0, tgt = null, trail = [], settle = null, timer = 0;
  const W = () => innerWidth;
  // снимок экрана: копия оболочки с теми же классами, чтобы стили раздела не изменились, когда настоящий переключится
  const snapshot = () => {
    const v = V(), r = v.getBoundingClientRect(), g = v.cloneNode(false), p = pane.cloneNode(true);
    g.classList.add("swp-ghost"); g.setAttribute("aria-hidden", "true"); g.inert = true;
    g.style.cssText = `position:fixed!important;left:${r.left}px!important;top:${r.top}px!important;width:${r.width}px!important;height:${r.height}px!important;margin:0!important;pointer-events:none!important;background:transparent!important;`;
    const pr = pane.getBoundingClientRect();
    p.style.cssText += `;position:absolute!important;left:${pr.left - r.left}px!important;top:${pr.top - r.top}px!important;width:${pr.width}px!important;height:${pr.height}px!important;margin:0!important`;
    g.appendChild(p); v.after(g); ghost = g; gp = p;
    // в снимке листать нечего, и закрепление не работает: ставим верхние карточки туда же, где они на экране
    const q = "#list .wl-stack > .wl-card, #list.nstack > .tile", A = [...pane.querySelectorAll(q)], B = [...p.querySelectorAll(q)], z = pr.height / pane.offsetHeight || 1;
    A.map((c, i) => c.getBoundingClientRect().top - B[i].getBoundingClientRect().top).forEach((d, i) => { if (Math.abs(d) > .5) B[i].style.translate = `0 ${d / z}px`; });
  };
  const start = () => { // сосед появляется сразу, в начале движения
    const i = ORDER.indexOf(typeof view !== "undefined" ? view : "home"), j = i + dir;
    if (i < 0 || j < 0 || j >= ORDER.length) { mode = "edge"; return; }
    from = ORDER[i]; sy = scrollY; snapshot();
    V().classList.add("swp-on"); setView(ORDER[j]); scrollTo(0, 0);
  };
  const done = () => { clearTimeout(timer); const f = settle; settle = null; if (f) f(); };
  const onMove = e => {
    if (!mode || mode === "no") return;
    const t = e.touches[0], mx = t.clientX - x0, my = t.clientY - y0;
    if (mode === "?") {
      if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
      if (Math.abs(mx) <= Math.abs(my) * 1.3) { mode = "no"; return; } // вертикально — обычная прокрутка
      mode = "x"; dir = mx < 0 ? 1 : -1; x0 = t.clientX; start(); // отсчёт от точки, где движение признано свайпом, — без скачка
    }
    e.preventDefault();
    const m = t.clientX - x0; trail.push([e.timeStamp, t.clientX]); if (trail.length > 5) trail.shift();
    if (mode === "edge") { put(pane, m * 0.25, 0); return; } // у края — «резинка»
    dx = dir > 0 ? Math.max(-W(), Math.min(0, m)) : Math.min(W(), Math.max(0, m));
    put(gp, dx, 0); put(pane, dx + dir * W(), 0);
  };
  const onEnd = e => {
    off(); const md = mode; mode = null;
    if (md === "edge") { put(pane, 0, 220); return; }
    if (md !== "x") return;
    const a = trail[0], b = trail[trail.length - 1], v = a && b && b[0] > a[0] && e.timeStamp - b[0] < 80 ? (b[1] - a[1]) / (b[0] - a[0]) : 0; // скорость в конце движения, px/мс
    const go = e.type !== "touchcancel" && (v * -dir > 0.3 || (Math.abs(dx) > W() * 0.3 && v * -dir > -0.3));
    const ms = Math.round(140 + 110 * (go ? 1 - Math.abs(dx) / W() : Math.abs(dx) / W()));
    if (go) { try { navigator.vibrate && navigator.vibrate(6); } catch {} }
    put(gp, go ? -dir * W() : 0, ms); put(pane, go ? 0.01 : dir * W(), ms);
    settle = () => {
      if (!go) { setView(from); scrollTo(0, sy); }
      put(pane, 0, 0); if (ghost) ghost.remove(); ghost = gp = null; V().classList.remove("swp-on");
    };
    timer = setTimeout(done, ms + 20);
  };
  // слушаем саму точку касания: список под пальцем перерисовывается, и до document события уже не дойдут
  const off = () => { if (!tgt) return; tgt.removeEventListener("touchmove", onMove); tgt.removeEventListener("touchend", onEnd); tgt.removeEventListener("touchcancel", onEnd); tgt = null; };
  document.addEventListener("touchstart", e => {
    if (mode === "x" || mode === "edge") return; // второй палец во время свайпа
    off(); mode = null; done(); // новый свайп сразу завершает прошлую анимацию
    if (e.touches.length !== 1 || blocked(e.target)) return;
    const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; dx = 0; trail = []; mode = "?";
    pane = document.querySelector("#v-vault .list-pane") || V();
    tgt = e.target; tgt.addEventListener("touchmove", onMove, { passive: false }); tgt.addEventListener("touchend", onEnd); tgt.addEventListener("touchcancel", onEnd);
  }, { passive: true });
})();
/* v276 телефон: открытая карточка в Сейфе — свайп вбок или тап по пустому месту закрывает её, а не листает разделы */
(() => {
  const H = document.documentElement; if (!H.classList.contains("is-ios")) return;
  const open = () => typeof wlSel !== "undefined" && wlSel && document.querySelector("#v-vault .wl.has-sel");
  const close = () => { wlSel = null; render(); };
  let x0 = 0, y0 = 0, on = false;
  document.addEventListener("touchstart", e => { on = !!open() && e.touches.length === 1; if (on) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; e.stopImmediatePropagation(); } }, { capture: true, passive: true });
  document.addEventListener("touchmove", e => { if (on) e.stopImmediatePropagation(); }, { capture: true, passive: true });
  document.addEventListener("touchend", e => {
    if (!on) return; on = false; e.stopImmediatePropagation();
    const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.3) close();
  }, { capture: true });
  document.addEventListener("click", e => {
    if (!open()) return;
    if (e.target.closest(".wl-card, .wl-acts, button, a, input, .bnav, .tabbar, nav, .app-mode-btn, .app-vsearch, .cal-pop-ov, #modal")) return;
    close();
  });
})();
/* v277 телефон: «Избранное / Внимание / Все» — отдельный выпадающий список рядом с «А → Я» */
(() => {
  const H = document.documentElement; if (!H.classList.contains("is-ios")) return;
  const sort = document.getElementById("sort"); if (!sort) return;
  const s = document.createElement("select"); s.id = "vfilt"; s.className = "field slim";
  sort.parentNode.insertBefore(s, sort);
  const fill = () => {
    const pw = (typeof entries !== "undefined" ? entries : []).filter(x => !["page", "task", "event", "note"].includes(x.type));
    const att = window.__cAtt || 0;
    const o = [["", T("Раздел", "Section")], ["fav", T("Избранное", "Favorites") + (pw.some(x => x.fav) ? " · " + pw.filter(x => x.fav).length : "")], ["attention", T("Внимание", "Attention") + (att ? " · " + att : "")], ["all", T("Все", "All") + " · " + pw.length]];
    s.innerHTML = o.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("");
    s.value = ["fav", "attention", "all"].includes(filter) ? filter : "";
    s.classList.toggle("hidden", sort.classList.contains("hidden") || (typeof view !== "undefined" && view !== "vault"));
  };
  s.onchange = () => { filter = s.value || "t:login"; if (typeof wlSel !== "undefined") wlSel = null; render(); };
  const r0 = window.render; if (typeof r0 === "function") window.render = function () { const out = r0.apply(this, arguments); try { fill(); } catch {} return out; };
  new MutationObserver(() => { try { fill(); } catch {} }).observe(sort, { attributes: true, attributeFilter: ["class"] });
  fill();
})();

/* v300 iPhone «Профиль»: каждая строка открывает окно поверх профиля — список с выбором или нужный раздел настроек.
   Разделы (настройки, генератор, аудит, инструкция) — те же самые экраны приложения, только показаны окном: вся их логика прежняя. */
(() => {
  if (!document.documentElement.classList.contains("is-ios")) return;
  const $id = id => document.getElementById(id), vv = $id("v-vault"); if (!vv) return;
  const tick = '<svg class="ps-tick" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

  const cross = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';

  // ---------- окно со списком ----------
  const sheet = (title, body, on) => {
    const ov = document.createElement("div"); ov.className = "cal-pop-ov ps-ov";
    const draw = () => { ov.firstChild.innerHTML = `<div class="cp-top"><span class="cp-grip"></span><button type="button" class="cp-x" data-ps-x aria-label="${T("Закрыть", "Close")}">${cross}</button></div><h3 class="ps-h">${title}</h3>${body()}`; };
    ov.innerHTML = `<div class="cal-pop ps-pop" role="dialog" aria-modal="true" aria-label="${title}"></div>`; draw();
    ov.addEventListener("click", e => {
      if (e.target === ov || e.target.closest("[data-ps-x]")) { ov.remove(); return; }
      const b = e.target.closest("[data-ps]"); if (b && !b.disabled) on(b.dataset.ps, ov, draw, b);
    });
    document.body.appendChild(ov); return { ov, draw };
  };
  const item = (k, label, o = {}) => `<button type="button" class="ps-row${o.danger ? " danger" : ""}" data-ps="${esc(String(k))}"${o.on !== undefined ? ` aria-pressed="${!!o.on}"` : ""}><span class="ps-l"><b>${esc(label)}</b>${o.sub ? `<small>${esc(o.sub)}</small>` : ""}</span>${o.on ? tick : o.go ? '<span class="ps-ch">›</span>' : ""}</button>`;
  const box = h => `<div class="ps-list">${h}</div>`;
  const note = t => `<p class="ps-note">${t}</p>`;

  // ---------- экран приложения в виде окна ----------
  const screen = (open, name, pick) => {
    const s = $id("v-" + name); if (!s) return;
    open(); // обычное открытие: заполняет поля и показывает экран…
    vv.classList.remove("hidden"); s.classList.remove("hidden"); s.classList.add("prof-win"); // …а профиль остаётся под ним
    s.querySelectorAll(".panel").forEach(p => {
      let t = p.querySelector(":scope > .pw-top"); if (!t) { t = document.createElement("div"); t.className = "pw-top"; p.prepend(t); }
      t.innerHTML = `<b></b><button type="button" class="pw-x" aria-label="${T("Закрыть", "Close")}">${cross}</button>`;
      const own = p.querySelector(":scope > .p-title, :scope > h2"); t.firstChild.textContent = name === "audit" ? T("Аудит паролей", "Password audit") : own ? own.textContent : "";
      // инструкция: список тем, ответ раскрывается под темой
      if (name === "guide") p.querySelectorAll(":scope > h3").forEach(h => { h.classList.remove("open"); h.tabIndex = 0; h.setAttribute("role", "button"); h.setAttribute("aria-expanded", "false"); });
      p.scrollTop = 0;
    });
    if (pick) { // из длинной страницы настроек показываем только нужный раздел
      let on = false; const kids = [...s.querySelector(".panel").children].filter(c => !c.classList.contains("pw-top"));
      let start = kids.findIndex(c => c.contains($id(pick))); while (start > 0 && kids[start].tagName !== "H3") start--;
      kids.forEach((c, i) => { if (c.tagName === "H3") on = i === start; c.classList.toggle("pw-off", !on); });
      if (kids[start]) s.querySelector(".pw-top b").textContent = kids[start].textContent;
    }
  };
  const winOff = s => { s.classList.remove("prof-win"); s.querySelectorAll(".pw-off").forEach(c => c.classList.remove("pw-off")); };
  const win = () => document.querySelector(".prof-win:not(.hidden)");
  const winClose = () => { const s = win(); if (!s) return false; s.classList.add("hidden"); winOff(s); redraw(); return true; };
  ["settings", "generator", "audit", "guide"].forEach(n => {
    const s = $id("v-" + n); if (!s) return;
    // экран спрятали как-то иначе (блокировка, импорт, переход к записи) — в следующий раз он снова обычный
    new MutationObserver(() => { if (s.classList.contains("hidden") && s.classList.contains("prof-win")) { winOff(s); if (vaultKey) redraw(); } }).observe(s, { attributes: true, attributeFilter: ["class"] });
    s.addEventListener("click", e => {
      if (!s.classList.contains("prof-win")) return;
      if (e.target === s || e.target.closest(".pw-x")) { e.stopPropagation(); winClose(); }
      else if (n === "guide" && e.target.closest("h3")) { const h = e.target.closest("h3"); h.setAttribute("aria-expanded", String(h.classList.toggle("open"))); }
      else if (e.target.closest("[data-audit-edit]")) closeProf(); // «Исправить» ведёт к записи
    }, true);
  });
  // «Назад» закрывает сначала окно, потом профиль
  const back0 = window.appBackStep;
  window.appBackStep = () => {
    if (vv.classList.contains("prof-open")) {
      const md = $id("modal"); if (md && !md.classList.contains("hidden")) { const b = [...md.querySelectorAll("#modal-btns button")].pop(); if (b) b.click(); return true; }
      const ov = [...document.querySelectorAll(".cal-pop-ov")].pop(); if (ov) { ov.click(); if (ov.isConnected) ov.remove(); return true; }
      if (winClose()) return true;
    }
    return back0 ? back0() : false;
  };
  let redraw = () => {}, closeProf = () => {};
  const press = sel => { const el = document.querySelector(sel); if (el) el.click(); };

  // ---------- что открывает каждая строка ----------
  const A = {
    autolock() {
      const opts = [[60000, T("1 минута", "1 minute")], [300000, T("5 минут", "5 minutes")], [900000, T("15 минут", "15 minutes")], [1800000, T("30 минут", "30 minutes")], [0, T("Никогда", "Never")]];
      sheet(T("Автоблокировка", "Auto-lock"), () => box(opts.map(([v, l]) => item(v, l, { on: LOCK_IDLE_MS === v })).join("")) + note(T("Если не пользоваться SHUT столько времени, сейф закроется сам.", "SHUT locks itself after this much time without use.")), (k, ov) => {
        const sel = $id("set-autolock"); sel.value = k; sel.onchange({ target: sel }); // та же настройка, что и в «Настройках»
        if (window.autolockDraw) autolockDraw();
        ov.remove(); redraw();
      });
    },
    lang() {
      sheet(T("Язык", "Language"), () => box(item("ru", "Русский", { on: lang !== "en" }) + item("en", "English", { on: lang === "en" })), (k, ov) => {
        ov.remove(); if ((lang === "en" ? "en" : "ru") !== k) toggleLang(); redraw();
      });
    },
    switch() {
      const me = currentId;
      sheet(T("Сменить профиль", "Switch profile"), () => box(store.all().map(p => item(p.id, p.name || T("Профиль", "Profile"), { on: p.id === me, sub: p.id === me ? T("открыт сейчас", "open now") : "" })).join("") + item("+", T("Другой или новый профиль", "Another or new profile"), { go: 1 })) + note(T("Текущий сейф закроется, для входа понадобится мастер-пароль.", "This vault will lock. You will need the master password to sign in.")), (k, ov) => {
        ov.remove(); if (k === me) return;
        closeProf(); lock(); if (k !== "+") { const b = [...document.querySelectorAll("#profiles [data-pid]")].find(x => x.dataset.pid === k); if (b) b.click(); }
      });
    },
    sync() {
      const st = () => { const [k, t] = typeof syncIndText === "function" ? syncIndText() : ["ok", "—"]; return `<div class="ps-state" data-st="${k}"><i></i><span>${esc(t)}</span></div>`; };
      const s = sheet(T("Синхронизация", "Sync"), () => `<div data-ps-st>${st()}</div>` + box(item("now", T("Синхронизировать сейчас", "Sync now")) + item("dev", T("Подключить другое устройство", "Link another device"), { go: 1 }) + item("srv", T("Серверы синхронизации", "Sync servers"), { go: 1 })) + note(T("Сейф уходит в облако уже зашифрованным.", "The vault is encrypted before it leaves this phone.")), (k, ov) => {
        if (k === "now") { if (typeof syncLive === "function") syncLive("manual"); toast(T("Проверяю облако…", "Checking the cloud…")); return; }
        ov.remove(); set(k === "dev" ? "dl-pw" : "sync-url");
      });
      const t = setInterval(() => { const el = s.ov.isConnected && s.ov.querySelector("[data-ps-st]"); if (!el) { clearInterval(t); redraw(); return; } const h = st(); if (el.innerHTML !== h) el.innerHTML = h; }, 500);
    },
    settings() {
      const rows = [["rename", T("Название профиля", "Profile name"), (store.get() || {}).name || ""], ["cp-old", T("Мастер-пароль", "Master password"), T("сменить пароль входа", "change the sign-in password")], ["set-stay", T("Приложение", "App"), T("вход, Face ID, уведомления", "sign-in, Face ID, notifications")],
        ["b-export", T("Резервные копии и файлы", "Backups and files"), T("скачать, выгрузить в Excel, импорт", "download, Excel export, import")], ["dl-pw", T("Подключить другое устройство", "Link another device"), T("вход по QR-коду", "sign in with a QR code")], ["sync-url", T("Серверы синхронизации", "Sync servers"), ""]];
      sheet(T("Настройки и копии", "Settings & backups"), () => box(rows.map(([k, l, sub]) => item(k, l, { sub, go: 1 })).join("")) + box(item("b-wipe", T("Удалить профиль или сейф", "Delete profile or vault"), { danger: 1, go: 1 })), (k, ov) => { ov.remove(); set(k); });
    },
    trash() {
      const list = () => entries.filter(x => x.deletedAt).sort((a, b) => b.deletedAt - a.deletedAt);
      const left = x => Math.max(1, Math.ceil((x.deletedAt + TRASH_DAYS * 864e5 - Date.now()) / 864e5));
      const id = currentId, done = async () => { await persist(); renderNav(); render(); redraw(); };
      sheet(T("Корзина", "Trash"), () => { const l = list(); return l.length ? `<div class="ps-list">${l.map(x => `<div class="ps-row ps-tr"><span class="ps-l"><b>${esc(x.title || T("Без названия", "Untitled"))}</b><small>${T("удалится через ", "deleted in ")}${left(x)} ${T("дн.", "d")}</small></span><button type="button" class="ps-mini" data-ps="r:${esc(x.id)}">${T("Вернуть", "Restore")}</button><button type="button" class="ps-mini ps-del" data-ps="d:${esc(x.id)}" aria-label="${T("Удалить навсегда", "Delete forever")}">✕</button></div>`).join("")}</div>${box(item("all", T("Очистить корзину", "Empty trash"), { danger: 1 }))}` : note(T("Корзина пуста. Удалённые записи хранятся здесь 30 дней.", "Trash is empty. Deleted items stay here for 30 days.")); }, async (k, ov, draw) => {
        if (k === "all") {
          const l = list(); if (!await confirmBox(T("Удалить навсегда всё из корзины (", "Delete everything in the trash forever (") + l.length + T(")? Это нельзя отменить.", ")? This cannot be undone."), T("Удалить навсегда", "Delete forever"), true)) return;
          if (!vaultKey || currentId !== id) return; const ids = new Set(l.map(x => x.id)); entries = entries.filter(x => !(x.deletedAt && ids.has(x.id)));
        } else {
          const x = entries.find(y => y.id === k.slice(2) && y.deletedAt); if (!x) return draw();
          if (k[0] === "r") { delete x.deletedAt; toast(T("Запись восстановлена", "Entry restored")); }
          else { if (!await confirmBox(T("Удалить «", "Delete “") + (x.title || "") + T("» навсегда? Это нельзя отменить.", "” forever? This cannot be undone."), T("Удалить навсегда", "Delete forever"), true)) return; if (!vaultKey || currentId !== id) return; entries = entries.filter(y => y.id !== x.id); }
        }
        if (ov.isConnected) draw(); await done();
      });
    },
    widget() {
      const fail = () => toast(T("Не удалось обновить виджет", "Could not update the widget"));
      const how = T("удерживайте пустое место на главном экране, нажмите «Изменить», затем «Добавить виджет» и выберите SHUT", "hold an empty spot on the Home Screen, tap Edit, then Add Widget, and choose SHUT");
      const off = () => !widgetInfo.widget ? note(T("В этой установке SHUT виджета нет. Поставьте свежий файл SHUT.ipa поверх приложения и не включайте в программе установки удаление расширений (Remove app extensions).", "This copy of SHUT has no widget. Install the latest SHUT.ipa over the app and keep app extensions when installing.")) + note(widgetInfo.why)
        : note(T("Сначала добавьте виджет на экран: " + how + ". Потом вернитесь сюда: здесь появится выбор дел и заметок.", "First add the widget: " + how + ". Then come back here to choose plans and notes."))
          + box(item("again", T("Проверить ещё раз", "Check again")))
          + note(T("Виджет уже на экране, а выбора нет? Значит, подпись приложения не разрешает передавать ему данные. Кнопки в виджете работают и так.", "Widget already added but nothing to choose? Then this app signature does not allow sharing data with it. The widget buttons still work.")) + note(T("Код для поддержки: ", "Support code: ") + esc(widgetInfo.why));
      const main = sheet(T("Виджет", "Widget"), () => !widgetReady ? off() : box(item("on", T("Показывать дела на сегодня", "Show today's plans"), { on: widgetOn() }) + item("off", T("Не показывать дела", "Hide plans"), { on: !widgetOn() }))
        + box(item("notes", T("Заметки в виджете", "Notes in the widget"), { sub: widgetNotes().length ? T("выбрано: ", "chosen: ") + widgetNotes().length : T("не выбраны", "none chosen"), go: 1 }))
        + note(T("Названия и время дел, название и первые строки выбранных заметок хранятся на телефоне отдельно от сейфа. Их увидит любой, кто возьмёт разблокированный телефон. Пароли и остальные заметки в виджет не попадают.", "Titles and times of your plans, and the title and first lines of the notes you choose, are kept on this phone outside the vault. Anyone holding your unlocked phone will see them. Passwords and other notes never go to the widget."))
        + note(T("Как добавить: " + how + ". Там два виджета: «Сегодня» и «Заметки».", "To add it, " + how + ". There are two widgets: Today and Notes.")), async (k, ov, again) => {
        if (k === "again") { await widgetCheck(); if (ov.isConnected) again(); redraw(); if (!widgetReady) toast(T("Виджет пока не отвечает", "The widget is not responding yet")); return; }
        if (k === "notes") return pick(again);
        try { await widgetSet(k === "on"); } catch { fail(); }
        if (ov.isConnected) again(); redraw();
      });
      const was = widgetReady, why = widgetInfo.why;
      widgetCheck().then(() => { if (main.ov.isConnected && (was !== widgetReady || why !== widgetInfo.why)) { main.draw(); redraw(); } });
      const pick = again => sheet(T("Заметки в виджете", "Notes in the widget"), () => {
        const l = notesList().slice().sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updated - a.updated);
        return l.length ? note(T("Отметьте до 10 заметок. Не выбирайте заметки с паролями и секретами.", "Choose up to 10 notes. Do not pick notes with passwords or secrets.")) + box(l.map(x => item(x.id, x.title || T("Без названия", "Untitled"), { on: widgetHasNote(x.id) })).join("")) : note(T("Заметок пока нет.", "No notes yet."));
      }, async (id, ov, draw) => {
        try { await widgetNote(id, !widgetHasNote(id)); } catch { fail(); }
        const p = ov.firstChild, y = p.scrollTop; if (ov.isConnected) { draw(); p.scrollTop = y; } again(); redraw();
      });
    },
    gen() { screen(() => press("#b-generator"), "generator"); },
    audit() { screen(() => press("#b-audit"), "audit"); },
    guide() { screen(() => press("aside.side [data-guide]"), "guide"); },
  };
  const set = id => screen(() => press("#b-settings"), "settings", id);
  window.profAct = (act, close, draw) => { if (!Object.prototype.hasOwnProperty.call(A, act)) return false; closeProf = close; redraw = draw; A[act](); return true; };
})();
