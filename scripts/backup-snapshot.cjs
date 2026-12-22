#!/usr/bin/env node
// Used by deploy/backup.sh. Copies a live Collections database safely (SQLite's
// online backup, so the running app is never paused or caught mid-write),
// checks the copy, and prints a fingerprint of what you've entered so the
// nightly job can skip uploading when nothing changed.
//
//   node scripts/backup-snapshot.cjs <app dir> <source db> <copy to>
const { createRequire } = require("module");
const { createHash } = require("crypto");
const { resolve } = require("path");

const [appDir, src, dst] = process.argv.slice(2);
if (!dst) {
  console.error("usage: backup-snapshot.cjs <app dir> <source db> <copy to>");
  process.exit(2);
}
const Database = createRequire(resolve(appDir, "package.json"))("better-sqlite3");

// Caches the app can rebuild on its own; changes there aren't worth a backup.
const CACHE_TABLES = new Set(["catalog_meta"]);

(async () => {
  await new Database(src, { readonly: true, fileMustExist: true }).backup(dst);
  const db = new Database(dst, { readonly: true });
  const ok = db.pragma("integrity_check", { simple: true });
  if (ok !== "ok") throw new Error(`backup copy failed integrity_check: ${ok}`);
  const hash = createHash("sha256");
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .pluck()
    .all()
    .filter((t) => !CACHE_TABLES.has(t));
  for (const t of tables) {
    hash.update(`\n#${t}\n`);
    const rows = db.prepare(`SELECT * FROM "${t}"`).raw().all().map((r) => JSON.stringify(r));
    for (const r of rows.sort()) hash.update(r + "\n");
  }
  db.close();
  process.stdout.write(hash.digest("hex") + "\n");
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
