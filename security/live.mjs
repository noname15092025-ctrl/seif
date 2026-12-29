// Сверка опубликованного с кодом: сайт и APK должны совпадать с веткой main. Только чтение.
import { execFileSync } from "node:child_process";
import { writeFileSync, mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check, finish, ROOT } from "./lib.mjs";
const SITE = "https://noname15092025-ctrl.github.io/seif/", APK = "https://github.com/noname15092025-ctrl/seif/releases/download/android-latest/SHUT.apk", KEY = "40b63f1f1100"; // начало SHA-256 сертификата подписи
const get = async u => { const r = await fetch(u, { cache: "no-store" }); if (!r.ok) throw new Error(u + ": " + r.status); return Buffer.from(await r.arrayBuffer()); };
const files = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(f => /^(app|vendor)\/|^[^/]+\.(js|html)$/.test(f) && !/^(sync-worker|tests)/.test(f));
await check("Файлы на сайте совпадают с кодом", async () => { const bad = []; for (const f of files) if (!(await get(SITE + f)).equals(readFileSync(join(ROOT, f)))) bad.push(f); return !bad.length || "отличаются: " + bad.join(", "); });
const d = mkdtempSync(join(tmpdir(), "apk-")); writeFileSync(join(d, "a.apk"), await get(APK)); execFileSync("unzip", ["-qo", "a.apk", "-d", "x"], { cwd: d });
await check("Файлы в APK совпадают с кодом", () => { const bad = files.filter(f => existsSync(join(d, "x/assets/public", f)) && !readFileSync(join(d, "x/assets/public", f)).equals(readFileSync(join(ROOT, f)))); return !bad.length || "отличаются: " + bad.join(", "); });
const signer = process.env.APKSIGNER; // путь к apksigner есть на серверах GitHub
if (signer) await check("APK подписан постоянным ключом SHUT", () => execFileSync(signer, ["verify", "--print-certs", join(d, "a.apk")], { encoding: "utf8" }).toLowerCase().includes(KEY) || "другой ключ подписи");
finish("Опубликованное");
