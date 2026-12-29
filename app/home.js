"use strict";
/* SHUT · Обзор */
/* ---------------- Заметки и Задачи (воркспейс в стиле Notion) ---------------- */
function setViewChrome(v) {
  $("b-new-entry").textContent = v === "notes" ? T("+ Заметка", "+ Note") : v === "tasks" ? T("+ Задача", "+ Task") : v === "calendar" ? T("+ Событие", "+ Event") : T("+ Добавить", "+ Add");
  $("sort").classList.toggle("hidden", v !== "vault");
  $("search").placeholder = v === "notes" ? T("Поиск заметок", "Search notes") : v === "tasks" ? T("Поиск задач", "Search tasks") : v === "calendar" ? T("Поиск событий", "Search events") : T("Поиск по хранилищу", "Search the vault");
  const head = $("ws-head"); if (head) head.classList.toggle("hidden", !(v === "notes" || v === "tasks"));
  const vc = $("vault-chips"); if (vc) vc.classList.toggle("hidden", v !== "vault");
  if (v !== "notes") $("list").classList.remove("tiles-mode"); // плитки — только у заметок, иначе календарь/задачи сжимаются в одну колонку
  const vv = $("v-vault"); if (vv) { vv.classList.remove("ws-notes", "ws-tasks", "ws-home", "ws-cal", "ws-vault"); if (v === "vault") vv.classList.add("ws-vault"); if (v === "calendar") vv.classList.add("ws-cal"); if (v === "notes") vv.classList.add("ws-notes"); else if (v === "tasks") vv.classList.add("ws-tasks"); else if (v === "home") vv.classList.add("ws-home"); }
}
function setView(v) {
  if (view === "notes" && v !== "notes" && entries.some(x => isBlankDraft(x) || x.draft)) { const leave = async () => { try { saveNote.cancel(); await saveNoteCore(); } catch {} return dropBlankNotes(null, true); }; leave().then(ok => { if (ok) renderNav(); }).catch(() => {}); }
  view = v; selectedId = null; $("search").value = ""; setViewChrome(v);
  if (v !== "vault") { $("detail-view").classList.add("hidden"); $("form-card").classList.add("hidden"); }
  renderNav(); render();
}
/* Hero-панель раздела в стиле «Дизайн 34»: светлая карточка, крупный заголовок, чипы */
let taskFilter = "all";
function wsHero(title, sub, chips) {
  const h = $("ws-head"); if (!h) return;
  h.innerHTML = `<section class="g2-hero"><div class="g2-hero-top"><div class="g2-hero-l"><span class="g2-sub">${sub}</span><h1 class="g2-h1">${title}</h1></div></div>${chips ? `<div class="g2-pills ws-chips">${chips}</div>` : ""}</section>`;
}
$("ws-head") && $("ws-head").addEventListener("click", e => {
  const lm = e.target.closest("[data-listmode]"); if (lm) { listMode = lm.dataset.listmode; try { localStorage.setItem("vault.listmode", listMode); } catch {} render(); return; }
  const nm = e.target.closest("[data-notesmode]"); if (nm) { notesViewMode = nm.dataset.notesmode; try { localStorage.setItem("vault.notesmode", notesViewMode); } catch {} renderNotes(); return; }
  const df = e.target.closest("[data-filter]"); if (df) { filter = df.dataset.filter; renderNav(); render(); scrollTo(0, 0); return; }
  const c = e.target.closest("[data-task-filter]"); if (!c) return;
  taskFilter = c.dataset.taskFilter; renderTasks();
});
try { const lm = localStorage.getItem("vault.listmode"); if (lm) listMode = lm; const nm = localStorage.getItem("vault.notesmode"); if (nm) notesViewMode = nm; } catch {}
/* ---------------- Домашний экран «Обзор» (стиль 34) ---------------- */
function greet() { const h = new Date().getHours(); return h < 6 ? T("Доброй ночи", "Good night") : h < 12 ? T("Доброе утро", "Good morning") : h < 18 ? T("Добрый день", "Good afternoon") : T("Добрый вечер", "Good evening"); }
function relTime(ts) { if (!ts) return ""; const d = new Date(ts), now = new Date(); if (d.toDateString() === now.toDateString()) return T("сегодня", "today"); if (d.toDateString() === new Date(now - 864e5).toDateString()) return T("вчера", "yesterday"); return d.toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "short" }); }
function scoreData() {
  const wp = live().filter(x => x.pass && x.type !== "card");
  const c = {}; wp.forEach(x => c[x.pass] = (c[x.pass] || 0) + 1);
  const weak = wp.filter(x => strength(x.pass).score < 3), reused = wp.filter(x => c[x.pass] > 1);
  const oldp = wp.filter(x => Date.now() - (x.pwChanged || x.created) > 365 * 864e5), leaked = wp.filter(x => (breached.get(x.id) || 0) > 0);
  const bad = new Set([...weak, ...reused, ...oldp, ...leaked]).size;
  return { score: wp.length ? Math.round(100 * (1 - bad / wp.length)) : 100, total: pwEntries().length, weak: weak.length, leaked: leaked.length };
}
function renderHome() {
  $("note-editor").classList.add("hidden"); $("detail-view").classList.add("hidden"); $("form-card").classList.add("hidden"); $("v-vault").classList.remove("show-detail");
  const s = store.get(), d = scoreData(), L = live();
  const dateStr = new Date().toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { weekday: "long", day: "numeric", month: "long" });
  const name = (s.name || "").trim();
  const cnt = t => L.filter(x => x.type === t).length;
  const recent = L.filter(x => x.used || x.updated !== x.created).sort((a, b) => Math.max(b.used || 0, b.updated) - Math.max(a.used || 0, a.updated)).slice(0, 5);
  const door = svDoor("g2-door-in");
  const now = new Date();
  const occ = typeof occInRangeAll === "function" ? occInRangeAll(now, cAddDays(cDayStart(now), 2)).sort((a, b) => a.s - b.s).slice(0, 3) : [];
  const tm = dt => dt.toLocaleTimeString(lang === "en" ? "en-GB" : "ru-RU", { hour: "2-digit", minute: "2-digit" });
  const agenda = occ.map(o => `<button type="button" class="g2-ag" data-home-occ="${esc(occKey(o))}"><span class="g2-ag-t"><span>${esc(o.e.title || T("Без названия", "(No title)"))}</span><i>${T("событие", "event")}</i></span><span class="g2-ag-v">${cSameDay(o.s, now) ? (o.e.allDay ? T("весь день", "all day") : tm(o.s)) : T("завтра", "tomorrow")}</span></button>`)
    .concat(tasksList().filter(x => !x.done).slice(0, (document.documentElement.classList.contains("is-ios") ? 7 : 4) - Math.min(occ.length, 3)).map(x => `<button type="button" class="g2-ag g2-ag-task pri-${+x.priority || 0}" data-home-task="${esc(x.id)}"><span class="g2-ag-chk" data-home-done title="${T("Отметить выполненной", "Mark done")}"></span><span class="g2-ag-t"><span>${esc(x.title || "")}</span><i${x.due && x.due < new Date().toISOString().slice(0, 10) ? ' class="late"' : ""}>${x.due ? T("до ", "by ") + new Date(x.due + "T12:00").toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "short" }) : T("задача", "task")}</i></span><span class="g2-ag-v">›</span></button>`)).join("")
    || `<div class="g2-ag-empty">${T("На сегодня ничего не запланировано", "Nothing planned for today")}</div>`;
  const agMore = document.documentElement.classList.contains("is-ios") ? Math.max(0, tasksList().filter(x => !x.done).length - (7 - Math.min(occ.length, 3))) : 0;
  const calendarAgenda = occ.length ? occ.slice(0, 2).map(o => `<button type="button" class="g2-cal-event" data-home-occ="${esc(occKey(o))}"><span>${esc(o.e.title || T("Без названия", "(No title)"))}</span><small>${cSameDay(o.s, now) ? (o.e.allDay ? T("весь день", "all day") : tm(o.s)) : T("завтра", "tomorrow")}</small></button>`).join("") : `<div class="g2-cal-empty">${T("Нет ближайших событий", "No upcoming events")}</div>`;
  const ic = p => `<i class="g2-tile-i"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${p}</svg></i>`;
  const pc = p => Math.max(0, Math.min(10, Math.round(p / 10)));
  const tile = (k, v, attr, warn, sub, icon, pct, lbl) => `<a class="g2-tile${warn ? " warn" : ""}" ${attr}><span class="g2-tile-h"><span>${k}</span>${icon}</span><b>${v}</b>${sub ? `<small class="g2-tile-s">${sub}</small>` : ""}<span class="g2-tile-bar"><em class="g2-p${pc(pct)}"></em></span><small class="g2-tile-m">${lbl}</small></a>`;
  const nm = a => a.map(x => esc(x.title || T("Без названия", "Untitled"))).join(", ");
  const pwL = pwEntries(), weakL = L.filter(x => attentionSet().has(x.id));
  const lastNote = notesList().slice().sort((a, b) => b.updated - a.updated)[0];
  const openT = tasksList().filter(x => !x.done);
  const subPw = pwL.length ? `${T("Последний", "Latest")}: ${nm(pwL.slice().sort((a, b) => b.created - a.created).slice(0, 1))}` : T("Добавьте первый пароль", "Add your first password");
  const subWeak = weakL.length ? nm(weakL.slice(0, 3)) : T("Все пароли в порядке", "All passwords are fine");
  const subNote = lastNote ? `${T("Последняя", "Latest")}: ${nm([lastNote])}` : T("Заметок пока нет", "No notes yet");
  const subTask = openT.length ? `${T("Дальше", "Next")}: ${nm(openT.slice(0, 1))}` : T("Всё сделано", "All done");
  const allT = tasksList(), doneT = allT.length - openT.length;
  const pwN = pwL.length, notesN = notesList().length, wk = Date.now() - 7 * 864e5;
  const notesWk = notesList().filter(x => (x.updated || 0) > wk).length;
  const pStrong = pwN ? Math.round((pwN - Math.min(d.weak, pwN)) / pwN * 100) : 0, pWeak = pwN ? Math.round(Math.min(d.weak, pwN) / pwN * 100) : 0;
  const pNotes = notesN ? Math.round(notesWk / notesN * 100) : 0, pTasks = allT.length ? Math.round(doneT / allT.length * 100) : 0;
  const words = n => T(plural(n, "запись", "записи", "записей"), n === 1 ? "entry" : "entries");
  $("list").innerHTML = backupBannerHtml() + `
    <section class="g2-home">
      <div class="g2-home-top">
        <div class="g2-hero-l"><span class="g2-sub">${esc(dateStr)}</span><h1 class="g2-h1 g2-greet">${esc(greet())}${name ? ",<br>" + esc(name) : ""}</h1></div>
        <div class="g2-prot"><span>${T("Защита", "Protection")}</span><b>${d.score}%</b></div>
        <span class="g2-hero-door" aria-hidden="true">${svDoor("g2-door-hero")}</span>
      </div>
      <div class="g2-home-grid">
        <a class="g2-vaultcard" data-filter="all">${door}<span class="g2-vc-txt"><span class="g2-vc-badge"><i></i>${T("Заперт · шифрование на устройстве", "Locked · on-device encryption")}</span><span class="g2-vc-main"><span class="g2-sub">${T("Сейф", "Vault")}</span><b>${d.total}</b><span class="g2-vc-s">${words(d.total)} · ${T("всё зашифровано", "all encrypted")}</span></span><span class="g2-vc-stats"><span><em>${pwEntries().length}</em>${T("паролей", "passwords")}</span><span><em>${d.score}%</em>${T("надёжность", "strength")}</span><span${d.weak ? ' class="w"' : ""}><em>${d.weak}</em>${T("стоит обновить", "to update")}</span></span><span class="g2-vc-meter"><i class="p${Math.round(d.score / 10)}"></i></span><span class="g2-vc-cta">${T("Открыть сейф", "Open vault")} →</span></span></a>
        <div class="g2-card g2-today"><div class="g2-card-h"><span class="g2-sub">${T("Сегодня", "Today")}</span><button type="button" class="g2-link" data-view="calendar">${T("Календарь", "Calendar")} ›</button></div>${agenda}${agMore ? `<button type="button" class="g2-ag g2-ag-more" data-view="calendar"><span class="g2-ag-t"><span>${T("Ещё ", "")}${agMore}${T(" в Плане", " more in Plan")}</span></span><span class="g2-ag-v">›</span></button>` : ""}</div>
        <div class="g2-card g2-calendar"><div class="g2-card-h"><span class="g2-sub">${T("Календарь", "Calendar")}</span><button type="button" class="g2-link" data-view="calendar">${T("Открыть", "Open")} ›</button></div><div class="g2-cal-date">${now.toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { weekday:"long", day:"numeric", month:"long" })}</div>${calendarAgenda}</div>
      </div>
      <div class="g2-tiles">
        ${tile(T("Пароли", "Passwords"), pwN, 'data-filter="all"', false, subPw, ic('<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M15 8l2 2"/>'), pStrong, `${pStrong}% ${T("надёжных", "strong")}`)}
        ${tile(T("Стоит обновить", "Need update"), d.weak, 'data-filter="attention"', d.weak > 0, subWeak, ic('<path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17h.01"/>'), pWeak, `${pWeak}% ${T("от всех паролей", "of all passwords")}`)}
        ${tile(T("Заметки", "Notes"), notesN, 'data-view="notes"', false, subNote, ic('<path d="M6 3h9l4 4v14H6z"/><path d="M9 12h7M9 16h5"/>'), pNotes, `${notesWk} ${T("изменено за неделю", "edited this week")}`)}
        ${tile(T("Задачи", "Tasks"), openT.length, 'data-view="tasks"', false, subTask, ic('<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8.5 12l2.5 2.5 4.5-5"/>'), pTasks, `${doneT} ${T("из", "of")} ${allT.length} ${T("выполнено", "done")}`)}
      </div>
      ${recent.length ? `<div class="g2-card g2-recent"><div class="g2-card-h"><span class="g2-sub">${T("Недавние", "Recent")}</span></div>${recent.map(x => `<a class="g2-row" data-open="${esc(x.id)}"><span class="g2-ava">${esc(initial(x.title))}</span><span class="g2-t"><span class="g2-n">${esc(x.title)}</span><span class="g2-u">${esc(subline(x))}</span></span><span class="g2-d">${esc(relTime(Math.max(x.used || 0, x.updated)))}</span></a>`).join("")}</div>` : ""}
    </section>`;
}
/* Markdown для заметок — в md.js (mdToHtml, mdInline, mdTasks, mdToggleTask, mdTags, mdLinks) */
/* Заметки — тип "page": заголовок + текст (Markdown), автосохранение, режимы правки/просмотра */
let noteMode = "preview";
// Текст заметки без разметки — для строки под названием: галочки знаком, дефисы внутри слов на месте
const notePlain = b => String(b || "").split("\n").map(l => l.replace(/^\s*(?:[-*+]|\d+[.)])\s+\[[xXхХ]\]\s*/, "✓ ").replace(/^\s*(?:[-*+]|\d+[.)])\s+\[ ?\]\s*/, "○ ").replace(/^\s*(?:#{1,6}|>|[-*+])\s+/, "").replace(/[*`\[\]]/g, "")).join(" ").replace(/\s+/g, " ").trim();
function renderNotes() {
  const all = notesList(), q = $("search").value.toLowerCase();
  const list = notesFilter(all.filter(x => (x.title + " " + (x.body || "") + " " + (x.folder || "")).toLowerCase().includes(q))).sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updated - a.updated);
  if (!list.some(x => x.id === selectedId) && !(curNote() || {}).draft) selectedId = null;
  // запись выбирается кликом — модалка не открывается автоматически
  const cnt = all.length + " " + T(plural(all.length, "заметка", "заметки", "заметок"), all.length === 1 ? "note" : "notes");
  $("list-count").textContent = cnt;
  const toggle = `<div class="rec-toggle sm"><button class="rec-seg${notesViewMode === "list" ? " on" : ""}" data-notesmode="list">${T("Список", "List")}</button><button class="rec-seg${notesViewMode === "tiles" ? " on" : ""}" data-notesmode="tiles">${T("Плитка", "Tiles")}</button></div>`;
  wsHero(T("Заметки", "Notes"), all.length ? cnt : T("Зашифрованы на устройстве", "Encrypted on device"), toggle);
  notesChipsRender(all);
  const preview = x => esc(notePlain(x.body).slice(0, 70)) || T("Пустая заметка", "Empty note");
  $("list").classList.toggle("tiles-mode", notesViewMode === "tiles");
  if (!list.length) { $("list").innerHTML = `<div class="empty">${all.length ? T("Ничего не найдено", "Nothing found") : T("Заметок пока нет. Нажмите «+ Заметка».", "No notes yet. Click “+ Note”.")}</div>`; renderNoteEditor(); return; }
  if (notesViewMode === "tiles" && typeof iosNoteCard === "function" && iosNoteCard(list, $("list"), preview)) { renderNoteEditor(); return; }
  if (notesViewMode === "tiles") {
    $("list").innerHTML = list.map(x => `<a class="tile${x.id === selectedId ? " active" : ""}" data-id="${esc(x.id)}"><span class="tile-glow"></span><span class="tile-top"><span class="tile-ava">${esc(initial(x.title || "?"))}</span><span class="tile-type">${T("Заметка", "Note")}</span></span><span class="tile-mid"><span class="tile-n">${esc(x.title || T("Без названия", "Untitled"))}</span><span class="tile-u">${preview(x)}</span></span><span class="tile-bot"><span></span><span class="tile-d">${esc(relTime(x.updated))}</span></span></a>`).join("") + `<button class="tile tile-new" data-new-note><span class="tile-plus">+</span>${T("Новая заметка", "New note")}</button>`;
  } else {
    $("list").innerHTML = list.map(x => `
    <div class="note-row${x.id === selectedId ? " active" : ""}" data-id="${esc(x.id)}">
      <b>${x.pinned ? `<span class="ico-in">${ci("pinmark")}</span>` : ""}${esc(x.title || T("Без названия", "Untitled"))}</b>
      <small>${preview(x)}</small>${noteRowMeta(x)}
    </div>`).join("");
  }
  renderNoteEditor();
}
// Пустая заметка, которую создали и закрыли, ничего не написав, не должна оставаться в списке.
// Убираем только «нетронутые» черновики: без названия, текста и файлов, ни разу не изменённые.
const isBlankDraft = x => x.type === "page" && !x.deletedAt && !(x.title || "").trim() && !(x.body || "").trim() && !(x.att && x.att.length) && (x.updated || 0) === (x.created || 0);
async function dropBlankNotes(keepId, leaving) {
  // Пустые черновики убираем; черновик С ТЕКСТОМ, который закрыли не через «Готово» (ушли на другую вкладку и т. п.), — сохраняем как обычную заметку
  let fin = 0; const openId = keepId || (!leaving && $("v-vault").classList.contains("show-detail") ? selectedId : null);
  entries.forEach(x => { if (x.type === "page" && x.draft && x.id !== openId && !isBlankDraft(x) && ((x.title || "").trim() || (x.body || "").trim() || (x.att && x.att.length))) { delete x.draft; x.updated = Date.now(); fin++; } });
  const before = entries.length;
  entries = entries.filter(x => !(x.type === "page" && (isBlankDraft(x) || (x.draft && !(x.title || "").trim() && !(x.body || "").trim()))) || x.id === openId);
  if (entries.length === before && !fin) return false;
  if (selectedId && !entries.some(x => x.id === selectedId)) selectedId = null;
  await persist(); return true;
}
async function newNote() {
  await dropBlankNotes();
  const now = Date.now(), id = b64(rand(9));
  entries.push({ type: "page", id, title: "", body: "", created: now, updated: now, draft: true, folder: notesFolderSel && notesFolderSel !== "*" ? notesFolderSel : "" });
  selectedId = id; noteMode = "edit"; await persist(); renderNav(); renderNotes();
  $("v-vault").classList.add("show-detail"); setTimeout(() => $("note-title") && $("note-title").focus(), 60);
}
async function saveNoteCore() {
  const x = curNote(); if (!x) return;
  const nt = $("note-title") ? $("note-title").value : x.title, nb = $("note-body") ? $("note-body").value : x.body;
  if (nt === x.title && nb === x.body) return; // ничего не поменялось
  notePushHistory(x);
  x.title = nt; x.body = nb;
  x.updated = Date.now(); await persist();
  const b = $("list").querySelector(`.note-row[data-id="${CSS.escape(selectedId)}"] b`); if (b) b.textContent = x.title || T("Без названия", "Untitled");
  const st = $("note-saved"); if (st) st.textContent = T("Сохранено", "Saved");
}
const saveNote = debounce(saveNoteCore, 400);
// Нажали мимо окна заметки (или Esc): если текст меняли — спрашиваем, сбросить ли его. «Да» — откат (новая заметка исчезает), «Нет» — остаёмся.
let noteSnap = null;
async function noteDismiss() {
  const x = curNote();
  const close = async () => { noteSnap = null; $("v-vault").classList.remove("show-detail"); await dropBlankNotes(); renderNav(); if (view === "notes") renderNotes(); };
  if (!x) return close();
  const nt = $("note-title") ? $("note-title").value : x.title, nb = $("note-body") ? $("note-body").value : x.body;
  const s = noteSnap && noteSnap.id === x.id ? noteSnap : { title: x.title || "", body: x.body || "" };
  const changed = (nt || "") !== s.title || (nb || "") !== s.body;
  if (!changed && !x.draft) return close();
  if (changed) {
    const ok = await modal(T("Вы точно хотите сбросить текст?", "Discard your text?"), [[T("Да", "Yes"), true, "danger"], [T("Нет", "No"), false, "ghost"]]);
    if (!ok) return;
  }
  if (saveNote.cancel) saveNote.cancel();
  if (x.draft) entries = entries.filter(y => y.id !== x.id);
  else if (changed) { x.title = s.title; x.body = s.body; }
  if (selectedId === x.id && x.draft) selectedId = null;
  await persist(); return close();
}
function renderNoteEditor() {
  { const x = curNote(); if (x && (!noteSnap || noteSnap.id !== x.id)) noteSnap = { id: x.id, title: x.title || "", body: x.body || "" }; }
  const ed = $("note-editor"); ed.classList.remove("hidden");
  $("detail-view").classList.add("hidden"); $("form-card").classList.add("hidden");
  const x = curNote();
  if (!x && notesViewMode === "tiles") $("v-vault").classList.remove("show-detail"); // плитки: без выбранной заметки пустое окно не показываем
  if (!x) { ed.innerHTML = `<div class="d-empty"><svg class="ic accent"><use href="#i-logo"/></svg><div>${notesList().length ? T("Выберите заметку слева", "Select a note") : T("Создайте первую заметку — она будет зашифрована.", "Create your first note — it will be encrypted.")}</div>${notesList().length ? "" : `<button data-new-note>${T("+ Заметка", "+ Note")}</button>`}</div>`; return; }
  const edit = noteMode === "edit";
  ed.innerHTML = `<div class="note-ed">
    <div class="note-bar">
      <button class="ib back" data-note-back aria-label="${T("Назад", "Back")}"><svg class="ic"><use href="#i-back"/></svg></button>
      <div class="note-modes"><button class="seg${edit ? " on" : ""}" data-note-mode="edit">${T("Правка", "Edit")}</button><button class="seg${edit ? "" : " on"}" data-note-mode="preview">${T("Просмотр", "Preview")}</button></div>
      <button class="seg-done" data-note-done>${T("Готово", "Done")}</button>${noteBarExtra(x)}<button class="ib danger-text" data-note-del>${T("Удалить", "Delete")}</button>
    </div>
    <input id="note-title" class="note-title" maxlength="120" autocomplete="off" spellcheck="false" placeholder="${T("Без названия", "Untitled")}">
    ${noteMetaRow(x)}
    ${edit ? `<textarea id="note-body" class="note-body" placeholder="${T("Пишите здесь… Поддерживается Markdown: # заголовок, **жирный**, - список, - [ ] задача", "Write here… Markdown supported: # heading, **bold**, - list, - [ ] task")}" spellcheck="true"></textarea>`
      : `<div class="note-view md" id="note-view">${mdToHtml(x.body, { noteExists: noteByTitle }) || `<p class="muted">${T("Пусто. Нажмите «Правка».", "Empty. Click “Edit”.")}</p>`}</div>`}
    <div class="note-att">
      ${(x.att || []).map((a, i) => { const img = a.t && a.t.startsWith("image/") && a.t !== "image/svg+xml"; return `<div class="att-row${img ? " att-img" : ""}">${img ? `<img class="att-thumb" src="${attBlobUrl(a)}" alt="" data-note-att-view="${i}">` : `<span class="att-ic">${ci("clip")}</span>`}<span class="att-n"${img ? ` data-note-att-view="${i}"` : ""}>${esc(a.n)}</span><span class="att-s">${fmtSize(a.s)}</span><button class="ib" type="button" data-note-att-dl="${i}" title="${T("Скачать", "Download")}"><svg class="ic" viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 19h14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button><button class="ib att-del" type="button" data-note-att-del="${i}" aria-label="×">✕</button></div>`; }).join("")}
      <label class="ghost cf-add att-add"><span>${T("+ Прикрепить файл", "+ Attach file")}</span><input type="file" id="note-att-input" multiple hidden></label>
    </div>
    ${noteBacklinksHtml(x)}
    <div class="note-foot"><span class="muted small" id="note-saved">${T("Изменено ", "Edited ") + new Date(x.updated).toLocaleString()}</span></div>
    <div class="note-acts"><button type="button" class="ghost" data-note-cancel>${T("Отмена", "Cancel")}</button><button type="button" class="cp-save" data-note-done>${T("Сохранить", "Save")}</button></div>
  </div>`;
  $("note-title").value = x.title; $("note-title").oninput = saveNote;
  if (edit) { $("note-body").value = x.body || ""; $("note-body").oninput = saveNote; noteEditorBind($("note-body")); }
  const ai = $("note-att-input"); if (ai) ai.onchange = async ev => {
    (x.att = x.att || []).push(...await readFiles(ev.target));
    x.updated = Date.now(); await persist(); renderNoteEditor();
  };
}
$("note-editor").addEventListener("click", async e => {
  if (e.target.closest("[data-new-note]")) return newNote();
  if (await noteEditorClick(e)) return; // ссылки [[…]], теги, спойлеры, история, экспорт, папка
  const av = e.target.closest("[data-note-att-view]"); if (av) { const x = curNote(); if (x && x.att) attView(x.att[+av.dataset.noteAttView]); return; }
  const adl = e.target.closest("[data-note-att-dl]"); if (adl) { const x = curNote(); if (x && x.att) attDownload(x.att[+adl.dataset.noteAttDl]); return; }
  const adel = e.target.closest("[data-note-att-del]"); if (adel) { const x = curNote(); if (x && x.att) { x.att.splice(+adel.dataset.noteAttDel, 1); x.updated = Date.now(); await persist(); renderNoteEditor(); } return; }
  if (e.target.closest("[data-note-cancel]")) return noteDismiss();
  if (e.target.closest("[data-note-back],[data-note-done]")) { await saveNoteCore(); const x = curNote(); if (x && x.draft && !isBlankDraft(x)) { delete x.draft; x.updated = Date.now(); await persist(); } noteSnap = null; $("v-vault").classList.remove("show-detail"); await dropBlankNotes(); renderNav(); if (view === "notes") renderNotes(); return; }
  const mb = e.target.closest("[data-note-mode]"); if (mb) { noteMode = mb.dataset.noteMode; renderNoteEditor(); return; }
  const box = e.target.closest(".md-box"); // клик по чекбоксу в режиме просмотра — переключает в тексте
  if (box) {
    const x = curNote(); if (!x) return;
    if (box.dataset.cb == null || box.dataset.cb === "") return;
    notePushHistory(x); x.body = mdToggleTask(x.body, +box.dataset.cb);
    x.updated = Date.now(); await persist(); renderNoteEditor(); return;
  }
  if (e.target.closest("[data-note-del]")) {
    const x = curNote(); if (!x) return;
    if (await confirmBox(T("Удалить заметку?", "Delete this note?"), T("Удалить", "Delete"), true)) { x.deletedAt = Date.now(); selectedId = null; await persist(); renderNav(); renderNotes(); $("v-vault").classList.remove("show-detail"); }
  }
});

/* Задачи — тип "task": текст, галочка, приоритет, срок */
const PRI = () => [{ l: "", c: "" }, { l: T("Низкий", "Low"), c: "low" }, { l: T("Средний", "Medium"), c: "med" }, { l: T("Высокий", "High"), c: "high" }];
function renderTasks() {
  $("detail-view").classList.add("hidden"); $("form-card").classList.add("hidden"); $("note-editor").classList.add("hidden");
  $("v-vault").classList.remove("show-detail");
  const all = tasksList(), q = $("search").value.toLowerCase();
  const list = all.filter(x => (x.title || "").toLowerCase().includes(q)).sort((a, b) =>
    (a.done ? 1 : 0) - (b.done ? 1 : 0) || (b.priority || 0) - (a.priority || 0) ||
    ((a.due || "9999") < (b.due || "9999") ? -1 : (a.due || "9999") > (b.due || "9999") ? 1 : 0) || b.created - a.created);
  const done = all.filter(x => x.done).length, pr = PRI();
  const subc = (all.length - done) + " " + T("активных", "active") + (done ? ` · ${done} ${T("выполнено", "done")}` : "");
  $("list-count").textContent = subc;
  const chip = (k, ru, en) => `<button class="ws-chip${taskFilter === k ? " on" : ""}" data-task-filter="${k}">${T(ru, en)}</button>`;
  wsHero(T("Задачи", "Tasks"), subc, chip("all", "Все", "All") + chip("today", "Сегодня", "Today") + chip("done", "Выполненные", "Done"));
  const todayISO = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  const shown = taskFilter === "done" ? list.filter(x => x.done)
    : taskFilter === "today" ? list.filter(x => !x.done && x.due === todayISO) : list;
  // Группы по сроку: Просрочено, Сегодня, Завтра, На неделе, Позже, Без срока, Выполнено
  const grp = taskFilter === "all";
  const shownG = grp ? shown.slice().sort((a, b) => taskGroup(a, todayISO) - taskGroup(b, todayISO)) : shown;
  $("list").innerHTML = `<div class="task-add"><input id="task-new" class="field" maxlength="200" placeholder="${T("Новая задача… «молоко завтра»", "New task… “milk tomorrow”")}"><div class="task-hint" id="task-hint"></div></div>` +
    (shownG.length ? shownG.map((x, i, shown) => {
      const g = taskGroup(x, todayISO), divider = grp && (i === 0 || taskGroup(shown[i - 1], todayISO) !== g) ? `<div class="task-divider${g === 0 ? " overdue" : ""}">${TASK_GROUPS()[g]}</div>` : "";
      return divider + (() => {
      const p = pr[x.priority || 0], overdue = !x.done && x.due && new Date(x.due + "T23:59") < Date.now();
      return `<div class="task-row${x.done ? " done" : ""}" data-id="${esc(x.id)}">
        <button class="task-check" data-task-toggle aria-label="${T("Готово", "Done")}">${x.done ? "✓" : ""}</button>
        <button class="task-pri ${p.c}" data-task-pri title="${T("Приоритет", "Priority")}: ${p.l || T("нет", "none")}">${ci("flag")}</button>
        <span class="task-text">${esc(x.title)}</span>${taskSubsBadge(x)}${x.repeat && x.repeat !== "none" ? `<button class="task-rep" data-task-rep title="${T("Повтор: ", "Repeat: ")}${esc(taskRepLabel(x))}" aria-label="${T("Повтор: ", "Repeat: ")}${esc(taskRepLabel(x))}">↻</button>` : ""}
        <button class="task-cal" data-task-cal title="${T("Срок", "Due date")}">${x.due ? `<span class="task-due${overdue ? " overdue" : ""}">${new Date(x.due + "T12:00").toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "short" })}</span>` : `<svg class="ic"><use href="#i-cal"/></svg>`}</button>
        <input type="date" class="task-date" value="${esc(x.due || "")}">
        <button class="ib task-del" data-task-del aria-label="×">✕</button>
      </div>${taskSubsHtml(x)}`;
      })();
    }).join("") : `<div class="empty">${all.length ? T("Ничего не найдено", "Nothing found") : T("Задач пока нет. Напишите задачу и нажмите Enter.", "No tasks yet. Type one and press Enter.")}</div>`);
  const inp = $("task-new");
  inp.onkeydown = async e => {
    if (e.key === "Enter" && inp.value.trim()) {
      // Быстрый ввод: «Купить молоко пт», «Отчёт каждый понедельник», «Созвон завтра в 15:00» (со временем — событие в календаре)
      const p = taskQuickParse(inp.value);
      const x = await qaCreate(p);
      if (x && x.type === "event") toast(T("Добавлено в календарь: ", "Added to calendar: ") + qaDescribe(p).replace(/^[^:]*:\s*/, ""));
      renderTasks(); setTimeout(() => $("task-new") && $("task-new").focus(), 30);
    }
  };
  inp.oninput = () => { const h = $("task-hint"); if (!h) return; const v = inp.value.trim(); const p = v ? taskQuickParse(v) : null;
    h.textContent = p && (p.date || p.time || (p.repeat && p.repeat !== "none")) ? "→ " + qaDescribe(p) + (p.kind === "task" && p.repeat && p.repeat !== "none" ? " · ↻ " + taskRepLabel(p) : "") : ""; };
  $("list").querySelectorAll(".task-date").forEach(di => di.onchange = async () => {
    const x = tasksList().find(t => t.id === di.closest(".task-row").dataset.id); if (!x) return;
    x.due = di.value; x.updated = Date.now(); await persist(); renderTasks();
  });
  if (taskFilter !== "done") $("list").insertAdjacentHTML("beforeend", noteTasksSection());
}
function startRenameTask(row, x) {
  const span = row.querySelector(".task-text");
  const inp = document.createElement("input"); inp.className = "task-rename"; inp.value = x.title; inp.maxLength = 200;
  span.replaceWith(inp); inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length);
  const save = async () => { const v = inp.value.trim(); if (v && v !== x.title) { x.title = v; x.updated = Date.now(); await persist(); } renderTasks(); };
  inp.onkeydown = e => { if (e.key === "Enter") inp.blur(); if (e.key === "Escape") { inp.value = x.title; inp.blur(); } };
  inp.onblur = save;
}
