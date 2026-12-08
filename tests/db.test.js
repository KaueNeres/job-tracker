// JavaScript (Node test runner)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { openDb } from '../lib/db.js';
import { assertEnum, ENUMS } from '../lib/enums.js';
import { loadConfig, saveConfig } from '../lib/config.js';

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jt-'));
const tableNames = (db) =>
  db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);
const columns = (db, t) => db.prepare(`PRAGMA table_info(${t})`).all().map((r) => r.name);

test('cria todas as tabelas', () => {
  const db = openDb(':memory:');
  const names = tableNames(db);
  for (const t of ['applications', 'leads', 'actions', 'study_projects', 'study_tasks',
    'google_links', 'sync_queue', 'runs', 'meta']) {
    assert.ok(names.includes(t), `falta a tabela ${t}`);
  }
});

test('colunas de applications batem com o spec 5.3', () => {
  const db = openDb(':memory:');
  assert.deepEqual(columns(db, 'applications').sort(), [
    'id', 'empresa', 'cargo', 'modalidade', 'local', 'plataforma', 'nivel', 'status', 'etapa',
    'tipo_vaga', 'indice', 'cv_lang', 'cv_arquivo', 'carta_arquivo', 'link', 'observacoes',
    'data_candidatura', 'follow_up', 'devolutiva', 'limite_retorno', 'entrevista_rh',
    'entrevista_tecnica', 'entrevista_final', 'pcd', 'origem', 'criado_em', 'atualizado_em',
    // migração 4: informações que vêm da entrevista
    'previsao_inicio', 'salario', 'horario', 'vr', 'vr_periodo', 'va', 'va_periodo', 'plr', 'plr_salarios',
    'beneficios', 'gerente', 'coordenador',
  ].sort());
});

test('leads.link é UNIQUE', () => {
  const db = openDb(':memory:');
  const ins = db.prepare("INSERT INTO leads (empresa, cargo, link) VALUES ('A','B',?)");
  ins.run('https://x/1');
  assert.throws(() => ins.run('https://x/1'));
});

test('abrir duas vezes não duplica as migrations', () => {
  const file = path.join(tmpDir(), 'a.db');
  openDb(file).close();
  const db = openDb(file);
  assert.equal(db.prepare("SELECT value FROM meta WHERE key='schema_version'").get().value, '7'); // 1 base, 2 entrevistas, 3 campos da entrevista, 4 salário/benefícios na candidatura, 5 arquivar entrevista, 6 decisão da pendência, 7 pendências no Google Tasks
});

test('duas conexões no mesmo arquivo escrevem sem "database is locked"', async () => {
  const file = path.join(tmpDir(), 'lock.db');
  openDb(file).close();
  const dbUrl = new URL('../lib/db.js', import.meta.url).href;
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', `
    import { openDb } from ${JSON.stringify(dbUrl)};
    const db = openDb(${JSON.stringify(file)});
    db.exec('BEGIN IMMEDIATE');
    db.prepare("INSERT INTO runs (started_at) VALUES ('filho')").run();
    console.log('locked');
    setTimeout(() => { db.exec('COMMIT'); db.close(); }, 500);
  `]);
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => d.toString().includes('locked') && resolve());
    child.on('error', reject);
  });
  const db = openDb(file);
  db.prepare("INSERT INTO runs (started_at) VALUES ('pai')").run();
  await new Promise((r) => child.on('exit', r));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM runs').get().n, 2);
  db.close();
});

test('assertEnum recusa valor fora da lista e mostra os permitidos', () => {
  assert.throws(() => assertEnum('status', 'Fechado'), /Permitidos/);
  assert.doesNotThrow(() => assertEnum('nivel', 'Júnior'));
  assert.deepEqual(ENUMS.status, ['Aberto', 'Pendente', 'Encerrado']);
});

test('config: defaults e gravação parcial', () => {
  const dir = tmpDir();
  const c = loadConfig(dir);
  assert.equal(c.port, 5180);
  assert.equal(c.loginSites.length, 3);
  saveConfig(dir, { backupDir: 'X:\\bk' });
  const c2 = loadConfig(dir);
  assert.equal(c2.backupDir, 'X:\\bk');
  assert.equal(c2.port, 5180);
});

test('migração 7 põe as pendências abertas na fila do Google (só as abertas, uma vez)', () => {
  const file = path.join(tmpDir(), 'm7.db');
  const db = openDb(file);
  db.exec("DELETE FROM meta WHERE key='schema_version'; INSERT INTO meta VALUES ('schema_version','6')");
  db.exec("INSERT INTO actions (tipo, titulo, feito, criado_em) VALUES ('teste','aberta',0,'x'), ('teste','feita',1,'x')");
  db.close();
  const db2 = openDb(file);
  const q = db2.prepare("SELECT entidade_id FROM sync_queue WHERE entidade='action'").all();
  assert.equal(q.length, 1);
});
