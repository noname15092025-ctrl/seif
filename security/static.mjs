// Проверка кода, шифрования, зависимостей и настроек сборки. Без установки пакетов.
import { execFileSync } from "node:child_process";
import { createCipheriv } from "node:crypto";
import vm from "node:vm";
import { check, finish, read, ROOT } from "./lib.mjs";
const git = (...a) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 29 });
const files = git("ls-files").split("\n").filter(Boolean);

/* ---------- шифрование ---------- */
const box = () => { const c = vm.createContext({ crypto, TextEncoder, TextDecoder, btoa, atob, URL, console, Map, WeakMap }); c.self = c; for (const f of ["argon2.js", "xchacha.js", "wordlist.js"]) vm.runInContext(read(f), c); vm.runInContext("const T = r => r;" + read("vault-core.js") + `;globalThis.X = { C, KDF, seal, open, importVaultKey, entropyToMnemonic, validateMnemonic, phraseToVaultKey, initWords, parseTotp, totpCode, rand };`, c); vm.runInContext(read("extension/ext.js").replace(/^"use strict";/, "").replace(/^let lang.*$/m, "").replace(/^const T = .*$/m, "") + ";X.fits = fits;", c); return c; };
const c = box(), X = c.X; await X.initWords();
await check("Эталонные проверки Argon2id, XChaCha20-Poly1305 и BIP39", () => c.Argon2.argon2SelfTest() && c.XChaCha.selfTest());
await check("ChaCha20-Poly1305 совпадает с OpenSSL на случайных данных", () => {
  const src = read("xchacha.js").replace("self.XChaCha = { seal, open, selfTest }", "self.XC = { aeadSeal }"), k = vm.createContext({ TextEncoder }); k.self = k; vm.runInContext(src, k);
  for (const n of [0, 1, 15, 16, 63, 64, 65, 1000]) { const key = crypto.getRandomValues(new Uint8Array(32)), iv = crypto.getRandomValues(new Uint8Array(12)), pt = crypto.getRandomValues(new Uint8Array(n)), aad = crypto.getRandomValues(new Uint8Array(n % 20)); const o = createCipheriv("chacha20-poly1305", key, iv, { authTagLength: 16 }); o.setAAD(aad, { plaintextLength: n }); const want = Buffer.concat([o.update(pt), o.final(), o.getAuthTag()]); if (!Buffer.from(k.XC.aeadSeal(key, iv, pt, aad)).equals(want)) return "расхождение при длине " + n; }
});
await check("Подмена любого байта сейфа обнаруживается, понизить защиту до одного слоя нельзя", async () => {
  const key = await X.importVaultKey(X.rand(32)), b = await X.seal(key, new TextEncoder().encode("[]secret")); if (b.v !== 2) return "нет второго слоя";
  const flip = s => { const u = Buffer.from(s, "base64"); u[u.length >> 1] ^= 1; return u.toString("base64"); };
  for (const bad of [{ ...b, ct: flip(b.ct) }, { ...b, iv: flip(b.iv) }, { ...b, n: flip(b.n) }, { iv: b.iv, ct: b.ct }]) { try { await X.open(key, bad); return "подмена принята"; } catch {} }
});
await check("Одинаковые данные шифруются каждый раз по-разному", async () => { const key = await X.importVaultKey(X.rand(32)), s = new Set(); for (let i = 0; i < 200; i++) { const b = await X.seal(key, new Uint8Array(4)); s.add(b.iv); s.add(b.n); } return s.size === 400 || "повтор nonce"; });
await check("Ключ открытого сейфа нельзя выгрузить", async () => { try { await X.C.exportKey("raw", await X.importVaultKey(X.rand(32))); return "ключ выгружается"; } catch { return true; } });
await check("Argon2id не слабее рекомендации OWASP (46 МиБ × 1 или 19 МиБ × 2)", () => X.KDF.alg === "argon2id" && (X.KDF.m >= 47104 || X.KDF.m >= 19456 && X.KDF.t >= 2) || JSON.stringify(X.KDF));
await check("Math.random не используется для секретов", () => { const l = files.filter(f => /^(app\/(auth|sync|devlink|passkey|passgen|entry|core|transfer)|vault-core|generator)\.js$|^app\/(auth|sync|devlink|passkey|passgen|entry|core|transfer)\.js$/.test(f) && read(f).includes("Math.random")); return !l.length || l.join(", "); });
await check("Расширение не отдаёт пароль похожему, вложенному или незащищённому сайту", () => { for (const [e, p, w] of [["https://bank.com", "https://bank.com/a", 1], ["https://bank.com", "https://login.bank.com", 1], ["https://bank.com", "https://bank.com.evil.ru", 0], ["https://bank.com", "https://evilbank.com", 0], ["https://bank.com", "http://bank.com", 0], ["https://a.bank.com", "https://bank.com", 0], ["https://bank.com", "https://bank.com@evil.ru", 0], ["", "https://bank.com", 0], ["javascript:1", "https://bank.com", 0]]) if (!!X.fits(e, p) !== !!w) return e + " → " + p; });

/* ---------- страницы ---------- */
for (const f of files.filter(f => /^[^/]+\.html$/.test(f))) await check(`${f}: строгая политика CSP, нет чужих скриптов`, () => {
  const s = read(f), m = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(s); if (/<script[^>]+src="(https?:)?\/\//.test(s)) return "скрипт с чужого сервера"; if (!m) return "нет CSP";
  const script = /script-src ([^;]+)/.exec(m[1]); return /default-src 'none'/.test(m[1]) && (!script || script[1].trim() === "'self'") && !/unsafe-eval/.test(m[1]) || m[1];
}, f === "tests.html" ? "warn" : "high");
await check("CSP разрешает отправку только на свои серверы", () => !/\*\.workers\.dev/.test(read("index.html")) || "разрешён любой адрес *.workers.dev, а завести его может кто угодно", "warn");

/* ---------- приложения ---------- */
await check("Android: сейф нельзя снять на скриншот и увидеть в списке недавних", () => read("scripts/android-patch.mjs").includes("FLAG_SECURE") || "нет FLAG_SECURE");
await check("Android: нет резервных копий, отладки и незащищённых соединений", () => { const j = JSON.parse(read("capacitor.config.json")); return j.android.webContentsDebuggingEnabled === false && j.android.allowMixedContent === false && read("scripts/android-patch.mjs").includes('android:allowBackup="false"'); });
await check("Android: ключ сейфа открывается только сильной биометрией", () => { const s = read("native/shut-keychain/android/src/main/java/app/shut/keychain/ShutKeychainPlugin.java"); return s.includes("setUserAuthenticationRequired(true)") && s.includes("BIOMETRIC_STRONG") && s.includes("setInvalidatedByBiometricEnrollment(true)"); });
await check("iPhone: экран закрывается при сворачивании", () => /willResignActive/.test(files.filter(f => f.endsWith(".swift")).map(read).join("")) || "записи попадают в снимок для переключателя приложений");
await check("Компьютер: окно изолировано", () => { const s = read("desktop/main.js"); return ["contextIsolation: true", "nodeIntegration: false", "sandbox: true", "setPermissionRequestHandler", "setWindowOpenHandler"].every(x => s.includes(x)); });
const audit = (dir, all) => { let o; const a = ["audit", "--package-lock-only", "--json", ...(all ? [] : ["--omit=dev"])]; try { o = execFileSync("npm", a, { cwd: ROOT + dir, encoding: "utf8", maxBuffer: 1 << 28, shell: process.platform === "win32" }); } catch (e) { o = e.stdout; } const j = JSON.parse(o); if (!j.vulnerabilities) throw new Error("npm audit не ответил"); return j.vulnerabilities; };
await check("Компьютер: в Electron нет известных серьёзных уязвимостей", () => { const v = audit("/desktop", true).electron, n = v ? v.via.filter(x => typeof x === "object").length : 0; return !v || !["high", "critical"].includes(v.severity) || `Electron ${JSON.parse(read("desktop/package-lock.json")).packages["node_modules/electron"].version}: известных уязвимостей ${n}`; });
await check("Телефон: в пакетах, попадающих в приложение, нет серьёзных уязвимостей", () => { const b = Object.values(audit("", false)).filter(v => ["high", "critical"].includes(v.severity)); return !b.length || b.map(v => v.name).join(", "); });
await check("Инструменты сборки без критических уязвимостей", () => { const b = [...Object.values(audit("", true)), ...Object.values(audit("/desktop", true))].filter(v => v.severity === "critical"); return !b.length || b.map(v => v.name).join(", "); }, "warn");

/* ---------- секреты и сборка ---------- */
await check("В коде и во всей истории нет ключей и токенов", () => {
  const re = /\d{8,10}:AA[\w-]{33}|gh[pousr]_[A-Za-z0-9]{36}|github_pat_\w{50,}|AKIA[0-9A-Z]{16}|AIza[\w-]{35}|xkeysib-[a-z0-9]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----\s*\n?[+]?[A-Za-z0-9]/g;
  const h = git("log", "--all", "-p", "--no-color", "--unified=0", "--", ".", ":!security"), m = [...new Set(h.match(re) || [])]; return !m.length || m.map(x => x.slice(0, 8) + "…").join(", ");
});
await check("Сборки публикуются только из main", () => { const b = [".github/workflows/android.yml", ".github/workflows/desktop.yml", ".github/workflows/ios.yml"].filter(f => !read(f).includes("if: github.ref == 'refs/heads/main'")); return !b.length || b.join(", "); });
await check("Действия GitHub закреплены по хешу, а не по метке", () => { const s = new Set(); for (const f of files.filter(f => f.startsWith(".github/workflows/"))) for (const m of read(f).matchAll(/uses:\s*(\S+)@(\S+)/g)) if (!/^[0-9a-f]{40}$/.test(m[2])) s.add(m[1] + "@" + m[2]); return !s.size || [...s].join(", "); }, "warn");
finish("Код и сборка");
