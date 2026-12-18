"use strict";
/* Демо-сейф: index.html?demo=1. Всё живёт в памяти вкладки: настоящее хранилище браузера и сервер не затрагиваются,
   поэтому демо не видит сейфы пользователя и не оставляет следов. Подключается раньше остальных скриптов. */
(() => {
  if (!/[?&]demo=1\b/.test(location.search) || window.Capacitor) return;
  const mem = init => { const m = new Map(Object.entries(init)); return { getItem: k => m.has(String(k)) ? m.get(String(k)) : null, setItem: (k, v) => { m.set(String(k), String(v)); }, removeItem: k => { m.delete(String(k)); }, clear: () => m.clear(), key: i => [...m.keys()][i] ?? null, get length() { return m.size; } }; };
  const keep = {}; for (const k of ["vault.lang", "vault.theme"]) try { const v = localStorage.getItem(k); if (v) keep[k] = v; } catch {}
  const put = (n, v) => { Object.defineProperty(window, n, { value: v, configurable: true }); if (window[n] !== v) throw new Error("demo storage"); };
  put("localStorage", mem({ ...keep, "vault.tour": "1", "vault.autolock": "0" })); put("sessionStorage", mem({}));
  const net = window.fetch.bind(window);
  window.fetch = (u, o) => { const s = String(u && u.url || u); return /^https?:/.test(s) && new URL(s).origin !== location.origin && !/^https:\/\/api\.pwnedpasswords\.com\//.test(s) ? Promise.resolve(new Response("{}", { status: /\/v\?/.test(s) ? (o && o.method === "PUT" ? 200 : 404) : 503 })) : net(u, o); };
  window.SHUT_DEMO = true;

  function seed() {
    const now = Date.now(), D = 864e5, day = n => { const d = new Date(now + n * D); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
    const e = (type, title, x, age) => ({ type, title, id: b64(rand(9)), created: now - (age || 3) * D, updated: now - (age || 3) * D, pwChanged: now - (age || 3) * D, ...x });
    const ev = (title, n, a, b, x) => e("event", title, { allDay: false, start: day(n) + "T" + a, end: day(n) + "T" + b, repeat: "none", remind: -1, color: 0, ...x });
    return [
      e("login", T("Почта", "Email"), { login: "anna@example.com", url: "https://mail.example.com", pass: genPassword({ mode: "chars", len: 20, up: 1, low: 1, dig: 1, sym: 1 }), totp: "JBSWY3DPEHPK3PXP", category: T("Личное", "Personal"), fav: true }),
      e("login", T("Интернет-магазин", "Online store"), { login: "anna@example.com", url: "https://shop.example.com", pass: "anna2020", category: T("Покупки", "Shopping") }, 500),
      e("login", T("Форум", "Forum"), { login: "anna", url: "https://forum.example.com", pass: "anna2020" }, 420),
      e("login", T("Кинотеатр", "Streaming"), { login: "anna@example.com", url: "https://video.example.com", pass: genPassword({ mode: "words", len: 25 }), category: T("Личное", "Personal") }),
      e("wifi", T("Домашний Wi-Fi", "Home Wi-Fi"), { pass: "demo-wifi-2026" }),
      e("card", T("Карта для покупок", "Shopping card"), { login: "ANNA DEMO", number: "4242 4242 4242 4242", exp: "12/30", cvv: "123" }),
      e("task", T("Купить продукты", "Buy groceries"), { done: false, priority: 2, due: day(0), subs: [{ t: T("Молоко", "Milk"), done: true }, { t: T("Хлеб", "Bread"), done: false }] }),
      e("task", T("Оплатить интернет", "Pay the internet bill"), { done: false, priority: 0, due: day(1), repeat: "monthly" }),
      e("task", T("Позвонить маме", "Call mum"), { done: false, priority: 0, due: day(2) }),
      ev(T("Стоматолог", "Dentist"), 0, "18:00", "19:00"), ev(T("Встреча с командой", "Team meeting"), 1, "11:00", "12:00", { repeat: "weekly" }),
      e("page", T("Отпуск", "Holiday"), { body: T("- [x] Билеты\n- [ ] Отель\n- [ ] Страховка", "- [x] Tickets\n- [ ] Hotel\n- [ ] Insurance") }),
      e("page", T("Рецепт блинов", "Pancake recipe"), { body: T("Мука, молоко, яйца, щепотка соли.", "Flour, milk, eggs, a pinch of salt.") })
    ];
  }
  function bar() {
    const b = document.createElement("div"); b.className = "demo-bar"; b.setAttribute("role", "note");
    b.innerHTML = `<span>${T("Это демо с выдуманными записями, ничего не сохраняется. Пароль: <b>demo</b>", "This is a demo with made-up entries, nothing is saved. Password: <b>demo</b>")}</span><a href="./">${T("Создать свой сейф", "Create my vault")}</a><button type="button" aria-label="${T("Скрыть", "Hide")}">✕</button>`;
    b.querySelector("button").onclick = () => b.remove(); document.body.appendChild(b);
  }
  addEventListener("DOMContentLoaded", async () => {
    window.SHUT_FREE = false; // в демо показываем и возможности Plus
    try {
      for (let i = 0; i < 200 && (!WORDS || !document.getElementById("v-loading") || !document.getElementById("v-loading").classList.contains("hidden")); i++) await new Promise(r => setTimeout(r, 50));
      const key = await phraseToVaultKey(await entropyToMnemonic(rand(16)));
      await setupDevice(key, "demo", null, T("Анна", "Anna"));
      const raw = new Uint8Array(await C.exportKey("raw", key)); vaultKey = await importVaultKey(raw); raw.fill(0);
      localStorage.setItem("vault.backup." + store.get().id, String(Date.now())); // без напоминания о копии
      entries = seed().map(migrateEntry); await persist(); openVaultView(); bar();
    } catch (err) { console.error(err); location.replace("./"); }
  });
})();
