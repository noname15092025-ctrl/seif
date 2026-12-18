/* SHUT — Telegram-бот «Входящие».
   Пересылаете боту список дел или покупок → бот кладёт его в «ящик» на сервере синхронизации, зашифровав ключом этого сейфа
   (ключ ящика выводится из ключа сейфа через HKDF — одинаковый на всех ваших устройствах, сам ключ сейфа никуда не уходит).
   Приложение при синхронизации забирает ящик, расшифровывает и добавляет задачи в План, а покупки — заметкой-чеклистом. */
(() => {
  // бот живёт в D1-воркере; если в настройках указан только другой сервер — всё равно идём в D1
  const TG_D1 = "https://vault-sync-d1.noname15092025.workers.dev";
  const TGURL = () => { const u = typeof syncUrls === "function" ? syncUrls() : []; return u.find(x => /d1/.test(x)) || TG_D1; };
  // положить копию сейфа (шифротекст) на D1, чтобы сервер бота узнал владельца
  async function seedD1() { const s = store.get(); if (!s || !s.vault) return; const v = Math.max(Date.now(), (+s.syncV || 0) + 1); await fetch(TGURL() + "/v?id=" + s.syncId, { method: "PUT", headers: { Authorization: "Bearer " + s.syncAuth, "Content-Type": "application/json" }, body: JSON.stringify({ v, vault: s.vault, name: typeof syncNameEncode === "function" ? await syncNameEncode(s.name) : "" }), referrerPolicy: "no-referrer" }); }
  const creds = () => { try { const s = store.get(); return s && s.syncId && s.syncAuth ? { id: s.syncId, auth: s.syncAuth } : null; } catch { return null; } };
  async function inboxKey() {
    const l2 = typeof L2 !== "undefined" && L2.get(vaultKey); if (!l2) throw new Error("nokey"); // ключ второго слоя (тоже из ключа сейфа); сам ключ сейфа не экспортируется
    const raw = new Uint8Array(l2);
    const hk = await crypto.subtle.importKey("raw", raw, "HKDF", false, ["deriveBits"]);
    const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: new TextEncoder().encode("seif-tg-inbox-v1"), info: new TextEncoder().encode("inbox") }, hk, 256));
    return { b64: b64(bits), key: await crypto.subtle.importKey("raw", bits, "AES-GCM", false, ["decrypt"]) };
  }
  const api = async (path, method, body) => {
    const c = creds(), u = TGURL(); if (!c || !u) throw new Error("nosync");
    const r = await fetch(`${u}${path}?id=${c.id}`, { method: method || "GET", headers: { Authorization: "Bearer " + c.auth, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined, cache: "no-store", referrerPolicy: "no-referrer" });
    if (!r.ok) throw new Error("http " + r.status); return r.json();
  };
  window.shutD1 = { url: TGURL, api, seed: seedD1 }; // нужно письмам гостям (invite.js)
  const fmtDay = () => new Date().toLocaleDateString(typeof lang !== "undefined" && lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "short" });

  // ---------- бесплатный вариант: бот только у тех, кто подключил его раньше ----------
  const LK = () => { const s = store.get(); return s ? "vault.tg." + s.id : null; };
  const lkGet = () => { try { const [on, at] = (localStorage.getItem(LK()) || "").split("|"); return { on: on === "1", at: +at || 0 }; } catch { return { on: false, at: 0 }; } };
  window.tgAllowed = () => !shutFree() || lkGet().on;
  const tgUi = window.tgUi = () => document.querySelectorAll("[data-tg-ui]").forEach(e => { e.hidden = !window.tgAllowed(); });
  let checking = false;
  // Раз в неделю спрашиваем сервер, не подключён ли бот с другого устройства
  async function tgCheck() {
    if (!shutFree() || checking || typeof vaultKey === "undefined" || !vaultKey || !creds()) return;
    const k = LK(); if (Date.now() - lkGet().at < 7 * 864e5) return;
    checking = true;
    try { const on = !!(await api("/tg/link")).linked; localStorage.setItem(k, (on ? "1|" : "0|") + Date.now()); }
    catch (e) { if (/http 4/.test(e.message)) try { localStorage.setItem(k, "0|" + Date.now()); } catch {} } // нет связи — спросим в другой раз
    checking = false; tgUi();
  }

  // ---------- забрать входящие ----------
  let busy = false, last = 0;
  async function tgPull(force) {
    if (busy || typeof vaultKey === "undefined" || !vaultKey || !creds()) return 0;
    if (shutFree()) { await tgCheck(); tgUi(); if (!window.tgAllowed()) return 0; }
    if (!force && Date.now() - last < 20000) return 0;
    busy = true; last = Date.now();
    try {
      const d = await api("/tg/inbox"); const list = (d && d.items) || []; if (!list.length) return 0;
      const { key } = await inboxKey(); const done = []; let added = 0; const now = Date.now();
      for (const it of list) {
        try {
          const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: Uint8Array.from(atob(it.data.iv), c => c.charCodeAt(0)) }, key, Uint8Array.from(atob(it.data.ct), c => c.charCodeAt(0)));
          const m = JSON.parse(new TextDecoder().decode(pt)); const items = (m.items || []).map(s => String(s).slice(0, 200)).filter(Boolean);
          // v288: разделы. Новый раздел начинается со строки с двоеточием («В санте:») или после пустой строки,
          // если в разделе больше одной строки — тогда первая строка и есть название («В аптеке»).
          const raw = (m.items || []).map(s => String(s).slice(0, 200));
          const blocks = [[]]; for (const s of raw) { if (s === "") { if (blocks[blocks.length - 1].length) blocks.push([]); } else blocks[blocks.length - 1].push(s); }
          const groups = [];
          blocks.forEach((b, bi) => {
            let g = null;
            b.forEach((s, i) => {
              const head = /[:：]\s*$/.test(s) || (i === 0 && bi > 0 && b.length > 1);
              if (head) { if (g) groups.push(g); g = { title: s.replace(/[:：]\s*$/, "").trim(), subs: [] }; }
              else { if (!g) g = { title: "", subs: [] }; g.subs.push(s); }
            });
            if (g) groups.push(g);
          });
          for (const gr of groups) {
            if (!gr.subs.length) { if (gr.title) { entries.push({ type: "task", id: b64(rand(9)), title: gr.title, done: false, priority: 0, due: "", created: now, updated: now, src: "tg" }); added += 1; } continue; }
            if (gr.subs.length === 1 && !gr.title) { entries.push({ type: "task", id: b64(rand(9)), title: gr.subs[0], done: false, priority: 0, due: "", created: now, updated: now, src: "tg" }); added += 1; continue; }
            const title = gr.title || (m.mode === "shop" ? T("Покупки", "Shopping") : T("Дела", "To-do")) + " · " + fmtDay();
            entries.push({ type: "task", id: b64(rand(9)), title, done: false, priority: 0, due: "", subs: gr.subs.map(t => ({ t, done: false })), created: now, updated: now, src: "tg" });
            added += 1;
          }
          done.push(it.k);
        } catch { done.push(it.k); } // нечитаемое (старый ключ) — убираем, чтобы не застревало
      }
      if (added) { await persist(); try { renderNav(); render(); } catch {} toastTg(T(`Из Telegram добавлено: ${added}`, `Added from Telegram: ${added}`)); }
      if (done.length) await api("/tg/inbox", "DELETE", { keys: done }).catch(() => {});
      return added;
    } catch { return 0; } finally { busy = false; }
  }
  function toastTg(msg) {
    const t = document.createElement("div"); t.className = "tg-toast"; t.textContent = msg; document.body.appendChild(t);
    requestAnimationFrame(() => t.classList.add("on")); setTimeout(() => { t.classList.remove("on"); setTimeout(() => t.remove(), 300); }, 2600);
  }
  window.tgPull = tgPull;
  // после каждой синхронизации, при возврате в приложение и раз в минуту
  if (typeof window.syncPull === "function") { const sp = window.syncPull; window.syncPull = async function () { const r = await sp.apply(this, arguments); tgPull(); return r; }; }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) tgPull(); });
  setInterval(() => { if (!document.hidden) tgPull(); }, 60000);
  setTimeout(() => tgPull(true), 4000);

  // ---------- окно подключения ----------
  async function tgSheet() {
    const ov = document.createElement("div"); ov.className = "cal-pop-ov";
    ov.innerHTML = `<div class="cal-pop tg-pop" role="dialog" aria-modal="true">
      <div class="cp-top"><span class="cp-grip"></span><button type="button" class="cp-x" data-tg-x aria-label="${T("Закрыть", "Close")}">✕</button></div>
      <h3 class="tg-h">${T("Telegram-бот", "Telegram bot")}</h3>
      <p class="tg-p">${T("Пересылайте боту списки — они появятся в SHUT на всех устройствах и на сайте.", "Forward lists to the bot — they appear in SHUT on all your devices and the website.")}</p>
      <ul class="tg-ul"><li>${T("Каждый пункт — с новой строки. Список придёт задачей в План, строки станут подзадачами.", "One item per line. A list arrives as a task in Plan, lines become subtasks.")}</li>
        <li>${T("Разделы: строка с двоеточием («В аптеке:») или пустая строка начинает новую задачу.", "Sections: a line ending with a colon or a blank line starts a new task.")}</li>
        <li>${T("Подключится тот Telegram, где вы нажмёте «Старт». Ссылка одноразовая, действует 15 минут.", "The Telegram account that presses Start gets linked. The link is single-use, valid 15 minutes.")}</li></ul>
      <p class="tg-warn">${T("Бот видит текст, который вы ему отправляете, поэтому пароли туда не пересылайте. Сейф и его ключ бот не видит.", "The bot sees the text you send it, so don't send passwords. The bot never sees your vault or its key.")}</p>
      <p class="tg-st" data-tg-st>${T("Проверяю…", "Checking…")}</p>
      <div class="cp-actions"><span></span><button type="button" class="ghost" data-tg-off hidden>${T("Отключить", "Disconnect")}</button><button type="button" class="cp-save" data-tg-on>${T("Подключить", "Connect")}</button></div></div>`;
    document.body.appendChild(ov);
    const st = ov.querySelector("[data-tg-st]"), on = ov.querySelector("[data-tg-on]"), off = ov.querySelector("[data-tg-off]");
    const close = () => ov.remove();
    ov.addEventListener("click", e => { if (e.target === ov || e.target.closest("[data-tg-x]")) close(); });
    let info = { bot: "", on: false };
    const refresh = async () => {
      if (!creds()) { st.textContent = T("Сначала нужна синхронизация (она включена по умолчанию).", "Sync is required first."); on.disabled = true; return; }
      try { info = await (await fetch(TGURL() + "/tg/info", { cache: "no-store" })).json(); } catch { st.textContent = T("Нет связи с сервером.", "No connection."); return; }
      if (!info.on || !info.bot) { st.textContent = T("Бот на сервере ещё не настроен.", "The bot isn't configured on the server yet."); on.disabled = true; return; }
      let linked = false; try { linked = (await api("/tg/link")).linked; } catch {}
      st.textContent = linked ? T(`Подключено к @${info.bot}`, `Connected to @${info.bot}`) : T(`Бот: @${info.bot}`, `Bot: @${info.bot}`);
      on.textContent = linked ? T("Открыть бота", "Open bot") : T("Подключить", "Connect"); on.dataset.linked = linked ? "1" : ""; off.hidden = !linked;
    };
    on.onclick = async () => {
      if (on.dataset.linked) { openExternal(`https://t.me/${info.bot}`); return; } // не window.open: его перекрывает функция расшифровки open()
      on.disabled = true;
      let why = "";
      try {
        const code = b64(rand(18)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        const { b64: key } = await inboxKey();
        try { await api("/tg/link", "PUT", { code, key }); }
        catch (e) {
          why = e.message;
          // сейфа ещё нет на этом сервере (или он старее) — отправляем и пробуем снова
          if (/403|404/.test(why)) { await seedD1().catch(() => {}); await api("/tg/link", "PUT", { code, key }); why = ""; }
          else throw e;
        }
        const url = `https://t.me/${info.bot}?start=${code}`;
        // сама ссылка — по нажатию пользователя, её не заблокируют
        const a = document.createElement("a"); a.href = url; a.target = "_blank"; a.rel = "noopener"; a.className = "cp-save tg-open"; a.textContent = T("Открыть Telegram", "Open Telegram"); on.replaceWith(a);
        st.textContent = T("Нажмите «Открыть Telegram», затем «Старт» — и можно присылать списки.", "Tap “Open Telegram”, then “Start” — and send lists.");
        setTimeout(refresh, 8000);
      } catch (e) {
        st.textContent = T("Не получилось подключить", "Couldn't connect") + " (" + (why || e.message || "?") + "). " + T("Попробуйте ещё раз.", "Try again.");
      }
      on.disabled = false;
    };
    off.onclick = async () => { try { await api("/tg/link", "DELETE"); } catch {} refresh(); };
    refresh();
  }
  window.tgSheet = tgSheet;

  // кнопка в Настройках (сайт и все платформы)
  const set = document.getElementById("v-settings");
  const anchor = set && [...set.querySelectorAll("h3")].find(h => /Подключить другое устройство|Link another device/.test(h.textContent));
  if (anchor) {
    const h = document.createElement("h3"); h.textContent = T("Telegram-бот", "Telegram bot");
    const p = document.createElement("p"); p.className = "muted small"; p.textContent = T("Пересылайте боту списки дел и покупок — они появятся здесь.", "Forward to-do and shopping lists to the bot — they appear here.");
    const row = document.createElement("div"); row.className = "btn-row";
    const b = document.createElement("button"); b.className = "ghost"; b.type = "button"; b.textContent = T("Настроить бота", "Set up bot"); b.onclick = tgSheet;
    row.appendChild(b); [h, p, row].forEach(e => e.setAttribute("data-tg-ui", "")); anchor.before(h, p, row);
  }
  tgUi();
})();
