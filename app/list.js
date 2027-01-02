"use strict";
/* SHUT · Список и открытая запись */
/* ---------------- Список ---------------- */
let filter = "all", selectedId = null, view = "vault", listMode = "list", notesViewMode = "list";
const navOpen = new Set();
function renderNav() {
  const L = pwEntries(), cats = [...new Set(L.map(x => x.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  $("cat-list").innerHTML = cats.map(c => `<option value="${esc(c)}">`).join("");
  const n = f => L.filter(f).length, att = attentionSet();
  const top = [["all", T("Все записи", "All entries"), L.length], ["fav", T("Избранное", "Favorites"), n(x => x.fav)],
    ["recent", T("Недавние", "Recent"), Math.min(n(x => x.used || x.updated !== x.created), 20)]];
  const types = [["t:login", T("Логины", "Logins"), 1], ["t:loyalty", T("Скидочные карты", "Loyalty cards"), 1], ["t:card", T("Карты", "Cards"), 1], ["t:note", T("Заметки", "Notes"), 1],
    ["t:wifi", "Wi-Fi"], ["t:doc", T("Документы", "Documents")], ["totp", T("Коды 2FA", "2FA codes")], ["t:crypto", T("Криптокошельки", "Crypto wallets")],
    ["t:key", T("Ключи и лицензии", "Keys & licenses")], ["t:bank", T("Банковские счета", "Bank accounts")], ["t:contact", T("Контакты", "Contacts")]]
    .map(([v, l, always]) => [v, l, v === "totp" ? n(x => x.type === "login" && parseTotp(x.totp)) : n(x => x.type === v.slice(2)), always])
    .filter(([v, , c, always]) => always || c > 0 || filter === v);
  const checks = [["attention", T("Требуют внимания", "Need attention"), att.size, "warn"], ["expiring", T("Скоро истекают", "Expiring soon"), n(expiringSoon), "warn"],
    ["nocat", T("Без категории", "Uncategorized"), n(x => !x.category)]].filter(([v, , c]) => c > 0 || filter === v || v === "attention");
  const trash = entries.filter(x => x.deletedAt).length;
  const VT = ["login", "card", "loyalty", "note", "wifi", "doc", "crypto", "key", "bank", "contact", "custom"];
  const valid = new Set([...top, ...types, ...checks].map(i => i[0]).concat(VT.map(t => "t:" + t)).concat(cats.map(c => "c:" + c), ["trash"]));
  if (!valid.has(filter)) filter = "all";
  const link = ([v, l, c, w]) => `<a class="nav-item${v === filter && view === "vault" ? " active" : ""}${v === "trash" ? " trash" : ""}" data-filter="${esc(v)}">${esc(l)}<span${w === "warn" && c ? ' class="badge-warn"' : ""}>${c}</span></a>`;
  const activeTasks = tasksList().filter(t => !t.done).length;
  const ico = d => `<svg class="ic wsico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const ws = `<a class="nav-item ws${view === "home" ? " active" : ""}" data-view="home">${ico('<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>')} ${T("Главная", "Home")}<span></span></a>`
    + `<div class="nav-vault${navOpen.has("vt") || (view === "vault" && filter.startsWith("t:")) ? " open" : ""}"><a class="nav-item ws${view === "vault" && filter === "all" ? " active" : ""}" data-filter="all">${ico('<rect x="4" y="10" width="16" height="10" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>')} ${T("Сейф", "Vault")}<span>${L.length || ""}</span></a><button type="button" class="nav-vt" data-vt-toggle aria-label="${T("Типы записей", "Entry types")}"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></button><div class="nav-vsub">${VT.map(t => `<a class="nav-vi${view === "vault" && filter === "t:" + t ? " active" : ""}" data-filter="t:${t}"><span>${esc(TYPE_NAME(t))}</span><em>${n(x => x.type === t) || ""}</em></a>`).join("")}</div></div>`
    + `<a class="nav-item ws${view === "tasks" ? " active" : ""}" data-view="tasks">${ico('<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/>')} ${T("Задачи", "Tasks")}<span>${activeTasks || ""}</span></a>`
    + `<a class="nav-item ws${view === "calendar" ? " active" : ""}" data-view="calendar">${ico('<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/>')} ${T("Календарь", "Calendar")}<span>${calTodayCount() || ""}</span></a>`
    + `<a class="nav-item ws${view === "notes" ? " active" : ""}" data-view="notes">${ico('<path d="M6 3h9l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5"/>')} ${T("Заметки", "Notes")}<span>${notesList().length || ""}</span></a>`;  const topK = new Set(top.map(i => i[0])), typeK = new Set(types.map(i => i[0])), checkK = new Set(checks.map(i => i[0]));
  const activeSec = view === "vault" ? (topK.has(filter) ? "pw" : typeK.has(filter) ? "types" : checkK.has(filter) ? "checks" : filter.startsWith("c:") ? "cats" : null) : null;
  const isOpen = k => navOpen.has(k) || k === activeSec;
  const chev = `<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>`;
  const sec = (k, title, items) => `<div class="nav-sec${isOpen(k) ? " open" : ""}" data-sec="${k}"><button type="button" class="nav-head" data-sec-toggle="${k}"><span>${title}</span>${chev}</button><div class="nav-items">${items}</div></div>`;
  $("nav").innerHTML = ws +
    sec("pw", T("ПАРОЛИ", "PASSWORDS"), top.map(link).join("")) +
    sec("types", T("ТИПЫ", "TYPES"), types.map(link).join("")) +
    sec("checks", T("ПРОВЕРКА", "CHECKS"), checks.map(link).join("")) +
    (cats.length ? sec("cats", T("КАТЕГОРИИ", "CATEGORIES"), cats.map(c => link(["c:" + c, c, n(x => x.category === c)])).join("")) : "") +
    link(["trash", T("Корзина", "Trash"), trash]);
}
$("nav").onclick = e => {
  const st = e.target.closest("[data-sec-toggle]");
  const vt = e.target.closest("[data-vt-toggle]"); if (vt) { const w = vt.closest(".nav-vault"); if (w.classList.toggle("open")) navOpen.add("vt"); else navOpen.delete("vt"); return; }
  if (st) { const k = st.dataset.secToggle, secEl = st.closest(".nav-sec"); if (secEl.classList.toggle("open")) navOpen.add(k); else navOpen.delete(k); return; }
  $("v-vault").classList.remove("nav-open");
  const w = e.target.closest("[data-view]"); if (w) { setView(w.dataset.view); scrollTo(0, 0); return; }
  const a = e.target.closest("[data-filter]"); if (!a) return;
  if (view !== "vault") setViewChrome("vault");
  view = "vault"; filter = a.dataset.filter; renderNav(); render(); scrollTo(0, 0);
};
function maskCard(n) { const d = (n || "").replace(/\D/g, ""); return d ? "•••• " + d.slice(-4) : ""; }
const subline = x => {
  const f = x.f || {};
  if (x.deletedAt) return T("Удалится ", "Deleted for good on ") + new Date(x.deletedAt + TRASH_DAYS * 864e5).toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "long" });
  if (expiringSoon(x)) { const d = expiryOf(x); return (d < Date.now() ? T("Истёк ", "Expired ") : T("Истекает ", "Expires ")) + d.toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "short", year: "numeric" }); }
  switch (x.type) {
    case "card": return maskCard(x.number) || TYPE_NAME(x.type);
    case "note": return TYPE_NAME("note"); case "wifi": return "Wi-Fi";
    case "doc": return f.kind || TYPE_NAME("doc");
    case "crypto": return f.network || (f.address ? f.address.slice(0, 6) + "…" + f.address.slice(-4) : TYPE_NAME("crypto"));
    case "key": return f.product || TYPE_NAME("key");
    case "bank": return f.account ? "•••• " + f.account.replace(/\s/g, "").slice(-4) : TYPE_NAME("bank");
    case "contact": return f.relation || f.phone || f.email || TYPE_NAME("contact");
    case "event": return x.allDay ? (x.start || "") : (x.start || "").replace("T", " ");
    case "loyalty": return f.num ? T("Карта · ", "Card · ") + f.num.slice(-4) : TYPE_NAME("loyalty");
    case "custom": return (x.custom && x.custom[0] && x.custom[0].k) || TYPE_NAME("custom");
    case "page": return T("Заметка", "Note");
    case "task": return x.done ? T("Выполнено", "Done") : T("Задача", "Task");
    default: return x.login || (x.url || "").replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") || TYPE_NAME(x.type);
  }
};
/* Записи одного сервиса стоят рядом: сервис — по адресу сайта, а без адреса — по названию («Instagram рабочий», «Мой инстаграм») */
const SERVICE_RU = { "инстаграм": "instagram", "инстаграмм": "instagram", "инста": "instagram", "гугл": "google", "яндекс": "yandex", "ya": "yandex", "вконтакте": "vk", "вк": "vk", "фейсбук": "facebook", "телеграм": "telegram", "телеграмм": "telegram", "мейл": "mail", "майл": "mail", "ютуб": "youtube" };
function groupByService(list) {
  const site = s => { // mail.ru, e.mail.ru, https://e.mail.ru/login → mail
    const m = /(?:^|[\s/@(])((?:[a-zа-я0-9-]+\.)+[a-zа-я]{2,})(?=$|[\s/:?#),])/i.exec(String(s || "").toLowerCase()); if (!m) return "";
    const p = m[1].split("."), n = p.length > 2 && p[p.length - 1].length === 2 && /^(com?|org|net|gov|edu|ac)$/.test(p[p.length - 2]) ? 3 : 2;
    return SERVICE_RU[p[p.length - n]] || p[p.length - n];
  };
  const byUrl = new Map(list.map(x => [x, site(x.url) || site(x.title)])), known = new Set([...byUrl.values(), ...Object.values(SERVICE_RU)]);
  const groups = new Map();
  for (const x of list) {
    const words = (String(x.title || "").toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).map(w => SERVICE_RU[w] || w);
    const k = byUrl.get(x) || words.find(w => known.has(w)) || words[0] || x.id;
    if (!groups.has(k)) groups.set(k, []); groups.get(k).push(x);
  }
  return [...groups.values()].flat(); // порядок групп — по первой записи
}
function visibleList() {
  const q = $("search").value.toLowerCase(), sort = $("sort").value;
  const searchable = x => [x.title, x.login, x.note, x.category, x.url, ...Object.entries(x.f || {}).filter(([k]) => !["seed", "wpass", "key", "account", "number"].includes(k)).map(e => e[1]), ...(x.custom || []).filter(c => !c.s).flatMap(c => [c.k, c.v])].join(" ").toLowerCase();
  let list = (filter === "trash" ? entries.filter(x => x.deletedAt) : pwEntries()).filter(x => searchable(x).includes(q));
  if (filter === "fav") list = list.filter(x => x.fav);
  else if (filter === "recent") return list.filter(x => x.used || x.updated !== x.created).sort((a, b) => Math.max(b.used || 0, b.updated) - Math.max(a.used || 0, a.updated)).slice(0, 20);
  else if (filter === "attention") { const a = attentionSet(); list = list.filter(x => a.has(x.id)); }
  else if (filter === "expiring") return list.filter(expiringSoon).sort((a, b) => expiryOf(a) - expiryOf(b));
  else if (filter === "nocat") list = list.filter(x => !x.category);
  else if (filter === "totp") list = list.filter(x => x.type === "login" && parseTotp(x.totp));
  else if (filter === "trash") return list.sort((a, b) => b.deletedAt - a.deletedAt);
  else if (filter.startsWith("t:")) list = list.filter(x => x.type === filter.slice(2));
  else if (filter.startsWith("c:")) list = list.filter(x => x.category === filter.slice(2));
  const cmp = { title: (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }), updated: (a, b) => b.updated - a.updated, used: (a, b) => (b.used || 0) - (a.used || 0), created: (a, b) => b.created - a.created }[sort];
  list.sort((a, b) => (b.fav ? 1 : 0) - (a.fav ? 1 : 0) || cmp(a, b));
  return sort === "title" ? groupByService(list) : list;
}
function render() {
  if (view === "home") return renderHome();
  if (view === "notes") return renderNotes();
  if (view === "tasks") return renderTasks();
  if (view === "calendar") return renderCalendar();
  $("note-editor").classList.add("hidden");
  const vcx = $("vault-chips"); if (vcx) vcx.classList.add("hidden");
  const list = visibleList();
  if (!list.some(x => x.id === selectedId)) selectedId = null;
  if (!selectedId && list.length && filter !== "t:loyalty" && matchMedia("(min-width:1100px)").matches && $("form-card").classList.contains("hidden")) { selectedId = list[0].id; $("detail-view").classList.remove("hidden"); }
  $("list-count").textContent = list.length + " " + T(plural(list.length, "запись", "записи", "записей"), list.length === 1 ? "entry" : "entries");
  const att = attentionSet();
  // ---- Hero «Записи» (стиль ShutRecords v2): заголовок, переключатель, карточки-фильтры ----
  const head = $("ws-head");
  if (head) {
    head.classList.remove("hidden");
    const pw = pwEntries();
    const cAll = filter === "trash" ? entries.filter(x => x.deletedAt).length : pw.length;
    const cFav = pw.filter(x => x.fav).length, cAtt = att.size;
    const pill = (k, label, n) => `<a class="g2-pill${filter === k ? " on" : ""}" data-filter="${k}">${label}${n ? ` <i>· ${n}</i>` : ""}</a>`;
    const title = filter === "trash" ? T("Корзина", "Trash") : filter === "t:loyalty" && !document.documentElement.classList.contains("is-ios") ? T("Скидочные карты", "Loyalty cards") : T("Сейф", "Vault");
    head.innerHTML = `<section class="g2-hero">
      <div class="g2-hero-top">
        <div class="g2-hero-l"><span class="g2-sub">${cAll} ${T(plural(cAll, "запись", "записи", "записей"), cAll === 1 ? "entry" : "entries")} · ${T("зашифровано", "encrypted")}</span><h1 class="g2-h1">${title}</h1></div>
        <div class="g2-seg"><button class="${listMode === "list" ? "on" : ""}" data-listmode="list">${T("Список", "List")}</button><button class="${listMode === "tiles" ? "on" : ""}" data-listmode="tiles">${T("Плитка", "Tiles")}</button></div>
      </div>
      <div class="g2-pills">${document.documentElement.classList.contains("is-ios") && typeof iosTypePills === "function" ? iosTypePills(pw, pill, cAtt) : pill("all", T("Все", "All")) + pill("fav", T("Избранное", "Favorites"), cFav) + pill("attention", T("Внимание", "Attention"), cAtt) + pill("recent", T("Недавние", "Recent"))}</div>
    </section>`;
  }  // ---- Строки / плитки ----
  const empty = `<div class="empty">${filter === "trash" ? T("Корзина пуста", "Trash is empty") : filter === "attention" ? T("Всё в порядке — проблемных паролей нет", "All good — no problem passwords") : live().length ? T("Ничего не найдено", "Nothing found") : T("Сейф пока пуст. Нажмите «+ Добавить».", "The safe is empty. Click “+ Add”.")}</div>`;
  const listEl = $("list");
  listEl.classList.toggle("tiles-mode", listMode === "tiles");
  if (!list.length && filter !== "t:loyalty") { listEl.innerHTML = empty; if ($("form-card").classList.contains("hidden")) renderDetail(); return; }
  if ((filter === "t:loyalty" || filter === "t:card") && document.documentElement.classList.contains("is-ios") && typeof iosWallet === "function") { iosWallet(list, listEl); return; }
  if (document.documentElement.classList.contains("is-ios") && listMode === "tiles" && filter !== "trash" && typeof iosWallet === "function") { iosWallet(list, listEl, subline); return; }
  if (filter === "t:loyalty") { // «Кошелёк»: карты магазинов плитками в фирменных цветах
    listEl.classList.remove("tiles-mode");
    listEl.innerHTML = `<div class="lc-grid">${list.slice().sort((a, b) => (b.used || 0) - (a.used || 0) || a.title.localeCompare(b.title)).map(x => `<a class="lc-tile${x.id === selectedId ? " active" : ""}" data-id="${esc(x.id)}" data-brand="${esc(x.title)}"><span class="lc-name">${esc(x.title)}</span><span class="lc-num">${esc(((x.f || {}).num || "").slice(-4))}</span></a>`).join("")}<button class="lc-tile lc-new" data-act-new><span class="lc-plus">+</span>${T("Добавить карту", "Add card")}</button></div>`;
    paintBrands(listEl);
    if ($("form-card").classList.contains("hidden")) renderDetail();
    return;
  }
  if (listMode === "tiles") {
    listEl.innerHTML = list.map(x => {
      const sg = strengthTag(x);
      return `<a class="tile${x.id === selectedId ? " active" : ""}" data-id="${esc(x.id)}">
        <span class="tile-glow${sg.cls === "weak" ? " warn" : ""}"></span>
        <span class="tile-top"><span class="tile-ava">${esc(initial(x.title))}</span><span class="tile-type">${esc(TYPE_NAME(x.type))}</span></span>
        <span class="tile-mid"><span class="tile-n">${esc(x.title)}</span><span class="tile-u">${esc(subline(x))}</span></span>
        <span class="tile-bot">${sg.label ? `<span class="pill-str ${sg.cls}">${sg.label}</span>` : "<span></span>"}<span class="tile-d">${esc(relTime(x.updated))}</span></span>
      </a>`;
    }).join("") + `<button class="tile tile-new" data-act-new><span class="tile-plus">+</span>${T("Новая запись", "New entry")}</button>`;
  } else {
    const rows = list.map(x => {
      const sg = strengthTag(x);
      return `<a class="g2-row${x.id === selectedId ? " active" : ""}" data-id="${esc(x.id)}">
        <span class="g2-ava">${esc(initial(x.title))}</span>
        <span class="g2-t"><span class="g2-n">${esc(x.title)}</span><span class="g2-u${expiringSoon(x) ? " exp-soon" : ""}">${esc(subline(x))}</span></span>
        <span class="g2-type">${esc(TYPE_NAME(x.type))}</span>
        <span class="g2-str ${sg.cls}">${sg.label ? sg.label.toLowerCase() : ""}</span>
        <span class="g2-d">${esc(relTime(x.updated))}</span>
        <span class="g2-act">${x.login ? `<button type="button" class="ib" data-copy-login title="${T("Скопировать логин", "Copy login")}"><svg class="ic"><use href="#i-copy"/></svg></button>` : ""}</span>
      </a>`;
    }).join("");    const head = `<div class="rec-head"><span></span><span>${T("НАЗВАНИЕ", "NAME")}</span><span>${T("ТИП", "TYPE")}</span><span>${T("НАДЁЖНОСТЬ", "STRENGTH")}</span><span>${T("ИЗМЕНЕНО", "CHANGED")}</span><span></span></div>`;
    const weakList = filter === "trash" || (filter.startsWith("t:") && filter !== "t:login" && document.documentElement.classList.contains("is-ios")) ? [] : pwEntries().filter(x => x.pass && x.type !== "card" && strength(x.pass).score < 3);
    const alert = weakList.length ? `<div class="rec-alert"><span class="rec-alert-glow"></span><span class="rec-alert-v">${weakList.length}</span><span class="rec-alert-t"><span class="rec-alert-h">${plural(weakList.length, "слабый пароль", "слабых пароля", "слабых паролей")}</span><span class="rec-alert-s">${esc(weakList.slice(0, 3).map(x => x.title).join(", "))}${weakList.length > 3 ? "…" : ""} — ${T("замените их сгенерированными", "replace them with generated ones")}</span></span><button class="rec-alert-btn" data-fix-weak>${T("Проверить", "Review")}</button></div>` : "";
    listEl.innerHTML = `<div class="g2-list">${rows}</div>${alert}`;
  }
  listEl.querySelectorAll(".g2-row, .tile").forEach((r, i) => r.style.animationDelay = Math.min(i, 8) * 0.04 + "s");
  if ($("form-card").classList.contains("hidden")) renderDetail();
  tickTotp();
}
// Метка надёжности для строки/плитки
function strengthTag(x) {
  if (!x.pass || x.type === "card") return { label: "", cls: "" };
  const s = strength(x.pass).score;
  return s < 3 ? { label: T("Слабый", "Weak"), cls: "weak" } : { label: T("Надёжный", "Strong"), cls: "ok" };
}
function plural(n, one, few, many) { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many; }
$("top-brand") && ($("top-brand").onclick = e => { e.preventDefault(); $("search").value = ""; $("v-vault").classList.remove("nav-open"); setView("home"); scrollTo(0, 0); });
$("vault-chips") && ($("vault-chips").onclick = e => { const b = e.target.closest("[data-chip]"); if (!b) return; filter = b.dataset.chip; renderNav(); render(); scrollTo(0, 0); });
const hsPop = (() => { const d = document.createElement("div"); d.id = "hs-pop"; d.className = "hs-pop hidden"; $("search").after(d); return d; })();
const hsHide = () => hsPop.classList.add("hidden");
const hsKind = x => x.type === "page" ? ["notes", T("Заметка", "Note")] : x.type === "task" ? ["tasks", T("Задача", "Task")] : x.type === "event" ? ["calendar", T("Событие", "Event")] : ["vault", TYPE_NAME(x.type)];
const hsOpen = id => {
  const x = live().find(e => e.id === id); if (!x) return; const [v] = hsKind(x);
  hsHide(); setView(v); if (v === "vault") filter = "all";
  render(); const el = $("list").querySelector(`[data-id="${CSS.escape(id)}"]`); if (el) { el.click(); el.scrollIntoView({ block: "center" }); }
};
const hsRender = () => {
  const q = $("search").value.trim().toLowerCase(); if (view !== "home" || !q) { hsHide(); return; }
  const res = live().filter(x => ((x.title || "") + " " + (x.type === "page" || x.type === "task" || x.type === "event" ? "" : subline(x))).toLowerCase().includes(q)).slice(0, 8);
  hsPop.innerHTML = res.length ? res.map(x => { const [, k] = hsKind(x); return `<button type="button" class="hs-item" data-hs="${esc(x.id)}"><span class="hs-ava">${esc(initial(x.title || "?"))}</span><span class="hs-t"><b>${esc(x.title || T("Без названия", "Untitled"))}</b><small>${esc(k)}</small></span><span class="hs-go">›</span></button>`; }).join("") : `<div class="hs-empty">${T("Ничего не найдено", "Nothing found")}</div>`;
  hsPop.classList.remove("hidden");
};
hsPop.addEventListener("mousedown", e => { const b = e.target.closest("[data-hs]"); if (b) { e.preventDefault(); hsOpen(b.dataset.hs); } });
$("search").addEventListener("blur", () => setTimeout(hsHide, 150));
$("search").addEventListener("focus", () => { if (view === "home") hsRender(); });
$("search").addEventListener("keydown", e => { if (view !== "home") return; if (e.key === "Escape") hsHide(); if (e.key === "Enter") { const f = hsPop.querySelector("[data-hs]"); if (f) { e.preventDefault(); hsOpen(f.dataset.hs); } } });
$("search").oninput = () => { if (view === "home") { hsRender(); return; } render(); };
$("sort").onchange = render;
$("list").onclick = async e => {
  if (view === "calendar") { calClick(e); return; }
  if (view === "home") {
    const ho = e.target.closest("[data-home-occ]"); if (ho) { const f = calFindOcc(ho.dataset.homeOcc); if (f) { if (document.documentElement.classList.contains("is-app")) { calOpenPop(f.e, f); return; } setView("calendar"); calDate = cDayStart(f.s); if (calView === "month") calView = "week"; renderCalendar(); calOpenPop(f.e, f); } return; }
    if (e.target.closest("[data-home-search]")) { $("search").focus(); return; } if (e.target.closest("[data-home-new]")) { $("b-new-entry").click(); return; } if (e.target.closest("[data-home-gen]")) { $("b-generator").click(); return; }
    const dv = e.target.closest("[data-view]"); if (dv) { setView(dv.dataset.view); return; }
    const df = e.target.closest("[data-filter]"); if (df) { view = "vault"; filter = df.dataset.filter; setViewChrome("vault"); renderNav(); render(); scrollTo(0, 0); return; }
    const op = e.target.closest("[data-open]"); if (op) {
      const id = op.dataset.open, ent = entries.find(y => y.id === id); if (!ent) return;
      if (ent.type === "task") { setView("tasks"); return; }
      if (ent.type === "page") { view = "notes"; selectedId = id; noteMode = "preview"; setViewChrome("notes"); renderNav(); renderNotes(); $("v-vault").classList.add("show-detail"); $("detail").scrollTop = 0; return; }
      view = "vault"; filter = "all"; selectedId = id; setViewChrome("vault"); renderNav(); render(); clearForm(); showDetail(); $("v-vault").classList.add("show-detail"); $("detail").scrollTop = 0; return;
    }
    return;
  }
  if (view === "tasks") {
    const row = e.target.closest(".task-row"); if (!row) return;
    const x = tasksList().find(t => t.id === row.dataset.id); if (!x) return;
    if (e.target.closest("[data-task-toggle]")) { await taskToggle(x); }
    else if (e.target.closest("[data-task-rep]")) { await taskCycleRepeat(x); }
    else if (e.target.closest("[data-task-del]")) { x.deletedAt = Date.now(); await persist(); renderNav(); renderTasks(); }
    else if (e.target.closest("[data-task-pri]")) { x.priority = ((x.priority || 0) + 1) % 4; x.updated = Date.now(); await persist(); renderTasks(); }
    else if (e.target.closest("[data-task-cal]")) { const di = row.querySelector(".task-date"); di.showPicker ? di.showPicker() : di.focus(); }
    else if (e.target.closest(".task-text")) { startRenameTask(row, x); }
    return;
  }
  if (view === "notes") {
    if (e.target.closest("[data-new-note]")) { newNote(); return; }
    const r = e.target.closest(".note-row, .tile"); if (!r || !r.dataset.id) return;
    selectedId = r.dataset.id; $("v-vault").classList.add("show-detail"); $("detail").scrollTop = 0; renderNotes();
    return;
  }
  if (e.target.closest("[data-fix-weak]")) { $("b-audit").click(); return; }
  if (e.target.closest("[data-act-new]")) { clearForm(); if (filter === "t:loyalty") { formType = "loyalty"; applyTypeLabels(); } showForm(); return; }
  const r = e.target.closest(".g2-row, .rrow, .tile, .lc-tile, .deck-card"); if (!r || !r.dataset.id) return;
  if (e.target.closest("[data-copy-totp]")) { const xt = entries.find(y => y.id === r.dataset.id); const cfg = xt && parseTotp(xt.totp); if (cfg) totpCode(cfg).then(rr => { copySecret(rr.code); markUsed(xt); }); return; }
  if (e.target.closest("[data-copy-login]")) { const xi = entries.find(y => y.id === r.dataset.id); if (xi && xi.login) { copySecret(xi.login); markUsed(xi); } return; }
  if (e.target.closest("[data-copy-pass]")) { const xp = entries.find(y => y.id === r.dataset.id); if (xp && xp.pass) { copySecret(xp.pass); markUsed(xp); } return; }
  if (e.target.closest("[data-fav]")) { const xf = entries.find(y => y.id === r.dataset.id); if (xf) { xf.fav = !xf.fav; xf.updated = Date.now(); await persist(); renderNav(); render(); } return; }
  mxMorph(r.dataset.id, true, () => {
    selectedId = r.dataset.id; clearForm(); showDetail();
    { const xs = entries.find(y => y.id === selectedId); if (xs && xs.type === "loyalty") markUsed(xs); } // карту открыли — значит, пользуются
    $("list").querySelectorAll(".g2-row, .rrow, .tile, .lc-tile").forEach(x => x.classList.toggle("active", x.dataset.id === selectedId));
    $("v-vault").classList.add("show-detail"); $("detail").scrollTop = 0;
  });
};
const ib = (act, icon, label) => `<button type="button" class="ib" data-act="${act}" aria-label="${esc(label)}" title="${esc(label)}"><svg class="ic"><use href="#${icon}"/></svg></button>`;
function field(label, valueHtml, actions = "", cls = "") { return `<div class="d-pair ${cls}"><p class="d-label">${label}</p><div class="d-field ${cls}"><span>${valueHtml}</span>${actions}</div></div>`; }
function renderDetail() {
  const x = entries.find(y => y.id === selectedId), box = $("detail-view");
  if (!x) {
    box.innerHTML = `<div class="d-empty"><svg class="ic accent"><use href="#i-logo"/></svg><div>${entries.length ? T("Выберите запись слева", "Select an entry") : T("Добавьте первую запись — она будет зашифрована на этом устройстве.", "Add your first entry — it will be encrypted on this device.")}</div>${entries.length ? "" : `<button data-act="new">${T("+ Добавить", "+ Add")}</button>`}</div>`;
    return;
  }
  detailBlobUrls.forEach(u => URL.revokeObjectURL(u)); detailBlobUrls = [];
  const show = T("Показать", "Show"), copy = T("Скопировать", "Copy"), dots = '<span class="dots">••••••••••••</span>';
  const changed = new Date(x.updated || x.created).toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "long", year: "numeric" });
  let h = `<div class="d-head"><button class="ib back" data-detail-back aria-label="${T("Назад", "Back")}"><svg class="ic"><use href="#i-back"/></svg></button>
    <span class="ava">${esc(initial(x.title))}</span><div><h2 class="d-title">${esc(x.title)}</h2><span class="d-meta">${esc(TYPE_NAME(x.type))} · ${T("Изменено ", "Changed ")}${changed}</span></div><!--dhact--></div>`;
  if (x.type === "loyalty" && x.f && x.f.num) {
    const svg = barcodeSvg(x.f.num, x.f.fmt);
    h += `<div class="lc-card" data-brand="${esc(x.title)}"><span class="lc-card-n">${esc(x.title)}</span>${x.f.holder ? `<span class="lc-card-h">${esc(x.f.holder)}</span>` : ""}</div>
      <button type="button" class="lc-code" data-act="lc-full" aria-label="${T("Показать на весь экран", "Show full screen")}">${svg || `<span class="lc-qr-note">${T("QR-код: покажите номер кассиру", "QR code: show the number to the cashier")}</span>`}<span class="lc-code-num mono">${esc(x.f.num)}</span></button>
      <p class="lc-hint">${T("Нажмите на штрихкод, чтобы открыть его крупно для кассы", "Tap the barcode to show it large at the checkout")}</p>`;
  }
  if (x.login) h += field(x.type === "card" ? T("Владелец", "Cardholder") : T("Логин", "Login"), esc(x.login), ib("copy-login", "i-copy", copy));
  if (x.type === "card" && x.number) {
    h += field(T("Номер карты", "Card number"), `<span data-secret="number">${esc(maskCard(x.number))}</span>`, ib("show", "i-eye", show) + ib("copy-number", "i-copy", copy));
    if (x.exp || x.cvv) h += `<div class="two">${x.exp ? `<div>${field(T("Срок", "Expiry"), esc(x.exp))}</div>` : ""}${x.cvv ? `<div>${field("CVV", `<span data-secret="cvv">•••</span>`)}</div>` : ""}</div>`;
  }
  if (x.pass) {
    const st = strength(x.pass);
    h += field(x.type === "card" ? "PIN" : T("Пароль", "Password"), `<span data-secret="pass">${dots}</span>`, ib("show", "i-eye", show) + ib("copy", "i-copy", copy));
    if (x.type !== "card") h += `<div class="d-strength"><span class="bar"><span data-s="${st.score}"></span></span>${st.label}</div>`;
  }
  const cfg = x.type === "login" && parseTotp(x.totp);
  if (cfg) h += field(T("Код 2FA", "2FA code"), `<span data-totp="${esc(x.id)}"><span class="totp-code code">··· ···</span></span>`, `<span class="totp-left left" data-totp-left></span>` + ib("copy-totp", "i-copy", copy));
  if (x.url) h += field(T("Сайт", "Website"), `<a data-act="open">${esc(x.url.replace(/^https?:\/\//, "").replace(/\/$/, ""))}</a>`, ib("open", "i-ext", T("Открыть", "Open")));
  (EXTRA[x.type] || []).forEach(f => {
    const v = (x.f || {})[f.k]; if (!v) return;
    if (f.s) h += field(exLabel(f), `<span data-secret="f:${f.k}">${dots}</span>`, ib("show", "i-eye", show) + ib("copy-f:" + f.k, "i-copy", copy), f.m ? "note" : "");
    else if (f.d) { const dt = new Date(v + "T12:00:00"), soon = f.k === "expires" && expiringSoon(x);
      h += field(exLabel(f), `<span${soon ? ' class="exp-soon"' : ""}>${esc(dt.toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "long", year: "numeric" }))}${soon ? (dt < Date.now() ? T(" · истёк", " · expired") : T(" · скоро истекает", " · expires soon")) : ""}</span>`); }
    else h += field(exLabel(f), esc(v), f.c ? ib("copy-f:" + f.k, "i-copy", copy) : "", (f.m ? "note " : "") + (f.mono ? "mono" : ""));
  });
  if (x.type === "card" && expiringSoon(x)) h += `<p class="trash-note">${expiryOf(x) < Date.now() ? T("Срок действия карты истёк.", "This card has expired.") : T("Срок действия карты скоро закончится.", "This card expires soon.")}</p>`;
  if (x.note) h += field(T("Заметки", "Notes"), esc(x.note), "", "note");
  (x.custom || []).forEach((c, i) => {
    if (c.s) h += field(esc(c.k), `<span data-secret="c:${i}">${dots}</span>`, ib("show", "i-eye", show) + ib("copy-c:" + i, "i-copy", copy));
    else h += field(esc(c.k), esc(c.v), ib("copy-c:" + i, "i-copy", copy));
  });
  if (x.att && x.att.length) {
    h += `<p class="d-label">${T("Вложения", "Attachments")}</p>`;
    x.att.forEach((a, i) => {
      const isImg = a.t && a.t.startsWith("image/");
      h += `<div class="d-field att-view">${isImg ? `<img class="att-img" src="${attBlobUrl(a)}" alt="${esc(a.n)}">` : `<span class="att-ic">${ci("clip")}</span>`}<span class="att-n">${esc(a.n)}</span><span class="att-s">${fmtSize(a.s)}</span>${ib("att:" + i, "i-copy", T("Скачать", "Download"))}</div>`;
    });
  }
  if (x.history && x.history.length) h += `<details class="hist"><summary>${T("История паролей", "Password history")} (${x.history.length})</summary>` +
    x.history.map((hh, i) => `<div class="d-field"><span data-secret="h:${i}">${dots}</span><small>${esc(new Date(hh.at).toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU"))}</small>${ib("show", "i-eye", show)}${ib("copy-h:" + i, "i-copy", copy)}</div>`).join("") + `</details>`;
  if (x.category) h += `<span class="d-tag">${esc(x.category)}</span>`;
  if (x.deletedAt) {
    h += `<p class="trash-note">${T("Запись в корзине. Она удалится навсегда ", "This entry is in the trash. It will be deleted for good on ")}${new Date(x.deletedAt + TRASH_DAYS * 864e5).toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "long" })}.</p>` +
      `<div class="d-btns"><button data-act="restore">${T("Восстановить", "Restore")}</button><button class="danger" data-act="purge">${T("Удалить навсегда", "Delete forever")}</button></div>`;
  } else {
  h = h.replace("<!--dhact-->", `<div class="d-hact"><button class="ghost" data-act="edit">${T("Изменить", "Edit")}</button>${x.pass && x.type !== "card" ? `<button class="g2-primary" data-act="copypass">${T("Копировать пароль", "Copy password")}</button>` : ""}</div>`);
  h += `<div class="d-btns"><button class="ghost" data-act="share">${T("Поделиться", "Share")}</button><button class="ghost" data-act="fav">${x.fav ? (document.documentElement.classList.contains("is-ios") ? T("Убрать ★", "Unfavorite") : T("Убрать из избранного", "Unfavorite")) : T("В избранное", "Favorite")}</button><button class="danger" data-act="del">${T("В корзину", "Move to trash")}</button></div>`;
  }
  const cp = $("copied"); $("detail").appendChild(cp); cp.classList.add("hidden");
  box.innerHTML = h;
  // таймер TOTP пишет в .code и .left: привязываем элемент обратного отсчёта
  const t = box.querySelector("[data-totp]"); if (t) { t.appendChild(box.querySelector("[data-totp-left]")); }
  paintBrands(box);
  tickTotp();
}
function decryptInto(el, text) {
  el.innerHTML = ""; el.classList.add("revealed");
  [...text].forEach((ch, i) => { const sp = document.createElement("span"); sp.className = "dc"; sp.textContent = ch; sp.style.animationDelay = Math.min(i, 24) * 0.012 + "s"; el.appendChild(sp); });
}
async function copySecret(text) {
  try { await navigator.clipboard.writeText(text); } catch { toast(T("Не удалось скопировать", "Copy failed")); return; }
  mxCopied();
  const box = $("copied"), tm = $("copy-timer");
  if (!$("v-vault").classList.contains("hidden") && !$("detail-view").classList.contains("hidden")) {
    // плашка с таймером над карточкой
    $("detail-view").querySelector(".d-head")?.after(box);
    box.classList.remove("hidden"); tm.classList.remove("run"); void tm.getBoundingClientRect(); tm.classList.add("run");
  } else toast(T("Скопировано. Сотрём через 30 с или при первом нажатии здесь после возврата", "Copied. Cleared in 30 s, or on your first tap here when you come back"));
  clearTimeout(copySecret.t);
  clipDue = false; copySecret.h = await clipHash(text);
  clearTimeout(copySecret.t);
  copySecret.t = setTimeout(() => { clipClear(); box.classList.add("hidden"); tm.classList.remove("run"); }, 30000);
}
// Браузер не даёт менять буфер, пока человек в другой вкладке или программе. Тогда стираем сразу, как он вернётся.
let clipDue = false;
async function clipClear() {
  clipDue = true;
  if (await clipForeign()) { clipDue = false; return; }
  try { await navigator.clipboard.writeText(""); clipDue = false; } catch {}
}
// Человек успел скопировать что-то своё? Проверяем, только если читать буфер уже разрешено: сами разрешение не спрашиваем.
async function clipForeign() {
  try {
    if ((await navigator.permissions.query({ name: "clipboard-read" })).state !== "granted") return false;
    return await clipHash(await navigator.clipboard.readText()) !== copySecret.h;
  } catch { return false; }
}
const clipHash = async s => b64(await C.digest("SHA-256", enc.encode(s))); // сам пароль в памяти не держим
addEventListener("focus", () => { if (clipDue) clipClear(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden && clipDue) clipClear(); });
// Firefox и Safari меняют буфер только сразу после действия человека, поэтому стираем ещё и при первом нажатии. Ctrl/Cmd пропускаем: это может быть «Копировать».
for (const t of ["pointerup", "keydown"]) addEventListener(t, e => { if (clipDue && !e.ctrlKey && !e.metaKey) clipClear(); }, true);
for (const t of ["copy", "cut"]) document.addEventListener(t, () => { clipDue = false; clearTimeout(copySecret.t); }); // в буфере уже другое
async function markUsed(x) { x.used = Date.now(); await persist(); }
$("detail-view").onclick = async e => {
  const btn = e.target.closest("[data-act]"); if (!btn) return;
  const act = btn.dataset.act;
  if (act === "new") { clearForm(); showForm(); return; }
  const x = entries.find(y => y.id === selectedId); if (!x) return;
  if (act === "copypass") { if (x.pass) { copySecret(x.pass); markUsed(x); } return; }
  if (act === "show") {
    const box = btn.closest(".d-field"), s = box.querySelector("[data-secret]");
    const open = s.dataset.open === "1"; s.dataset.open = open ? "" : "1";
    if (s.dataset.secret === "pass") { if (open) s.innerHTML = '<span class="dots">••••••••••••</span>'; else decryptInto(s, x.pass); }
    const sk = s.dataset.secret;
    if (sk.startsWith("f:") || sk.startsWith("h:") || sk.startsWith("c:")) {
      const val = sk.startsWith("f:") ? (x.f || {})[sk.slice(2)] : sk.startsWith("h:") ? x.history[+sk.slice(2)].pass : (x.custom || [])[+sk.slice(2)].v;
      if (open) s.innerHTML = '<span class="dots">••••••••••••</span>'; else decryptInto(s, val);
    }
    if (s.dataset.secret === "number") {
      if (open) s.textContent = maskCard(x.number); else decryptInto(s, x.number);
      const c = $("detail-view").querySelector('[data-secret="cvv"]'); if (c) c.textContent = open ? "•••" : x.cvv;
    }
  }
  if (act === "copy") { await copySecret(x.pass); markUsed(x); }
  if (act === "copy-login") await copySecret(x.login);
  if (act.startsWith("copy-f:")) { await copySecret((x.f || {})[act.slice(7)]); markUsed(x); }
  if (act.startsWith("copy-h:")) await copySecret(x.history[+act.slice(7)].pass);
  if (act.startsWith("att:")) attDownload(x.att[+act.slice(4)]);
  if (act === "share") return shareFlow(x);
  if (act.startsWith("copy-c:")) { await copySecret((x.custom || [])[+act.slice(7)].v); markUsed(x); }
  if (act === "restore") { delete x.deletedAt; await persist(); filter = "all"; renderNav(); render(); toast(T("Запись восстановлена", "Entry restored")); }
  if (act === "purge" && await confirmBox(T("Удалить «", "Delete “") + x.title + T("» навсегда? Это нельзя отменить.", "” forever? This cannot be undone."), T("Удалить навсегда", "Delete forever"), true)) {
    entries = entries.filter(y => y !== x); selectedId = null; await persist(); renderNav(); render(); $("v-vault").classList.remove("show-detail");
  }
  if (act === "copy-number") await copySecret(x.number.replace(/\s/g, ""));
  if (act === "copy-totp") { const r = await totpCode(parseTotp(x.totp)); await copySecret(r.code); markUsed(x); }
  if (act === "open") { const u = safeUrl(x.url); if (u) { openExternal(u); markUsed(x); } }
  if (act === "fav") { x.fav = !x.fav; await persist(); renderNav(); render(); }
  if (act === "edit") startEdit(x);
  if (act === "lc-full") { showBarcodeFull(x); markUsed(x); return; }
  if (act === "del") {
    x.deletedAt = Date.now(); selectedId = null; await persist(); renderNav(); render(); $("v-vault").classList.remove("show-detail");
    toast(T("Перемещено в корзину на 30 дней", "Moved to trash for 30 days"));
  }
};

function openVaultView() {
  const s = store.get();
  $("vault-name").textContent = s.name || T("Профиль", "Profile");
  $("vault-avatar").textContent = initial(s.name);
  view = "home"; setViewChrome("home");
  if (typeof calScheduleNative === "function") calScheduleNative();
  clearForm(); $("form-card").classList.add("hidden"); $("detail-view").classList.remove("hidden"); $("note-editor").classList.add("hidden"); $("v-vault").classList.remove("show-detail");
  if (purgeTrash()) persist();
  renderNav(); render(); show("vault"); mxOpen(); lastAct = Date.now(); hiddenAt = 0; resetIdle();
  if (pendingDeepView) { const v = pendingDeepView; pendingDeepView = null; openDeep(v); } // открыли из виджета
}
