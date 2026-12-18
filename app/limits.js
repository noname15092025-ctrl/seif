"use strict";
/* Ограничения бесплатной версии и права старых пользователей.
   Правила: созданное раньше всегда можно открыть, изменить и выгрузить; закрыто только добавление нового сверх бесплатного.
   Кто пользовался SHUT до появления Plus, сохраняет всё: такой сейф узнаём по записям старше OLD или по профилю, который уже был на устройстве. */
(() => {
  const OLD = Date.UTC(2026, 11, 19, 12); // день выпуска ограничений
  const NOTES = 20, TYPES = ["doc", "crypto", "key", "bank"];
  const ls = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };

  // ---------- старые пользователи ----------
  if (!ls.get("vault.lim")) { for (const p of store.all()) ls.set("vault.old." + p.id, "1"); ls.set("vault.lim", "1"); }
  const old = () => {
    const c = currentId;
    if (vaultKey && c && !ls.get("vault.old." + c) && entries.some(x => x.created < OLD)) ls.set("vault.old." + c, "1");
    return store.all().some(p => ls.get("vault.old." + p.id) === "1"); // действует на все профили этого устройства, как и Plus
  };
  const free0 = window.shutFree;
  window.shutFree = () => free0() && !old();

  // ---------- что говорить о Plus ----------
  const shown0 = window.plusShown, sheet0 = window.plusSheet;
  const tell = window.plusTell = () => !isNative() || shown0(); // в приложении без покупки о Plus не упоминаем
  window.plusShown = () => !old() && tell();
  window.plusList = () => `<ul class="plus-ul">${[
    [T("Коды 2FA", "2FA codes"), T("прямо в записи, рядом с паролем", "right next to the password")],
    [T("Проверка на утечки", "Leak check"), T("какие пароли уже попали в сеть", "which passwords have already leaked")],
    [T("Документы, крипто, ключи, счета", "Documents, crypto, keys, accounts"), T("отдельные типы записей", "dedicated entry types")],
    [T("Telegram-бот и голосовой ввод", "Telegram bot and voice input"), T("списки и задачи без набора", "lists and tasks without typing")],
    [T("Повторяющиеся задачи", "Repeating tasks"), T("каждый день, неделю или месяц", "daily, weekly or monthly")],
    [T("Заметки без лимита", "Unlimited notes"), T("и 50 версий каждой", "with 50 versions of each")],
    [T("Несколько профилей", "Several profiles"), T("личное и рабочее раздельно", "personal and work kept apart")],
    [T("Одноразовые ссылки", "One-time links"), T("сгорают после открытия", "burn after opening")]
  ].map(([a, b]) => `<li><b>${a}</b><span>${b}</span></li>`).join("")}</ul>`;
  function info() { // сайт и ПК: купить здесь нельзя, только рассказать
    if (document.querySelector(".plus-pop")) return;
    const ov = document.createElement("div"); ov.className = "cal-pop-ov";
    ov.innerHTML = `<div class="cal-pop tg-pop plus-pop" role="dialog" aria-modal="true" aria-label="SHUT Plus">
      <div class="cp-top"><span class="cp-grip"></span><button type="button" class="cp-x" data-px aria-label="${T("Закрыть", "Close")}">✕</button></div>
      <h3 class="tg-h">SHUT Plus</h3>${window.plusList()}
      <p class="plus-law">${T("Подписка появится в приложении SHUT для iPhone. Пароли, карты и синхронизация остаются бесплатными.", "The subscription will be available in the SHUT app for iPhone. Passwords, cards and sync stay free.")}</p></div>`;
    ov.onclick = e => { if (e.target === ov || e.target.closest("[data-px]")) ov.remove(); };
    document.body.appendChild(ov);
  }
  window.plusSheet = () => isNative() ? sheet0() : info();
  const need = window.needPlus = why => {
    if (tell() && vaultKey) window.plusSheet();
    const t = why || (tell() ? T("Это возможность SHUT Plus", "This is a SHUT Plus feature") : T("В этой версии недоступно", "Not available in this version"));
    setTimeout(() => toast(t), 0);
  };
  const free = () => window.shutFree();

  // ---------- метки на экране ----------
  const ui = () => { const h = document.documentElement.classList, f = free(); h.toggle("lim", f); h.toggle("lim-hide", f && !tell()); };
  const tg0 = window.tgUi; if (tg0) window.tgUi = () => { tg0(); ui(); };
  const ov0 = window.openVaultView; window.openVaultView = function () { const r = ov0.apply(this, arguments); ui(); return r; };
  ui(); addEventListener("load", ui);

  // ---------- записи: типы и код 2FA ----------
  const locked = t => TYPES.includes(t) && free();
  window.limSave = (type, totp) => { // вызывается перед сохранением записи; true — нельзя
    const o = editingId && entries.find(x => x.id === editingId);
    if (locked(type) && (!o || o.type !== type)) { need(); return true; }
    if (type === "login" && totp && free() && !(o && o.totp)) { need(); return true; }
    return false;
  };
  const sf0 = window.showForm; window.showForm = function () {
    if (!editingId && locked(formType)) { formType = "login"; applyTypeLabels(); need(); }
    return sf0.apply(this, arguments);
  };
  document.addEventListener("focusin", e => { if (e.target.id === "e-totp" && !e.target.value && free()) { e.target.blur(); need(); } });

  // ---------- заметки ----------
  const room = window.noteRoom = () => { if (!free() || notesList().length < NOTES) return true; need(T("В бесплатной версии до 20 заметок", "Up to 20 notes in the free version")); return false; };
  const nn0 = window.newNote; window.newNote = async function () { if (room()) return nn0.apply(this, arguments); };

  // ---------- повторы задач ----------
  const fix = p => { if (p && p.kind === "task" && p.repeat && p.repeat !== "none" && free()) { p.repeat = "none"; p.noRep = true; if (!p.date) p.date = new Date(); } };
  const qd0 = window.qaDescribe; window.qaDescribe = p => { fix(p); return qd0(p) + (p.noRep && p.title ? T(" · без повтора", " · no repeat") + (tell() ? " (Plus)" : "") : ""); };
  const qc0 = window.qaCreate; window.qaCreate = async p => { fix(p); if (p.kind === "note" && p.title && !room()) return null; return qc0(p); };

  // ---------- профили ----------
  let pass = false;
  async function second() {
    const id = currentId || (store.all()[0] || {}).id, p = store.all().find(x => x.id === id);
    const r = await modal(T("В бесплатной версии на устройстве один профиль", "The free version keeps one profile per device") + (tell() ? T(". Несколько профилей есть в SHUT Plus.", ". Several profiles come with SHUT Plus.") : "."),
      [[T("Понятно", "OK"), null], ...(vaultKey ? [] : [[T("Забыл пароль и фразу, начать заново", "Lost my password and phrase, start over"), "new", "ghost"]])]);
    if (r !== "new" || !p) return;
    if (!await confirmBox(T("Профиль «", "Profile “") + p.name + T("» будет убран с этого устройства. Открыть его потом можно только по фразе из 12 слов, если была включена синхронизация, или из резервной копии.", "” will be removed from this device. You can open it later only with its 12-word phrase, if sync was on, or from a backup."), T("Убрать и начать", "Remove and start"))) return;
    bioForget(id); store.remove(id); pass = true; document.getElementById("b-new").click();
  }

  // ---------- нажатия ----------
  document.addEventListener("click", e => {
    const t = e.target, stop = () => { e.stopImmediatePropagation(); e.preventDefault(); };
    if (!t.closest || !free()) return;
    if (t.id === "e-totp" && !t.value) { stop(); t.blur(); need(); return; }
    const tab = t.closest("#type-tabs .tab");
    if (tab && TYPES.includes(tab.dataset.type) && !tab.classList.contains("active")) {
      const box = tab.parentNode; if (box.classList.contains("ios-dd") && !box.classList.contains("open")) return;
      stop(); box.classList.remove("open"); need(); return;
    }
    if (t.closest("#b-hibp")) { stop(); need(); return; }
    if (t.closest(".qa-mic")) { stop(); need(); return; }
    if (t.closest("#b-new")) { if (pass || !store.all().length) { pass = false; return; } stop(); second(); }
  }, true);
})();
