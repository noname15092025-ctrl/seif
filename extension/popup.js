"use strict";
/* SHUT · Расширение: окно со значка. Подключение сейфа, вход, список записей. */
const $ = id => document.getElementById(id), main = $("main");
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const say = (text, err) => { $("msg").textContent = text || ""; $("msg").className = err ? "err" : ""; };
const view = (...kids) => { main.replaceChildren(...kids); say(""); };
const btn = (text, onclick, className = "") => el("button", { type: "button", textContent: text, className, onclick });

/* ---------- подключение: профиль берём из открытой вкладки SHUT (ключ в нём заперт мастер-паролем) ---------- */
async function readSite() {
  const tabs = await chrome.tabs.query({ url: SITE + "*" });
  for (const t of tabs) try {
    const [r] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => ({ p: localStorage.getItem("seif.v2"), url: localStorage.getItem("vault.sync.url") }) });
    const list = JSON.parse(r.result.p || "[]").filter(p => p && p.wrapped && p.vault && p.salt);
    if (list.length) return { list, servers: (r.result.url || "").split(/[\s,]+/).filter(u => /^https:\/\//.test(u)).map(u => u.replace(/\/+$/, "")) };
  } catch {}
  return null;
}
async function connect() {
  const found = await readSite();
  if (!found) return view(el("h1", { textContent: T("Подключите сейф", "Connect your vault") }), el("p", { textContent: T("Откройте SHUT в этом браузере и войдите в свой сейф. Затем снова нажмите на значок расширения.", "Open SHUT in this browser and sign in to your vault. Then click the extension icon again.") }),
    btn(T("Открыть SHUT", "Open SHUT"), () => { chrome.tabs.create({ url: SITE }); close(); }, "main"));
  const take = async p => { const keep = {}; for (const k of ["id", "name", "salt", "kdf", "iters", "wrapped", "vault"]) if (p[k] !== undefined) keep[k] = p[k]; await lockVault(); await local.set("profile", { ...keep, servers: found.servers }); draw(); };
  if (found.list.length === 1) return take(found.list[0]);
  view(el("h1", { textContent: T("Какой сейф подключить?", "Which vault to connect?") }), ...found.list.map(p => btn(p.name || T("Профиль", "Profile"), () => take(p), "main")));
}

/* ---------- вход ---------- */
function unlockView(p) {
  const pw = el("input", { type: "password", autocomplete: "off", placeholder: T("Мастер-пароль", "Master password"), ariaLabel: T("Мастер-пароль", "Master password") });
  const go = btn(T("Открыть сейф", "Unlock"), async () => {
    if (!pw.value) return pw.focus(); go.disabled = true; say(T("Проверяю…", "Checking…"));
    const err = await unlockVault(pw.value); go.disabled = false; if (err) { say(err, true); pw.select(); return; } pw.value = ""; draw();
  }, "main");
  pw.onkeydown = e => { if (e.key === "Enter" && !go.disabled) go.click(); };
  view(el("h1", { textContent: p.name || "SHUT" }), pw, go, el("p"), btn(T("Подключить другой сейф", "Connect another vault"), async () => { await lockVault(); await local.del("profile"); draw(); }, "link"));
  pw.focus();
}

/* ---------- список ---------- */
async function copy(text, name) {
  await navigator.clipboard.writeText(text); await touch(); say(name + T(" — скопировано", " — copied"));
}
function row(x, tab, here) {
  const r = el("div", { className: "item" }, el("div", {}, el("b", { textContent: x.title || x.login }), el("small", { textContent: x.login })));
  if (here) r.append(btn(T("Вписать", "Fill"), async () => { const a = await chrome.tabs.sendMessage(tab.id, { t: "put", id: x.id }).catch(() => null); if (a && a.ok) close(); else say(T("На странице нет поля для входа", "No login field on this page"), true); }, "go"));
  else if (x.login) r.append(btn(T("Логин", "Login"), () => copy(x.login, T("Логин", "Login"))));
  if (x.pass) r.append(btn(T("Пароль", "Password"), () => copy(x.pass, T("Пароль", "Password"))));
  const cfg = x.totp && parseTotp(x.totp); if (cfg) r.append(btn("2FA", async () => copy((await totpCode(cfg)).code, T("Код", "Code"))));
  return r;
}
async function listView(list) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }), page = await pageUrl(tab);
  const here = list.filter(x => fits(x.url, page)), q = el("input", { type: "search", placeholder: T("Поиск", "Search"), ariaLabel: T("Поиск", "Search") }), out = el("div", { className: "list" });
  const paint = () => {
    const s = q.value.trim().toLowerCase(), all = list.filter(x => !s || (x.title + " " + x.login + " " + x.url).toLowerCase().includes(s)), mine = all.filter(x => here.includes(x)), rest = all.filter(x => !here.includes(x)).sort((a, b) => a.title.localeCompare(b.title));
    const part = (name, items, on) => items.length ? [el("h2", { textContent: name }), ...items.map(x => row(x, tab, on))] : [];
    out.replaceChildren(...part(T("Для этого сайта", "For this site"), mine, true), ...part(T("Все пароли", "All passwords"), rest.slice(0, 100), false));
    if (!all.length) out.append(el("p", { textContent: list.length ? T("Ничего не найдено", "Nothing found") : T("В сейфе пока нет паролей", "No passwords in the vault yet") }));
  };
  q.oninput = paint; view(q, out); paint(); q.focus();
}
// Адрес вкладки без лишнего разрешения «читать историю»: спрашиваем у нашего скрипта на странице
const pageUrl = async tab => { if (!tab) return ""; const r = await chrome.tabs.sendMessage(tab.id, { t: "where" }, { frameId: 0 }).catch(() => null); return r && r.url || ""; };

async function draw() {
  const p = await profile(); $("lock").hidden = true;
  if (!p) return connect();
  const list = await logins(); if (!list) return unlockView(p);
  $("lock").hidden = false; await touch(); await listView(list);
}
document.documentElement.lang = lang; $("lock").textContent = T("Закрыть сейф", "Lock"); $("lock").onclick = async () => { await lockVault(); draw(); };
draw();
