// JavaScript — backup diário do banco (VACUUM INTO: cópia consistente mesmo com o modo WAL)
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const KEEP = 30;
const PATTERN = /^job-tracker-\d{4}-\d{2}-\d{2}\.db$/;

export function dailyBackup(dbFile, backupDir, today) {
  fs.mkdirSync(backupDir, { recursive: true });
  const file = path.join(backupDir, `job-tracker-${today}.db`);
  if (fs.existsSync(file)) return { copied: false, file };
  const db = new DatabaseSync(dbFile);
  try {
    db.prepare('VACUUM INTO ?').run(file);
  } finally {
    db.close();
  }
  const old = fs.readdirSync(backupDir).filter((f) => PATTERN.test(f)).sort().reverse().slice(KEEP);
  for (const f of old) fs.rmSync(path.join(backupDir, f), { force: true });
  return { copied: true, file };
}
