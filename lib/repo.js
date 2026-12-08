// JavaScript — repositório: CRUD + validação + fila de sincronização com o Google
import { assertEnum } from './enums.js';
import { addDays, isStale, today as realToday } from './dates.js';
import { RULE_DAYS, addBusinessDays } from '../public/lib/deadline.js';

const APP_FIELDS = ['empresa', 'cargo', 'modalidade', 'local', 'plataforma', 'nivel', 'status', 'etapa',
  'tipo_vaga', 'indice', 'cv_lang', 'cv_arquivo', 'carta_arquivo', 'link', 'observacoes',
  'data_candidatura', 'follow_up', 'devolutiva', 'limite_retorno', 'entrevista_rh', 'entrevista_tecnica',
  'entrevista_final', 'pcd', 'origem',
  'previsao_inicio', 'salario', 'horario', 'vr', 'vr_periodo', 'va', 'va_periodo', 'plr', 'plr_salarios', 'beneficios', 'gerente', 'coordenador'];
const APP_DATES = ['data_candidatura', 'follow_up', 'devolutiva', 'limite_retorno', 'entrevista_rh',
  'entrevista_tecnica', 'entrevista_final'];
// Campos que mudam o que aparece no Google (datas, título, etapa)
const APP_SYNC = [...APP_DATES, 'empresa', 'cargo', 'etapa', 'status', 'link'];
const APP_ENUMS = { nivel: 'nivel', status: 'status', etapa: 'etapa', tipo_vaga: 'tipo_vaga', cv_lang: 'cv_lang', vr_periodo: 'periodo', va_periodo: 'periodo' };

const LEAD_FIELDS = ['data_busca', 'empresa', 'cargo', 'link', 'plataforma', 'tipo_vaga', 'indice',
  'motivo', 'cv_arquivo', 'carta_arquivo', 'prazo', 'status', 'application_id'];
const LEAD_ENUMS = { tipo_vaga: 'tipo_vaga', status: 'lead_status' };

const ACTION_FIELDS = ['tipo', 'titulo', 'nota', 'url', 'url_label', 'prazo', 'prio', 'cv', 'carta', 'application_id'];
const ACTION_ENUMS = { tipo: 'action_tipo' };
const ACTION_SYNC = ['titulo', 'prazo', 'url', 'nota'];

const PROJECT_FIELDS = ['titulo', 'objetivo', 'origem_md', 'inicio', 'fim', 'status'];
const PROJECT_ENUMS = { status: 'project_status' };
const TASK_FIELDS = ['project_id', 'titulo', 'nota', 'due', 'horario', 'duracao_min'];
const TASK_SYNC = TASK_FIELDS;

export const normalize = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

function clean(data, allowed, enums) {
  const out = {};
  for (const [k, v] of Object.entries(data ?? {})) {
    if (!allowed.includes(k)) throw new Error(`Campo desconhecido: ${k}`);
    if (v === undefined) continue;
    let val = typeof v === 'boolean' ? Number(v) : v;
    if (val === '') val = null;
    if (val !== null && enums[k]) assertEnum(enums[k], val);
    out[k] = val;
  }
  if ('indice' in out && out.indice !== null) {
    const n = Number(out.indice);
    if (!Number.isInteger(n) || n < 0 || n > 100) throw new Error('indice deve ser um inteiro de 0 a 100');
    out.indice = n;
  }
  return out;
}

export function createRepo(db, { today = realToday } = {}) {
  const nowIso = () => new Date().toISOString();

  function insert(table, row) {
    const keys = Object.keys(row);
    const sql = `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map((k) => `:${k}`).join(', ')})`;
    return Number(db.prepare(sql).run(row).lastInsertRowid);
  }
  function update(table, id, row) {
    const keys = Object.keys(row);
    if (keys.length === 0) return;
    const sql = `UPDATE ${table} SET ${keys.map((k) => `${k} = :${k}`).join(', ')} WHERE id = :id`;
    db.prepare(sql).run({ ...row, id });
  }
  const get = (table, id) => db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) ?? null;
  function must(table, id) {
    const row = get(table, id);
    if (!row) { const e = new Error(`Não encontrado: ${table} ${id}`); e.status = 404; throw e; }
    return row;
  }
  function tx(fn) {
    db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
  }

  // ---------- fila de sincronização ----------
  function enqueue(entidade, entidadeId, operacao) {
    const exists = db.prepare('SELECT id FROM sync_queue WHERE entidade = ? AND entidade_id = ? AND operacao = ?')
      .get(entidade, entidadeId, operacao);
    if (exists) return;
    db.prepare('INSERT INTO sync_queue (entidade, entidade_id, operacao, criado_em) VALUES (?, ?, ?, ?)')
      .run(entidade, entidadeId, operacao, nowIso());
  }
  const touches = (patch, fields) => Object.keys(patch).some((k) => fields.includes(k));

  // ---------- candidaturas ----------
  function addApplication(data) {
    const row = clean(data, APP_FIELDS, APP_ENUMS);
    if (!row.empresa || !row.cargo) throw new Error('empresa e cargo são obrigatórios');
    if (row.data_candidatura) {
      row.follow_up ??= addDays(row.data_candidatura, 7);
      row.limite_retorno ??= addDays(row.data_candidatura, 30);
    }
    row.origem ??= 'manual';
    row.criado_em = row.atualizado_em = nowIso();
    return tx(() => {
      const id = insert('applications', row);
      const dates = APP_DATES.map((f) => row[f]).filter(Boolean);
      const hasFuture = dates.some((d) => d.slice(0, 10) >= today());
      if (row.origem === 'notion-import' ? hasFuture : dates.length > 0) enqueue('application', id, 'upsert');
      return { id };
    });
  }
  function updateApplication(id, patch) {
    must('applications', id);
    const row = clean(patch, APP_FIELDS, APP_ENUMS);
    if (row.data_candidatura && !('limite_retorno' in row)) row.limite_retorno = addDays(row.data_candidatura, 30);
    row.atualizado_em = nowIso();
    return tx(() => {
      update('applications', id, row);
      if (touches(row, APP_SYNC)) enqueue('application', id, 'upsert');
      return get('applications', id);
    });
  }
  const getApplication = (id) => get('applications', id);
  /**
   * Excluir de vez — só pelo botão da página da candidatura (o agente nunca apaga: encerra).
   * Apaga as pendências dela, solta as vagas do dia que apontavam para ela e põe na fila
   * a retirada dos eventos no Google. As entrevistas são apagadas antes, pelo módulo de entrevistas.
   */
  function deleteApplication(id) {
    must('applications', id);
    return tx(() => {
      const acoes = db.prepare('SELECT id FROM actions WHERE application_id = ?').all(id).map((a) => a.id);
      for (const a of acoes) enqueue('action', a, 'upsert'); // sem a linha, o sync apaga o evento
      db.prepare('DELETE FROM actions WHERE application_id = ?').run(id);
      db.prepare('UPDATE leads SET application_id = NULL WHERE application_id = ?').run(id);
      db.prepare('DELETE FROM applications WHERE id = ?').run(id);
      enqueue('application', id, 'upsert');
      return { deleted: id, actions: acoes.length };
    });
  }
  function listApplications({ status, etapa, tipo_vaga, nivel, q } = {}) {
    let rows = db.prepare('SELECT * FROM applications ORDER BY COALESCE(data_candidatura, criado_em) DESC, id DESC').all();
    if (status) rows = rows.filter((r) => r.status === status);
    if (etapa) rows = rows.filter((r) => r.etapa === etapa);
    if (tipo_vaga) rows = rows.filter((r) => r.tipo_vaga === tipo_vaga);
    if (nivel) rows = rows.filter((r) => r.nivel === nivel);
    if (q) { const n = normalize(q); rows = rows.filter((r) => normalize(`${r.empresa} ${r.cargo} ${r.observacoes ?? ''}`).includes(n)); }
    return rows;
  }
  function findDuplicate({ empresa, cargo } = {}) {
    const e = normalize(empresa);
    const c = cargo ? normalize(cargo) : null;
    return db.prepare('SELECT * FROM applications').all()
      .filter((r) => normalize(r.empresa).includes(e) && (!c || normalize(r.cargo).includes(c)));
  }
  function apply30DayRule(ref = today()) {
    const closed = [];
    tx(() => {
      for (const r of db.prepare("SELECT * FROM applications WHERE status != 'Encerrado'").all()) {
        if (!isStale(r, ref)) continue;
        update('applications', r.id, { status: 'Encerrado', etapa: 'Encerrado', follow_up: null, atualizado_em: nowIso() });
        enqueue('application', r.id, 'upsert');
        closed.push(r.id);
      }
    });
    return { closed };
  }

  // ---------- vagas encontradas (leads) ----------
  function addLead(data) {
    const row = clean(data, LEAD_FIELDS, LEAD_ENUMS);
    if (!row.empresa || !row.cargo || !row.link) throw new Error('empresa, cargo e link são obrigatórios');
    const dup = db.prepare('SELECT id FROM leads WHERE link = ?').get(row.link);
    if (dup) return { id: dup.id, duplicated: true };
    row.data_busca ??= today();
    return { id: insert('leads', row), duplicated: false };
  }
  function updateLead(id, patch) {
    must('leads', id);
    update('leads', id, clean(patch, LEAD_FIELDS, LEAD_ENUMS));
    return get('leads', id);
  }
  function listLeads({ data_busca, status } = {}) {
    let rows = db.prepare('SELECT * FROM leads ORDER BY indice DESC, id').all();
    if (data_busca) rows = rows.filter((r) => r.data_busca === data_busca);
    if (status) rows = rows.filter((r) => r.status === status);
    return rows;
  }
  function markLeadApplied(leadId, extra = {}) {
    const l = must('leads', leadId);
    const base = {
      empresa: l.empresa, cargo: l.cargo, link: l.link, plataforma: l.plataforma, tipo_vaga: l.tipo_vaga,
      indice: l.indice, cv_arquivo: l.cv_arquivo, carta_arquivo: l.carta_arquivo,
      data_candidatura: today(),
    };
    const { id } = addApplication({ ...base, ...extra });
    update('leads', leadId, { status: 'candidatada', application_id: id });
    return { applicationId: id };
  }

  // ---------- pendências ----------
  function addAction(data) {
    const row = clean(data, ACTION_FIELDS, ACTION_ENUMS);
    if (!row.tipo || !row.titulo) throw new Error('tipo e titulo são obrigatórios');
    // sem prazo: cadastro 3 dias úteis, mensagem 1 dia útil (public/lib/deadline.js)
    if (!row.prazo && RULE_DAYS[row.tipo]) row.prazo = addBusinessDays(today(), RULE_DAYS[row.tipo]);
    row.criado_em = nowIso();
    return tx(() => {
      const id = insert('actions', row);
      enqueue('action', id, 'upsert'); // vira Google Task (e evento, se tiver prazo)
      return { id };
    });
  }
  function updateAction(id, patch) {
    must('actions', id);
    const row = clean(patch, ACTION_FIELDS, ACTION_ENUMS);
    return tx(() => {
      update('actions', id, row);
      if (touches(row, ACTION_SYNC)) enqueue('action', id, 'upsert');
      return get('actions', id);
    });
  }
  /**
   * Botões da pendência de inscrição: 'candidatei' cria a candidatura na hora (pela vaga do dia com o mesmo link,
   * ou pelo título "Empresa — Cargo: ..."), 'ignorei' descarta a vaga do dia. As duas fecham a pendência.
   */
  function decideApplication(id, decisao) {
    if (!['candidatei', 'ignorei'].includes(decisao)) throw new Error('Decisão deve ser candidatei ou ignorei');
    const a = must('actions', id);
    const semQuery = (u) => String(u ?? '').replace(/[?#].*$/, '').replace(/\/+$/, '').toLowerCase();
    const lead = a.url ? db.prepare('SELECT * FROM leads').all().find((l) => semQuery(l.link) === semQuery(a.url)) : null;
    // criar a candidatura usa transação própria; depois fechamos a pendência numa segunda
    let applicationId = a.application_id ?? null;
    if (decisao === 'candidatei' && !applicationId) {
      if (lead && lead.status !== 'candidatada') applicationId = markLeadApplied(lead.id).applicationId;
      else if (lead?.application_id) applicationId = lead.application_id;
      else {
        // sem vaga do dia: "Empresa — Cargo: o que fazer" → empresa e cargo
        const [empresa, resto = ''] = a.titulo.split(/\s+[—–-]\s+/);
        const cargo = resto.split(':')[0].trim() || resto.trim() || a.titulo;
        applicationId = addApplication({ empresa: empresa.trim(), cargo, link: a.url ?? undefined, data_candidatura: today() }).id;
      }
    }
    return tx(() => {
      if (decisao === 'ignorei' && lead && lead.status === 'nova') update('leads', lead.id, { status: 'descartada' });
      update('actions', id, { decisao, feito: 1, feito_em: today(), ...(applicationId ? { application_id: applicationId } : {}) });
      enqueue('action', id, 'complete');
      return { action: get('actions', id), applicationId: decisao === 'candidatei' ? applicationId : null };
    });
  }
  function completeAction(id, done = true) {
    must('actions', id);
    return tx(() => {
      update('actions', id, { feito: done ? 1 : 0, feito_em: done ? today() : null });
      enqueue('action', id, done ? 'complete' : 'upsert');
      return get('actions', id);
    });
  }
  const getAction = (id) => get('actions', id);
  function listActions({ pending } = {}) {
    const rows = db.prepare('SELECT * FROM actions ORDER BY feito, prio, COALESCE(prazo, \'9999\'), id').all();
    // índice da vaga: da candidatura ligada ou da vaga do dia com o mesmo link (sem ?query e / no fim)
    const semQuery = (u) => String(u ?? '').replace(/[?#].*$/, '').replace(/\/+$/, '').toLowerCase();
    const appIdx = new Map(db.prepare('SELECT id, indice FROM applications').all().map((x) => [x.id, x.indice]));
    const leadIdx = new Map(db.prepare('SELECT link, indice FROM leads').all().map((x) => [semQuery(x.link), x.indice]));
    for (const r of rows) r.indice = appIdx.get(r.application_id) ?? (r.url ? leadIdx.get(semQuery(r.url)) : null) ?? null;
    return pending ? rows.filter((r) => !r.feito) : rows;
  }

  // ---------- estudos ----------
  function addStudyProject(data) {
    const row = clean(data, PROJECT_FIELDS, PROJECT_ENUMS);
    if (!row.titulo) throw new Error('titulo é obrigatório');
    row.criado_em = nowIso();
    return { id: insert('study_projects', row) };
  }
  function updateStudyProject(id, patch) {
    must('study_projects', id);
    const row = clean(patch, PROJECT_FIELDS, PROJECT_ENUMS);
    return tx(() => {
      update('study_projects', id, row);
      if ('titulo' in row) {
        for (const t of db.prepare('SELECT id FROM study_tasks WHERE project_id = ?').all(id)) enqueue('study_task', t.id, 'upsert');
      }
      return get('study_projects', id);
    });
  }
  function addStudyTask(data) {
    const row = clean(data, TASK_FIELDS, {});
    if (!row.project_id || !row.titulo) throw new Error('project_id e titulo são obrigatórios');
    must('study_projects', row.project_id);
    row.atualizado_em = nowIso();
    return tx(() => {
      const id = insert('study_tasks', row);
      enqueue('study_task', id, 'upsert');
      return { id };
    });
  }
  function updateStudyTask(id, patch) {
    must('study_tasks', id);
    const row = clean(patch, TASK_FIELDS, {});
    row.atualizado_em = nowIso();
    return tx(() => {
      update('study_tasks', id, row);
      if (touches(row, TASK_SYNC)) enqueue('study_task', id, 'upsert');
      return get('study_tasks', id);
    });
  }
  /** fromGoogle = true quando a mudança veio do Google (não volta para a fila). */
  function completeStudyTask(id, done = true, { fromGoogle = false, at } = {}) {
    must('study_tasks', id);
    return tx(() => {
      update('study_tasks', id, { feito: done ? 1 : 0, feito_em: done ? today() : null, atualizado_em: at ?? nowIso() });
      if (!fromGoogle) enqueue('study_task', id, done ? 'complete' : 'upsert');
      return get('study_tasks', id);
    });
  }
  const getStudyTask = (id) => get('study_tasks', id);
  const getStudyProject = (id) => get('study_projects', id);
  /** Exclui o projeto e as tarefas; a sincronização apaga as tarefas e eventos no Google. */
  function deleteStudyProject(id) {
    must('study_projects', id);
    return tx(() => {
      const ids = db.prepare('SELECT id FROM study_tasks WHERE project_id = ?').all(id).map((t) => t.id);
      for (const t of ids) enqueue('study_task', t, 'upsert');
      db.prepare('DELETE FROM study_tasks WHERE project_id = ?').run(id);
      db.prepare('DELETE FROM study_projects WHERE id = ?').run(id);
      return { deleted: id, tasks: ids.length };
    });
  }
  function listStudy() {
    const tasks = db.prepare('SELECT * FROM study_tasks ORDER BY COALESCE(due, \'9999\'), id').all();
    return db.prepare('SELECT * FROM study_projects ORDER BY id').all()
      .map((p) => ({ ...p, tasks: tasks.filter((t) => t.project_id === p.id) }));
  }
  function setStudyTaskGoogle(id, { gtask_id, gevent_id }) {
    const row = {};
    if (gtask_id !== undefined) row.gtask_id = gtask_id;
    if (gevent_id !== undefined) row.gevent_id = gevent_id;
    update('study_tasks', id, row);
  }

  // ---------- execuções do agente ----------
  const runStart = () => ({ id: insert('runs', { started_at: nowIso() }) });
  function runFinish(id, stats = {}) {
    must('runs', id);
    const allowed = ['encontradas', 'eliminadas', 'resumo'];
    update('runs', id, { ...clean(stats, allowed, {}), finished_at: nowIso() });
    return get('runs', id);
  }
  const lastRun = () => db.prepare('SELECT * FROM runs ORDER BY id DESC LIMIT 1').get() ?? null;

  // ---------- números do Resumo ----------
  function stats() {
    const rows = db.prepare("SELECT * FROM applications WHERE etapa != 'Banco de Talentos'").all();
    const count = (s) => rows.filter((r) => r.status === s).length;
    const porDiaMap = {};
    const porEtapa = {};
    const entrevistaPorTipo = {};
    for (const r of rows) {
      if (r.data_candidatura) porDiaMap[r.data_candidatura] = (porDiaMap[r.data_candidatura] ?? 0) + 1;
      porEtapa[r.etapa] = (porEtapa[r.etapa] ?? 0) + 1;
      const tipo = r.tipo_vaga ?? 'outros';
      entrevistaPorTipo[tipo] ??= { total: 0, entrevistas: 0 };
      entrevistaPorTipo[tipo].total += 1;
      if (r.entrevista_rh || r.entrevista_tecnica || r.entrevista_final || r.etapa.startsWith('Entrevista')) {
        entrevistaPorTipo[tipo].entrevistas += 1;
      }
    }
    const acoes = db.prepare('SELECT prazo FROM actions WHERE feito = 0').all();
    return {
      aplicadas: rows.length, abertas: count('Aberto'), pendentes: count('Pendente'), encerradas: count('Encerrado'),
      pendencias: acoes.length, pendenciasAtrasadas: acoes.filter((a) => a.prazo && a.prazo < today()).length,
      porDia: Object.entries(porDiaMap).sort().map(([dia, n]) => ({ dia, n })),
      porEtapa, entrevistaPorTipo,
    };
  }

  // ---------- usados pela sincronização ----------
  const pendingQueue = () => db.prepare('SELECT * FROM sync_queue ORDER BY id').all();
  const dequeue = (id) => db.prepare('DELETE FROM sync_queue WHERE id = ?').run(id);
  const queueFailed = (id, err) => db.prepare('UPDATE sync_queue SET tentativas = tentativas + 1, ultimo_erro = ? WHERE id = ?').run(String(err), id);
  const getLinks = (entidade, entidadeId) => db.prepare('SELECT * FROM google_links WHERE entidade = ? AND entidade_id = ?').all(entidade, entidadeId);
  const allLinks = (googleTipo) => db.prepare('SELECT * FROM google_links WHERE google_tipo = ?').all(googleTipo);
  function saveLink({ entidade, entidade_id, kind, google_tipo, google_id, etag = null }) {
    db.prepare(`INSERT INTO google_links (entidade, entidade_id, kind, google_tipo, google_id, etag, atualizado_em)
      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (entidade, entidade_id, kind)
      DO UPDATE SET google_id = excluded.google_id, etag = excluded.etag, atualizado_em = excluded.atualizado_em`)
      .run(entidade, entidade_id, kind, google_tipo, google_id, etag, nowIso());
  }
  const deleteLink = (id) => db.prepare('DELETE FROM google_links WHERE id = ?').run(id);
  const getMeta = (key) => db.prepare('SELECT value FROM meta WHERE key = ?').get(key)?.value ?? null;
  const setMeta = (key, value) => db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run(key, value == null ? null : String(value));

  return {
    db, today,
    addApplication, updateApplication, getApplication, deleteApplication, listApplications, findDuplicate, apply30DayRule,
    addLead, updateLead, listLeads, markLeadApplied,
    addAction, updateAction, completeAction, decideApplication, getAction, listActions,
    addStudyProject, updateStudyProject, deleteStudyProject, addStudyTask, updateStudyTask, completeStudyTask,
    getStudyTask, getStudyProject, listStudy, setStudyTaskGoogle,
    runStart, runFinish, lastRun, stats,
    enqueue, pendingQueue, dequeue, queueFailed, getLinks, allLinks, saveLink, deleteLink, getMeta, setMeta,
  };
}
