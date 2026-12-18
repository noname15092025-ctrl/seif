"use strict";
/* SHUT · Виджет «Сегодня» на главном экране iPhone.
   Сейф зашифрован, и виджет прочитать его не может. Поэтому приложение само кладёт в общую с виджетом память названия и время
   ближайших дел — и только если это включено в профиле. Пароли, карты, заметки и описания событий туда не попадают никогда.
   Выключили, удалили профиль — список стирается. */
(() => {
  const KEY = "vault.widget", DAYS = 7, MAX = 40; // в KEY — профиль, дела которого показываем
  const W = isNative() && !IS_ANDROID ? capPlugin("ShutWidget") : null;
  const owner = () => { try { return localStorage.getItem(KEY) || ""; } catch { return ""; } };
  let timer = 0;
  window.widgetReady = false; // есть ли виджет в этой сборке и видна ли ему общая память
  window.widgetOn = () => !!currentId && owner() === currentId;

  // Дела на неделю вперёд: виджет сам перелистывает дни, даже если приложение не открывали
  window.widgetItems = (now = new Date()) => {
    const from = cDayStart(now), to = cAddDays(from, DAYS), today = cYmd(from), name = (x, d) => String(x.title || d).slice(0, 80);
    const ev = occInRangeAll(from, to).map(o => ({ k: "event", d: cYmd(o.s < from ? from : o.s), t: o.e.allDay || o.s < from ? "" : cPad(o.s.getHours()) + ":" + cPad(o.s.getMinutes()), n: name(o.e, T("Событие", "Event")) }));
    const tk = tasksList().filter(t => !t.done && t.due && t.due < cYmd(to)).map(t => ({ k: "task", d: t.due < today ? today : t.due, t: "", late: t.due < today, n: name(t, T("Задача", "Task")) }));
    return [...ev, ...tk].sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : (a.t || "99") < (b.t || "99") ? -1 : (a.t || "99") > (b.t || "99") ? 1 : 0).slice(0, MAX);
  };
  const push = () => W.set({ json: JSON.stringify({ lang: lang === "en" ? "en" : "ru", on: true, items: widgetItems() }) });
  window.widgetSync = () => {
    if (!W || !widgetReady) return; clearTimeout(timer);
    timer = setTimeout(() => { if (vaultKey && widgetOn()) push().catch(() => {}); }, 600);
  };
  window.widgetOff = () => { clearTimeout(timer); try { localStorage.removeItem(KEY); } catch {} return W ? W.clear().catch(() => {}) : Promise.resolve(); };
  window.widgetSet = async on => {
    if (!on) return widgetOff();
    await push(); try { localStorage.setItem(KEY, currentId); } catch {}
  };
  if (W) W.state().then(r => {
    widgetReady = !!(r && r.ok); if (!widgetReady) return;
    if (owner() && !store.all().some(p => p.id === owner())) widgetOff(); else widgetSync();
  }).catch(() => {});

  // Кнопки виджета: shut://new-task, shut://new-note, shut://new-entry
  window.widgetAction = a => {
    if (a === "new-task") { setView("tasks"); taskNewPop(); }
    else if (a === "new-note") { setView("notes"); newNote(); }
    else { view = "vault"; filter = "all"; setViewChrome("vault"); renderNav(); render(); clearForm(); showForm(); }
  };
})();
