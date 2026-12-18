"use strict";
(() => {
  if (self !== top) { document.documentElement.textContent = ""; return; } // чужой фрейм
  const API = "https://vault-sync-d1.noname15092025.workers.dev/support";
  const $ = id => document.getElementById(id), H = document.documentElement;
  const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const en = () => H.lang === "en", T = (r, e) => en() ? e : r;
  const setLang = l => {
    H.lang = l; $("lang").textContent = l === "en" ? "RU" : "EN"; document.title = T("SHUT — помощь", "SHUT — help");
    document.querySelectorAll("[data-ru]").forEach(o => { o.textContent = en() ? o.dataset.en : o.dataset.ru; });
  };
  setLang(get("vault.lang") || (/^(ru|be|uk|kk|ky|uz|tg|hy|az)\b/i.test(navigator.language || "") ? "ru" : "en"));
  $("lang").onclick = () => { const l = en() ? "ru" : "en"; try { localStorage.setItem("vault.lang", l); } catch {} setLang(l); };

  // 12 слов подряд из словаря фраз — это секретная фраза: такое не отправляем никогда
  const words = new Set(self.BIP39_WORDS || []);
  const hasPhrase = t => { let n = 0; for (const w of t.toLowerCase().match(/[a-z]+/g) || []) { n = words.has(w) ? n + 1 : 0; if (n >= 10) return true; } return false; };
  const say = (t, cls) => { $("msg").textContent = t; $("msg").className = cls || ""; };

  // Пока сервер не умеет принимать вопросы, вместо формы показываем запасной способ связи
  fetch(API, { cache: "no-store", referrerPolicy: "no-referrer" }).then(r => r.json()).then(j => { if (!j || j.on !== true) throw 0; $("form").hidden = false; $("other").hidden = true; }).catch(() => {});

  $("form").onsubmit = async e => {
    e.preventDefault();
    const text = $("text").value.trim(), contact = $("contact").value.trim();
    if (text.length < 5) { say(T("Напишите вопрос.", "Please write your question."), "err"); $("text").focus(); return; }
    if (hasPhrase(text + " " + contact)) { say(T("Похоже, в сообщении есть секретная фраза. Мы его не отправили. Уберите слова: никому их не показывайте.", "Your message seems to contain a secret phrase, so it was not sent. Remove the words and never show them to anyone."), "err"); return; }
    $("send").disabled = true; say(T("Отправляю…", "Sending…"));
    try {
      const r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, contact, topic: $("topic").value, lang: H.lang, site: $("site").value }), referrerPolicy: "no-referrer" });
      if (r.status === 429) say(T("Слишком много сообщений подряд. Попробуйте через час.", "Too many messages in a row. Try again in an hour."), "err");
      else if (!r.ok) throw 0;
      else { $("form").reset(); say(contact ? T("Вопрос отправлен. Ответим на указанный контакт.", "Sent. We will reply to the contact you gave.") : T("Вопрос отправлен. Контакта нет, поэтому ответить мы не сможем.", "Sent. There is no contact, so we cannot reply."), "ok"); }
    } catch { say(T("Не удалось отправить. Текст сохранён в поле, попробуйте позже.", "Could not send. Your text is still here, try again later."), "err"); }
    $("send").disabled = false;
  };
})();
