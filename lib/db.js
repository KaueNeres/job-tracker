// JavaScript — abre o SQLite e cria/migra as tabelas (spec 5.3)
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

// Cada item é uma versão do schema. Para mudar o banco, ACRESCENTE um item (nunca edite os antigos).
const MIGRATIONS = [
  `
  CREATE TABLE applications (
    id INTEGER PRIMARY KEY,
    empresa TEXT NOT NULL, cargo TEXT NOT NULL,
    modalidade TEXT, local TEXT, plataforma TEXT,
    nivel TEXT, status TEXT NOT NULL DEFAULT 'Aberto', etapa TEXT NOT NULL DEFAULT 'Inscrição',
    tipo_vaga TEXT, indice INTEGER, cv_lang TEXT,
    cv_arquivo TEXT, carta_arquivo TEXT, link TEXT, observacoes TEXT,
    data_candidatura TEXT, follow_up TEXT, devolutiva TEXT, limite_retorno TEXT,
    entrevista_rh TEXT, entrevista_tecnica TEXT, entrevista_final TEXT,
    pcd INTEGER NOT NULL DEFAULT 0, origem TEXT NOT NULL DEFAULT 'manual',
    criado_em TEXT NOT NULL, atualizado_em TEXT NOT NULL
  );
  CREATE TABLE leads (
    id INTEGER PRIMARY KEY, data_busca TEXT, empresa TEXT NOT NULL, cargo TEXT NOT NULL,
    link TEXT NOT NULL UNIQUE, plataforma TEXT, tipo_vaga TEXT, indice INTEGER,
    motivo TEXT, cv_arquivo TEXT, carta_arquivo TEXT, prazo TEXT,
    status TEXT NOT NULL DEFAULT 'nova', application_id INTEGER REFERENCES applications(id)
  );
  CREATE TABLE actions (
    id INTEGER PRIMARY KEY, tipo TEXT NOT NULL, titulo TEXT NOT NULL, nota TEXT,
    url TEXT, url_label TEXT, prazo TEXT, prio INTEGER NOT NULL DEFAULT 2,
    cv TEXT, carta TEXT, application_id INTEGER REFERENCES applications(id),
    feito INTEGER NOT NULL DEFAULT 0, feito_em TEXT, criado_em TEXT NOT NULL
  );
  CREATE TABLE study_projects (
    id INTEGER PRIMARY KEY, titulo TEXT NOT NULL, objetivo TEXT, origem_md TEXT,
    inicio TEXT, fim TEXT, status TEXT NOT NULL DEFAULT 'planejado', criado_em TEXT NOT NULL
  );
  CREATE TABLE study_tasks (
    id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES study_projects(id),
    titulo TEXT NOT NULL, nota TEXT, due TEXT, horario TEXT, duracao_min INTEGER,
    feito INTEGER NOT NULL DEFAULT 0, feito_em TEXT, gtask_id TEXT, gevent_id TEXT,
    atualizado_em TEXT NOT NULL
  );
  CREATE TABLE google_links (
    id INTEGER PRIMARY KEY, entidade TEXT NOT NULL, entidade_id INTEGER NOT NULL,
    kind TEXT NOT NULL, google_tipo TEXT NOT NULL, google_id TEXT NOT NULL, etag TEXT,
    atualizado_em TEXT NOT NULL,
    UNIQUE (entidade, entidade_id, kind)
  );
  CREATE TABLE sync_queue (
    id INTEGER PRIMARY KEY, entidade TEXT NOT NULL, entidade_id INTEGER NOT NULL,
    operacao TEXT NOT NULL, tentativas INTEGER NOT NULL DEFAULT 0, ultimo_erro TEXT,
    criado_em TEXT NOT NULL
  );
  CREATE TABLE runs (
    id INTEGER PRIMARY KEY, started_at TEXT, finished_at TEXT, encontradas INTEGER,
    eliminadas INTEGER, resumo TEXT
  );
  `,
  // 2: entrevistas (anotações, perguntas na ordem e gravações de áudio guardadas em data/interviews)
  `
  CREATE TABLE interviews (
    id INTEGER PRIMARY KEY, application_id INTEGER REFERENCES applications(id),
    empresa TEXT NOT NULL, cargo TEXT, etapa TEXT, data TEXT, entrevistadores TEXT,
    modelo_trabalho TEXT, salario TEXT, horario TEXT, vr TEXT, va TEXT, beneficios TEXT,
    local TEXT, gerente TEXT, coordenador TEXT, notas TEXT,
    criado_em TEXT NOT NULL, atualizado_em TEXT NOT NULL
  );
  CREATE TABLE interview_recordings (
    id INTEGER PRIMARY KEY, interview_id INTEGER NOT NULL REFERENCES interviews(id),
    tipo TEXT NOT NULL, arquivo TEXT NOT NULL, mime TEXT NOT NULL, inicio TEXT NOT NULL,
    duracao_seg INTEGER, bytes INTEGER NOT NULL DEFAULT 0, finalizada INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE interview_questions (
    id INTEGER PRIMARY KEY, interview_id INTEGER NOT NULL REFERENCES interviews(id),
    ordem INTEGER NOT NULL, pergunta TEXT NOT NULL, nota TEXT,
    rec_id INTEGER REFERENCES interview_recordings(id), t_seg INTEGER, criado_em TEXT NOT NULL
  );
  `,
  // 3: entrevista — VR/VA por dia ou mês, PLR em salários, benefícios como lista, finalização
  `
  ALTER TABLE interviews ADD COLUMN vr_periodo TEXT;
  ALTER TABLE interviews ADD COLUMN va_periodo TEXT;
  ALTER TABLE interviews ADD COLUMN plr INTEGER;
  ALTER TABLE interviews ADD COLUMN plr_salarios REAL;
  ALTER TABLE interviews ADD COLUMN finalizada_em TEXT;
  `,
  // 4: candidatura — salário, vales, PLR, benefícios, nomes e previsão de início (vêm da entrevista)
  `
  ALTER TABLE applications ADD COLUMN previsao_inicio TEXT;
  ALTER TABLE applications ADD COLUMN salario TEXT;
  ALTER TABLE applications ADD COLUMN horario TEXT;
  ALTER TABLE applications ADD COLUMN vr TEXT;
  ALTER TABLE applications ADD COLUMN vr_periodo TEXT;
  ALTER TABLE applications ADD COLUMN va TEXT;
  ALTER TABLE applications ADD COLUMN va_periodo TEXT;
  ALTER TABLE applications ADD COLUMN plr INTEGER;
  ALTER TABLE applications ADD COLUMN plr_salarios REAL;
  ALTER TABLE applications ADD COLUMN beneficios TEXT;
  ALTER TABLE applications ADD COLUMN gerente TEXT;
  ALTER TABLE applications ADD COLUMN coordenador TEXT;
  `,
  // 5: entrevista arquivada (some da lista principal, mas continua guardada)
  `
  ALTER TABLE interviews ADD COLUMN arquivada_em TEXT;
  `,
  // 6: pendência de inscrição decidida pelos botões: candidatei | ignorei
  `
  ALTER TABLE actions ADD COLUMN decisao TEXT;
  `,
  // 7: pendências agora vão para o Google Tasks ("Pendências — Busca Trampo"): põe as abertas na fila uma vez
  `
  INSERT INTO sync_queue (entidade, entidade_id, operacao, criado_em)
    SELECT 'action', a.id, 'upsert', strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM actions a
    WHERE a.feito = 0 AND NOT EXISTS (
      SELECT 1 FROM sync_queue q WHERE q.entidade = 'action' AND q.entidade_id = a.id AND q.operacao = 'upsert');
  `,
];

export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
  db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)');
  const row = db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get();
  let version = row ? Number(row.value) : 0;
  while (version < MIGRATIONS.length) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(MIGRATIONS[version]);
      version += 1;
      db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', ?)").run(String(version));
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
  return db;
}
