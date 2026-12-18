"use strict";
/* SHUT · Резервная копия, выгрузка и импорт */
/* ---------------- Резервная копия ---------------- */
// Возвращает true, если файл сохранён (на сайте — если браузер начал загрузку).
// В приложении WebView скачивать не умеет: файл отдаём системному окну «Сохранить» / «Поделиться» (плагин ShutFile).
async function download(blob, name) {
  const F = isNative() && capPlugin("ShutFile");
  if (F) {
    try {
      const data = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(",")[1] || ""); fr.onerror = no; fr.readAsDataURL(blob); });
      const r = await F.save({ name, type: (blob.type || "application/octet-stream").split(";")[0], data });
      return !!(r && r.saved);
    } catch { toast(T("Не удалось сохранить файл", "Could not save the file")); return false; }
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return true;
}
// Печать содержимого #print-kit; после закрытия окна печати оно очищается
async function printKit(name) {
  const clear = () => { $("print-kit").innerHTML = ""; };
  const F = isNative() && capPlugin("ShutFile");
  if (F) { try { await F.print({ name }); } catch { toast(T("Печать недоступна", "Printing is unavailable")); } clear(); return; }
  addEventListener("afterprint", clear, { once: true });
  window.print();
}
const fileSafe = s => (s || "profile").replace(/[^\p{L}\p{N}_-]+/gu, "_");
async function backupSave() {
  const s = store.get();
  if (!await download(new Blob([JSON.stringify({ v: 1, id: s.id, vault: s.vault }, null, 1)], { type: "application/json" }), "vault-backup-" + new Date().toISOString().slice(0, 10) + ".json")) return false;
  try { localStorage.setItem("vault.backup." + s.id, String(Date.now())); localStorage.removeItem("vault.backup.snooze." + s.id); } catch {}
  return true;
}
$("b-export").onclick = backupSave;

/* ---------------- Excel: выгрузка ---------------- */
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xFFFFFFFF; for (const b of u8) c = CRC_T[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zip(files) {
  const parts = [], central = []; let off = 0;
  const le = (n, len) => { const a = new Uint8Array(len); for (let i = 0; i < len; i++) a[i] = (n >>> (8 * i)) & 255; return a; };
  for (const [name, text] of files) {
    const nm = enc.encode(name), data = enc.encode(text), crc = crc32(data);
    const common = [le(20, 2), le(0x800, 2), le(0, 2), le(0, 2), le(0x21, 2), le(crc, 4), le(data.length, 4), le(data.length, 4), le(nm.length, 2), le(0, 2)];
    const local = [le(0x04034b50, 4), ...common, nm, data];
    central.push([le(0x02014b50, 4), le(20, 2), ...common, le(0, 2), le(0, 2), le(0, 2), le(0, 4), le(off, 4), nm]);
    parts.push(...local); off += local.reduce((s, x) => s + x.length, 0);
  }
  const cd = central.flat(), cdSize = cd.reduce((s, x) => s + x.length, 0);
  parts.push(...cd, le(0x06054b50, 4), le(0, 2), le(0, 2), le(files.length, 2), le(files.length, 2), le(cdSize, 4), le(off, 4), le(0, 2));
  return new Blob(parts, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
const xmlEsc = v => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function buildXlsx(rows, widths) {
  const col = i => String.fromCharCode(65 + i);
  const sheetRows = rows.map((r, ri) => `<row r="${ri + 1}">` + r.map((v, ci) =>
    `<c r="${col(ci)}${ri + 1}" t="inlineStr"${ri === 0 ? ' s="1"' : ""}><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`).join("") + "</row>").join("");
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  return zip([
    ["[Content_Types].xml", X + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
    ["_rels/.rels", X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ["xl/workbook.xml", X + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="SHUT" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ["xl/_rels/workbook.xml.rels", X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
    ["xl/styles.xml", X + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>'],
    ["xl/worksheets/sheet1.xml", X + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' +
      widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("") + '</cols><sheetData>' + sheetRows + '</sheetData></worksheet>']
  ]);
}
const TYPE_NAME = t => ({ login: T("Пароль", "Password"), note: T("Заметка", "Note"), page: T("Заметка", "Note"), task: T("Задача", "Task"), card: T("Карта", "Card"), wifi: "Wi-Fi", doc: T("Документ", "Document"),
  crypto: T("Криптокошелёк", "Crypto wallet"), key: T("Ключ", "Key"), bank: T("Счёт", "Bank account"), contact: T("Контакт", "Contact"), custom: T("Своё", "Custom"),
  loyalty: T("Скидочная", "Loyalty"), event: T("Событие", "Event") }[t] || t);
/* Выгрузка: выбор записей и колонок */
const EX_COLS = () => [
  ["type", T("Тип", "Type"), 10, x => TYPE_NAME(x.type)], ["title", T("Название", "Name"), 28, x => x.title],
  ["login", T("Логин", "Login"), 26, x => x.login], ["pass", T("Пароль / PIN", "Password / PIN"), 24, x => x.pass],
  ["url", T("Сайт", "Website"), 30, x => x.url], ["category", T("Категория", "Category"), 14, x => x.category],
  ["note", T("Заметки", "Notes"), 40, x => x.note], ["card", T("Данные карты", "Card details"), 28, x => [x.number, x.exp, x.cvv && "CVV " + x.cvv].filter(Boolean).join(" · ")],
  ["totp", T("Ключ 2FA", "2FA key"), 22, x => x.totp], ["extra", T("Доп. поля", "Extra fields"), 40, x => (EXTRA[x.type] || []).filter(f => (x.f || {})[f.k]).map(f => exLabel(f) + ": " + x.f[f.k]).join("\n")],
  ["custom", T("Свои поля", "Custom fields"), 40, x => (x.custom || []).map(c => c.k + ": " + c.v).join("\n")],
  ["event", T("Событие", "Event"), 40, x => x.type !== "event" ? "" : [evWhenText(x),
    x.repeat && x.repeat !== "none" ? T("Повтор: ", "Repeats: ") + x.repeat + (x.until ? T(" до ", " until ") + x.until : "") : "",
    x.meet && T("Встреча: ", "Call: ") + x.meet, x.location && T("Место: ", "Location: ") + x.location, x.guests && T("Гости: ", "Guests: ") + x.guests].filter(Boolean).join("\n")],
  ["dates", T("Даты", "Dates"), 22, x => T("Добавлено ", "Added ") + new Date(x.created).toLocaleDateString() + (x.updated !== x.created ? "\n" + T("Изменено ", "Changed ") + new Date(x.updated).toLocaleDateString() : "")]
];
let exSel = new Set(), exTypes = new Set(), exCats = new Set(), exCols = new Set(["type", "title", "login", "pass", "url", "category", "note", "card", "extra", "custom", "event"]);
const exAll = () => pwEntries().concat(typeof eventsList === "function" ? eventsList() : []);
function exPool() { return exAll().filter(x => (!exTypes.size || exTypes.has(x.type)) && (!exCats.size || exCats.has(x.category || "\u0000"))); }
function renderExport() {
  const L = exAll(), types = [...new Set(L.map(x => x.type))], cats = [...new Set(L.map(x => x.category || "\u0000"))];
  const chip = (group, v, label, count, on) => `<button type="button" class="chip-t${on ? " on" : ""}" data-g="${group}" data-v="${esc(v)}">${esc(label)}${count !== undefined ? ` <span>${count}</span>` : ""}</button>`;
  $("ex-types").innerHTML = chip("t", "*", T("Все типы", "All types"), undefined, !exTypes.size) + types.map(t => chip("t", t, TYPE_NAME(t), L.filter(x => x.type === t).length, exTypes.has(t))).join("");
  $("ex-cats").innerHTML = cats.length > 1 || cats[0] !== "\u0000" ? chip("c", "*", T("Все категории", "All categories"), undefined, !exCats.size) +
    cats.map(c => chip("c", c, c === "\u0000" ? T("Без категории", "Uncategorized") : c, L.filter(x => (x.category || "\u0000") === c).length, exCats.has(c))).join("") : "";
  const q = $("ex-search").value.toLowerCase(), pool = exPool();
  $("ex-list").innerHTML = pool.filter(x => (x.title + " " + (x.login || "")).toLowerCase().includes(q)).sort((a, b) => a.title.localeCompare(b.title)).map(x =>
    `<label class="ex-item"><input type="checkbox" data-id="${esc(x.id)}"${exSel.has(x.id) ? " checked" : ""}><span class="t">${esc(x.title)}<small>${esc(subline(x))}</small></span><span class="k">${esc(TYPE_NAME(x.type))}</span></label>`).join("")
    || `<p class="muted small">${T("Нет записей под выбранные условия", "No entries match")}</p>`;
  $("ex-cols").innerHTML = EX_COLS().map(([k, l]) => chip("col", k, l, undefined, exCols.has(k))).join("");
  const n = pool.filter(x => exSel.has(x.id)).length;
  $("ex-go").textContent = n ? T("Выгрузить ", "Export ") + n + " " + T(plural(n, "запись", "записи", "записей"), n === 1 ? "entry" : "entries") : T("Выберите записи", "Select entries");
  $("ex-go").disabled = !n || !exCols.size;
}
$("b-xlsx").onclick = () => {
  if (!live().length) { alertBox(T("В профиле пока нет записей.", "This profile has no entries yet.")); return; }
  exTypes = new Set(); exCats = new Set(); exSel = new Set(live().map(x => x.id)); $("ex-search").value = "";
  renderExport(); show("export");
};
$("v-export").addEventListener("click", e => {
  const b = e.target.closest(".chip-t"); if (!b) return;
  const g = b.dataset.g, v = b.dataset.v;
  if (g === "col") { exCols.has(v) ? exCols.delete(v) : exCols.add(v); }
  else {
    const set = g === "t" ? exTypes : exCats;
    if (v === "*") set.clear(); else set.has(v) ? set.delete(v) : set.add(v);
    exSel = new Set(exPool().map(x => x.id)); // при смене фильтра выбираем всё, что под него попало
  }
  renderExport();
});
$("ex-list").addEventListener("change", e => { const id = e.target.dataset.id; if (!id) return; e.target.checked ? exSel.add(id) : exSel.delete(id); renderExport(); });
$("ex-search").oninput = renderExport;
$("ex-all").onclick = () => { exPool().forEach(x => exSel.add(x.id)); renderExport(); };
$("ex-none").onclick = () => { exSel.clear(); renderExport(); };
$("ex-go").onclick = () => {
  const cols = EX_COLS().filter(c => exCols.has(c[0])), list = exPool().filter(x => exSel.has(x.id)).sort((a, b) => a.title.localeCompare(b.title));
  if (!list.length || !cols.length) return;
  const rows = [cols.map(c => c[1]), ...list.map(x => cols.map(c => c[3](x) || ""))];
  download(buildXlsx(rows, cols.map(c => c[2])), "vault-" + fileSafe(store.get().name) + "-" + new Date().toISOString().slice(0, 10) + ".xlsx");
  toast(T("Файл скачан. Удалите его после использования", "File downloaded. Delete it after use"));
};

/* ---------------- Импорт CSV / Excel ---------------- */
function parseCsv(text) {
  text = text.replace(/^﻿/, "");
  const first = text.split(/\r?\n/)[0] || "", delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ";" : (first.includes("\t") && !first.includes(",") ? "\t" : ",");
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(v => v.trim()));
}
async function unzip(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf), files = {};
  let eocd = u8.length - 22; while (eocd >= 0 && dv.getUint32(eocd, true) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error("Not a zip");
  let p = dv.getUint32(eocd + 16, true); const n = dv.getUint16(eocd + 10, true);
  for (let i = 0; i < n; i++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), loff = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    const dstart = loff + 30 + dv.getUint16(loff + 26, true) + dv.getUint16(loff + 28, true), data = u8.subarray(dstart, dstart + csize);
    if (/^xl\/(sharedStrings|worksheets\/sheet1)\.xml$/.test(name)) {
      files[name] = method === 0 ? dec.decode(data) : await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
    }
    p += 46 + nlen + xlen + clen;
  }
  return files;
}
async function parseXlsx(buf) {
  const f = await unzip(buf), P = new DOMParser();
  const ss = f["xl/sharedStrings.xml"] ? [...P.parseFromString(f["xl/sharedStrings.xml"], "application/xml").getElementsByTagName("si")].map(si => [...si.getElementsByTagName("t")].map(t => t.textContent).join("")) : [];
  const sheet = P.parseFromString(f["xl/worksheets/sheet1.xml"] || "", "application/xml");
  return [...sheet.getElementsByTagName("row")].map(r => {
    const out = [];
    for (const c of r.getElementsByTagName("c")) {
      const ref = c.getAttribute("r") || "", ci = ref ? [...ref.replace(/\d+/g, "")].reduce((s, ch) => s * 26 + ch.charCodeAt(0) - 64, 0) - 1 : out.length;
      const t = c.getAttribute("t"), v = c.getElementsByTagName("v")[0];
      out[ci] = t === "s" ? ss[+v?.textContent] ?? "" : t === "inlineStr" ? [...c.getElementsByTagName("t")].map(x => x.textContent).join("") : v?.textContent ?? "";
    }
    return Array.from(out, x => x ?? "");
  }).filter(r => r.some(v => String(v).trim()));
}
const SYN = {
  title: ["name", "title", "account", "название", "сайт / название", "имя"],
  login: ["username", "login", "login_username", "login name", "user name", "email", "логин", "пользователь"],
  pass: ["password", "login_password", "пароль", "пароль / pin", "password / pin"],
  url: ["url", "login_uri", "web site", "website", "uri", "адрес", "адрес сайта", "сайт"],
  note: ["note", "notes", "comments", "extra", "заметки", "заметка", "описание"],
  category: ["folder", "group", "grouping", "category", "категория", "папка"],
  totp: ["totp", "login_totp", "otp", "otpauth", "2fa"],
  fav: ["favorite", "fav", "избранное"],
  type: ["type", "тип"], number: ["card number", "cardnumber", "номер карты"], exp: ["expiry", "exp", "срок"], cvv: ["cvv", "code"]
};
let importRows = [];
function mapRows(rows) {
  const head = rows[0].map(h => String(h).trim().toLowerCase()), map = {};
  for (const [k, syn] of Object.entries(SYN)) { const i = head.findIndex(h => syn.includes(h)); if (i >= 0) map[k] = i; }
  if (map.title === undefined && map.url !== undefined) map.title = map.url;
  if (map.pass === undefined && map.title === undefined) throw new Error(T("Не найдены колонки с названием или паролем", "No name or password columns found"));
  const TYPE_ALIASES = { note: ["note", "заметка", "securenote", "secure note", "2"], card: ["card", "карта", "3"], wifi: ["wi-fi", "wifi"],
    doc: ["document", "документ", "identity", "4"], crypto: ["crypto", "crypto wallet", "криптокошелёк", "криптокошелек"], key: ["key", "ключ", "license"],
    bank: ["bank", "bank account", "счёт", "счет"], contact: ["contact", "контакт"] };
  const typeOf = v => { v = String(v || "").trim().toLowerCase(); for (const [t, a] of Object.entries(TYPE_ALIASES)) if (a.includes(v)) return t; return "login"; };
  return rows.slice(1).map(r => {
    const g = k => map[k] !== undefined ? String(r[map[k]] ?? "").trim() : "";
    let url = g("url"), title = g("title");
    if (title === url && url) { try { title = new URL(safeUrl(url)).hostname.replace(/^www\./, ""); } catch {} }
    return { type: typeOf(g("type")), title: title || T("Без названия", "Untitled"), login: g("login"), pass: map.pass !== undefined ? String(r[map.pass] ?? "") : "", url: safeUrl(url),
      note: g("note"), category: g("category"), totp: g("totp"), fav: ["1", "true", "да", "yes"].includes(g("fav").toLowerCase()), number: g("number"), exp: g("exp"), cvv: g("cvv") };
  }).filter(x => x.pass || x.login || x.note || x.number);
}
$("b-import").onclick = () => $("import-file").click();
$("import-file").onchange = async () => {
  const f = $("import-file").files[0]; $("import-file").value = ""; if (!f) return;
  $("import-err").textContent = "";
  try {
    const rows = /\.xlsx$/i.test(f.name) ? await parseXlsx(await f.arrayBuffer()) : parseCsv(await f.text());
    if (rows.length < 2) throw new Error(T("Файл пуст", "File is empty"));
    importRows = mapRows(rows);
    const keys = new Set(entries.map(x => x.title + "\u0000" + x.login + "\u0000" + x.pass));
    const dup = importRows.filter(x => keys.has(x.title + "\u0000" + x.login + "\u0000" + x.pass)).length;
    $("import-body").innerHTML = `<p>${T("Файл: ", "File: ")}<b>${esc(f.name)}</b></p><p>${T("Найдено записей: ", "Entries found: ")}<b>${importRows.length}</b>${dup ? T(", из них уже есть: ", ", already present: ") + dup + T(" (будут пропущены)", " (will be skipped)") : ""}</p>` +
      `<div class="preview">${importRows.slice(0, 5).map(x => `<div class="mini"><div><b>${esc(x.title)}</b><small>${esc(x.login)}</small></div></div>`).join("")}${importRows.length > 5 ? `<p class="muted small">${T("и ещё ", "and ")}${importRows.length - 5}${T("…", " more…")}</p>` : ""}</div>` +
      `<div class="note-box">${T("Поддерживаются CSV из Chrome, Edge, Firefox, Bitwarden, KeePass, 1Password и Excel-выгрузка из SHUT. После импорта удалите исходный файл — он не зашифрован.", "Supports CSV from Chrome, Edge, Firefox, Bitwarden, KeePass, 1Password and SHUT's Excel export. Delete the source file after import — it is not encrypted.")}</div>`;
    show("import");
  } catch (err) { alertBox(T("Не удалось прочитать файл: ", "Could not read the file: ") + err.message); }
};
$("b-import-go").onclick = async () => {
  const keys = new Set(entries.map(x => x.title + "\u0000" + x.login + "\u0000" + x.pass)), now = Date.now(); let n = 0;
  for (const x of importRows) {
    const k = x.title + "\u0000" + x.login + "\u0000" + x.pass; if (keys.has(k)) continue; keys.add(k);
    entries.push({ ...x, id: b64(rand(9)), created: now, updated: now, pwChanged: now }); n++;
  }
  importRows = []; await persist(); filter = "all"; openVaultView(); toast(T("Импортировано: ", "Imported: ") + n);
};
