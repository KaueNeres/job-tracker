// JavaScript (Node test runner)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../lib/db.js';
import { createRepo } from '../lib/repo.js';
import { createServer } from '../server.js';
import { createInterviews } from '../lib/interviews.js';

const TODAY = '2026-12-07';
const servers = [];
after(() => servers.forEach((s) => s.close()));

async function start({ checklist } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-s-'));
  if (checklist) fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ loginChecklist: checklist }));
  const plan = path.join(dir, 'plano.md');
  fs.writeFileSync(plan, '# Plano\n## Estudos\n- [ ] SQL (2026-12-20)\n');
  const repo = createRepo(openDb(':memory:'), { today: () => TODAY });
  const calls = [];
  const alive = new Set();
  const launcher = {
    runAgent: (d, prompt) => { calls.push(['runAgent', prompt]); alive.add(4242); return { id: 4242 }; },
    isAlive: (pid) => alive.has(pid),
    showWindow: (pid) => calls.push(['showWindow', pid]),
    openUrls: (urls) => calls.push(['openUrls', urls]),
  };
  const google = { isConfigured: () => false, isConnected: () => false };
  const startup = { isEnabled: () => false, set: (v) => calls.push(['startup', v]) };
  const server = createServer({ repo, google, launcher, startup, configDir: dir, planFiles: [plan], restart: () => calls.push(['restart']) });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  servers.push(server);
  const base = `http://127.0.0.1:${server.address().port}`;
  const api = async (method, p, body, headers = { 'X-Job-Tracker': '1' }) => {
    const res = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  return { api, calls, alive, repo, plan  };
}

test('POST /api/applications inválido devolve 400 com a mensagem', async () => {
  const { api } = await start();
  const r = await api('POST', '/api/applications', { empresa: 'A', cargo: 'B', status: 'X' });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /Permitidos/);
});

test('POST sem o cabeçalho X-Job-Tracker é recusado (proteção contra outros sites)', async () => {
  const { api } = await start();
  const r = await api('POST', '/api/applications', { empresa: 'A', cargo: 'B' }, {});
  assert.equal(r.status, 403);
});

test('criar e editar candidatura pela API', async () => {
  const { api } = await start();
  const { body } = await api('POST', '/api/applications', { empresa: 'Empresa Alfa', cargo: 'Fraude Jr', data_candidatura: TODAY });
  const r = await api('PATCH', `/api/applications/${body.id}`, { etapa: 'Entrevista RH', entrevista_rh: '2026-12-10T14:00' });
  assert.equal(r.status, 200);
  assert.equal(r.body.etapa, 'Entrevista RH');
  assert.equal((await api('PATCH', '/api/applications/999', { etapa: 'Encerrado' })).status, 404);
});

test('run-agent: checklist incompleto → 409; force → 200 e chama o agente', async () => {
  const { api, calls } = await start();
  assert.equal((await api('POST', '/api/run-agent', {})).status, 409);
  const r = await api('POST', '/api/run-agent', { force: true });
  assert.equal(r.status, 200);
  assert.equal(calls[0][0], 'runAgent');
  assert.match(calls[0][1], /^Rodar a atualização diária/);
});

test('run-agent com os 3 sites marcados hoje → 200', async () => {
  const { api, calls } = await start();
  for (const site of ['linkedin', 'gupy', 'indeed']) await api('POST', '/api/login-checklist', { site, done: true });
  assert.equal((await api('POST', '/api/run-agent', {})).status, 200);
  assert.equal(calls[0][1], 'Rodar a atualização diária');
});

test('checklist de ontem conta como vazio', async () => {
  const { api } = await start({ checklist: { date: '2026-12-06', done: ['linkedin', 'gupy', 'indeed'] } });
  const s = await api('GET', '/api/status');
  assert.deepEqual(s.body.loginChecklist.done, []);
  assert.equal((await api('POST', '/api/run-agent', {})).status, 409);
});

test('status sem token mostra Google desconectado', async () => {
  const { api } = await start();
  const s = await api('GET', '/api/status');
  assert.equal(s.body.google.connected, false);
  assert.equal(s.body.google.configured, false);
  assert.equal(s.body.today, TODAY);
});

test('agenda junta candidaturas, pendências e estudos dos próximos dias', async () => {
  const { api, repo } = await start();
  repo.addApplication({ empresa: 'Empresa Beta', cargo: 'Fraude', entrevista_rh: '2026-12-10T14:00' });
  repo.addAction({ tipo: 'teste', titulo: 'iFood', prazo: '2026-12-09' });
  const p = repo.addStudyProject({ titulo: 'SQL' }).id;
  repo.addStudyTask({ project_id: p, titulo: 'Joins', due: '2026-12-08' });
  repo.addApplication({ empresa: 'Longe', cargo: 'X', entrevista_rh: '2027-03-01' });
  const r = await api('GET', '/api/agenda?days=30');
  assert.deepEqual(r.body.map((i) => [i.date, i.kind]), [['2026-12-08', 'estudo'], ['2026-12-09', 'teste'], ['2026-12-10', 'entrevista']]);
  assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(r.body.map((i) => i.title).join('')), 'sem emoji na interface');
});

test('planos: ler, marcar e virar lembrete', async () => {
  const { api, plan, repo } = await start();
  const g = await api('GET', '/api/plans');
  assert.equal(g.body[0].sections[0].items[0].text, 'SQL');
  await api('POST', '/api/plans/toggle', { file: plan, line: 3, done: true });
  assert.match(fs.readFileSync(plan, 'utf8'), /- \[x\] SQL/);
  const p = repo.addStudyProject({ titulo: 'Base' }).id;
  const r = await api('POST', '/api/plans/to-task', { file: plan, line: 3, projectId: p });
  assert.equal(r.status, 200);
  assert.equal(repo.listStudy()[0].tasks[0].due, '2026-12-20');
});

test('planos: arquivo fora da lista é recusado', async () => {
  const { api } = await start();
  assert.equal((await api('POST', '/api/plans/toggle', { file: 'C:\\Windows\\win.ini', line: 1, done: true })).status, 400);
});

test('settings liga a inicialização', async () => {
  const { api, calls } = await start();
  await api('POST', '/api/settings', { startupEnabled: true });
  assert.deepEqual(calls.at(-1), ['startup', true]);
});

test('arquivos estáticos não saem da pasta public', async () => {
  const { api } = await start();
  const res = await fetch(`http://127.0.0.1:${servers.at(-1).address().port}/..%2f..%2fpackage.json`);
  assert.notEqual(res.status, 200);
  assert.equal((await api('GET', '/api/nada')).status, 404);
});

test('DELETE /api/study/projects/:id exclui o projeto', async () => {
  const { api, repo } = await start();
  const p = repo.addStudyProject({ titulo: 'Teste' }).id;
  const res = await api('DELETE', `/api/study/projects/${p}`);
  assert.equal(res.status, 200);
  assert.equal(repo.getStudyProject(p), null);
  assert.equal((await api('DELETE', `/api/study/projects/${p}`, undefined, {})).status, 403);
});

test('entrevistas: cria, envia áudio em pedaços e devolve com Range', async () => {
  const { api, base } = await startWithMedia();
  const { body: { id } } = await api('POST', '/api/interviews', { empresa: 'Pier', etapa: 'Entrevista RH' });
  const { body: rec } = await api('POST', `/api/interviews/${id}/recordings`, { tipo: 'minha_voz', mime: 'audio/webm' });
  const send = (data, headers = { 'X-Job-Tracker': '1', 'Content-Type': 'audio/webm' }) =>
    fetch(`${base}/api/recordings/${rec.id}/chunk`, { method: 'POST', headers, body: data });
  assert.equal((await send('0123')).status, 200);
  assert.equal((await send('4567')).status, 200);
  assert.equal((await send('x', { 'Content-Type': 'audio/webm' })).status, 403);
  await api('POST', `/api/recordings/${rec.id}/finish`, { duracao_seg: 3 });
  const full = await fetch(`${base}/api/recordings/${rec.id}/audio`);
  assert.equal(full.status, 200);
  assert.equal(full.headers.get('content-type'), 'audio/webm');
  assert.equal(await full.text(), '01234567');
  const part = await fetch(`${base}/api/recordings/${rec.id}/audio`, { headers: { Range: 'bytes=2-5' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), 'bytes 2-5/8');
  assert.equal(await part.text(), '2345');
  const got = await api('GET', `/api/interviews/${id}`);
  assert.equal(got.body.recordings[0].bytes, 8);
});

test('entrevistas: perguntas pela API', async () => {
  const { api } = await startWithMedia();
  const { body: { id } } = await api('POST', '/api/interviews', { empresa: 'Empresa Beta' });
  const q = (await api('POST', `/api/interviews/${id}/questions`, { pergunta: 'Fale sobre você', t_seg: 12 })).body;
  await api('PATCH', `/api/interview-questions/${q.id}`, { nota: 'ok' });
  await api('POST', `/api/interviews/${id}/questions`, { pergunta: 'Salário?' });
  await api('DELETE', `/api/interview-questions/${q.id}`);
  const got = await api('GET', `/api/interviews/${id}`);
  assert.deepEqual(got.body.questions.map((x) => [x.ordem, x.pergunta]), [[1, 'Salário?']]);
  assert.equal((await api('GET', '/api/interviews')).body.length, 1);
});

async function startWithMedia() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-m-'));
  const db = openDb(':memory:');
  const repo = createRepo(db, { today: () => TODAY });
  const interviews = createInterviews(db, { mediaDir: path.join(dir, 'interviews') });
  const google = { isConfigured: () => false, isConnected: () => false };
  const startup = { isEnabled: () => false, set: () => {} };
  const server = createServer({ repo, interviews, google, launcher: {}, startup, configDir: dir, planFiles: [] });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  servers.push(server);
  const base = `http://127.0.0.1:${server.address().port}`;
  const api = async (method, p, body) => {
    const res = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', 'X-Job-Tracker': '1' }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  return { api, base };
}

test('entrevistas: finalizar leva as informações para a candidatura', async () => {
  const { api } = await startWithMedia();
  const app = (await api('POST', '/api/applications', { empresa: 'Pier', cargo: 'Analista', data_candidatura: '2026-12-01' })).body;
  const { body: { id } } = await api('POST', '/api/interviews', { application_id: app.id, etapa: 'Entrevista RH', data: '2026-12-09T10:00' });
  await api('PATCH', `/api/interviews/${id}`, { salario: 'R$ 5.000,00' });
  const r = await api('POST', `/api/interviews/${id}/finish`);
  assert.equal(r.status, 200);
  assert.ok(r.body.interview.finalizada_em);
  assert.equal(r.body.application.etapa, 'Entrevista RH');
  assert.equal(r.body.application.entrevista_rh, '2026-12-09');
  assert.match(r.body.application.observacoes, /Salário: R\$ 5\.000,00/);
  const solta = (await api('POST', '/api/interviews', { empresa: 'Outra' })).body.id;
  const r2 = await api('POST', `/api/interviews/${solta}/finish`);
  assert.equal(r2.status, 400);
  assert.match(r2.body.error, /candidatura/);
});

test('entrevistas: arquivar, desarquivar e excluir pela API', async () => {
  const { api } = await startWithMedia();
  const { body: { id } } = await api('POST', '/api/interviews', { empresa: 'Vc é foda' });
  assert.ok((await api('POST', `/api/interviews/${id}/archive`, { arquivar: true })).body.arquivada_em);
  assert.equal((await api('POST', `/api/interviews/${id}/archive`, { arquivar: false })).body.arquivada_em, null);
  assert.deepEqual((await api('DELETE', `/api/interviews/${id}`)).body, { deleted: id });
  assert.equal((await api('GET', `/api/interviews/${id}`)).status, 404);
});

test('agente: abre minimizado, status mostra rodando, "Mostrar terminal" traz a janela e não abre dois', async () => {
  const { api, calls, alive } = await start();
  assert.equal((await api('GET', '/api/status')).body.agent.running, false);
  assert.equal((await api('POST', '/api/agent/show')).status, 409);
  await api('POST', '/api/run-agent', { force: true });
  assert.equal((await api('GET', '/api/status')).body.agent.running, true);
  assert.equal((await api('POST', '/api/run-agent', { force: true })).status, 409);
  assert.equal((await api('POST', '/api/agent/show')).status, 200);
  assert.deepEqual(calls.at(-1), ['showWindow', 4242]);
  alive.delete(4242); // o terminal foi fechado
  assert.equal((await api('GET', '/api/status')).body.agent.running, false);
});

test('abrir prompt: sem agente abre o terminal sem tarefa; com agente rodando só traz a janela', async () => {
  const { api, calls } = await start();
  const r = await api('POST', '/api/agent/open');
  assert.equal(r.body.opened, true);
  assert.deepEqual(calls.at(-1), ['runAgent', null]);
  const r2 = await api('POST', '/api/agent/open');
  assert.equal(r2.body.shown, true);
  assert.deepEqual(calls.at(-1), ['showWindow', 4242]);
});

test('reiniciar servidor responde antes e chama o restart', async () => {
  const { api, calls } = await start();
  const r = await api('POST', '/api/restart');
  assert.equal(r.status, 200);
  await new Promise((ok) => setTimeout(ok, 400));
  assert.deepEqual(calls.at(-1), ['restart']);
  assert.ok((await api('GET', '/api/status')).body.server.startedAt);
});

test('agente esperando resposta: hook marca/desmarca; só vale com o terminal aberto', async () => {
  const { api, alive } = await start();
  await api('POST', '/api/agent/attention', { waiting: true, reason: 'Claude needs your permission' });
  assert.equal((await api('GET', '/api/status')).body.agent.waiting, false); // agente não está aberto
  await api('POST', '/api/run-agent', { force: true });
  await api('POST', '/api/agent/attention', { waiting: true, reason: 'Claude needs your permission' });
  let ag = (await api('GET', '/api/status')).body.agent;
  assert.equal(ag.waiting, true);
  assert.equal(ag.reason, 'Claude needs your permission');
  await api('POST', '/api/agent/attention', { waiting: false });
  assert.equal((await api('GET', '/api/status')).body.agent.waiting, false);
  await api('POST', '/api/agent/attention', { waiting: true });
  alive.delete(4242); // terminal fechado: não pisca mais
  assert.equal((await api('GET', '/api/status')).body.agent.waiting, false);
});

test('agente em 3 estados: trabalhando (amarelo), parado sem pendência (verde), esperando você (vermelho)', async () => {
  const { api } = await start();
  const ag = async () => (await api('GET', '/api/status')).body.agent;
  assert.equal((await ag()).state, null); // fechado
  await api('POST', '/api/run-agent', { force: true });
  assert.equal((await ag()).state, 'working'); // acabou de começar a tarefa
  await api('POST', '/api/agent/attention', { state: 'waiting', reason: 'Permissão para usar Bash' });
  assert.deepEqual(await ag(), { running: true, state: 'waiting', waiting: true, reason: 'Permissão para usar Bash' });
  await api('POST', '/api/agent/attention', { state: 'working' });
  assert.equal((await ag()).state, 'working');
  await api('POST', '/api/agent/attention', { state: 'idle' });
  assert.equal((await ag()).state, 'idle');
  assert.equal((await api('POST', '/api/agent/attention', { state: 'xpto' })).status, 400);
});

test('abrir prompt sem tarefa começa verde (esperando você digitar, sem pendência)', async () => {
  const { api } = await start();
  await api('POST', '/api/agent/open');
  assert.equal((await api('GET', '/api/status')).body.agent.state, 'idle');
});

test('excluir candidatura pela API: pede confirmação e leva junto as entrevistas dela', async () => {
  const { api } = await startWithMedia();
  const app = (await api('POST', '/api/applications', { empresa: 'Teste 123', cargo: 'Vc é foda' })).body;
  const outra = (await api('POST', '/api/applications', { empresa: 'Pier', cargo: 'Analista' })).body;
  const iv = (await api('POST', '/api/interviews', { application_id: app.id })).body;
  const ivOutra = (await api('POST', '/api/interviews', { application_id: outra.id })).body;
  assert.equal((await api('DELETE', `/api/applications/${app.id}`)).status, 400); // sem confirmação
  const r = await api('DELETE', `/api/applications/${app.id}`, { confirmar: 'EXCLUIR' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { deleted: app.id, actions: 0, interviews: 1 });
  assert.equal((await api('GET', `/api/interviews/${iv.id}`)).status, 404);
  assert.equal((await api('GET', `/api/interviews/${ivOutra.id}`)).status, 200);
  assert.equal((await api('DELETE', `/api/applications/${app.id}`, { confirmar: 'EXCLUIR' })).status, 404);
});

test('pendência de inscrição: botões pela API', async () => {
  const { api } = await start();
  const { body: { id } } = await api('POST', '/api/actions', { tipo: 'inscricao', titulo: 'Zeta — Analista de Fraude: candidatar-se', url: 'https://x/w' });
  const r = await api('POST', `/api/actions/${id}/decision`, { decisao: 'candidatei' });
  assert.equal(r.status, 200);
  assert.ok(r.body.applicationId);
  assert.equal((await api('POST', `/api/actions/${id}/decision`, { decisao: 'xpto' })).status, 400);
});
