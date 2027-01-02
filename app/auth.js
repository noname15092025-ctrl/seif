"use strict";
/* SHUT · Вход: экраны, создание и восстановление сейфа */
/* ---------------- Надёжность пароля ---------------- */
const COMMON = ("password passw0rd parol qwerty qwertyuiop qwert asdfgh asdf zxcvbn zxcv iloveyou admin administrator welcome letmein monkey dragon football baseball master shadow superman batman princess sunshine starwars pokemon samsung iphone android google facebook instagram telegram vkontakte youtube windows computer internet secret login access hello privet spartak zenit dinamo barcelona liverpool chelsea juventus mercedes toyota honda ferrari porsche love lover family mama papa baby summer winter spring autumn august september october november december january february " +
  "alexander alexandr aleksandr aleksey alexey alexei andrey andrei anton artem artur boris daniil danila denis dmitry dmitriy dmitri dima evgeny evgeniy egor fedor grigory igor ilya ivan kirill konstantin leonid maksim maxim mikhail misha nikita nikolay nikolai oleg pavel petr roman ruslan sasha sergey sergei stanislav stepan timur vadim valery viktor vitaly vitaliy vlad vladimir vladislav vova yaroslav yury yuriy alexandra alina alla anastasia nastya angelina anna daria dasha diana ekaterina katya elena lena elizaveta liza galina inna irina ira julia yulia karina kristina ksenia larisa lyubov lyudmila margarita marina maria masha nadezhda natalia natasha oksana olga olya polina sofia svetlana sveta tamara tatiana tanya valentina valeria vera veronika victoria viktoria zhanna " +
  "ivanov petrov sidorov smirnov kuznetsov popov john james robert michael william david richard thomas charles daniel matthew anthony mark andrew george kevin brian jason jessica jennifer ashley emily sarah nicole michelle amanda hannah charlie jordan hunter " +
  "moscow moskva minsk piter kiev kyiv russia rossia belarus ukraine london paris berlin gomel brest grodno vitebsk mogilev kazan sochi samara omsk " +
  "пароль йцукен йцуке фыва ячсм привет любовь солнце мама папа семья секрет спартак зенит москва минск россия беларусь украина питер киев гомель брест гродно витебск могилев " +
  "александр алексей андрей антон артем борис даниил денис дмитрий дима евгений егор иван игорь илья кирилл максим михаил никита николай олег павел роман сергей виктор владимир влад юрий анна анастасия настя дарья диана екатерина катя елена ирина юлия кристина ксения марина мария наталья наташа оксана ольга полина светлана татьяна таня валентина виктория иванов петров сидоров смирнов кузнецов").split(" ").sort((a, b) => b.length - a.length);
const KEYROWS = ["01234567890", "abcdefghijklmnopqrstuvwxyz", "qwertyuiop", "asdfghjkl", "zxcvbnm", "1q2w3e4r5t6y", "1qaz2wsx3edc", "qazwsxedcrfvtgb", "йцукенгшщзхъ", "фывапролджэ", "ячсмитьбю"].flatMap(r => [r, [...r].reverse().join("")]);
const DATE = /(?:19|20)\d\d[.\-/]?(?:0[1-9]|1[0-2])[.\-/]?(?:[0-2]\d|3[01])|(?:[0-2]\d|3[01])[.\-/]?(?:0[1-9]|1[0-2])[.\-/]?(?:19|20)\d\d/g, YEAR = /19[3-9]\d|20[0-4]\d/g;
/* Оценка снизу: подбирают не по одной букве, а словами, именами, датами и рядами клавиш. Такой кусок стоит столько, сколько вариантов в списке у взломщика. */
function guessBits(pw, per) {
  let s = pw.toLowerCase().replace(/[@$]/g, c => c === "@" ? "a" : "s"), bits = 0;
  const cut = (re, n) => { s = s.replace(re, () => { bits += n; return "\u0000"; }); };
  for (let m; (m = /([^\u0000]{4,}).*?\1/.exec(s));) { const i = s.indexOf(m[1], m.index + m[1].length); s = s.slice(0, i) + "\u0000" + s.slice(i + m[1].length); bits += 2; } // повтор куска
  cut(DATE, 15); // дата
  for (const w of COMMON) while (s.includes(w)) { s = s.replace(w, "\u0000"); bits += 10; }
  cut(YEAR, 7); // год
  for (const r of KEYROWS) for (let n = r.length; n >= 4; n--) for (let i = 0; i + n <= r.length; i++) { const p = r.slice(i, i + n); while (s.includes(p)) { s = s.replace(p, "\u0000"); bits += 7; } }
  cut(/(.)\1{2,}/g, 8); // одинаковые знаки подряд
  return bits + s.replace(/\u0000/g, "").length * per;
}
/* Вторая оценка: любое слово, даже которого нет в списке (фамилия, кличка), взломщик берёт из словаря целиком, а цифры перебирает как цифры. */
function wordBits(pw, per) {
  let s = pw.replace(/[@$]/g, c => c === "@" ? "a" : "s"), bits = 0;
  const cut = (re, f) => { s = s.replace(re, m => { bits += f(m.length); return "\u0000"; }); };
  cut(DATE, () => 15); cut(YEAR, () => 7);
  cut(/[A-ZА-ЯЁ]{4,}|[A-ZА-ЯЁ]?[a-zа-яё]+/g, n => n >= 4 && n <= 12 ? Math.min(16, n * per) : n * per);
  cut(/\d+/g, n => n * Math.log2(10));
  return bits + s.replace(/\u0000/g, "").length * per;
}
function strength(pw) {
  if (!pw) return { score: 0, label: "" };
  let pool = 0;
  if (/[a-z]/.test(pw)) pool += 26; if (/[A-Z]/.test(pw)) pool += 26; if (/[0-9]/.test(pw)) pool += 10;
  if (/[а-яё]/.test(pw)) pool += 33; if (/[А-ЯЁ]/.test(pw)) pool += 33; if (/[^a-zA-Z0-9а-яёА-ЯЁ]/.test(pw)) pool += 33;
  const per = Math.log2(Math.max(pool, 2));
  let bits = Math.min(guessBits(pw, per), wordBits(pw, per));
  if (new Set(pw).size < pw.length / 3) bits -= 15;
  const score = bits < 40 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4;
  const label = [, T("Слабый", "Weak"), T("Средний", "Fair"), T("Хороший", "Good"), T("Отличный", "Strong")][score];
  return { score, label, bits: Math.max(0, Math.round(bits)) };
}
function bindMeter(inputId) {
  const upd = () => {
    const s = strength($(inputId).value), bar = $(inputId + "-bar");
    bar.style.width = (s.score * 25) + "%"; bar.dataset.s = s.score;
    $(inputId + "-text").textContent = s.label ? s.label + " · ~" + s.bits + T(" бит", " bits") : "";
  };
  $(inputId).addEventListener("input", upd); return upd;
}
const meterPw1 = bindMeter("pw1"), meterCp = bindMeter("cp-new1"), meterEntry = bindMeter("e-pass");
function checkNewPassword(p1, p2) {
  if (p1.length < 12) return T("Минимум 12 символов", "At least 12 characters");
  if (strength(p1).score < 3) return T("Пароль легко угадать. Имена, даты и ряды клавиш не помогают: возьмите 4–5 случайных слов", "This password is easy to guess. Names, dates and keyboard rows do not help: use 4–5 random words");
  if (p1 !== p2) return T("Пароли не совпадают", "Passwords do not match");
  return null;
}

/* ---------------- Экраны ---------------- */
const views = ["start", "phrase", "verify", "setpw", "restore", "unlock", "vault", "settings", "audit", "import", "guide", "generator", "export", "loading"];
function show(v) { views.forEach(x => $("v-" + x).classList.toggle("hidden", x !== v)); scrollTo(0, 0); }
const busy = (btn, on, label) => { btn.disabled = on; if (label !== undefined) { if (on) { btn.dataset.l = btn.textContent; btn.textContent = label; } else if (btn.dataset.l) btn.textContent = btn.dataset.l; } };

const initial = s => ([...(s || "?").trim()][0] || "?").toUpperCase();
function renderProfiles() {
  const list = store.all();
  if (!list.some(p => p.id === currentId)) {
    let last = null; try { last = localStorage.getItem("vault.last"); } catch {}
    currentId = (list.find(p => p.id === last) || list[0] || {}).id || null;
  }
  $("profiles").innerHTML = list.map(p => {
    const when = p.lastLogin ? T("Последний вход ", "Last sign-in ") + new Date(p.lastLogin).toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "long" }) : "";
    return `<button type="button" class="prof${p.id === currentId ? " active" : ""}" data-pid="${esc(p.id)}">
      <span class="avatar${p.id === currentId ? " accent-bg" : ""}">${esc(initial(p.name))}</span>
      <span class="who">${esc(p.name || T("Профиль", "Profile"))}${when ? `<br><small>${esc(when)}</small>` : ""}</span></button>`;
  }).join("");
}
// Всегда сначала показываем лендинг; вход — по кнопке «Войти».
function home() { landing(); }
function landing() { $("b-signin").hidden = !store.all().length; show("start"); }
function gotoUnlock(noAuto) {
  if (!store.all().length) return landing();
  renderProfiles(); $("unlock-err").textContent = ""; show("unlock");
  // В iOS-приложении с включённым Face ID сразу спрашиваем лицо, клавиатуру не открываем
  if (typeof pkUpdateBtn === "function") pkUpdateBtn();
  updateBioBtn(noAuto !== true).then(asked => { if (!asked && !(NATIVE && noAuto === true)) setTimeout(() => $("unlock-pw").focus(), 50); });
}
$("profiles").onclick = e => {
  const b = e.target.closest("[data-pid]"); if (!b) return;
  currentId = b.dataset.pid; renderProfiles(); $("unlock-err").textContent = ""; updateBioBtn(false); if (typeof pkUpdateBtn === "function") pkUpdateBtn(); $("unlock-pw").focus();
};
$("b-signin").onclick = gotoUnlock;
$("b-new3") && ($("b-new3").onclick = () => $("b-new").click());
$("b-new2").onclick = () => $("b-new").click();
document.querySelectorAll("[data-home]").forEach(a => a.onclick = () => { if (WORDS) { cancelToHome(true); } });
document.querySelectorAll("[data-home-lock]").forEach(a => a.onclick = e => { e.preventDefault(); if (typeof vaultKey !== "undefined" && vaultKey) { $("v-vault").classList.remove("nav-open", "show-detail"); setView("home"); scrollTo(0, 0); } }); // логотип в меню сейфа — на Главную
if ($("sec-tiles")) $("sec-tiles").innerHTML = Array.from({ length: 12 }, (_, i) => `<span><i>${i + 1}</i>••••</span>`).join("");

function cancelToHome(toLanding) {
  pendingPhrase = null; pendingKey = null; verifyIdx = [];
  $("words").innerHTML = ""; $("verify-fields").innerHTML = "";
  ["pw1", "pw2", "p-name", "restore-words", "unlock-pw", "cp-old", "cp-new1", "cp-new2"].forEach(id => $(id).value = "");
  $("restore-file").value = ""; $("print-kit").innerHTML = ""; meterPw1(); meterCp();
  if (vaultKey) lock(); else if (toLanding === true) landing(); else home();
}
document.querySelectorAll("[data-cancel]").forEach(b => b.onclick = () => cancelToHome());
let guideFrom = "start";
document.querySelectorAll("[data-guide]").forEach(b => b.onclick = () => { guideFrom = vaultKey ? "vault" : "start"; show("guide"); });
document.addEventListener("click", e => { if (e.target.closest("[data-guide-back]")) { if (guideFrom === "vault" && vaultKey) show("vault"); else cancelToHome(); } });
document.querySelectorAll("[data-back-vault]").forEach(b => b.onclick = () => vaultKey ? openVaultView() : home());

/* ---------------- Создание профиля ---------------- */
$("b-new").onclick = async () => {
  pendingPhrase = await entropyToMnemonic(rand(16));
  $("words").innerHTML = pendingPhrase.split(" ").map((w, i) => `<div><span>${i + 1}</span>${esc(w)}</div>`).join("");
  show("phrase");
};
$("b-phrase-ok").onclick = () => {
  const set = new Set(); const r = new Uint8Array(1);
  while (set.size < 3) { crypto.getRandomValues(r); if (r[0] < 252) set.add(r[0] % 12); }
  verifyIdx = [...set].sort((a, b) => a - b);
  $("verify-fields").innerHTML = verifyIdx.map(i => `<label>${T("Слово №", "Word #")}${i + 1}</label><input data-i="${i}" autocomplete="off" spellcheck="false">`).join("");
  $("verify-err").textContent = ""; show("verify");
};
$("b-print-kit").onclick = () => {
  if (!pendingPhrase) return;
  const words = pendingPhrase.split(" ");
  $("print-kit").innerHTML = `<h1>SHUT — ${T("памятка восстановления", "recovery sheet")}</h1>
    <p>${T("Эти 12 слов — единственный способ восстановить ваш сейф. Храните этот лист в надёжном месте. Никому не показывайте и не фотографируйте.", "These 12 words are the only way to restore your vault. Keep this sheet somewhere safe. Never show or photograph it.")}</p>
    <ol class="pk-words">${words.map(w => `<li>${esc(w)}</li>`).join("")}</ol>
    <p class="pk-note">${T("Создано", "Created")}: ${new Date().toLocaleDateString()} · noname15092025-ctrl.github.io/seif</p>
    <p class="pk-warn">${T("Мастер-пароль сюда НЕ записывайте — держите его только в памяти.", "Do NOT write your master password here — keep it only in your memory.")}</p>`;
  printKit("SHUT");
};
$("b-back-phrase").onclick = () => show("phrase");
$("b-verify").onclick = async () => {
  const w = pendingPhrase.split(" ");
  const ok = [...$("verify-fields").querySelectorAll("input")].every(inp => inp.value.trim().toLowerCase() === w[+inp.dataset.i]);
  if (!ok) { $("verify-err").textContent = T("Слова не совпадают. Проверьте записанную фразу.", "The words don't match. Check your written phrase."); return; }
  pendingKey = await phraseToVaultKey(pendingPhrase);
  pendingKey._vaultBox = null;
  pendingPhrase = null; $("words").innerHTML = "";
  setSetpwBtn("Создать сейф", "Create vault"); $("setpw-err").textContent = ""; show("setpw");
};
function setSetpwBtn(ru, en) { const b = $("b-setpw"); b.dataset.ru = ru; b.dataset.en = en; b.textContent = (typeof lang !== "undefined" && lang === "en") ? en : ru; }
$("b-setpw").onclick = async e => {
  const p1 = $("pw1").value, p2 = $("pw2").value, pname = $("p-name").value.trim();
  const bad = checkNewPassword(p1, p2); if (bad) { $("setpw-err").textContent = bad; return; }
  busy(e.target, true, T("Шифрую…", "Encrypting…"));
  try {
    await setupDevice(pendingKey, p1, pendingKey._vaultBox || null, pname);
    const raw = new Uint8Array(await C.exportKey("raw", pendingKey));
    vaultKey = await importVaultKey(raw); saveSession(raw, currentId);
    const bioRaw = raw.slice(); raw.fill(0); pendingKey = null;
    entries = JSON.parse(dec.decode(await open(vaultKey, store.get().vault))).map(migrateEntry);
    $("pw1").value = $("pw2").value = $("p-name").value = ""; meterPw1();
    openVaultView(); mxWin(T("Сейф готов", "Your vault is ready"));
    bioOffer(bioRaw, currentId).finally(() => bioRaw.fill(0));
  } catch (err) { $("setpw-err").textContent = T("Ошибка: ", "Error: ") + err.message; }
  busy(e.target, false, "");
};

/* ---------------- Восстановление ---------------- */
$("b-restore").onclick = $("b-forgot").onclick = () => { $("restore-err").textContent = ""; show("restore"); };
document.addEventListener("click", e => { if (e.target.id === "b-restore-hint") { e.preventDefault(); $("b-restore").click(); } });
$("b-restore-go").onclick = async e => {
  const phrase = normalizePhrase($("restore-words").value);
  const bad = await validateMnemonic(phrase);
  if (bad) { $("restore-err").textContent = bad; return; }
  busy(e.target, true);
  try {
    const key = await phraseToVaultKey(phrase), id = await vaultId(key);
    let box = null;
    const f = $("restore-file").files[0];
    if (f) {
      const backup = JSON.parse(await f.text());
      if (backup.id !== id) throw new Error(T("Эта резервная копия от другой фразы", "This backup belongs to a different phrase"));
      box = backup.vault;
    } else { const s = store.all().find(p => p.id === id); if (s) box = s.vault; }
    if (!box && syncUrls().length) {
      try {
        const d = await deriveSync(new Uint8Array(await C.exportKey("raw", key)));
        const best = await syncFetchLatest(d.id, d.auth);
        if (best && best.vault) { await open(key, best.vault); box = best.vault; const nm = await syncNameDecode(best.name, key); if (nm && !$("p-name").value) $("p-name").value = nm; }
      } catch {}
    }
    if (box) await open(key, box);
    key._vaultBox = box; pendingKey = key;
    $("restore-words").value = ""; $("restore-file").value = "";
    setSetpwBtn("Открыть сейф", "Open the vault"); $("setpw-err").textContent = ""; show("setpw");
  } catch (err) { $("restore-err").textContent = err.name === "OperationError" ? T("Не удалось расшифровать", "Could not decrypt") : err.message; }
  busy(e.target, false);
};

/* ---------------- Вход с ограничением попыток ---------------- */
$("b-unlock").onclick = async e => {
  const s = store.get(); if (!s) { $("unlock-err").textContent = T("Выберите профиль", "Choose a profile"); return; }
  const now = Date.now();
  if (s.lockUntil && s.lockUntil > now) {
    $("unlock-err").textContent = T("Слишком много попыток. Подождите ", "Too many attempts. Wait ") + Math.ceil((s.lockUntil - now) / 1000) + T(" с", " s"); return;
  }
  busy(e.target, true, T("Проверяю…", "Checking…"));
  let authed = false;
  try {
    const pw = $("unlock-pw").value;
    const wk = await wrapKeyFrom(pw, s);
    const raw = await open(wk, s.wrapped);
    vaultKey = await importVaultKey(raw);
    entries = JSON.parse(dec.decode(await open(vaultKey, s.vault))).map(migrateEntry);
    authed = true;
    s.fails = 0; s.lockUntil = 0; s.lastLogin = Date.now();
    saveSession(raw, s.id); try { localStorage.setItem("vault.last", s.id); } catch {}
    try { await ensureSyncIds(s, raw); } catch {}
    pullSoon();
    // Переход на текущие параметры Argon2id — НЕ критично для входа: любая ошибка здесь
    // не должна приводить к «Неверный пароль». Новую обёртку применяем, только если она
    // реально открывается тем же паролем (защита от порчи профиля).
    if (!s.kdf || s.kdf.alg !== "argon2id" || s.kdf.m !== KDF.m || s.kdf.t !== KDF.t) {
      try {
        const nw = await wrapVaultKeyRaw(raw, pw);
        const back = await open(await wrapKeyFrom(pw, nw), nw.wrapped);
        if (back.length === raw.length && back.every((b, i) => b === raw[i])) { Object.assign(s, nw); delete s.iters; }
        back.fill(0);
      } catch {}
    }
    const bioRaw = raw.slice();
    raw.fill(0);
    store.set(s);
    $("unlock-pw").value = ""; $("unlock-err").textContent = ""; $("ldial-turn").style.transform = "";
    openVaultView();
    bioOffer(bioRaw, s.id).finally(() => bioRaw.fill(0));
  } catch (err) {
    if (authed) { try { store.set(s); } catch {} $("unlock-err").textContent = ""; try { openVaultView(); } catch {} busy(e.target, false, ""); return; }
    s.fails = (s.fails || 0) + 1;
    if (s.fails >= 3) s.lockUntil = Date.now() + Math.min(2 ** (s.fails - 3) * 30000, 3600000); // 30 с, 1 мин, 2 мин… до часа
    store.set(s);
    $("unlock-err").textContent = T("Неверный пароль", "Wrong password") + (s.fails >= 3 ? T(". Следующая попытка через ", ". Next attempt in ") + Math.ceil((s.lockUntil - Date.now()) / 1000) + T(" с", " s") : "");
  }
  busy(e.target, false, "");
};
$("unlock-pw").addEventListener("keydown", e => { if (e.key === "Enter") $("b-unlock").click(); });
$("unlock-pw").addEventListener("input", e => { $("ldial-turn").style.transform = "rotate(" + (e.target.value.length * 37) + "deg)"; });
