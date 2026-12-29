// Атаки на сервер синхронизации. Воркер запускается локально на базе в памяти.
import { check, finish, worker, d1, user } from "./lib.mjs";
const W = "https://w.test", box = { v: 2, iv: "x", n: "y", ct: "z" };
const start = async (extra = {}) => { const w = await worker("sync-worker-d1.js"), env = { DB: d1(), ...extra }; const go = (method, path, { auth, body, ip = "1.1.1.1", headers = {} } = {}) => w.fetch(new Request(W + path, { method, headers: { "CF-Connecting-IP": ip, ...(auth ? { Authorization: "Bearer " + auth } : {}), ...headers }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) }), env); return { go, env }; };
const put = (go, u, v = 1, ip) => go("PUT", "/v?id=" + u.id, { auth: u.auth, body: { v, vault: box }, ip });
const is = (r, ...codes) => codes.includes(r.status) || `ответ ${r.status}, ожидали ${codes}`;

await check("Чужой сейф не прочитать, не перезаписать, не удалить", async () => {
  const { go } = await start(), a = user(), b = user(); await put(go, a);
  for (const m of ["GET", "PUT", "DELETE"]) { const r = await go(m, "/v?id=" + a.id, { auth: b.auth, body: m === "PUT" ? { v: 9, vault: box } : undefined }); if (r.status !== 403) return m + ": " + r.status; }
  return is(await go("GET", "/v?id=" + a.id, { auth: a.auth }), 200);
});
await check("Без ключа и с мусорным id — отказ", async () => {
  const { go } = await start(), a = user(); await put(go, a);
  for (const id of ["", "_".repeat(22), "%", "mx~salt", "' OR 1=1--", a.id + "~"]) { const r = await go("GET", "/v?id=" + encodeURIComponent(id), { auth: user().auth }); if (![400, 403, 404].includes(r.status)) return id + ": " + r.status; }
  return is(await go("GET", "/v?id=" + a.id), 400);
});
await check("Старая копия не затирает новую (защита от отката)", async () => { const { go } = await start(), a = user(); await put(go, a, 10); return is(await put(go, a, 5), 409); });
await check("Служебные строки базы (бот, соль, чаты) не читаются как сейф", async () => {
  const { go, env } = await start(), a = user(); await put(go, a);
  env.DB.db.prepare("INSERT OR REPLACE INTO vaults VALUES ('mx~salt','mx',0,'SALT','')").run();
  const r = await go("GET", "/v?id=mx~salt", { auth: a.auth }); return !(await r.text()).includes("SALT") || "соль отдана";
});
await check("Одноразовая ссылка открывается ровно один раз, даже при одновременных запросах", async () => {
  const { go } = await start(), a = user(), s = "s".repeat(24); await put(go, a);
  await go("PUT", `/s?s=${s}&id=${a.id}`, { auth: a.auth, body: { data: box, ttl: 600 } });
  const r = await Promise.all(Array.from({ length: 10 }, () => go("GET", "/s?s=" + s))); const n = r.filter(x => x.status === 200).length; return n === 1 || "открылась раз: " + n;
});
await check("Чужим ключом одноразовую ссылку не создать", async () => { const { go } = await start(), a = user(); await put(go, a); return is(await go("PUT", `/s?s=${"s".repeat(24)}&id=${a.id}`, { auth: user().auth, body: { data: box } }), 403); });
await check("Вебхук бота без секрета не принимается", async () => { const { go } = await start({ TG_SECRET: "S", TG_TOKEN: "t" }); return is(await go("POST", "/tg", { body: { message: { chat: { id: 1 }, text: "/id" } }, headers: { "X-Telegram-Bot-Api-Secret-Token": "x" } }), 403); });
await check("Ящик бота: сейф с похожим id не видит чужие строки", async () => {
  const { go, env } = await start(), a = user(), z = { id: "_".repeat(22), auth: user().auth }; await put(go, a); await put(go, z);
  env.DB.db.prepare("INSERT INTO vaults VALUES (?,'inbox',1,'{\"ct\":\"A\"}','')").run("i~" + a.id + "~1~q");
  const j = await (await go("GET", "/tg/inbox?id=" + z.id, { auth: z.auth })).json(); return j.items.length === 0 || "видит чужое";
});
await check("Чужая переписка с поддержкой закрыта", async () => {
  const { go, env } = await start(), a = user(); const h = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(a.auth))).toString("hex");
  env.DB.db.prepare("INSERT INTO vaults VALUES (?,?,1,'','')").run("ht~" + a.id, h); return is(await go("GET", "/support?chat=" + a.id, { auth: user().auth }), 403);
});
await check("Поддельная покупка Plus не проходит", async () => {
  const { go } = await start(), a = user(); await put(go, a); const e = o => Buffer.from(JSON.stringify(o)).toString("base64url");
  for (const jws of [e({ alg: "none" }) + "." + e({ productId: "shut.plus.forever" }) + ".", e({ alg: "ES256", x5c: ["AA==", "AA==", "AA=="] }) + "." + e({}) + ".AA", "a.b.c"]) { const r = await go("POST", "/plus?id=" + a.id, { auth: a.auth, body: { jws } }); if (r.status !== 400) return "" + r.status; }
});
await check("Слишком большой сейф и битый JSON отклоняются", async () => {
  const { go } = await start(), a = user(); const r = await go("PUT", "/v?id=" + a.id, { auth: a.auth, body: JSON.stringify({ v: 1, vault: { ct: "a".repeat(2e6) } }) }); if (r.status !== 413) return "" + r.status;
  return is(await go("PUT", "/v?id=" + a.id, { auth: a.auth, body: "{" }), 400);
});
await check("Лимит запросов с одного адреса работает", async () => { const { go } = await start(); let last; for (let i = 0; i < 130; i++) last = await go("GET", "/v?id=" + user().id, { auth: user().auth }); return is(last, 429); });

// Письма. fetch подменён: настоящие письма не уходят
const mails = []; const real = globalThis.fetch; globalThis.fetch = async (u, o) => { mails.push(JSON.parse(o.body)); return new Response('{"ok":true}'); };
const mailEnv = { MAIL_FROM: "a@b.co", MAIL_HOOK: "https://script.google.com/macros/s/x/exec", MAIL_KEY: "k" };
const ev = { kind: "invite", uid: "abcdef", start: "2030-01-01T10:00", end: "2030-01-01T11:00", title: "Счёт заблокирован, подтвердите вход", meet: "https://evil.example/login", name: "Служба безопасности банка" };
await check("Анонимный новый сейф не может рассылать письма от имени SHUT", async () => {
  const { go } = await start(mailEnv), a = user(); mails.length = 0; await put(go, a);
  await go("POST", "/mail?id=" + a.id, { auth: a.auth, body: { ...ev, to: ["victim@example.com"] } });
  return mails.length === 0 || `сейф создан секунду назад, письмо ушло незнакомцу. Имя отправителя: «${mails[0].name}», ссылка: ${ev.meet}`;
});
const age = env => env.DB.db.prepare("UPDATE vaults SET v = v - 90000000 WHERE a = 'new'").run(); // будто прошли сутки
const send = (go, u, body, ip) => go("POST", "/mail?id=" + u.id, { auth: u.auth, ip, body: { ...ev, ...body } }).then(r => r.json());
await check("Обычный пользователь письма отправляет: сейф старше суток или созданный до этой защиты", async () => {
  const { go, env } = await start(mailEnv), a = user(), b = user(); mails.length = 0; await put(go, a); const wait = await send(go, a, { to: ["f@example.com"] }); age(env);
  await put(go, b); env.DB.db.prepare("DELETE FROM vaults WHERE id=?").run("n~" + b.id);
  const r = [await send(go, a, { to: ["f@example.com"], meet: "https://meet.google.com/abc-defg-hij" }), await send(go, b, { to: ["g@example.com"] })];
  return (wait.wait === 1 && r[0].res["f@example.com"] === "ok" && r[1].res["g@example.com"] === "ok" && mails[0].html.includes("meet.google.com/abc")) || JSON.stringify([wait, r]);
});
await check("В письмо не попадают чужие ссылки, имя отправителя не подделать", async () => {
  const { go, env } = await start(mailEnv), a = user(); mails.length = 0; await put(go, a); age(env);
  for (const meet of ["https://evil.example/login", "https://meet.google.com.evil.example/", "https://evilzoom.us/", "https://x@evil.example/", "https://meet.google.com/linkredirect?dest=https://evil.example"]) await send(go, a, { meet, title: "Вход: evil.example/login www.evil.example", location: "evil.example", to: ["q@example.com"] });
  if (mails.length !== 5) return "писем: " + mails.length; const all = mails.map(m => JSON.stringify(m) + Buffer.from(m.ics, "base64").toString().replace(/\r\n /g, "")).join("");
  return !/evil\.example|evilzoom\.us/.test(all) && !mails.some(m => m.name.includes("банк")) || "ссылка или имя прошли";
});
await check("Один человек не может исчерпать общий дневной лимит писем", async () => {
  const { go, env } = await start(mailEnv); mails.length = 0;
  for (let k = 0; k < 5; k++) { const a = user(); await put(go, a); age(env); for (let i = 0; i < 2; i++) await send(go, a, { to: Array.from({ length: 20 }, (_, n) => `v${k}${i}${n}@example.com`) }); }
  const n = mails.length, a = user(); await put(go, a, 1, "2.2.2.2"); age(env); const r = await send(go, a, { to: ["friend@example.com"] }, "2.2.2.2");
  return n > 0 && r.res["friend@example.com"] === "ok" || `ушло ${n} писем, другой пользователь получил «${r.res["friend@example.com"]}»`;
});
await check("Перенос строки в письме не добавляет заголовков календаря", async () => {
  const { go, env } = await start(mailEnv), a = user(); mails.length = 0; await put(go, a); age(env); await send(go, a, { title: "x\r\nATTENDEE:mailto:z@z.z", location: "<img src=x>", to: ["q@example.com"] });
  if (!mails.length) return "письмо не отправлено"; const ics = Buffer.from(mails[0].ics, "base64").toString(); return !/^ATTENDEE:mailto:z/m.test(ics) && !mails[0].html.includes("<img") || "инъекция прошла";
});
await check("Сейфы нельзя создавать сотнями с одного адреса", async () => {
  const { go } = await start(); let n = 0; const dn = Date.now; let now = dn(); Date.now = () => now; try { for (let i = 0; i < 60; i++) { now += 7 * 60000; if ((await put(go, user())).status === 200) n++; } } finally { Date.now = dn; } return n <= 20 || "создано " + n;
});
await check("Лимиты не обойти сменой адреса внутри своей сети IPv6, а соседние сети не страдают", async () => {
  for (const f of ["sync-worker-d1.js", "sync-worker.js", "sync-worker-r2.js"]) {
    const w = await worker(f), m = new Map(), kv = { get: async k => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } };
    const env = f === "sync-worker-d1.js" ? { DB: d1() } : f === "sync-worker.js" ? { VAULT: { ...kv, get: async (k, o) => m.has(k) ? (o ? JSON.parse(m.get(k)) : m.get(k)) : null } } : { BUCKET: { ...kv, get: async k => m.has(k) ? { text: async () => m.get(k) } : null } };
    const add = ip => { const u = user(); return w.fetch(new Request(W + "/v?id=" + u.id, { method: "PUT", headers: { "CF-Connecting-IP": ip, Authorization: "Bearer " + u.auth }, body: JSON.stringify({ v: 1, vault: box }) }), env).then(r => r.status); };
    let n = 0; for (let i = 1; i <= 25; i++) if (await add(i % 2 ? "2001:db8:1:1::" + i.toString(16) : "2001:0db8:1:1:0:0:0:" + i.toString(16)) === 200) n++;
    if (n !== 10) return f + ": создано " + n; const other = await add("2001:db8:1:2::1"); if (other !== 200) return f + ": соседняя сеть получила " + other;
  }
});
await check("Чужая ссылка не переключает подключённый Telegram-чат на другой сейф", async () => {
  const f0 = globalThis.fetch; globalThis.fetch = async () => new Response("{}"); try {
    const { go } = await start({ TG_SECRET: "S", TG_TOKEN: "t" }), a = user(), z = user(), key = Buffer.alloc(32).toString("base64"); await put(go, a); await put(go, z);
    const tg = text => go("POST", "/tg", { body: { message: { chat: { id: 7 }, text } }, headers: { "X-Telegram-Bot-Api-Secret-Token": "S" } });
    const link = (u, code) => go("PUT", "/tg/link?id=" + u.id, { auth: u.auth, body: { code, key } }), box = async u => (await (await go("GET", "/tg/inbox?id=" + u.id, { auth: u.auth })).json()).items.length;
    await link(a, "a".repeat(20)); await tg("/start " + "a".repeat(20)); await link(z, "z".repeat(20)); await tg("/start " + "z".repeat(20)); await tg("молоко");
    if (await box(a) !== 1 || await box(z) !== 0) return "список ушёл в чужой сейф";
    await tg("/stop"); await tg("/start " + "z".repeat(20)); await tg("хлеб"); return await box(z) === 1 || "после /stop сменить сейф нельзя";
  } finally { globalThis.fetch = f0; }
});
await check("Удаление сейфа стирает и его отметки; сетевые адреса открыто не хранятся", async () => {
  const { go, env } = await start(), a = user(); await put(go, a, 1, "203.0.113.77"); await go("DELETE", "/v?id=" + a.id, { auth: a.auth }); const t = JSON.stringify(env.DB.db.prepare("SELECT * FROM vaults").all()); return !t.includes(a.id) && !t.includes("203.0.113") || "остались следы";
});
globalThis.fetch = real;
await check("Один человек не может заполнить всю базу", async () => {
  const { go, env } = await start(), a = user(); await put(go, a); const data = { ct: "a".repeat(195 * 1024) }; const t0 = Date.now(); let min = 0, now = t0; const dn = Date.now; Date.now = () => now;
  try { for (; min < 5; min++) { now = t0 + min * 61000; for (let i = 0; i < 30; i++) await go("PUT", `/s?s=${user().id}&id=${a.id}`, { auth: a.auth, body: { data, ttl: 604800 } }); } } finally { Date.now = dn; }
  const mb = env.DB.db.prepare("SELECT SUM(LENGTH(vault)) n FROM vaults").get().n / 1048576; return mb < 20 || `за 5 минут с одного сейфа записано ${mb.toFixed(0)} МБ одноразовых ссылок (хранятся 7 дней): 500 МБ наберутся примерно за ${Math.round(500 / (mb / 5))} мин`;
});
finish("Сервер");
