// JavaScript (Node test runner)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../lib/db.js';
import { createRepo } from '../lib/repo.js';
import { createInterviews, INTERVIEW_FIELDS, applicationPatch } from '../lib/interviews.js';

function make() {
  const db = openDb(':memory:');
  const repo = createRepo(db, { today: () => '2026-12-07' });
  const mediaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-int-'));
  return { repo, mediaDir, iv: createInterviews(db, { mediaDir }) };
}

test('campos padrão da entrevista', () => {
  for (const f of ['modelo_trabalho', 'salario', 'horario', 'vr', 'va', 'beneficios', 'local', 'gerente', 'coordenador', 'notas']) {
    assert.ok(INTERVIEW_FIELDS.includes(f), f);
  }
});

test('nova entrevista ligada à candidatura copia empresa, cargo, modelo e local', () => {
  const { repo, iv } = make();
  const appId = repo.addApplication({ empresa: 'Pier', cargo: 'Analista de Fraude', modalidade: 'Híbrido', local: 'São Paulo' }).id;
  const { id } = iv.add({ application_id: appId, etapa: 'Entrevista Técnica', data: '2026-12-09T10:00' });
  const e = iv.get(id);
  assert.equal(e.empresa, 'Pier');
  assert.equal(e.cargo, 'Analista de Fraude');
  assert.equal(e.modelo_trabalho, 'Híbrido');
  assert.equal(e.local, 'São Paulo');
  assert.deepEqual(e.questions, []);
  assert.deepEqual(e.recordings, []);
});

test('entrevista sem candidatura precisa de empresa; campo desconhecido lança', () => {
  const { iv } = make();
  assert.throws(() => iv.add({ cargo: 'X' }), /empresa/);
  assert.throws(() => iv.add({ empresa: 'A', cpf: '1' }), /Campo desconhecido/);
});

test('update salva os campos e nunca mexe na empresa vazia', () => {
  const { iv } = make();
  const { id } = iv.add({ empresa: 'Empresa Beta' });
  iv.update(id, { salario: 'R$ 5.000', vr: 'R$ 40/dia', gerente: 'Ana' });
  const e = iv.get(id);
  assert.equal(e.salario, 'R$ 5.000');
  assert.equal(e.gerente, 'Ana');
  assert.throws(() => iv.update(id, { empresa: '' }), /empresa/);
});

test('perguntas ficam na ordem, guardam o tempo da gravação e renumeram ao apagar', () => {
  const { iv } = make();
  const { id } = iv.add({ empresa: 'Empresa Beta' });
  const q1 = iv.addQuestion(id, { pergunta: 'Fale sobre você' }).id;
  const q2 = iv.addQuestion(id, { pergunta: 'Um caso de fraude', rec_id: null, t_seg: 192 }).id;
  iv.addQuestion(id, { pergunta: 'Pretensão salarial' });
  iv.updateQuestion(q2, { nota: 'Faltou citar números' });
  iv.deleteQuestion(q1);
  const qs = iv.get(id).questions;
  assert.deepEqual(qs.map((q) => [q.ordem, q.pergunta]), [[1, 'Um caso de fraude'], [2, 'Pretensão salarial']]);
  assert.equal(qs[0].t_seg, 192);
  assert.equal(qs[0].nota, 'Faltou citar números');
});

test('gravação: cria arquivo, junta os pedaços na ordem e finaliza com a duração', () => {
  const { iv, mediaDir } = make();
  const { id } = iv.add({ empresa: 'Empresa Beta' });
  const rec = iv.startRecording(id, { tipo: 'minha_voz', mime: 'audio/webm;codecs=opus' });
  iv.appendChunk(rec.id, Buffer.from('abc'));
  iv.appendChunk(rec.id, Buffer.from('def'));
  iv.finishRecording(rec.id, { duracao_seg: 65 });
  const r = iv.get(id).recordings[0];
  assert.equal(r.tipo, 'minha_voz');
  assert.equal(r.bytes, 6);
  assert.equal(r.duracao_seg, 65);
  assert.equal(r.finalizada, 1);
  const f = iv.recordingFile(rec.id);
  assert.ok(f.file.startsWith(mediaDir));
  assert.equal(fs.readFileSync(f.file, 'utf8'), 'abcdef');
  assert.equal(f.mime, 'audio/webm');
});

test('gravação: tipo inválido lança; pedaço depois de finalizar lança', () => {
  const { iv } = make();
  const { id } = iv.add({ empresa: 'Empresa Beta' });
  assert.throws(() => iv.startRecording(id, { tipo: 'video' }), /tipo/);
  const rec = iv.startRecording(id, { tipo: 'completa', mime: 'audio/webm' });
  iv.finishRecording(rec.id, { duracao_seg: 1 });
  assert.throws(() => iv.appendChunk(rec.id, Buffer.from('x')), /finalizada/);
});

test('list traz contagem de perguntas e gravações, mais recente primeiro', () => {
  const { iv } = make();
  const a = iv.add({ empresa: 'A', data: '2026-12-01T10:00' }).id;
  const b = iv.add({ empresa: 'B', data: '2026-12-09T10:00' }).id;
  iv.addQuestion(a, { pergunta: 'x' });
  const l = iv.list();
  assert.deepEqual(l.map((e) => e.id), [b, a]);
  assert.equal(l[1].n_perguntas, 1);
  assert.equal(l[1].n_gravacoes, 0);
});

test('campos novos: períodos do VR/VA, PLR e lista de benefícios', () => {
  for (const f of ['vr_periodo', 'va_periodo', 'plr', 'plr_salarios']) assert.ok(INTERVIEW_FIELDS.includes(f), f);
  const { iv } = make();
  const { id } = iv.add({ empresa: 'Empresa Beta' });
  iv.update(id, { vr_periodo: 'dia', plr: 1, plr_salarios: 2.5, beneficios: JSON.stringify(['Plano de saúde']) });
  const e = iv.get(id);
  assert.equal(e.vr_periodo, 'dia');
  assert.equal(e.plr_salarios, 2.5);
  assert.throws(() => iv.update(id, { vr_periodo: 'semana' }), /vr_periodo/);
});

test('ligar a uma candidatura que não existe lança', () => {
  const { iv } = make();
  const { id } = iv.add({ empresa: 'Empresa Beta' });
  assert.throws(() => iv.update(id, { application_id: 999 }), /Não encontrado/);
});

const entrevista = (extra = {}) => ({
  id: 7, etapa: 'Entrevista Técnica', data: '2026-12-09T10:00', modelo_trabalho: 'Híbrido 3x', local: 'Pinheiros',
  salario: 'R$ 5.500,00', horario: '9h às 18h', vr: 'R$ 40,00', vr_periodo: 'dia', va: 'R$ 600,00', va_periodo: 'mes',
  beneficios: JSON.stringify(['Plano de saúde', 'Odontológico', 'Auxílio creche']), plr: 1, plr_salarios: 2,
  gerente: 'Ana', coordenador: 'Bruno', entrevistadores: 'Ana (gerente)', ...extra,
});

test('applicationPatch avança a etapa, grava a data e resume a entrevista nas observações', () => {
  const p = applicationPatch(entrevista(), { etapa: 'Inscrição', status: 'Aberto', observacoes: 'Nota antiga' });
  assert.equal(p.etapa, 'Entrevista Técnica');
  assert.equal(p.entrevista_tecnica, '2026-12-09');
  assert.equal(p.modalidade, 'Híbrido 3x');
  assert.equal(p.local, 'Pinheiros');
  assert.match(p.observacoes, /^Nota antiga\n\n\[entrevista #7\]/);
  assert.match(p.observacoes, /Salário: R\$ 5\.500,00/);
  assert.match(p.observacoes, /VR: R\$ 40,00 por dia \(≈ R\$ 880,00\/mês\)/);
  assert.match(p.observacoes, /VA: R\$ 600,00 por mês/);
  assert.match(p.observacoes, /Benefícios: Plano de saúde, Odontológico, Auxílio creche/);
  assert.match(p.observacoes, /PLR: 2 salários \(≈ R\$ 11\.000,00\)/);
  assert.match(p.observacoes, /Gerente: Ana/);
  assert.match(p.observacoes, /\[\/entrevista #7\]$/);
});

test('applicationPatch não volta etapa, não mexe em encerrada e não duplica o resumo', () => {
  const p1 = applicationPatch(entrevista({ etapa: 'Entrevista RH' }), { etapa: 'Entrevista Gestor / Final', status: 'Aberto' });
  assert.equal(p1.etapa, undefined);
  assert.equal(p1.entrevista_rh, '2026-12-09');
  const p2 = applicationPatch(entrevista(), { etapa: 'Encerrado', status: 'Encerrado' });
  assert.equal(p2.etapa, undefined);
  const primeira = applicationPatch(entrevista(), { etapa: 'Inscrição', observacoes: null }).observacoes;
  const segunda = applicationPatch(entrevista({ salario: 'R$ 6.000,00' }), { etapa: 'Entrevista Técnica', observacoes: primeira }).observacoes;
  assert.equal((segunda.match(/\[entrevista #7\]/g) ?? []).length, 1);
  assert.match(segunda, /R\$ 6\.000,00/);
  const p3 = applicationPatch(entrevista({ etapa: 'Outra', modelo_trabalho: null, local: '' }), { etapa: 'Inscrição' });
  assert.equal(p3.etapa, undefined);
  assert.equal('modalidade' in p3, false);
  assert.equal('local' in p3, false);
});

test('applicationPatch copia salário, vales, PLR, benefícios e nomes para a candidatura (sem apagar com vazio)', () => {
  const p = applicationPatch(entrevista(), { etapa: 'Inscrição' });
  assert.equal(p.salario, 'R$ 5.500,00');
  assert.equal(p.horario, '9h às 18h');
  assert.equal(p.vr, 'R$ 40,00');
  assert.equal(p.vr_periodo, 'dia');
  assert.equal(p.va_periodo, 'mes');
  assert.equal(p.plr, 1);
  assert.equal(p.plr_salarios, 2);
  assert.deepEqual(JSON.parse(p.beneficios), ['Plano de saúde', 'Odontológico', 'Auxílio creche']);
  assert.equal(p.gerente, 'Ana');
  assert.equal(p.coordenador, 'Bruno');
  const vazio = applicationPatch(entrevista({ salario: '', vr: null, beneficios: null, plr: null, gerente: '  ' }), { etapa: 'Inscrição' });
  for (const k of ['salario', 'vr', 'vr_periodo', 'beneficios', 'plr', 'plr_salarios', 'gerente']) assert.equal(k in vazio, false, k);
});

test('arquivar esconde da lista principal e desarquivar traz de volta', () => {
  const { iv } = make();
  const { id } = iv.add({ empresa: 'Vc é foda', cargo: 'Teste' });
  iv.add({ empresa: 'Pier' });
  iv.archive(id, true);
  assert.ok(iv.get(id).arquivada_em);
  assert.equal(iv.list().find((e) => e.id === id).arquivada_em != null, true);
  iv.archive(id, false);
  assert.equal(iv.get(id).arquivada_em, null);
});

test('excluir apaga a entrevista, as perguntas, as gravações e os arquivos de áudio', () => {
  const { iv, mediaDir } = make();
  const { id } = iv.add({ empresa: 'Vc é foda' });
  iv.addQuestion(id, { pergunta: 'Fale de você' });
  const { id: rid } = iv.startRecording(id, { tipo: 'minha_voz', mime: 'audio/webm' });
  iv.appendChunk(rid, Buffer.from('abc'));
  const pasta = path.join(mediaDir, String(id));
  assert.ok(fs.existsSync(pasta));
  assert.deepEqual(iv.remove(id), { deleted: id });
  assert.throws(() => iv.get(id), /Não encontrado/);
  assert.equal(fs.existsSync(pasta), false);
  assert.equal(iv.list().length, 0);
});

test('excluir não mexe na candidatura ligada', () => {
  const { repo, iv } = make();
  const appId = repo.addApplication({ empresa: 'Pier', cargo: 'Analista' }).id;
  const { id } = iv.add({ application_id: appId });
  iv.remove(id);
  assert.equal(repo.getApplication(appId).empresa, 'Pier');
});
