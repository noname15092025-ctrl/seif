"use strict";
(() => {
  // Чужой фрейм не пускаем; внутри приложения страница открыта окном самого SHUT
  let own = self === top; try { own = own || !!top.document; } catch {}
  if (!own) { document.documentElement.textContent = ""; return; }
  const API = "https://vault-sync-d1.noname15092025.workers.dev/support";
  const $ = id => document.getElementById(id), H = document.documentElement;
  const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const en = () => H.lang === "en", T = (r, e) => en() ? e : r;
  const setLang = l => {
    H.lang = l; $("lang").textContent = l === "en" ? "RU" : "EN"; document.title = T("SHUT — помощь", "SHUT — help");
    document.querySelectorAll("[data-ru]").forEach(o => { o.textContent = en() ? o.dataset.en : o.dataset.ru; });
  };
  setLang(get("vault.lang") || (/^(ru|be|uk|kk|ky|uz|tg|hy|az)\b/i.test(navigator.language || "") ? "ru" : "en"));
  $("lang").onclick = () => { const l = en() ? "ru" : "en"; try { localStorage.setItem("vault.lang", l); } catch {} setLang(l); count = -1; load(); };

  // 12 слов подряд из словаря фраз — это секретная фраза: такое не отправляем никогда
  const words = new Set(self.BIP39_WORDS || []);
  const hasPhrase = t => { let n = 0; for (const w of t.toLowerCase().match(/[a-z]+/g) || []) { n = words.has(w) ? n + 1 : 0; if (n >= 10) return true; } return false; };
  const say = (t, cls) => { $("msg").textContent = t; $("msg").className = cls || ""; };

  // Чат: номер и ключ лежат только в этом браузере, по ним сервер отдаёт переписку
  const CH = "shut.help"; let chatOk = false, count = -1, fresh = false;
  const thread = () => { try { const c = JSON.parse(get(CH)); return c && c.id && c.key ? c : null; } catch { return null; } };
  const rnd = n => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
  const call = (c, method, body) => fetch(API + (c ? "?chat=" + c.id : ""), { method, cache: "no-store", headers: { ...(c ? { Authorization: "Bearer " + c.key } : {}), ...(body ? { "Content-Type": "application/json" } : {}) }, body: body && JSON.stringify(body), referrerPolicy: "no-referrer" });
  const paint = items => {
    const has = items.length > 0; $("chat").hidden = !has; $("form").classList.toggle("more", has);
    $("wait").hidden = !has || !!items[items.length - 1].us;
    if (items.length === count) return;
    if (count >= 0 && items.length > count) { if (items[items.length - 1].us) { if (document.hidden) { fresh = true; title(); } say(""); } wake(); }
    count = items.length;
    $("log").replaceChildren(...items.map(m => {
      const d = document.createElement("div"); d.className = "m" + (m.us ? " us" : "");
      const w = document.createElement("small"); w.textContent = (m.us ? "SHUT" : T("Вы", "You")) + " · " + new Date(m.at).toLocaleString(en() ? "en-GB" : "ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
      const t = document.createElement("p"); t.textContent = m.text; d.append(w, t); return d;
    }));
    $("log").scrollTop = $("log").scrollHeight;
  };
  const load = async () => { const c = thread(); if (!chatOk || !c) return; try { const r = await call(c, "GET"); if (r.ok) paint((await r.json()).items || []); } catch {} };
  // Ответы появляются сами: первые 10 минут после сообщения проверяем каждые 4 секунды, потом реже, чтобы не нагружать сервер.
  // В свёрнутой вкладке — раз в 30 секунд в течение часа; о новом ответе говорит заголовок вкладки.
  let active = Date.now(), timer = 0;
  const plan = () => { clearTimeout(timer); const idle = Date.now() - active; if (document.hidden && idle > 36e5) return; timer = setTimeout(async () => { await load(); plan(); }, document.hidden ? 30000 : idle < 6e5 ? 4000 : 20000); };
  const wake = () => { active = Date.now(); plan(); };
  const title = () => { document.title = (fresh ? T("● Новый ответ — ", "● New reply — ") : "") + T("SHUT — помощь", "SHUT — help"); };
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { fresh = false; title(); load(); wake(); } });
  $("text").addEventListener("input", () => { if (Date.now() - active > 6e4) wake(); });
  plan();
  $("drop").onclick = async () => {
    const c = thread(); if (!c || !confirm(T("Удалить переписку? Вернуть её будет нельзя.", "Delete this conversation? It cannot be restored."))) return;
    try { const r = await call(c, "DELETE"); if (!r.ok) throw 0; localStorage.removeItem(CH); paint([]); say(T("Переписка удалена с сервера.", "The conversation was deleted from the server."), "ok"); }
    catch { say(T("Не удалось удалить. Попробуйте позже.", "Could not delete. Try again later."), "err"); }
  };

  // Пока сервер не умеет принимать вопросы, вместо формы показываем запасной способ связи
  fetch(API, { cache: "no-store", referrerPolicy: "no-referrer" }).then(r => r.json()).then(j => { if (!j || j.on !== true) throw 0; chatOk = j.chat === true; $("form").hidden = false; $("other").hidden = true; load(); }).catch(() => {});

  $("form").onsubmit = async e => {
    e.preventDefault();
    const text = $("text").value.trim(), contact = $("contact").value.trim(), more = count > 0;
    if (text.length < (more ? 1 : 5)) { say(T("Напишите вопрос.", "Please write your question."), "err"); $("text").focus(); return; }
    if (hasPhrase(text + " " + contact)) { say(T("Похоже, в сообщении есть секретная фраза. Мы его не отправили. Уберите слова: никому их не показывайте.", "Your message seems to contain a secret phrase, so it was not sent. Remove the words and never show them to anyone."), "err"); return; }
    $("send").disabled = true; say(T("Отправляю…", "Sending…"));
    try {
      let c = null;
      if (chatOk) { c = thread(); if (!c) { c = { id: rnd(16), key: rnd(32) }; try { localStorage.setItem(CH, JSON.stringify(c)); } catch { c = null; } } } // без памяти браузера чат не сохранить: уйдёт обычным вопросом
      const r = await call(c, "POST", { text, contact, topic: $("topic").value, lang: H.lang, site: $("site").value });
      if (r.status === 429) say(T("Слишком много сообщений подряд. Попробуйте через час.", "Too many messages in a row. Try again in an hour."), "err");
      else if (!r.ok) throw 0;
      else {
        $("form").reset();
        say(c ? T("Отправлено.", "Sent.") : contact ? T("Вопрос отправлен. Ответим на указанный контакт.", "Sent. We will reply to the contact you gave.") : T("Вопрос отправлен. Контакта нет, поэтому ответить мы не сможем.", "Sent. There is no contact, so we cannot reply."), "ok");
        if (c) await load();
      }
    } catch { say(T("Не удалось отправить. Текст сохранён в поле, попробуйте позже.", "Could not send. Your text is still here, try again later."), "err"); }
    $("send").disabled = false;
  };
})();

// Ссылка вида help.html#ext сразу раскрывает нужный ответ на выбранном языке
(() => {
  const go = () => {
    const id = location.hash.slice(1), d = id && document.getElementById(document.documentElement.lang === "en" ? id + "-en" : id);
    if (d && d.tagName === "DETAILS") { d.open = true; d.scrollIntoView(); }
  };
  go(); addEventListener("hashchange", go);
})();
