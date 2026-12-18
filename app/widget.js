"use strict";
/* SHUT · Виджеты «Сегодня» и «Заметки» на главном экране iPhone.
   Сейф зашифрован, и виджет прочитать его не может. Поэтому приложение само кладёт в общую с виджетом память:
   — названия и время ближайших дел, если это включено в профиле;
   — название и начало тех заметок, которые человек сам отметил «Показать в виджете».
   Пароли, карты, остальные заметки и описания событий туда не попадают никогда. Выключили, удалили профиль — всё стирается.
   Выбор хранится на этом телефоне и с другими устройствами не синхронизируется. */
(() => {
  const KEY = "vault.widget", NKEY = "vault.widget.notes", DAYS = 7, MAX = 40, NOTES = 10; // KEY — профиль, дела которого показываем; NKEY — { p: профиль, ids: [заметки] }
  const W = isNative() && !IS_ANDROID ? capPlugin("ShutWidget") : null;
  const get = k => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
  const put = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch {} };
  const picked = () => { try { const o = JSON.parse(get(NKEY)); return o && typeof o.p === "string" && Array.isArray(o.ids) ? o : null; } catch { return null; } };
  const owner = () => get(KEY) || (picked() || {}).p || "";
  const pickedIds = () => { const o = picked(); return o && o.p === currentId ? o.ids : []; };
  let timer = 0;
  window.widgetReady = false; // виджет есть в этой установке и видит то, что передаёт приложение
  window.widgetInfo = null; // null — строки «Виджет» в профиле нет: не iPhone или сборка из App Store без виджета
  window.widgetOn = () => !!currentId && get(KEY) === currentId;
  window.widgetMine = () => !!currentId && owner() === currentId; // в виджете есть что-то из этого профиля

  // Дела на неделю вперёд: виджет сам перелистывает дни, даже если приложение не открывали
  window.widgetItems = (now = new Date()) => {
    const from = cDayStart(now), to = cAddDays(from, DAYS), today = cYmd(from), name = (x, d) => String(x.title || d).slice(0, 80);
    const ev = occInRangeAll(from, to).map(o => ({ k: "event", d: cYmd(o.s < from ? from : o.s), t: o.e.allDay || o.s < from ? "" : cPad(o.s.getHours()) + ":" + cPad(o.s.getMinutes()), n: name(o.e, T("Событие", "Event")) }));
    const tk = tasksList().filter(t => !t.done && t.due && t.due < cYmd(to)).map(t => ({ k: "task", d: t.due < today ? today : t.due, t: "", late: t.due < today, n: name(t, T("Задача", "Task")) }));
    return [...ev, ...tk].sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : (a.t || "99") < (b.t || "99") ? -1 : (a.t || "99") > (b.t || "99") ? 1 : 0).slice(0, MAX);
  };
  // Отмеченные заметки: закреплённые первыми, дальше свежие. Скрытый текст ||так|| в виджете остаётся скрытым.
  const chosen = ids => notesList().filter(x => ids.includes(x.id)).sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updated - a.updated);
  const brief = b => String(b || "").replace(/\|\|([^|\n]+)\|\|/g, "•••").split("\n").map(notePlain).filter(Boolean).join("\n").slice(0, 300);
  window.widgetNotes = (ids = pickedIds()) => chosen(ids).slice(0, NOTES).map(x => ({ id: x.id, n: String(x.title || T("Без названия", "Untitled")).slice(0, 80), b: brief(x.body) }));
  window.widgetHasNote = id => pickedIds().includes(id);

  const push = (on, ids) => W.set({ json: JSON.stringify({ lang: lang === "en" ? "en" : "ru", on, items: on ? widgetItems() : [], notes: widgetNotes(ids) }) });
  window.widgetSync = () => {
    if (!W || !widgetReady) return; clearTimeout(timer);
    timer = setTimeout(() => { if (vaultKey && widgetMine()) push(widgetOn(), pickedIds()).catch(() => {}); }, 600);
  };
  window.widgetOff = () => { clearTimeout(timer); put(KEY); put(NKEY); return W ? W.clear().catch(() => {}) : Promise.resolve(); };
  // Виджет показывает один профиль: включили что-то в другом — прежний профиль из виджета уходит
  const save = async (on, ids) => {
    if (!on && !ids.length) return widgetOff();
    await push(on, ids);
    put(KEY, on ? currentId : ""); put(NKEY, ids.length ? JSON.stringify({ p: currentId, ids }) : "");
  };
  window.widgetSet = on => save(!!on, pickedIds());
  // Отметить заметку или снять отметку. Возвращает false, если место кончилось.
  window.widgetNote = async (id, on) => {
    const ids = chosen(pickedIds()).map(x => x.id).filter(x => x !== id); // заодно забываем удалённые
    if (on && ids.length >= NOTES) { toast(T("В виджет помещается не больше " + NOTES + " заметок", "The widget holds up to " + NOTES + " notes")); return false; }
    await save(widgetOn(), on ? [...ids, id] : ids); return true;
  };
  // Виджет мог появиться на экране уже после запуска приложения, поэтому спрашиваем снова при возврате и в окне «Виджет»
  window.widgetCheck = async () => {
    if (!W) return;
    try { const r = await W.state(); const why = String(r.why || ""); widgetInfo = r.widget || !why.includes("g-") ? { widget: !!r.widget, why } : null; widgetReady = !!r.ok; } catch { widgetReady = false; return; }
    if (widgetReady && owner() && !store.all().some(p => p.id === owner())) widgetOff(); else widgetSync();
  };
  if (W) { widgetCheck(); document.addEventListener("visibilitychange", () => { if (!document.hidden) widgetCheck(); }); }

  // Кнопка в самой заметке
  window.widgetNoteTap = async x => {
    const on = !widgetHasNote(x.id);
    if (on && !pickedIds().length && !await confirmBox(T("Показать заметку в виджете?\n\nЕё название и первые строки будут храниться на телефоне отдельно от сейфа. Их увидит любой, кто возьмёт разблокированный телефон. Не выбирайте заметки с паролями и секретами.", "Show this note in the widget?\n\nIts title and first lines will be kept on this phone outside the vault. Anyone holding your unlocked phone will see them. Do not pick notes with passwords or secrets."), T("Показать", "Show"))) return;
    if (!vaultKey) return;
    try { if (await widgetNote(x.id, on)) toast(on ? T("Заметка в виджете", "Note added to the widget") : T("Заметка убрана из виджета", "Note removed from the widget")); }
    catch { toast(T("Не удалось обновить виджет", "Could not update the widget")); }
  };

  // Ссылки виджетов: shut://new-task, shut://new-note, shut://new-entry, shut://note/<id>
  window.widgetAction = a => {
    if (a === "new-task") { setView("tasks"); taskNewPop(); }
    else if (a === "new-note") { setView("notes"); newNote(); }
    else if (a.startsWith("note:")) {
      setView("notes"); const id = a.slice(5); if (!notesList().some(x => x.id === id)) return; // удалена — просто список заметок
      selectedId = id; noteMode = "preview"; renderNotes(); $("v-vault").classList.add("show-detail");
    }
    else { view = "vault"; filter = "all"; setViewChrome("vault"); renderNav(); render(); clearForm(); showForm(); }
  };
})();
