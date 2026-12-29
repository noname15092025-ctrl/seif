"use strict";
/* ======================================================================
   SHUT · Письма гостям встречи: приглашение, изменение, отмена.
   После сохранения сравниваем встречу с тем, что гостям уже отправлено (поле inv),
   и предлагаем сообщить о разнице. Письма отправляет сервер (/mail); пока он не настроен,
   остаётся прежнее окно с письмом из своей почты.
   inv = { id, seq, to: кому отправлено, no: кому решили не отправлять, sig, ex }
   ====================================================================== */
{
  const mailsOf = s => [...new Set(String(s || "").toLowerCase().split(/[,;\s]+/).filter(m => /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(m)))].slice(0, 20);
  const sigOf = x => JSON.stringify([x.title || "", !!x.allDay, x.start, x.end, x.repeat || "none", +x.every || 1, x.until || "", x.location || "", x.meet || ""]);
  const invOf = x => x.inv && x.inv.id === x.id ? x.inv : { id: x.id, seq: 0, to: [], no: [], sig: "", ex: [] }; // копия серии — новая встреча
  const actual = x => { const [, E] = evBounds(x); return (x.repeat || "none") !== "none" ? !x.until || x.until >= cYmd(new Date()) : E > new Date(); };
  function jobsOf(x, past) { // past — посмотреть и прошедшие встречи
    if (!x || x.type !== "event" || x.uid || !cParse(x.start) || (!past && !actual(x))) return []; // uid — встреча из чужого календаря
    const v = invOf(x), cur = x.deletedAt ? [] : mailsOf(x.guests), out = [];
    const gone = v.to.filter(m => !cur.includes(m)), kept = v.to.filter(m => cur.includes(m)), fresh = cur.filter(m => !v.to.includes(m) && !v.no.includes(m));
    if (gone.length) out.push({ kind: "cancel", to: gone });
    if (kept.length) {
      const ex = (x.ex || []).filter(d => !(v.ex || []).includes(d) && d >= cYmd(new Date()));
      if (v.sig !== sigOf(x) || ex.length > 3) out.push({ kind: "update", to: kept });
      else ex.forEach(d => out.push({ kind: "cancel", to: kept, day: d }));
    }
    if (fresh.length) out.push({ kind: "invite", to: fresh });
    return out.map(j => ({ ...j, id: x.id }));
  }
  // Запомнить результат: отправлено (sent) или решили не сообщать
  function mark(x, j, to, sent) {
    const v = { ...invOf(x) }; v.to = v.to.filter(m => !to.includes(m)); v.no = v.no.filter(m => !to.includes(m) && mailsOf(x.guests).includes(m));
    if (j.kind === "cancel" && !j.day) { /* больше не в списке гостей */ }
    else if (j.kind === "invite" && !sent) v.no = [...v.no, ...to];
    else v.to = [...v.to, ...to];
    x.inv = v; x.updated = Math.max(Date.now(), (+x.updated || 0) + 1);
  }
  const settle = x => { const v = x.inv; if (v) { v.sig = sigOf(x); v.ex = (x.ex || []).slice(); } };
  const find = id => entries.find(x => x.id === id);

  let on = null, onAt = 0; // умеет ли сервер отправлять письма
  async function mailOn() {
    if (on !== null && Date.now() - onAt < (on ? 36e5 : 6e4)) return on;
    try { const r = await fetch(window.shutD1.url() + "/mail/info", { cache: "no-store", referrerPolicy: "no-referrer" }); on = r.ok && !!(await r.json()).on; } catch { on = false; }
    onAt = Date.now(); return on;
  }
  const MEET = /^(meet\.google\.com|([a-z0-9-]+\.)?zoom\.us|teams\.(microsoft|live)\.com|telemost\.yandex\.ru|telemost\.360\.yandex\.ru|meet\.jit\.si|([a-z0-9-]+\.)?webex\.com|whereby\.com|facetime\.apple\.com|([a-z0-9-]+\.)?ktalk\.ru|jazz\.sber\.ru|salutejazz\.ru)$/; // тот же список, что на сервере: чужие ссылки в письмо не попадут
  const meetOk = u => { try { const x = new URL(u); return x.protocol === "https:" && !x.port && MEET.test(x.hostname) && !/redirect/i.test(x.pathname); } catch { return false; } };
  let fresh = false; // сейфу меньше суток: сервер ещё не отправляет от него письма
  async function send(x, j) {
    const [S, E] = evBounds(x), f = d => cFmt(d, !!x.allDay), v = invOf(x), occ = j.day ? cParse(x.allDay ? j.day : j.day + "T" + cHm(S)) : null;
    const s = occ || S, e = occ ? new Date(occ.getTime() + (E - S)) : E;
    const body = { kind: j.kind, to: j.to, uid: x.id, seq: (v.seq || 0) + 1, title: x.title, allDay: !!x.allDay, start: f(s), end: f(e), rid: occ ? f(occ) : "", tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", off: -s.getTimezoneOffset(),
      repeat: occ ? "" : x.repeat || "", every: +x.every || 1, until: x.until || "", ex: occ ? [] : x.ex || [], location: x.location || "", meet: x.meet || "", name: (store.get() || {}).name || "", lang };
    let r; try { r = await window.shutD1.api("/mail", "POST", body); }
    catch (err) { if (!/403/.test(err.message)) throw err; await window.shutD1.seed(); r = await window.shutD1.api("/mail", "POST", body); } // сервер ещё не знает этот сейф
    if (r.wait) fresh = true;
    return r.res || {};
  }

  const TITLE = { invite: ["Отправить приглашение?", "Send an invitation?"], update: ["Сообщить гостям об изменениях?", "Tell guests about the changes?"], cancel: ["Сообщить гостям об отмене?", "Tell guests it is cancelled?"] };
  const LINE = { invite: ["Приглашение", "Invitation"], update: ["Изменение", "Update"], cancel: ["Отмена", "Cancellation"] };
  let open = false;
  function ask(ids) {
    const jobs = () => ids.flatMap(id => jobsOf(find(id))), list = jobs(); if (!list.length || open) return;
    open = true;
    const kinds = [...new Set(list.map(j => j.kind))], tt = k => T(...TITLE[k]), prof = currentId, name = (store.get() || {}).name || "";
    const ov = document.createElement("div"); ov.className = "cal-pop-ov";
    ov.innerHTML = `<div class="cal-pop inv-pop" role="dialog" aria-modal="true"><h3>${kinds.length > 1 ? T("Сообщить гостям?", "Tell the guests?") : tt(kinds[0])}</h3>
      <div class="muted inv-l">${list.map(j => `<p>${kinds.length > 1 || j.day ? `<b>${T(...LINE[j.kind])}${j.day ? " " + cParse(j.day).toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "long" }) : ""}:</b> ` : ""}${esc(j.to.join(", "))}</p>`).join("")}</div>
      <p class="inv-n">${T("Гости получат название, время, место и ссылку, а также ваше имя", "Guests will get the title, time, place and link, and your name")}${name ? " (" + esc(name) + ")" : ""}. ${T("Письмо не шифруется. Заметка не отправляется.", "The email is not encrypted. The note is not sent.")}${list.some(j => { const m = (find(j.id) || {}).meet; return m && !meetOk(m); }) ? " " + T("Ссылку на этот сервис звонков мы в письмо не добавляем: пришлите её гостям сами.", "We do not add links to this call service to the email: send it to the guests yourself.") : ""}</p>
      <p class="inv-e" role="alert"></p>
      <div class="inv-b"><button type="button" class="cp-save" data-inv-send>${T("Отправить", "Send")}</button><button type="button" class="ghost" data-inv-skip>${T("Не отправлять", "Don't send")}</button></div></div>`;
    document.body.appendChild(ov);
    const E = ov.querySelector(".inv-e"), B = [...ov.querySelectorAll("button")];
    const close = () => { ov.remove(); open = false; }, alive = () => vaultKey && currentId === prof;
    B[1].onclick = async () => { if (!alive()) return close(); const l = jobs(); l.forEach(j => mark(find(j.id), j, j.to, false)); ids.forEach(id => { const x = find(id); if (x) settle(x); }); close(); if (l.length) await persist(); };
    B[0].onclick = async () => {
      if (!alive()) return close();
      B.forEach(b => { b.disabled = true; }); B[0].textContent = T("Отправляем…", "Sending…"); E.textContent = "";
      let ok = 0, stop = 0, limit = 0, fail = 0, touched = false;
      const used = new Set();
      for (const j of jobs()) {
        let res = {}; try { res = await send(find(j.id), j); } catch (err) { if (/429/.test(err.message)) res = Object.fromEntries(j.to.map(m => [m, "limit"])); }
        if (!alive()) return close();
        const x = find(j.id); if (!x) continue; // запись могла обновиться с другого устройства
        const is = s => j.to.filter(m => (res[m] || "fail") === s), good = is("ok"), no = is("stop");
        if (good.length) { mark(x, j, good, true); used.add(x.id); }
        if (no.length) { const v = { ...invOf(x) }; v.to = v.to.filter(m => !no.includes(m)); v.no = [...new Set([...v.no, ...no])]; x.inv = v; x.updated = Date.now(); }
        ok += good.length; stop += no.length; limit += is("limit").length; fail += is("fail").length; touched = touched || good.length + no.length > 0;
      }
      used.forEach(id => { const x = find(id); if (x) x.inv.seq = (x.inv.seq || 0) + 1; });
      if (!limit && !fail) ids.forEach(id => { const x = find(id); if (x) settle(x); });
      if (touched) await persist();
      if (limit || fail) {
        B.forEach(b => { b.disabled = false; }); B[0].textContent = T("Повторить", "Try again");
        E.textContent = (ok ? T("Отправлено: ", "Sent: ") + ok + ". " : "") + (fail ? navigator.onLine ? T("Не удалось отправить: ", "Not sent: ") + fail + ". " : T("Нет интернета. ", "No internet. ") : "") + (limit ? fresh ? T("Сейф создан недавно. Письма гостям заработают через сутки: так мы защищаемся от рассылок.", "This vault is new. Guest emails start working after 24 hours: this protects against spam.") : T("Лимит писем на сегодня закончился, попробуйте завтра.", "Today's email limit is reached, try tomorrow.") : "");
        return;
      }
      close(); toast(stop && !ok ? T("Гость отказался от таких писем", "The guest opted out of these emails") : T("Писем отправлено: ", "Emails sent: ") + ok + (stop ? T(", отказались: ", ", opted out: ") + stop : ""));
    };
  }

  const orig = persist;
  persist = async function () {
    await orig();
    const now = Date.now(), recent = entries.filter(x => x.type === "event" && now - Math.max(+x.updated || 0, +x.deletedAt || 0) < 5000), ids = recent.filter(x => jobsOf(x).length).map(x => x.id);
    if (!ids.length && recent.some(x => !x.deletedAt && jobsOf(x, true).length)) setTimeout(() => toast(T("Встреча уже прошла, гостям письмо не отправлено", "The event is in the past, guests were not emailed")), 300);
    if (!ids.length || open) return;
    setTimeout(async () => {
      if (!vaultKey) return;
      if (await mailOn()) return ask(ids);
      for (const id of ids) { // сервер не отправляет письма — прежнее окно, один раз на гостя
        const x = find(id), j = jobsOf(x).find(k => k.kind === "invite"); if (!j) continue;
        mark(x, j, j.to, false); await orig(); calInvite(x, j.to); break;
      }
    }, 250);
  };
}
