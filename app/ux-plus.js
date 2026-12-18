"use strict";
/* ======================================================================
   SHUT · Удобство:
   индикатор синхронизации, отмена удаления, быстрый ввод на главной,
   задачи «Сегодня» с отметкой, копирование пароля долгим нажатием,
   поиск по всему из меню, таймер блокировки в меню, подсказки в пустых
   разделах, короткий тур при первом входе.
   ====================================================================== */

/* ---------- 1. Индикатор синхронизации ---------- */
const syncState = { sending: false, err: false };
{
  const orig = syncPush;
  syncPush = async function (s, retried) {
    syncState.sending = true; syncDrawInd();
    try { const r = await orig(s, retried); syncState.err = false; return r; }
    catch (e) { syncState.err = true; throw e; }
    finally { syncState.sending = false; syncDrawInd(); }
  };
}
function syncIndText() {
  const s = store.get();
  if (!s || !s.syncId || !syncUrls().length) return ["off", T("Синхронизация выключена", "Sync is off")];
  if (navigator.onLine === false) return ["offline", T("Нет сети · сохранено на устройстве", "Offline · saved on this device")];
  if (syncState.sending) return ["busy", T("Отправка…", "Syncing…")];
  if (syncState.err) return ["err", T("Облако недоступно · сохранено на устройстве", "Cloud unavailable · saved on this device")];
  if (s.dirty) return ["busy", T("Ждёт отправки…", "Waiting to sync…")];
  const at = +s.syncAt || 0;
  return ["ok", T("Синхронизировано", "Synced") + (at ? " · " + new Date(at).toLocaleTimeString(lang === "en" ? "en-GB" : "ru-RU", { hour: "2-digit", minute: "2-digit" }) : "")];
}
function syncDrawInd() {
  const foot = document.querySelector("#v-vault .side-foot"); if (!foot) return;
  let el = document.getElementById("sync-ind");
  if (!el) { el = document.createElement("button"); el.type = "button"; el.id = "sync-ind"; el.className = "sync-ind"; foot.before(el);
    el.onclick = () => { if (typeof syncLive === "function") syncLive("manual"); toast(T("Проверяю облако…", "Checking the cloud…")); }; }
  const [k, txt] = syncIndText();
  el.dataset.st = k; el.textContent = txt; el.title = T("Нажмите, чтобы синхронизировать сейчас", "Tap to sync now");
}
setInterval(() => { if (typeof vaultKey !== "undefined" && vaultKey) syncDrawInd(); }, 2000);
addEventListener("online", syncDrawInd); addEventListener("offline", syncDrawInd);

/* ---------- 2. Отмена удаления ---------- */
let undoKnown = null, undoTimer = 0;
{
  const orig = persist;
  persist = async function () {
    const before = undoKnown || new Set(entries.filter(x => x.deletedAt).map(x => x.id));
    await orig();
    const nowDel = entries.filter(x => x.deletedAt);
    const fresh = nowDel.filter(x => !before.has(x.id) && Date.now() - x.deletedAt < 5000);
    undoKnown = new Set(nowDel.map(x => x.id));
    if (fresh.length) undoShow(fresh.map(x => x.id));
  };
}
function undoShow(ids) {
  let bar = document.getElementById("undo-bar");
  if (!bar) { bar = document.createElement("div"); bar.id = "undo-bar"; bar.className = "undo-bar"; document.body.appendChild(bar); }
  bar.innerHTML = `<span>${ids.length > 1 ? T("Удалено: ", "Deleted: ") + ids.length : T("Удалено", "Deleted")}</span><button type="button">${T("Отменить", "Undo")}</button>`;
  bar.classList.add("on");
  clearTimeout(undoTimer); undoTimer = setTimeout(() => bar.classList.remove("on"), 6000);
  bar.querySelector("button").onclick = async () => {
    clearTimeout(undoTimer); bar.classList.remove("on");
    entries.forEach(x => { if (ids.includes(x.id)) { delete x.deletedAt; x.updated = Date.now(); } });
    undoKnown = new Set(entries.filter(x => x.deletedAt).map(x => x.id));
    await persist(); try { renderNav(); render(); } catch {}
    toast(T("Восстановлено", "Restored"));
  };
}

/* v295 голосовой ввод. В приложении iPhone — системное распознавание (плагин ShutSpeech): распознавание внутри WebView
   после первой записи включает микрофон, но текста не присылает. В браузере — распознавание браузера; новую запись
   начинаем только после того, как прошлая действительно закрылась. */
const voice = (() => {
  const SR = () => window.SpeechRecognition || window.webkitSpeechRecognition;
  const NS = typeof NATIVE !== "undefined" && NATIVE ? capPlugin("ShutSpeech") : null;
  let cur = null, on = false, txt = "", base = "", quiet = 0, dead = 0, wait = 0, tries = 0, seq = 0, closed = Promise.resolve();
  const field = () => document.getElementById("home-qa");
  const paint = () => document.querySelectorAll(".qa-mic").forEach(b => b.classList.toggle("on", on));
  const timers = () => { clearTimeout(quiet); clearTimeout(dead); clearTimeout(wait); };
  const kill = () => { const c = cur; cur = null; if (c) closed = c.close(); };
  const finish = () => { timers(); kill(); if (!on) return; on = false; paint(); const i = field(); if (i && i.value.trim()) setTimeout(() => { if (!on && field() === i && i.value.trim()) i.focus(); }, 250); };
  const fail = () => { finish(); const i = field(); if (i) i.focus(); toast(T("Не расслышал. Нажмите ещё раз или 🎤 на клавиатуре", "Didn't catch that. Tap again or use 🎤 on the keyboard")); };
  const again = () => { if (tries++ < 1) { timers(); kill(); wait = setTimeout(run, 300); } else fail(); }; // микрофон горит, а текста нет — перезапускаем один раз сами
  const denied = () => { finish(); toast(T("Разрешите доступ к микрофону", "Allow microphone access")); };
  // движки: begin(h, lang) возвращает { close() → Promise, когда запись действительно закрыта }
  const native = (h, id, lng) => {
    NS.start({ id, lang: lng }).then(h.live, e => e && e.code === "denied" ? h.denied() : h.end());
    return { close: () => NS.stop({ id }).catch(() => {}) };
  };
  const web = (h, id, lng) => {
    const r = new (SR())(); let over; const ended = new Promise(res => { over = res; });
    r.lang = lng; r.interimResults = true; r.continuous = false;
    r.onresult = ev => { let s = "", fin = true; for (const x of ev.results) { s += x[0].transcript; if (!x.isFinal) fin = false; } h.text(s, fin); };
    r.onerror = ev => { if (ev.error === "not-allowed" || ev.error === "service-not-allowed") h.denied(); else if (ev.error === "no-speech") h.silent(); };
    r.onend = () => { over(); h.end(); };
    try { r.start(); h.live(); } catch { over(); setTimeout(h.end, 0); }
    return { close: () => { try { r.abort(); } catch { over(); } return Promise.race([ended, new Promise(res => setTimeout(res, 1500))]); } };
  };
  const handlers = {}; // ответы текущей записи по её номеру
  if (NS) {
    NS.addListener("partial", e => { const h = handlers[e.id]; if (h) h.text(e.text, e.final); });
    NS.addListener("end", e => { const h = handlers[e.id]; if (h) h.end(); });
  }
  const run = async () => {
    const id = ++seq; await closed;
    if (!on || id !== seq) return; // пока ждали, запись отменили или начали новую
    let got = false; const mine = f => (...a) => { if (on && id === seq) f(...a); };
    const h = {
      live: mine(() => { clearTimeout(dead); if (!got) dead = setTimeout(() => { if (on && id === seq && !got) again(); }, 8000); }), // ждём речь с момента, когда микрофон включился
      text: mine((s, fin) => {
        s = (s || "").trim(); if (!s) return;
        got = true; clearTimeout(dead); txt = base + s;
        const i = field(); if (i) { i.value = txt; i.oninput && i.oninput(); }
        clearTimeout(quiet); quiet = setTimeout(finish, fin ? 300 : 2200); // договорили — закрываем сами, не ждём систему
      }),
      end: mine(() => { if (got) finish(); else again(); }),
      silent: mine(() => { if (!got) fail(); }),
      denied: mine(() => { if (tries) fail(); else denied(); })
    };
    for (const k in handlers) delete handlers[k]; handlers[id] = h;
    cur = (NS ? native : web)(h, id, typeof lang !== "undefined" && lang === "en" ? "en-US" : "ru-RU");
  };
  document.addEventListener("visibilitychange", () => { if (document.hidden && on) finish(); });
  return {
    ok: () => !!(NS || SR()), on: () => on, text: () => txt,
    start(v) { timers(); kill(); on = true; tries = 0; txt = ""; base = (v || "").trim() ? v.trim() + " " : ""; paint(); run(); },
    stop() { finish(); }
  };
})();

/* ---------- 3–4. Главная: строка «Добавить что угодно» и задачи с отметкой ---------- */
{
  const orig = renderHome;
  // вставляем строку всегда, когда на экране Главная без неё: и после renderHome, и если карточки перерисовал кто-то ещё
  const ensureQa = () => {
    const list = document.getElementById("list"); if (!list || !list.querySelector(".g2-today") || list.querySelector(".home-qa")) return;
    const box = document.createElement("div"); box.className = "home-qa";
    box.innerHTML = `<input id="home-qa" class="field" maxlength="200" autocomplete="off" placeholder="${document.documentElement.classList.contains("is-app") ? T("Добавить… «молоко завтра»", "Add… “milk tomorrow”") : T("Добавить… «молоко завтра», «встреча пт 15:00», «заметка: идеи»", "Add… “milk tomorrow”, “meeting fri 3pm”, “note: ideas”")}"><div class="task-hint" id="home-qa-hint"></div>`;
    const anchor = list.querySelector(".g2-today") || list.firstElementChild;
    const isApp = document.documentElement.classList.contains("is-app"), today = list.querySelector(".g2-today");
    if (!isApp && today && today.firstElementChild) { box.classList.add("in-card"); today.firstElementChild.after(box); }
    else if (anchor && anchor !== list.firstElementChild) anchor.parentNode.insertBefore(box, anchor); else list.prepend(box);
    const inp = box.querySelector("input"), hint = box.querySelector(".task-hint");
    const parse = v => { const p = qaParse(v); if (p.kind === "event" && !p.time) p.kind = "task"; return p; };
    inp.oninput = () => { const v = inp.value.trim(); hint.textContent = v ? "→ " + qaDescribe(parse(v)) : ""; };
    inp.onkeydown = async e => {
      if (e.key !== "Enter" || !inp.value.trim()) return;
      voice.stop(); // добавляем — запись закончена
      const p = parse(inp.value); const x = await qaCreate(p);
      if (!x) { toast(T("Добавьте название — например, «встреча с Олей пт 15:00»", "Add a title — e.g. “lunch with Ann fri 1pm”")); return; }
      toast(qaDescribe(p).split(":")[0] + T(" — добавлено", " — added"));
      renderHome(); setTimeout(() => document.getElementById("home-qa")?.focus(), 30);
    };
    // голосовой ввод: распознавание речи браузера/телефона; если его нет — системная диктовка клавиатуры
    const mic = document.createElement("button"); mic.type = "button"; mic.className = "qa-mic"; mic.setAttribute("aria-label", T("Надиктовать", "Dictate"));
    mic.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>';
    box.classList.add("has-mic"); inp.after(mic);
    const paintMic = () => mic.classList.toggle("on", voice.on());
    mic.onclick = () => {
      if (voice.on()) { voice.stop(); return; }
      if (!voice.ok()) { inp.focus(); toast(T("Нажмите 🎤 на клавиатуре телефона и говорите", "Tap 🎤 on your keyboard and speak")); return; }
      try { navigator.vibrate && navigator.vibrate(8); } catch {}
      voice.start(inp.value);
    };
    if (voice.on()) { if (voice.text()) { inp.value = voice.text(); inp.oninput(); } paintMic(); } // Главная перерисовалась во время записи — продолжаем в новом поле
  };
  renderHome = function () { orig.apply(this, arguments); ensureQa(); fixPh(); };
  { const l = document.getElementById("list"); if (l) new MutationObserver(ensureQa).observe(l, { childList: true, subtree: true }); }
  const fixPh = () => { const i = document.getElementById("home-qa"); if (i && document.documentElement.classList.contains("is-app")) i.placeholder = T("Добавить… «молоко завтра»", "Add… “milk tomorrow”"); };
  addEventListener("DOMContentLoaded", fixPh); addEventListener("load", fixPh); setTimeout(fixPh, 0);
  ensureQa(); // Главная могла нарисоваться ещё до загрузки этого файла (автовход после перезапуска)
}
document.getElementById("list").addEventListener("click", async e => {
  const row = e.target.closest("[data-home-task]"); if (!row) return;
  e.stopPropagation();
  const x = tasksList().find(t => t.id === row.dataset.homeTask); if (!x) return;
  if (e.target.closest("[data-home-done]")) {
    if (row.classList.contains("ticked")) return;
    if (document.documentElement.classList.contains("is-ios")) { row.classList.add("ticked"); await new Promise(r => setTimeout(r, 320)); } // видно, что задача отмечена
    if (x.repeat && x.repeat !== "none") { x.due = taskNextDue(x); toast(T("Выполнено. Следующий раз: ", "Done. Next: ") + x.due); }
    else { x.done = true; toast(T("Задача выполнена", "Task done")); }
    x.updated = Date.now(); await persist(); renderNav(); renderHome();
  } else if (typeof window.taskSheet === "function") window.taskSheet(x); // телефон: быстрая шторка, без перехода
  else if (typeof qaOpenEntry === "function") qaOpenEntry(x);
}, true);

/* ---------- 5. Копирование пароля долгим нажатием по записи ---------- */
(() => {
  const list = document.getElementById("list"); let tm = 0, sx = 0, sy = 0, fired = false;
  const secretOf = x => x.pw || (x.f && (x.f.pw || x.f.pin || x.f.num)) || "";
  list.addEventListener("pointerdown", e => {
    if (typeof view === "undefined" || view !== "vault") return;
    const r = e.target.closest("[data-id]"); if (!r) return;
    sx = e.clientX; sy = e.clientY; fired = false; clearTimeout(tm);
    tm = setTimeout(async () => {
      const x = entries.find(y => y.id === r.dataset.id); const s = x && secretOf(x);
      if (!s) return;
      fired = true; r.classList.add("lp-hit"); setTimeout(() => r.classList.remove("lp-hit"), 400);
      try { navigator.vibrate && navigator.vibrate(20); } catch {}
      await copySecret(s); toast(T("Пароль скопирован", "Password copied"));
    }, 550);
  });
  const cancel = e => { if (e && e.type === "pointermove" && Math.hypot(e.clientX - sx, e.clientY - sy) < 8) return; clearTimeout(tm); };
  list.addEventListener("pointermove", cancel); list.addEventListener("pointerup", cancel); list.addEventListener("pointercancel", cancel);
  list.addEventListener("click", e => { if (fired) { e.preventDefault(); e.stopPropagation(); fired = false; } }, true);
  list.addEventListener("contextmenu", e => { if (fired || (typeof view !== "undefined" && view === "vault" && e.target.closest("[data-id]") && e.pointerType !== "mouse")) e.preventDefault(); });
})();

/* ---------- 7. (убрано: отдельный «Поиск по всему» дублировал верхний поиск; Ctrl+K работает) ---------- */

/* ---------- 8. Таймер автоблокировки — прямо в меню ---------- */
(() => {
  const foot = document.querySelector("#v-vault .side-foot"); if (!foot || document.getElementById("b-autolock")) return;
  const opts = [60000, 300000, 900000, 1800000, 0];
  const label = v => v === 0 ? T("не блокировать", "never lock") : T("блок. через ", "lock in ") + (v / 60000) + T(" мин", " min");
  const b = document.createElement("button"); b.type = "button"; b.id = "b-autolock"; b.className = "autolock-chip";
  const draw = () => { b.textContent = "⏱ " + label(LOCK_IDLE_MS); b.title = T("Автоблокировка при бездействии — нажмите, чтобы изменить", "Auto-lock on inactivity — tap to change"); };
  b.onclick = () => {
    const i = opts.indexOf(LOCK_IDLE_MS); LOCK_IDLE_MS = opts[(i + 1) % opts.length];
    try { localStorage.setItem("vault.autolock", String(LOCK_IDLE_MS)); } catch {}
    const sel = document.getElementById("set-autolock"); if (sel) sel.value = String(LOCK_IDLE_MS);
    resetIdle(); draw(); toast(label(LOCK_IDLE_MS));
  };
  window.autolockDraw = draw;
  draw(); foot.before(b);
})();

/* ---------- 9. Пустые задачи: примеры, которые можно нажать ---------- */
{
  const orig = renderTasks;
  renderTasks = function () {
    orig.apply(this, arguments);
    if (tasksList().length) return;
    const em = document.querySelector("#list .empty"); if (!em) return;
    const ex = [T("Купить молоко завтра", "Buy milk tomorrow"), T("Отчёт каждый понедельник", "Report every monday"), T("Позвонить маме пт", "Call mom fri")];
    em.innerHTML = `${T("Задач пока нет. Напишите задачу выше и нажмите Enter — дату и повтор SHUT поймёт сам.", "No tasks yet. Type one above and press Enter — SHUT understands dates and repeats.")}<div class="empty-ex">${ex.map(s => `<button type="button" class="ws-chip" data-ex="${esc(s)}">${esc(s)}</button>`).join("")}</div>`;
    em.querySelectorAll("[data-ex]").forEach(b => b.onclick = () => { const i = document.getElementById("task-new"); i.value = b.dataset.ex; i.dispatchEvent(new Event("input")); i.focus(); });
  };
}

/* ---------- 10. Короткий тур при первом входе ---------- */
{
  const orig = openVaultView;
  openVaultView = function () {
    const r = orig.apply(this, arguments);
    try { if (!localStorage.getItem("vault.tour") && entries.filter(x => !x.deletedAt).length < 3) setTimeout(tourShow, 400); } catch {}
    return r;
  };
}
function tourShow() {
  try { localStorage.setItem("vault.tour", "1"); } catch {}
  const steps = [
    [T("Фраза из 12 слов — ваш ключ", "Your 12 words are the key"), T("Храните её на бумаге. Без фразы и пароля сейф не откроет никто — даже мы.", "Keep it on paper. Without the phrase and password nobody can open the vault — not even us.")],
    [T("Добавляйте одной строкой", "Add with one line"), T("На главной напишите «молоко завтра» или «встреча пт 15:00» — SHUT сам поймёт, задача это или событие. Кнопка «+» добавляет пароли и карты.", "On the home screen type “milk tomorrow” or “meeting fri 3pm” — SHUT figures out whether it's a task or an event. The “+” button adds passwords and cards.")],
    [T("Всё синхронизируется само", "Everything syncs by itself"), T("Войдите той же фразой на другом устройстве — записи подтянутся. Статус синхронизации виден в меню.", "Sign in with the same phrase on another device — entries will appear. Sync status is shown in the menu.")]
  ];
  let i = 0;
  const ov = document.createElement("div"); ov.className = "cal-pop-ov tour-ov";
  const draw = () => {
    ov.innerHTML = `<div class="cal-pop tour" role="dialog" aria-modal="true"><p class="tour-n">${i + 1} / ${steps.length}</p><h3>${esc(steps[i][0])}</h3><p>${esc(steps[i][1])}</p>
      <div class="tour-dots">${steps.map((_, k) => `<i class="${k === i ? "on" : ""}"></i>`).join("")}</div>
      <div class="cp-actions"><button type="button" class="ghost" data-tour-skip>${T("Пропустить", "Skip")}</button><button type="button" class="cp-save" data-tour-next>${i < steps.length - 1 ? T("Далее", "Next") : T("Начать", "Start")}</button></div></div>`;
  };
  draw(); document.body.appendChild(ov);
  ov.addEventListener("click", e => {
    if (e.target.closest("[data-tour-next]")) { if (++i >= steps.length) ov.remove(); else draw(); }
    else if (e.target.closest("[data-tour-skip]") || e.target === ov) ov.remove();
  });
}
