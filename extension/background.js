"use strict";
/* SHUT · Расширение: фон. Отвечает страницам, какие записи подходят, и выдаёт пароль только для того сайта, где сохранена запись. */
importScripts("xchacha.js", "vault-core.js", "ext.js");

// Адрес берём у браузера (sender), а не из сообщения: страница подделать его не может.
// Вложенному окну отвечаем, только если все окна над ним с того же сайта (список даёт браузер нашему скрипту, страница его не меняет).
function pageOf(sender, above) {
  if (!sender.tab || !sender.url) return "";
  if (sender.frameId !== 0 && !(Array.isArray(above) && above.length && above.every(o => hostOf(o) === hostOf(sender.url)))) return "";
  return sender.url;
}
const actions = {
  async match(_, page) {
    if (!(await profile())) return { none: true };
    const list = await logins(); if (!list) return { locked: true };
    return { items: list.filter(x => fits(x.url, page)).slice(0, 8).map(({ id, title, login }) => ({ id, title, login })) };
  },
  async fill({ id }, page) {
    const x = ((await logins()) || []).find(y => y.id === id);
    if (!x || !fits(x.url, page)) return {};
    await touch(); return { login: x.login, pass: x.pass };
  },
  async popup() { try { await chrome.action.openPopup(); return { ok: true }; } catch { return { ok: false }; } }
};
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !Object.hasOwn(actions, m && m.t)) return;
  const page = pageOf(sender, m.above); if (!page) { reply({}); return; }
  actions[m.t](m, page).then(reply, () => reply({})); return true;
});

// Блокировка: по времени и вместе с экраном компьютера
chrome.alarms.create("lock", { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(() => { unlockedKey(); });
chrome.idle.onStateChanged.addListener(s => { if (s === "locked") lockVault(); });
