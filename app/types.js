"use strict";
/* SHUT · Типы записей */
/* ---------------- Типы записей с дополнительными полями ---------------- */
// k — ключ, s — секрет (скрыт, кнопки показать/копировать), m — многострочное, d — дата, c — можно копировать
const EXTRA = {
  doc: [{ k: "kind", ru: "Вид документа", en: "Document type", ph: ["Паспорт, СНИЛС, ИНН, права…", "Passport, ID, driver's license…"] },
        { k: "fio", ru: "ФИО", en: "Full name", c: 1 }, { k: "number", ru: "Серия и номер", en: "Number", s: 1 },
        { k: "issuer", ru: "Кем выдан", en: "Issued by" }, { k: "issued", ru: "Дата выдачи", en: "Issue date", d: 1 },
        { k: "expires", ru: "Действует до", en: "Valid until", d: 1 }],
  crypto: [{ k: "network", ru: "Сеть", en: "Network", ph: ["Bitcoin, Ethereum, TON…", "Bitcoin, Ethereum, TON…"] },
        { k: "address", ru: "Адрес кошелька", en: "Wallet address", c: 1, mono: 1 },
        { k: "seed", ru: "Сид-фраза", en: "Seed phrase", s: 1, m: 1, mono: 1 },
        { k: "wpass", ru: "Пароль кошелька", en: "Wallet password", s: 1 }],
  key: [{ k: "product", ru: "Программа или сервис", en: "Product or service" }, { k: "key", ru: "Ключ", en: "Key", s: 1, m: 1, mono: 1 },
        { k: "email", ru: "Зарегистрирован на", en: "Registered to", c: 1 }, { k: "expires", ru: "Действует до", en: "Valid until", d: 1 }],
  bank: [{ k: "holder", ru: "Получатель", en: "Account holder", c: 1 }, { k: "account", ru: "Номер счёта", en: "Account number", s: 1 },
        { k: "bik", ru: "БИК", en: "BIC / SWIFT", c: 1 }, { k: "corr", ru: "Корр. счёт", en: "Correspondent account", c: 1 },
        { k: "inn", ru: "ИНН", en: "Tax ID", c: 1 }],
  contact: [{ k: "relation", ru: "Кем приходится", en: "Relationship" }, { k: "phone", ru: "Телефон", en: "Phone", c: 1 },
        { k: "email", ru: "Email", en: "Email", c: 1 }, { k: "address", ru: "Адрес", en: "Address", m: 1 }],
  loyalty: [{ k: "num", ru: "Номер карты", en: "Card number", c: 1, mono: 1, ph: ["Введите или отсканируйте", "Type or scan"] },
        { k: "holder", ru: "Владелец (необязательно)", en: "Holder (optional)" }]
};
const exLabel = f => lang === "en" ? f.en : f.ru;
function renderExtraForm(values) {
  const fs = EXTRA[formType];
  $("e-extra").innerHTML = fs ? fs.map(f => `<label for="ex-${f.k}">${esc(exLabel(f))}</label>` + (f.m
    ? `<textarea id="ex-${f.k}" class="field${f.mono ? " mono" : ""}" autocomplete="off" spellcheck="false"></textarea>`
    : `<input id="ex-${f.k}" class="field${f.mono ? " mono" : ""}" ${f.d ? 'type="date"' : 'autocomplete="off"'}${f.ph ? ` placeholder="${esc(lang === "en" ? f.ph[1] : f.ph[0])}"` : ""}>`)).join("") : "";
  if (fs && values) fs.forEach(f => { $("ex-" + f.k).value = values[f.k] || ""; });
}
function expiryOf(x) {
  if (x.deletedAt) return null;
  if (x.type === "card" && /^\s*(\d{1,2})\s*\/\s*(\d{2,4})\s*$/.test(x.exp || "")) {
    const [, mm, yy] = x.exp.match(/(\d{1,2})\s*\/\s*(\d{2,4})/); const y = yy.length === 2 ? 2000 + +yy : +yy;
    return new Date(y, +mm, 0, 23, 59);
  }
  const e = x.f && x.f.expires; if (e && /^\d{4}-\d{2}-\d{2}$/.test(e)) return new Date(e + "T23:59:00");
  return null;
}
const EXPIRE_SOON_MS = 90 * 864e5;
const expiringSoon = x => { const d = expiryOf(x); return d && d - Date.now() < EXPIRE_SOON_MS; };
const live = () => entries.filter(x => !x.deletedAt);
const pwEntries = () => live().filter(x => x.type !== "page" && x.type !== "task" && x.type !== "event");
const notesList = () => live().filter(x => x.type === "page" && !x.draft); // черновик новой заметки не виден в списке, пока не нажали «Готово»
const curNote = () => entries.find(y => y.type === "page" && y.id === selectedId && !y.deletedAt);
const tasksList = () => live().filter(x => x.type === "task");
const debounce = (fn, ms) => { let t; const f = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; f.cancel = () => clearTimeout(t); return f; };
