// JavaScript (Node test runner)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../lib/db.js';
import { createRepo } from '../lib/repo.js';

const TODAY = '2026-12-07';
const make = () => createRepo(openDb(':memory:'), { today: () => TODAY });
const app = (extra = {}) => ({ empresa: 'Empresa Alfa', cargo: 'Analista de Prevenção a Fraude Jr', ...extra });
const queue = (r) => r.pendingQueue().map((q) => `${q.entidade}:${q.entidade_id}:${q.operacao}`);

test('addApplication com nivel sem acento lança', () => {
  assert.throws(() => make().addApplication(app({ nivel: 'Senior' })), /Permitidos/);
});

test('addApplication com campo desconhecido lança', () => {
  assert.throws(() => make().addApplication(app({ cpf: '123' })), /Campo desconhecido: cpf/);
});

test('addApplication preenche follow_up +7 e limite_retorno +30', () => {
  const r = make();
  const { id } = r.addApplication(app({ data_candidatura: '2026-12-07' }));
  const row = r.getApplication(id);
  assert.equal(row.follow_up, '2026-12-14');
  assert.equal(row.limite_retorno, '2027-01-06');
  assert.equal(row.status, 'Aberto');
  assert.equal(row.origem, 'manual');
});

test('findDuplicate ignora acento e maiúscula', () => {
  const r = make();
  r.addApplication(app({ empresa: 'Ômega', cargo: 'Analista de Crédito' }));
  assert.equal(r.findDuplicate({ empresa: 'omega' }).length, 1);
  assert.equal(r.findDuplicate({ empresa: 'omega', cargo: 'credito' }).length, 1);
  assert.equal(r.findDuplicate({ empresa: 'omega', cargo: 'fraude' }).length, 0);
});

test('addLead com link repetido devolve duplicated:true e não cria linha', () => {
  const r = make();
  const lead = { empresa: 'Empresa Beta', cargo: 'Fraude Jr', link: 'https://x/1' };
  assert.equal(r.addLead(lead).duplicated, false);
  assert.equal(r.addLead(lead).duplicated, true);
  assert.equal(r.listLeads({}).length, 1);
});

test('markLeadApplied cria a candidatura e marca o lead', () => {
  const r = make();
  const { id } = r.addLead({ empresa: 'Empresa Beta', cargo: 'Fraude Jr', link: 'https://x/1', indice: 80, tipo_vaga: 'fraude' });
  const { applicationId } = r.markLeadApplied(id, {});
  const a = r.getApplication(applicationId);
  assert.equal(a.indice, 80);
  assert.equal(a.data_candidatura, TODAY);
  assert.equal(r.listLeads({})[0].status, 'candidatada');
});

test('completeAction marca feito e enfileira complete', () => {
  const r = make();
  const { id } = r.addAction({ tipo: 'inscricao', titulo: 'Enviar documentos', prazo: '2026-12-09' });
  r.completeAction(id);
  assert.equal(r.getAction(id).feito, 1);
  assert.equal(r.getAction(id).feito_em, TODAY);
  assert.ok(queue(r).includes(`action:${id}:complete`));
});

test('remover entrevista_rh enfileira a sincronização da candidatura (uma vez só)', () => {
  const r = make();
  const { id } = r.addApplication(app({ entrevista_rh: '2026-12-10T14:00' }));
  r.updateApplication(id, { entrevista_rh: null });
  r.updateApplication(id, { observacoes: 'só nota' });
  assert.deepEqual(queue(r), [`application:${id}:upsert`]);
});

test('importação do Notion só enfileira quem tem data de hoje em diante', () => {
  const r = make();
  r.addApplication(app({ origem: 'notion-import', data_candidatura: '2026-10-01', follow_up: '2026-10-08', limite_retorno: '2026-10-31' }));
  const { id } = r.addApplication(app({ origem: 'notion-import', data_candidatura: '2026-12-05', entrevista_rh: '2026-12-15' }));
  assert.deepEqual(queue(r), [`application:${id}:upsert`]);
});

test('apply30DayRule fecha só as velhas e nunca apaga', () => {
  const r = make();
  const velha = r.addApplication(app({ data_candidatura: '2026-11-01' })).id;
  const nova = r.addApplication(app({ data_candidatura: '2026-12-01' })).id;
  const { closed } = r.apply30DayRule();
  assert.deepEqual(closed, [velha]);
  const v = r.getApplication(velha);
  assert.equal(v.status, 'Encerrado');
  assert.equal(v.etapa, 'Encerrado');
  assert.equal(v.follow_up, null);
  assert.equal(r.getApplication(nova).status, 'Aberto');
  assert.equal(r.listApplications({}).length, 2);
});

test('stats não conta Banco de Talentos e mede entrevista por tipo', () => {
  const r = make();
  r.addApplication(app({ tipo_vaga: 'fraude', data_candidatura: '2026-12-01', entrevista_rh: '2026-12-05' }));
  r.addApplication(app({ tipo_vaga: 'fraude', data_candidatura: '2026-12-01' }));
  r.addApplication(app({ tipo_vaga: 'dados_bi', etapa: 'Banco de Talentos' }));
  const s = r.stats();
  assert.equal(s.aplicadas, 2);
  assert.equal(s.abertas, 2);
  assert.deepEqual(s.entrevistaPorTipo.fraude, { total: 2, entrevistas: 1 });
  assert.equal(s.entrevistaPorTipo.dados_bi, undefined);
  assert.deepEqual(s.porDia, [{ dia: '2026-12-01', n: 2 }]);
});

test('estudo: projeto com tarefas, concluir e reabrir', () => {
  const r = make();
  const p = r.addStudyProject({ titulo: 'SQL avançado', status: 'ativo' }).id;
  const t = r.addStudyTask({ project_id: p, titulo: 'Window functions', due: '2026-12-10', horario: '19:00' }).id;
  r.completeStudyTask(t, true);
  assert.equal(r.listStudy()[0].tasks[0].feito, 1);
  r.completeStudyTask(t, false);
  assert.equal(r.listStudy()[0].tasks[0].feito, 0);
  assert.ok(queue(r).includes(`study_task:${t}:complete`) || queue(r).includes(`study_task:${t}:upsert`));
  assert.throws(() => r.addStudyProject({ titulo: 'x', status: 'feito' }), /Permitidos/);
});

test('runs: início, fim e última execução', () => {
  const r = make();
  assert.equal(r.lastRun(), null);
  const { id } = r.runStart();
  r.runFinish(id, { encontradas: 40, eliminadas: 25, resumo: 'ok' });
  assert.equal(r.lastRun().encontradas, 40);
  assert.ok(r.lastRun().finished_at);
});

test('stats conta pendências abertas e atrasadas (não as concluídas)', () => {
  const r = make();
  r.addAction({ tipo: 'mensagem', titulo: 'Pier — feedback', prazo: '2026-12-06' });
  r.addAction({ tipo: 'inscricao', titulo: 'Empresa Beta — candidatar', prazo: '2026-12-09' });
  r.addAction({ tipo: 'inscricao', titulo: 'Empresa Gama — candidatar' });
  const feita = r.addAction({ tipo: 'teste', titulo: 'iFood — case', prazo: '2026-12-01' }).id;
  r.completeAction(feita);
  const s = r.stats();
  assert.equal(s.pendencias, 3);
  assert.equal(s.pendenciasAtrasadas, 1);
});

test('estudo: arquivar projeto (status arquivado)', () => {
  const r = make();
  const p = r.addStudyProject({ titulo: 'Teste', status: 'ativo' }).id;
  assert.equal(r.updateStudyProject(p, { status: 'arquivado' }).status, 'arquivado');
});

test('estudo: excluir projeto apaga tarefas e enfileira a remoção no Google', () => {
  const r = make();
  const p = r.addStudyProject({ titulo: 'Teste', status: 'ativo' }).id;
  const outro = r.addStudyProject({ titulo: 'Fica', status: 'ativo' }).id;
  const t1 = r.addStudyTask({ project_id: p, titulo: 'A', due: '2026-12-08' }).id;
  const t2 = r.addStudyTask({ project_id: p, titulo: 'B' }).id;
  r.addStudyTask({ project_id: outro, titulo: 'C' });
  for (const q of r.pendingQueue()) r.dequeue(q.id);
  assert.deepEqual(r.deleteStudyProject(p), { deleted: p, tasks: 2 });
  assert.equal(r.getStudyProject(p), null);
  assert.equal(r.getStudyTask(t1), null);
  assert.deepEqual(r.listStudy().map((x) => x.titulo), ['Fica']);
  assert.deepEqual(queue(r).sort(), [`study_task:${t1}:upsert`, `study_task:${t2}:upsert`].sort());
  assert.throws(() => r.deleteStudyProject(p), /não encontrado/i);
});

test('addAction sem prazo usa a regra: inscrição +3 dias úteis, mensagem +1, e manda para o Google', () => {
  const r = make(); // hoje = 2026-12-07 (segunda)
  const ins = r.addAction({ tipo: 'inscricao', titulo: 'Empresa Beta — candidatar' }).id;
  const msg = r.addAction({ tipo: 'mensagem', titulo: 'Pier — feedback' }).id;
  const acomp = r.addAction({ tipo: 'acompanhar', titulo: 'Mercado Livre — ver resposta' }).id;
  const fixo = r.addAction({ tipo: 'inscricao', titulo: 'Sofisa', prazo: '2027-01-01' }).id;
  const byId = Object.fromEntries(r.listActions().map((a) => [a.id, a.prazo]));
  assert.equal(byId[ins], '2026-12-10');
  assert.equal(byId[msg], '2026-12-08');
  assert.equal(byId[acomp], null);
  assert.equal(byId[fixo], '2027-01-01');
  assert.ok(queue(r).includes(`action:${ins}:upsert`));
  assert.ok(queue(r).includes(`action:${acomp}:upsert`)); // sem prazo também vira Google Task
});

test('candidatura guarda salário, benefícios, PLR e previsão de início', () => {
  const r = make();
  const { id } = r.addApplication(app());
  r.updateApplication(id, { salario: 'R$ 5.500,00', vr: 'R$ 40,00', vr_periodo: 'dia', va_periodo: 'mes', plr: true, plr_salarios: 2,
    beneficios: JSON.stringify(['Plano de saúde']), horario: '9h às 18h', gerente: 'Ana', coordenador: 'Bruno', previsao_inicio: '2027-01-11' });
  const a = r.getApplication(id);
  assert.equal(a.salario, 'R$ 5.500,00');
  assert.equal(a.plr, 1);
  assert.equal(a.previsao_inicio, '2027-01-11');
  assert.throws(() => r.updateApplication(id, { vr_periodo: 'semana' }), /Permitidos/);
});

test('excluir candidatura: apaga pendências ligadas, solta a vaga do dia e manda tirar os eventos do Google', () => {
  const r = make();
  const lead = r.addLead({ empresa: 'Teste 123', cargo: 'Vc é foda', link: 'https://x/teste-123' });
  const { applicationId: id } = r.markLeadApplied(lead.id);
  const outra = r.addApplication(app()).id;
  const pend = r.addAction({ tipo: 'mensagem', titulo: 'responder recrutador', application_id: id }).id;
  const solta = r.addAction({ tipo: 'mensagem', titulo: 'outra vaga', application_id: outra }).id;
  assert.deepEqual(r.deleteApplication(id), { deleted: id, actions: 1 });
  assert.ok(!r.getApplication(id));
  assert.ok(!r.getAction(pend));
  assert.ok(r.getAction(solta)); // pendência de outra vaga fica
  assert.ok(r.getApplication(outra));
  const l = r.listLeads().find((x) => x.id === lead.id);
  assert.equal(l.application_id, null); // a vaga do dia continua guardada, só sem o vínculo
  const fila = r.pendingQueue().map((q) => `${q.entidade}:${q.entidade_id}`);
  assert.ok(fila.includes(`application:${id}`));
  assert.ok(fila.includes(`action:${pend}`));
  assert.throws(() => r.deleteApplication(id), /Não encontrado/);
});

test('pendência de inscrição: "me candidatei" cria a candidatura pela vaga do dia (link) e liga', () => {
  const r = make();
  const lead = r.addLead({ empresa: 'Delta/Saúde', cargo: 'Analista Compliance Júnior', link: 'https://delta.gupy.io/job/123' });
  const { id } = r.addAction({ tipo: 'inscricao', titulo: 'Delta/Saúde — candidatar', url: 'https://delta.gupy.io/job/123/?utm=x' });
  const res = r.decideApplication(id, 'candidatei');
  assert.equal(res.action.feito, 1);
  assert.equal(res.action.decisao, 'candidatei');
  const app = r.getApplication(res.applicationId);
  assert.equal(app.empresa, 'Delta/Saúde');
  assert.equal(res.action.application_id, app.id);
  assert.equal(r.listLeads().find((l) => l.id === lead.id).status, 'candidatada');
});

test('pendência de inscrição: "ignorei" fecha e descarta a vaga do dia, sem candidatura', () => {
  const r = make();
  const lead = r.addLead({ empresa: 'Empresa Épsilon', cargo: 'Fraud Strategy', link: 'https://linkedin.com/jobs/view/9' });
  const { id } = r.addAction({ tipo: 'inscricao', titulo: 'Empresa Épsilon — candidatar', url: 'https://linkedin.com/jobs/view/9' });
  const res = r.decideApplication(id, 'ignorei');
  assert.equal(res.action.feito, 1);
  assert.equal(res.action.decisao, 'ignorei');
  assert.equal(res.applicationId, null);
  assert.equal(r.listLeads().find((l) => l.id === lead.id).status, 'descartada');
  assert.equal(r.listApplications().length, 0);
});

test('"me candidatei" sem vaga do dia cria a candidatura pelo título; decisão inválida lança', () => {
  const r = make();
  const { id } = r.addAction({ tipo: 'inscricao', titulo: 'Zeta — Analista de Fraude: candidatar-se', url: 'https://x/sem-lead' });
  const res = r.decideApplication(id, 'candidatei');
  const app = r.getApplication(res.applicationId);
  assert.equal(app.empresa, 'Zeta');
  assert.equal(app.cargo, 'Analista de Fraude');
  assert.equal(app.link, 'https://x/sem-lead');
  assert.throws(() => r.decideApplication(id, 'talvez'), /candidatei ou ignorei/);
});

test('listActions traz o índice da vaga (candidatura ligada ou vaga do dia pelo link)', () => {
  const r = make();
  r.addLead({ empresa: 'A', cargo: 'X', link: 'https://v/1', indice: 82 });
  const app = r.addApplication({ empresa: 'B', cargo: 'Y', indice: 90 }).id;
  const a = r.addAction({ tipo: 'inscricao', titulo: 'A — X', url: 'https://v/1/?utm=z' }).id;
  const b = r.addAction({ tipo: 'teste', titulo: 'B — teste', application_id: app }).id;
  const c = r.addAction({ tipo: 'mensagem', titulo: 'C — oi' }).id;
  const by = Object.fromEntries(r.listActions().map((x) => [x.id, x.indice]));
  assert.equal(by[a], 82);
  assert.equal(by[b], 90);
  assert.equal(by[c], null);
});
