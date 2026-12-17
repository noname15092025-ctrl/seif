/* SHUT Plus — покупка внутри приложения.
   Работает, только если включён window.SHUT_PLUS (plan.js) и магазин вернул цены. Иначе в приложении нет ни слова о Plus.
   Покупка привязана к сейфу: сервер проверяет подпись Apple и помнит срок, поэтому Plus действует на всех устройствах с этим сейфом.
   Пароли и записи при окончании Plus не блокируются: закрываются только дополнительные возможности. */
(() => {
  const URL_D1 = () => { const u = typeof syncUrls === "function" ? syncUrls() : []; return u.find(x => /d1/.test(x)) || "https://vault-sync-d1.noname15092025.workers.dev"; };
  const IDS = ["shut.plus.year", "shut.plus.month", "shut.plus.forever"];
  const ON = () => !!(window.SHUT_FREE && window.SHUT_PLUS);
  const shop = () => ON() && isNative() && !IS_ANDROID ? capPlugin("ShutStore") : null; // Google Play — отдельным шагом
  const KEY = () => { const s = store.get(); return s ? "vault.plus." + s.id : null; };
  const until = () => { try { return +localStorage.getItem(KEY()) || 0; } catch { return 0; } };
  const active = () => ON() && until() > Date.now();
  window.plusActive = active;
  window.shutFree = () => !!window.SHUT_FREE && !active();
  const changed = () => { if (typeof window.tgUi === "function") window.tgUi(); if (sheet) draw(); };
  const save = v => { const k = KEY(); if (!k) return; try { if (v > Date.now()) localStorage.setItem(k, String(v)); else localStorage.removeItem(k); } catch {} changed(); };

  async function api(body) {
    const s = store.get(); if (!s || !s.syncId || !s.syncAuth) throw new Error("nosync");
    const r = await fetch(URL_D1() + "/plus?id=" + s.syncId, { method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + s.syncAuth, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined, cache: "no-store", referrerPolicy: "no-referrer" });
    if (!r.ok) { const e = new Error("http " + r.status); e.status = r.status; throw e; }
    return (await r.json()).until || 0;
  }
  // Отправить серверу покупки; move — перенести на этот сейф (только по кнопке). Возвращает срок или null, если связи не было.
  async function claim(list, move) {
    let best = null, other = false;
    for (const jws of list) {
      try { const u = await api({ jws, move: !!move }); best = Math.max(best || 0, u); }
      catch (e) { if (e.status === 409) other = true; else if (e.status !== 400) return { best: null, other, done: false }; }
    }
    return { best, other, done: true };
  }
  // После входа и раз в сутки: отдать продления и узнать срок (Plus могли купить на другом устройстве)
  // Новости от App Store (продление, возврат денег) хранятся, пока сервер их не примет: они могут прийти при закрытом сейфе
  const txGet = () => { try { return JSON.parse(localStorage.getItem("vault.plus.tx")) || []; } catch { return []; } };
  const txSet = a => { try { if (a.length) localStorage.setItem("vault.plus.tx", JSON.stringify(a.slice(-10))); else localStorage.removeItem("vault.plus.tx"); } catch {} };
  let busy = false; const seen = new Map();
  async function check(force) {
    const id = currentId;
    if (!ON() || busy || !vaultKey || !id || (!force && Date.now() - (seen.get(id) || 0) < 864e5)) return;
    busy = true;
    try {
      const S = shop(); const tx = txGet(); let list = tx.slice(); if (S) try { list.push(...((await S.owned()).items || [])); } catch {}
      if (list.length) { const c = await claim(list, false); if (c.done && tx.length) txSet(txGet().filter(x => !tx.includes(x))); }
      const u = await api(); if (currentId === id) { save(u); seen.set(id, Date.now()); }
    } catch (e) { if (e.status === 403 && currentId === id) seen.set(id, Date.now()); } // нет связи — остаётся прежний срок
    busy = false;
  }
  const ov0 = window.openVaultView; // вход в сейф
  if (typeof ov0 === "function") window.openVaultView = function () { const r = ov0.apply(this, arguments); setTimeout(() => check(), 1500); return r; };
  document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
  { const S = shop(); if (S && S.addListener) S.addListener("changed", e => { if (e && e.jws) txSet([...txGet(), e.jws]); check(true); }); }

  // ---------- экран ----------
  let sheet = null, items = [], pick = "", wait = false, note = "";
  const goods = async () => { const S = shop(); if (!S) return []; try { const r = (await S.products({ ids: IDS })).items || []; return IDS.map(i => r.find(x => x.id === i)).filter(Boolean); } catch { return []; } };
  const name = i => i.id === "shut.plus.forever" ? T("Навсегда", "Lifetime") : i.unit === "month" ? T("Месяц", "Monthly") : T("Год", "Yearly");
  const per = i => i.id === "shut.plus.forever" ? T("один платёж", "one payment") : i.unit === "month" ? T("каждый месяц", "per month") : T("каждый год", "per year");
  const link = (u, t) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`;
  function draw() {
    const end = until() - 3 * 864e5 > Date.now() ? until() - 3 * 864e5 : until(); // сервер даёт 3 дня запаса на продление, в дате их не показываем
    const on = active(), forever = until() > Date.UTC(2090, 0, 1), it = items.find(i => i.id === pick);
    const state = forever ? T("Plus подключён навсегда", "Plus is yours for life") : T("Plus действует до ", "Plus is active until ") + new Date(end).toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "long", year: "numeric" });
    // меняем только содержимое: иначе окно каждый раз появлялось бы заново
    if (!sheet.firstChild) sheet.innerHTML = `<div class="cal-pop tg-pop plus-pop" role="dialog" aria-modal="true" aria-label="SHUT Plus"></div>`;
    sheet.firstChild.innerHTML = `
      <div class="cp-top"><span class="cp-grip"></span><button type="button" class="cp-x" data-px aria-label="${T("Закрыть", "Close")}">✕</button></div>
      <h3 class="tg-h">SHUT Plus</h3>
      <p class="tg-p">${on ? esc(state) : T("Дополнительные удобства для тех, кто пользуется SHUT каждый день.", "Extra convenience for everyday use.")}</p>
      <ul class="plus-ul">
        <li><b>${T("Telegram-бот", "Telegram bot")}</b><span>${T("Отправьте боту список, и он появится в Плане", "Send the bot a list and it appears in Plan")}</span></li>
        <li><b>${T("Одноразовые ссылки", "One-time links")}</b><span>${T("Ссылка на запись сгорает после первого открытия", "A shared entry burns after it is opened once")}</span></li>
        <li><b>${T("История заметок", "Note history")}</b><span>${T("50 последних версий вместо 5", "The last 50 versions instead of 5")}</span></li></ul>
      ${on ? "" : items.length ? `<div class="plus-opts" role="radiogroup" aria-label="${T("Вариант оплаты", "Payment option")}">${items.map(i => `<button type="button" role="radio" aria-checked="${i.id === pick}" class="plus-opt${i.id === pick ? " on" : ""}" data-pick="${esc(i.id)}"><b>${name(i)}</b><span>${esc(i.price)}</span><small>${per(i)}</small></button>`).join("")}</div>`
        : `<p class="tg-st">${wait ? T("Загружаю цены…", "Loading prices…") : T("App Store сейчас не отвечает. Попробуйте позже.", "The App Store is not responding. Try again later.")}</p>`}
      <p class="tg-st" role="status">${esc(note)}</p>
      <div class="plus-act">${on ? (forever ? "" : link("https://apps.apple.com/account/subscriptions", T("Управлять подпиской", "Manage subscription"))) : `<button type="button" class="cp-save" data-buy ${wait || !it ? "disabled" : ""}>${wait && items.length ? T("Подождите…", "Please wait…") : T("Купить", "Buy") + (it ? " · " + esc(it.price) : "")}</button><button type="button" class="ghost" data-restore ${wait ? "disabled" : ""}>${T("Восстановить покупки", "Restore purchases")}</button>`}</div>
      <p class="plus-law">${on ? "" : T("Подписка продлевается сама, пока вы её не отмените в настройках App Store, не позже чем за сутки до конца срока. Пароли и записи доступны и без Plus.", "Subscriptions renew automatically until cancelled in App Store settings at least 24 hours before the period ends. Your passwords and entries stay available without Plus.") + " "}${link("https://www.apple.com/legal/internet-services/itunes/dev/stdeula/", T("Условия", "Terms"))} · ${link("https://noname15092025-ctrl.github.io/seif/privacy.html", T("Конфиденциальность", "Privacy"))}</p>`;
  }
  const bodyUntil = jws => { try { const t = JSON.parse(atob(jws.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))); return t.productId === "shut.plus.forever" ? Date.now() + 7 * 864e5 : +t.expiresDate || 0; } catch { return 0; } };
  async function buy() {
    const S = shop(), id = currentId; if (!S || !pick || wait) return;
    wait = true; note = ""; draw();
    try {
      const r = await S.buy({ id: pick });
      if (currentId !== id) { wait = false; return; }
      if (r.state === "pending") note = T("Покупка ждёт подтверждения. Plus включится сам.", "The purchase is awaiting approval. Plus will turn on by itself.");
      else if (r.state === "ok") {
        const c = await claim([r.jws], false);
        if (c.best !== null) save(c.best);
        else if (c.other) note = T("Эта покупка уже привязана к другому сейфу. Нажмите «Восстановить покупки», чтобы перенести её сюда.", "This purchase belongs to another vault. Tap “Restore purchases” to move it here.");
        else { save(bodyUntil(r.jws)); seen.delete(id); } // деньги списаны, а наш сервер недоступен: включаем сразу, подтвердим позже
      }
    } catch { note = T("Покупка не прошла. Деньги не списаны, если App Store не показал подтверждение.", "The purchase did not go through. You were not charged unless the App Store confirmed it."); }
    wait = false; if (sheet) draw(); if (active()) toast(T("SHUT Plus включён", "SHUT Plus is on"));
  }
  async function restore() {
    const S = shop(); if (!S || wait) return; const id = currentId; wait = true; note = ""; draw();
    try {
      const list = (await S.restore()).items || [];
      if (!list.length) note = T("Покупок на этом Apple ID нет.", "No purchases found for this Apple ID.");
      else {
        let c = await claim(list, false);
        if (c.best === null && c.other && await confirmBox(T("Plus привязан к другому сейфу. Перенести его на этот? На прежнем Plus отключится.", "Plus belongs to another vault. Move it here? It will turn off there."), T("Перенести", "Move"))) c = await claim(list, true);
        if (currentId === id) { if (c.best > Date.now()) save(c.best); else if (!c.other) note = c.best === null ? T("Нет связи с сервером. Попробуйте позже.", "No connection to the server. Try later.") : T("Срок подписки закончился.", "The subscription has expired."); }
      }
    } catch { note = ""; } // человек закрыл окно входа в Apple ID
    wait = false; if (sheet) draw(); if (active()) toast(T("SHUT Plus включён", "SHUT Plus is on"));
  }
  window.plusSheet = async () => {
    if (sheet || !(shop() || active())) return;
    sheet = document.createElement("div"); sheet.className = "cal-pop-ov"; note = ""; wait = !active(); items = [];
    const me = sheet;
    sheet.onclick = e => {
      if (e.target === me || e.target.closest("[data-px]")) { me.remove(); sheet = null; return; }
      const p = e.target.closest("[data-pick]"); if (p && !wait) { pick = p.dataset.pick; draw(); return; }
      if (e.target.closest("[data-buy]")) buy(); else if (e.target.closest("[data-restore]")) restore();
    };
    // окно закрыли кнопкой «Назад» или блокировкой сейфа
    new MutationObserver((_, o) => { if (!me.isConnected) { o.disconnect(); if (sheet === me) sheet = null; } }).observe(document.body, { childList: true });
    draw(); document.body.appendChild(sheet);
    if (!active()) { const g = await goods(); if (sheet !== me) return; items = g; pick = (g[0] || {}).id || ""; wait = false; draw(); }
  };
  window.plusShown = () => !!shop() || active(); // показывать ли строку «SHUT Plus» в профиле
})();
