// JavaScript — entrevistas: informações da vaga, perguntas na ordem e gravações de áudio
// O áudio fica só neste computador (pasta data/interviews). Nada disso vai para o Google.
import fs from 'node:fs';
import path from 'node:path';
import { parseBRL, formatBRL, monthly } from '../public/lib/money.js';

/** Campos que a tela pode salvar. Para um campo padrão novo: coluna na migração + nome aqui. */
export const INTERVIEW_FIELDS = ['application_id', 'empresa', 'cargo', 'etapa', 'data', 'entrevistadores',
  'modelo_trabalho', 'salario', 'horario', 'vr', 'va', 'beneficios', 'local', 'gerente', 'coordenador', 'notas',
  'vr_periodo', 'va_periodo', 'plr', 'plr_salarios'];
const PERIODOS = ['dia', 'mes'];

/** beneficios fica guardado como lista JSON; texto antigo vira um item só. */
export function beneficiosList(v) {
  if (!v) return [];
  try { const a = JSON.parse(v); if (Array.isArray(a)) return a.map(String); } catch { /* texto livre antigo */ }
  return [String(v)];
}

// etapas da candidatura que uma entrevista pode marcar, e a coluna de data de cada uma
const ETAPA_DATA = {
  'Teste / Desafio': null,
  'Entrevista RH': 'entrevista_rh',
  'Entrevista Técnica': 'entrevista_tecnica',
  'Entrevista Gestor / Final': 'entrevista_final',
};
const FUNIL = ['Inscrição', 'Teste / Desafio', 'Entrevista RH', 'Entrevista Técnica', 'Entrevista Gestor / Final', 'Documentos / Proposta'];

function resumo(e) {
  const linhas = [];
  const add = (label, v) => { if (v != null && String(v).trim() !== '') linhas.push(`${label}: ${v}`); };
  const dinheiro = (v, periodo) => {
    const n = parseBRL(v);
    if (n == null) return v;
    if (periodo === 'dia') return `${formatBRL(n)} por dia (≈ ${formatBRL(monthly(n, 'dia'))}/mês)`;
    return periodo === 'mes' ? `${formatBRL(n)} por mês` : formatBRL(n);
  };
  add('Modelo de trabalho', e.modelo_trabalho);
  add('Horário', e.horario);
  add('Local', e.local);
  add('Salário', e.salario && dinheiro(e.salario));
  add('VR', e.vr && dinheiro(e.vr, e.vr_periodo));
  add('VA', e.va && dinheiro(e.va, e.va_periodo));
  add('Benefícios', beneficiosList(e.beneficios).join(', '));
  if (e.plr) {
    const sal = parseBRL(e.salario);
    const n = Number(e.plr_salarios);
    add('PLR', n ? `${String(n).replace('.', ',')} salário${n === 1 ? '' : 's'}${sal ? ` (≈ ${formatBRL(sal * n)})` : ''}` : 'sim');
  }
  add('Gerente', e.gerente);
  add('Coordenador', e.coordenador);
  add('Entrevistadores', e.entrevistadores);
  const dia = e.data ? `${e.data.slice(8, 10)}/${e.data.slice(5, 7)}/${e.data.slice(0, 4)}` : '';
  return `[entrevista #${e.id}] ${[e.etapa, dia].filter(Boolean).join(' · ')}\n${linhas.join('\n')}\n[/entrevista #${e.id}]`;
}

/** O que "Finalizar entrevista" muda na candidatura (não volta etapa, não mexe em encerrada, não duplica o resumo). */
export function applicationPatch(e, app) {
  const patch = {};
  const encerrada = app.status === 'Encerrado' || app.etapa === 'Encerrado';
  if (!encerrada && e.etapa in ETAPA_DATA && FUNIL.indexOf(e.etapa) > FUNIL.indexOf(app.etapa)) patch.etapa = e.etapa;
  if (ETAPA_DATA[e.etapa] && e.data) patch[ETAPA_DATA[e.etapa]] = e.data.slice(0, 10);
  if (e.modelo_trabalho?.trim()) patch.modalidade = e.modelo_trabalho.trim();
  if (e.local?.trim()) patch.local = e.local.trim();
  // salário, vales, PLR, benefícios e nomes vão para os campos da candidatura (vazio não apaga o que já tem)
  const tem = (v) => v != null && String(v).trim() !== '';
  for (const k of ['salario', 'horario', 'gerente', 'coordenador']) if (tem(e[k])) patch[k] = String(e[k]).trim();
  for (const k of ['vr', 'va']) if (tem(e[k])) { patch[k] = String(e[k]).trim(); patch[`${k}_periodo`] = e[`${k}_periodo`] ?? (k === 'vr' ? 'dia' : 'mes'); }
  if (e.plr != null) { patch.plr = e.plr ? 1 : 0; if (e.plr && e.plr_salarios != null) patch.plr_salarios = Number(e.plr_salarios); }
  const lista = beneficiosList(e.beneficios);
  if (lista.length) patch.beneficios = JSON.stringify(lista);
  const bloco = resumo(e);
  const obs = app.observacoes ?? '';
  const rx = new RegExp(`\\[entrevista #${e.id}\\][\\s\\S]*?\\[/entrevista #${e.id}\\]`);
  patch.observacoes = rx.test(obs) ? obs.replace(rx, bloco) : (obs.trim() ? `${obs.trimEnd()}\n\n${bloco}` : bloco);
  return patch;
}
export const REC_TIPOS = ['minha_voz', 'completa'];
const QUESTION_FIELDS = ['pergunta', 'nota', 'rec_id', 't_seg'];
const EXT = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a' };

function pick(data, allowed) {
  const out = {};
  for (const [k, v] of Object.entries(data ?? {})) {
    if (!allowed.includes(k)) throw new Error(`Campo desconhecido: ${k}`);
    if (v === undefined) continue;
    out[k] = v === '' ? null : v;
  }
  return out;
}

export function createInterviews(db, { mediaDir }) {
  const now = () => new Date().toISOString();
  const get = (table, id) => db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) ?? null;
  function must(table, id) {
    const row = get(table, id);
    if (!row) { const e = new Error(`Não encontrado: ${table} ${id}`); e.status = 404; throw e; }
    return row;
  }
  function insert(table, row) {
    const keys = Object.keys(row);
    return Number(db.prepare(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map((k) => `:${k}`).join(', ')})`).run(row).lastInsertRowid);
  }
  function update(table, id, row) {
    const keys = Object.keys(row);
    if (keys.length) db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = :${k}`).join(', ')} WHERE id = :id`).run({ ...row, id });
  }

  function list() {
    return db.prepare(`SELECT i.*,
        (SELECT COUNT(*) FROM interview_questions q WHERE q.interview_id = i.id) AS n_perguntas,
        (SELECT COUNT(*) FROM interview_recordings r WHERE r.interview_id = i.id) AS n_gravacoes
      FROM interviews i ORDER BY COALESCE(i.data, i.criado_em) DESC, i.id DESC`).all();
  }

  function getOne(id) {
    const e = must('interviews', id);
    return {
      ...e,
      questions: db.prepare('SELECT * FROM interview_questions WHERE interview_id = ? ORDER BY ordem').all(id),
      recordings: db.prepare('SELECT * FROM interview_recordings WHERE interview_id = ? ORDER BY id').all(id),
    };
  }

  function add(data) {
    const row = pick(data, INTERVIEW_FIELDS);
    if (row.application_id) {
      const app = must('applications', Number(row.application_id));
      row.application_id = app.id;
      row.empresa ??= app.empresa;
      row.cargo ??= app.cargo;
      row.modelo_trabalho ??= app.modalidade;
      row.local ??= app.local;
    }
    if (!row.empresa) throw new Error('Informe a empresa (ou escolha a candidatura)');
    row.criado_em = row.atualizado_em = now();
    return { id: insert('interviews', row) };
  }

  function updateOne(id, patch) {
    must('interviews', id);
    const row = pick(patch, INTERVIEW_FIELDS);
    if ('empresa' in row && !row.empresa) throw new Error('Informe a empresa');
    for (const k of ['vr_periodo', 'va_periodo']) {
      if (row[k] != null && !PERIODOS.includes(row[k])) throw new Error(`${k} inválido: ${row[k]}. Permitidos: ${PERIODOS.join(', ')}`);
    }
    if (row.application_id != null) row.application_id = must('applications', Number(row.application_id)).id;
    if ('plr' in row) row.plr = row.plr ? 1 : 0;
    if (row.plr_salarios != null) row.plr_salarios = Number(String(row.plr_salarios).replace(',', '.')) || null;
    row.atualizado_em = now();
    update('interviews', id, row);
    return getOne(id);
  }

  function addQuestion(id, data) {
    must('interviews', id);
    const row = pick(data, QUESTION_FIELDS);
    if (!row.pergunta?.trim()) throw new Error('Informe a pergunta');
    const { n } = db.prepare('SELECT COALESCE(MAX(ordem), 0) AS n FROM interview_questions WHERE interview_id = ?').get(id);
    return { id: insert('interview_questions', { ...row, pergunta: row.pergunta.trim(), interview_id: id, ordem: n + 1, criado_em: now() }) };
  }

  function updateQuestion(qid, patch) {
    must('interview_questions', qid);
    const row = pick(patch, ['pergunta', 'nota']);
    if ('pergunta' in row && !row.pergunta?.trim()) throw new Error('Informe a pergunta');
    update('interview_questions', qid, row);
    return get('interview_questions', qid);
  }

  function deleteQuestion(qid) {
    const q = must('interview_questions', qid);
    db.prepare('DELETE FROM interview_questions WHERE id = ?').run(qid);
    db.prepare('UPDATE interview_questions SET ordem = ordem - 1 WHERE interview_id = ? AND ordem > ?').run(q.interview_id, q.ordem);
    return { deleted: qid };
  }

  function startRecording(id, { tipo, mime = 'audio/webm' } = {}) {
    must('interviews', id);
    if (!REC_TIPOS.includes(tipo)) throw new Error(`tipo inválido: ${tipo}. Permitidos: ${REC_TIPOS.join(', ')}`);
    const base = String(mime).split(';')[0].trim().toLowerCase();
    if (!EXT[base]) throw new Error(`Formato de áudio inválido: ${mime}`);
    const rid = insert('interview_recordings', { interview_id: id, tipo, arquivo: '', mime: base, inicio: now() });
    const arquivo = `${id}/${rid}-${tipo}.${EXT[base]}`;
    fs.mkdirSync(path.join(mediaDir, String(id)), { recursive: true });
    fs.writeFileSync(path.join(mediaDir, arquivo), '');
    update('interview_recordings', rid, { arquivo });
    return { id: rid };
  }

  function appendChunk(rid, buf) {
    const r = must('interview_recordings', rid);
    if (r.finalizada) throw new Error('Gravação já finalizada');
    fs.appendFileSync(path.join(mediaDir, r.arquivo), buf);
    db.prepare('UPDATE interview_recordings SET bytes = bytes + ? WHERE id = ?').run(buf.length, rid);
    return { bytes: r.bytes + buf.length };
  }

  function finishRecording(rid, { duracao_seg } = {}) {
    must('interview_recordings', rid);
    update('interview_recordings', rid, { finalizada: 1, duracao_seg: Number.isFinite(Number(duracao_seg)) ? Math.round(Number(duracao_seg)) : null });
    return get('interview_recordings', rid);
  }

  function markFinished(id) {
    must('interviews', id);
    update('interviews', id, { finalizada_em: now() });
    return getOne(id);
  }

  /** Arquivar (true) ou desarquivar (false): a entrevista some da lista principal, mas nada é apagado. */
  function archive(id, on) {
    must('interviews', id);
    update('interviews', id, { arquivada_em: on ? now() : null, atualizado_em: now() });
    return getOne(id);
  }

  /** Excluir de vez: perguntas, gravações e os arquivos de áudio dela. A candidatura ligada não é tocada. */
  function remove(id) {
    must('interviews', id);
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM interview_questions WHERE interview_id = ?').run(id);
      db.prepare('DELETE FROM interview_recordings WHERE interview_id = ?').run(id);
      db.prepare('DELETE FROM interviews WHERE id = ?').run(id);
      db.exec('COMMIT');
    } catch (err) { db.exec('ROLLBACK'); throw err; }
    // a pasta de áudio é só desta entrevista (data/interviews/<id>)
    fs.rmSync(path.join(mediaDir, String(id)), { recursive: true, force: true });
    return { deleted: id };
  }

  function recordingFile(rid) {
    const r = must('interview_recordings', rid);
    return { file: path.join(mediaDir, r.arquivo), mime: r.mime };
  }

  return { list, get: getOne, add, update: updateOne, addQuestion, updateQuestion, deleteQuestion, markFinished, archive, remove, startRecording, appendChunk, finishRecording, recordingFile };
}
