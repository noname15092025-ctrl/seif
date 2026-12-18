// Собирает веб-папку www/ для Capacitor из статических файлов сайта.
// Копирует только то, что реально нужно приложению — без .git, md-инструкций,
// кода воркеров Cloudflare и самих скриптов сборки.
import { cp, rm, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const out = join(root, "www");

// Явный список файлов и папок приложения.
const INCLUDE = [
  "index.html",
  "s.html",
  "s.js",
  "plan.js",
  "vault-core.js",
  "app.js",
  "md.js",
  "merge.js",
  "qr.js",
  "loyalty.js",
  "calendar.js",
  "datepicker.js",
  "passkey.js",
  "notes-plus.js",
  "tasks-plus.js",
  "ux-plus.js",
  "devlink.js",
  "app-mode.js",
  "tg-inbox.js",
  "plus.js",
  "limits.js",
  "date-ico.svg",
  "check-ico.svg",
  "time-ico.svg",
  "vendor",
  "style.css",
  "g2.css",
  "sw.js",
  "site",
  "demo.js",
  "invite.js",
  "page.js",
  "generator.html",
  "generator.js",
  "security.html",
  "help.html",
  "help.js",
  "help.css",
  "privacy.html",
  "manifest.webmanifest",
  "argon2.js",
  "xchacha.js",
  "argon2-worker.js",
  "wordlist.js",
  "fonts",
  "icon.svg",
  "shield.svg",
  "icon-192.png",
  "icon-512.png",
  "apple-touch-icon.png",
];

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

for (const name of INCLUDE) {
  const src = join(root, name);
  if (!existsSync(src)) {
    console.warn("пропускаю (нет файла):", name);
    continue;
  }
  await cp(src, join(out, name), { recursive: true });
}

// Экран покупки Plus (см. plan.js)
if (process.env.SHUT_PLUS === "1") {
  const p = join(out, "plan.js"), s = await readFile(p, "utf8"), f = s.replace("window.SHUT_PLUS = false;", "window.SHUT_PLUS = true;");
  if (f === s) { console.error("plan.js: не найдена строка SHUT_PLUS"); process.exit(1); }
  await writeFile(p, f);
  console.log("с покупкой Plus");
}

const copied = await readdir(out);
console.log("www/ собрана, файлов:", copied.length);
console.log(copied.join("  "));
