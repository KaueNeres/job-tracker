// JavaScript (Node test runner)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { installedAppShortcut } from '../lib/launch.js';

test('installedAppShortcut acha o app instalado pelo Chrome (Chrome Apps\Job Tracker.lnk)', () => {
  const appData = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-launch-'));
  assert.equal(installedAppShortcut(appData), null);
  const dir = path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Chrome Apps');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'Job Tracker.lnk'), '');
  assert.equal(installedAppShortcut(appData), path.join(dir, 'Job Tracker.lnk'));
});

test('manifest do app tem nome, start_url e ícone de 512px', () => {
  const m = JSON.parse(fs.readFileSync(new URL('../public/manifest.json', import.meta.url), 'utf8'));
  assert.equal(m.name, 'Job Tracker');
  assert.equal(m.start_url, '/');
  assert.equal(m.display, 'standalone');
  assert.ok(m.icons.some((i) => i.sizes === '512x512'));
});
