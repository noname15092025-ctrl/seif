"use strict";
/* ======================================================================
   SHUT · Задачи, расширения:
   группы по сроку, повторяющиеся задачи, быстрый ввод с датой,
   свайпы на телефоне, задача из заметки, напоминания о сроке.
   ====================================================================== */

/* ---------- группы по сроку ---------- */
const TASK_GROUPS = () => [T("Просрочено", "Overdue"), T("Сегодня", "Today"), T("Завтра", "Tomorrow"), T("На неделе", "This week"), T("Позже", "Later"), T("Без срока", "No date"), T("Выполнено", "Done")];
const tYmd = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const tAdd = (ymd, n) => { const d = new Date(ymd + "T12:00"); d.setDate(d.getDate() + n); return tYmd(d); };
function taskGroup(x, today) {
  if (x.done) return 6;
  if (!x.due) return 5;
  if (x.due < today) return 0;
  if (x.due === today) return 1;
  if (x.due === tAdd(today, 1)) return 2;
  if (x.due <= tAdd(today, 7)) return 3;
  return 4;
}

/* ---------- повторяющиеся задачи ---------- */
const TASK_REPS = ["none", "daily", "weekdays", "weekly", "monthly", "yearly"];
function taskRepLabel(x) {
  const n = x.every || 1;
  if (n > 1) return T("каждые ", "every ") + n + " " + { daily: T("дн.", "days"), weekly: T("нед.", "weeks"), monthly: T("мес.", "months"), yearly: T("г.", "years") }[x.repeat];
  return { daily: T("каждый день", "daily"), weekdays: T("по будням", "weekdays"), weekly: T("каждую неделю", "weekly"), monthly: T("каждый месяц", "monthly"), yearly: T("каждый год", "yearly") }[x.repeat] || "";
}
function taskNextDue(x) {
  const today = tYmd(new Date()), base = new Date((x.due || today) + "T12:00"), n = x.every || 1;
  const step = d => {
    if (x.repeat === "daily") d.setDate(d.getDate() + n);
    else if (x.repeat === "weekdays") { do d.setDate(d.getDate() + 1); while (d.getDay() === 0 || d.getDay() === 6); }
    else if (x.repeat === "weekly") d.setDate(d.getDate() + 7 * n);
    else if (x.repeat === "monthly") { const day = new Date((x.due || today) + "T12:00").getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); }
    else if (x.repeat === "yearly") d.setFullYear(d.getFullYear() + n);
  };
  const d = new Date(base); step(d);
  while (tYmd(d) < today) step(d); // просроченная повторяющаяся задача переходит на ближайший будущий срок
  return tYmd(d);
}
async function taskToggle(x) {
  if (!x.done && x.repeat && x.repeat !== "none") {
    x.due = taskNextDue(x); x.subs && x.subs.forEach(s => s.done = false); x.updated = Date.now();
    await persist(); renderNav(); renderTasks();
    toast(T("Выполнено. Следующий раз: ", "Done. Next: ") + new Date(x.due + "T12:00").toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { weekday: "short", day: "numeric", month: "short" }));
  } else {
    x.done = !x.done; x.updated = Date.now(); await persist(); renderNav(); renderTasks();
  }
  if (typeof calScheduleNative === "function") calScheduleNative();
}
async function taskCycleRepeat(x) {
  const i = TASK_REPS.indexOf(x.repeat || "none"); x.repeat = TASK_REPS[(i + 1) % TASK_REPS.length]; delete x.every;
  if (x.repeat !== "none" && !x.due) x.due = tYmd(new Date());
  x.updated = Date.now(); await persist(); renderTasks();
  toast(x.repeat === "none" ? T("Повтор выключен", "Repeat off") : T("Повтор: ", "Repeat: ") + taskRepLabel(x));
}

/* ---------- быстрый ввод в поле «Новая задача» ---------- */
// Со временем («завтра в 15:00») — событие в календаре, иначе — задача со сроком и повтором
const TQ_WD = { "понедельник": "пн", "понедельникам": "пн", "вторник": "вт", "вторникам": "вт", "среду": "ср", "средам": "ср", "четверг": "чт", "четвергам": "чт", "пятницу": "пт", "пятницам": "пт", "субботу": "сб", "субботам": "сб", "воскресенье": "вс", "воскресеньям": "вс",
  "monday": "mon", "mondays": "mon", "tuesday": "tue", "tuesdays": "tue", "wednesday": "wed", "wednesdays": "wed", "thursday": "thu", "thursdays": "thu", "friday": "fri", "fridays": "fri", "saturday": "sat", "saturdays": "sat", "sunday": "sun", "sundays": "sun" };
function taskQuickParse(v) {
  // «каждый понедельник», «по пятницам», «every friday» → еженедельно, первый срок — ближайший такой день
  v = String(v).replace(/(^|\s)(?:каждый|каждую|каждое|по|every)\s+(понедельник(?:ам)?|вторник(?:ам)?|среду|средам|четверг(?:ам)?|пятницу|пятницам|субботу|субботам|воскресенье|воскресеньям|mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|sundays?)(?=\s|$)/i,
    (m, sp, d) => sp + (/^[a-z]/i.test(d) ? "every week " : "каждую неделю ") + TQ_WD[d.toLowerCase()]);
  const p = qaParse(v);
  if (p.kind === "note") return p;
  if (p.kind === "event" && !p.time) p.kind = "task";
  if (p.kind !== "event") p.kind = "task";
  return p;
}

/* ---------- задача из заметки ---------- */
async function noteToTask(n) {
  const title = (n.title || "").trim() || String(n.body || "").split("\n").map(s => s.replace(/^[#>\-*\s\[\]xX]+/, "").trim()).find(Boolean) || T("Задача из заметки", "Task from note");
  const now = Date.now(), t = { type: "task", id: b64(rand(9)), title: title.slice(0, 200), done: false, priority: 0, due: "", note: n.id, created: now, updated: now };
  entries.push(t); await persist(); renderNav();
  toast(T("Задача создана: ", "Task created: ") + t.title);
}

/* ---------- свайпы по задаче на телефоне: вправо — выполнено, влево — на завтра ---------- */
(() => {
  const list = document.getElementById("list"); if (!list) return;
  let row = null, sx = 0, sy = 0, dx = 0, lock = 0;
  list.addEventListener("touchstart", e => {
    if (typeof view === "undefined" || view !== "tasks") return;
    const r = e.target.closest(".task-row"); if (!r || e.target.closest("input")) return;
    row = r; sx = e.touches[0].clientX; sy = e.touches[0].clientY; dx = 0; lock = 0;
  }, { passive: true });
  list.addEventListener("touchmove", e => {
    if (!row) return;
    const mx = e.touches[0].clientX - sx, my = e.touches[0].clientY - sy;
    if (!lock) { if (Math.abs(mx) > 10 && Math.abs(mx) > Math.abs(my)) lock = 1; else if (Math.abs(my) > 10) { row = null; return; } else return; }
    dx = Math.max(-140, Math.min(140, mx));
    row.style.transform = `translateX(${dx}px)`;
    row.classList.toggle("sw-done", dx > 70); row.classList.toggle("sw-later", dx < -70);
  }, { passive: true });
  const end = async () => {
    if (!row) return;
    const r = row; row = null; r.style.transform = ""; r.classList.remove("sw-done", "sw-later");
    if (Math.abs(dx) < 70) return;
    const x = tasksList().find(t => t.id === r.dataset.id); if (!x) return;
    if (dx > 0) await taskToggle(x);
    else { x.due = tAdd(tYmd(new Date()), 1); x.updated = Date.now(); await persist(); renderTasks(); toast(T("Перенесено на завтра", "Moved to tomorrow")); if (typeof calScheduleNative === "function") calScheduleNative(); }
  };
  list.addEventListener("touchend", end); list.addEventListener("touchcancel", end);
})();

/* ---------- напоминания о задачах: в 9:00 в день срока ---------- */
const TASK_REMIND_H = 9;
function taskRemindList(from, to) {
  return tasksList().filter(t => !t.done && t.due).map(t => ({ t, at: new Date(t.due + "T" + String(TASK_REMIND_H).padStart(2, "0") + ":00") })).filter(o => o.at >= from && o.at < to);
}
function taskNotifText(t) {
  if (typeof calHideTitles === "function" && calHideTitles()) return { title: T("SHUT — задача", "SHUT — task"), body: T("Срок сегодня", "Due today") };
  return { title: t.title || T("Задача", "Task"), body: T("Срок сегодня", "Due today") };
}
const taskFired = new Set();
setInterval(() => {
  if (typeof vaultKey === "undefined" || !vaultKey) return;
  const now = Date.now();
  taskRemindList(new Date(now - 2 * 6e4), new Date(now + 1)).forEach(o => {
    const key = "t|" + o.t.id + "|" + o.t.due; if (taskFired.has(key)) return; taskFired.add(key);
    const n = taskNotifText(o.t);
    try { if ("Notification" in window && Notification.permission === "granted") new Notification(n.title, { body: n.body, tag: key }); } catch {}
    toast(n.title + " — " + n.body);
  });
}, 30000);
