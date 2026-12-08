// JavaScript (Node test runner) — usa o PowerShell de verdade (Windows)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStartup } from '../lib/startup.js';

test('ligar 2x e desligar 2x não lança e o estado acompanha o arquivo', { skip: process.platform !== 'win32' }, () => {
  const appData = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-st-'));
  const s = createStartup({ appData, root: 'C:\\job-tracker' });
  assert.match(s.path(), /Startup[\\/]Job Tracker\.lnk$/);
  assert.equal(s.isEnabled(), false);
  s.set(true);
  s.set(true);
  assert.equal(s.isEnabled(), true);
  s.set(false);
  s.set(false);
  assert.equal(s.isEnabled(), false);
});
