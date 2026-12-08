// JavaScript (Node test runner)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CLI = fileURLToPath(new URL('../tools/db-cli.mjs', import.meta.url));
const dbFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jt-cli-')), 'cli.db');

function cli(...args) {
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', CLI, ...args], {
    env: { ...process.env, JT_DB: dbFile, JT_NO_SYNC: '1' }, encoding: 'utf8',
  });
  return { code: r.status, out: r.stdout ? JSON.parse(r.stdout) : null, err: r.stderr };
}

test('add-application com JSON válido devolve ok e id', () => {
  const r = cli('add-application', '--json', JSON.stringify({ empresa: 'Empresa Alfa', cargo: 'Fraude Jr', data_candidatura: '2026-12-06' }));
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out.ok, true);
  assert.ok(r.out.data.id > 0);
});

test('add-application com status inválido sai com 1 e mostra os permitidos', () => {
  const r = cli('add-application', '--json', JSON.stringify({ empresa: 'A', cargo: 'B', status: 'X' }));
  assert.equal(r.code, 1);
  assert.equal(r.out.ok, false);
  assert.match(r.out.error, /Permitidos/);
});

test('find-duplicate acha a candidatura criada', () => {
  const r = cli('find-duplicate', '--empresa', 'alfa');
  assert.equal(r.out.data.length, 1);
});

test('json-file funciona (evita problemas de aspas no PowerShell)', () => {
  const f = path.join(path.dirname(dbFile), 'lead.json');
  fs.writeFileSync(f, JSON.stringify({ empresa: 'Empresa Beta', cargo: 'Fraude', link: 'https://x/beta' }));
  assert.equal(cli('add-lead', '--json-file', f).out.data.duplicated, false);
  assert.equal(cli('list-leads').out.data.length, 1);
});

test('comando desconhecido explica os comandos', () => {
  const r = cli('voar');
  assert.equal(r.code, 1);
  assert.match(r.out.error, /Comandos: /);
});
