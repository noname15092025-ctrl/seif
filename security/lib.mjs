// Общее для проверок: счётчик результатов и запуск воркера синхронизации на локальной базе (в интернет ничего не уходит).
import { DatabaseSync } from "node:sqlite";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
export const read = f => readFileSync(join(ROOT, f), "utf8");
export const results = [];
// level: high — сборка падает, warn — предупреждение
export async function check(name, fn, level = "high") {
  let ok = false, why = "";
  try { const r = await fn(); ok = r === true || r === undefined; if (!ok) why = String(r); } catch (e) { why = e.message; }
  results.push({ name, ok, why, level });
  console.log(`${ok ? "✓" : level === "warn" ? "!" : "✗"} ${name}${ok ? "" : "\n    " + why}`);
}
export function finish(title) {
  const bad = results.filter(r => !r.ok && r.level === "high"), warn = results.filter(r => !r.ok && r.level === "warn");
  console.log(`\n${title}: пройдено ${results.filter(r => r.ok).length} из ${results.length}, ошибок ${bad.length}, предупреждений ${warn.length}`);
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${title}\n\n` + results.map(r => `- ${r.ok ? "✅" : r.level === "warn" ? "⚠️" : "❌"} ${r.name}${r.ok ? "" : " — " + r.why.replace(/\n/g, " ")}`).join("\n") + "\n\n", { flag: "a" });
  process.exitCode = bad.length ? 1 : 0;
}
export function d1() {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE vaults (id TEXT PRIMARY KEY, a TEXT, v INTEGER, vault TEXT, name TEXT)");
  const st = (sql, args = []) => ({
    bind: (...a) => st(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => db.prepare(sql).run(...args),
  });
  return { prepare: s => st(s), db };
}
const tmp = mkdtempSync(join(tmpdir(), "shut-"));
export async function worker(file) { // свежая копия модуля: счётчики лимитов у каждой проверки свои
  const p = join(tmp, Math.random().toString(36).slice(2) + ".mjs"); writeFileSync(p, read(file));
  return (await import(pathToFileURL(p))).default;
}
export const b64u = u8 => Buffer.from(u8).toString("base64url");
export const user = () => ({ id: b64u(crypto.getRandomValues(new Uint8Array(16))), auth: b64u(crypto.getRandomValues(new Uint8Array(32))) });
