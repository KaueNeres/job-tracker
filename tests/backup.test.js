// JavaScript (Node test runner)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../lib/db.js';
import { dailyBackup } from '../lib/backup.js';

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-b-'));
  const dbFile = path.join(dir, 'data', 'job-tracker.db');
  const db = openDb(dbFile);
  db.prepare("INSERT INTO runs (started_at) VALUES ('x')").run();
  return { dbFile, backupDir: path.join(dir, 'backups', 'job-tracker-backup'), db };
}

test('backup copia uma vez por dia e cria a pasta', () => {
  const { dbFile, backupDir } = setup();
  assert.equal(dailyBackup(dbFile, backupDir, '2026-12-07').copied, true);
  assert.equal(dailyBackup(dbFile, backupDir, '2026-12-07').copied, false);
  const copy = openDb(path.join(backupDir, 'job-tracker-2026-12-07.db'));
  assert.equal(copy.prepare('SELECT COUNT(*) AS n FROM runs').get().n, 1);
  copy.close();
});

test('backup mantém só os 30 mais recentes', () => {
  const { dbFile, backupDir } = setup();
  fs.mkdirSync(backupDir, { recursive: true });
  for (let d = 1; d <= 30; d++) fs.writeFileSync(path.join(backupDir, `job-tracker-2026-11-${String(d).padStart(2, '0')}.db`), '');
  fs.writeFileSync(path.join(backupDir, 'outro-arquivo.txt'), 'não mexer');
  dailyBackup(dbFile, backupDir, '2026-12-07');
  const files = fs.readdirSync(backupDir).filter((f) => f.startsWith('job-tracker-'));
  assert.equal(files.length, 30);
  assert.ok(!files.includes('job-tracker-2026-11-01.db'));
  assert.ok(fs.existsSync(path.join(backupDir, 'outro-arquivo.txt')));
});
