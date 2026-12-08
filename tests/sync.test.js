// JavaScript (Node test runner)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../lib/db.js';
import { createRepo } from '../lib/repo.js';
import { syncNow, pullTasks } from '../lib/sync.js';
import { GoogleAuthError } from '../lib/google.js';

function fakeGoogle({ fail, tasks = [], pendTasks = [] } = {}) {
  const calls = [];
  let n = 0;
  return {
    calls,
    isConnected: () => true,
    ensureCalendar: async () => 'cal',
    ensureTaskList: async (name) => (String(name ?? '').startsWith('Pend') ? 'plist' : 'list'),
    async request(method, url, body) {
      calls.push({ method, url, body });
      if (fail) throw fail;
      if (method === 'GET' && url.includes('/lists/list/tasks')) return { items: tasks };
      if (method === 'GET' && url.includes('/lists/plist/tasks')) return { items: pendTasks };
      if (method === 'POST') return { id: `g${++n}` };
      return {};
    },
  };
}
const make = () => createRepo(openDb(':memory:'), { today: () => '2026-12-07' });

test('syncNow cria os eventos e esvazia a fila', async () => {
  const r = make();
  const { id } = r.addApplication({ empresa: 'Empresa Beta', cargo: 'Fraude', data_candidatura: '2026-12-07' });
  const g = fakeGoogle();
  const res = await syncNow(r, g);
  assert.equal(res.pending, 0);
  assert.deepEqual(g.calls.map((c) => c.method), ['POST', 'POST']); // follow_up + limite_retorno
  assert.deepEqual(r.getLinks('application', id).map((l) => l.kind).sort(), ['follow_up', 'limite_retorno']);
});

test('remover a data apaga o evento no Google e o vínculo', async () => {
  const r = make();
  const { id } = r.addApplication({ empresa: 'Empresa Beta', cargo: 'Fraude', entrevista_rh: '2026-12-10T14:00' });
  const g = fakeGoogle();
  await syncNow(r, g);
  r.updateApplication(id, { entrevista_rh: null });
  await syncNow(r, g);
  assert.equal(g.calls.at(-1).method, 'DELETE');
  assert.equal(r.getLinks('application', id).length, 0);
});

test('mudar a data atualiza o mesmo evento (PUT), sem criar outro', async () => {
  const r = make();
  const { id } = r.addApplication({ empresa: 'Empresa Beta', cargo: 'Fraude', entrevista_rh: '2026-12-10T14:00' });
  const g = fakeGoogle();
  await syncNow(r, g);
  r.updateApplication(id, { entrevista_rh: '2026-12-11T10:00' });
  await syncNow(r, g);
  assert.equal(g.calls.at(-1).method, 'PUT');
  assert.match(g.calls.at(-1).url, /events\/g1$/);
});

test('sem rede: a linha fica na fila com ultimo_erro e tentativas=1', async () => {
  const r = make();
  r.addAction({ tipo: 'inscricao', titulo: 'Documentos', prazo: '2026-12-09' });
  const res = await syncNow(r, fakeGoogle({ fail: new TypeError('fetch failed') }));
  const [q] = r.pendingQueue();
  assert.equal(res.pending, 1);
  assert.equal(q.tentativas, 1);
  assert.match(q.ultimo_erro, /fetch failed/);
});

test('token revogado: devolve error auth e não perde a fila', async () => {
  const r = make();
  r.addAction({ tipo: 'inscricao', titulo: 'Documentos', prazo: '2026-12-09' });
  r.addAction({ tipo: 'inscricao', titulo: 'RG', prazo: '2026-12-09' });
  const res = await syncNow(r, fakeGoogle({ fail: new GoogleAuthError('x') }));
  assert.equal(res.error, 'auth');
  assert.equal(r.pendingQueue().length, 2);
});

test('Google não conectado: nada sai da fila', async () => {
  const r = make();
  r.addAction({ tipo: 'inscricao', titulo: 'Documentos', prazo: '2026-12-09' });
  const res = await syncNow(r, { isConnected: () => false });
  assert.equal(res.error, 'not_connected');
  assert.equal(res.pending, 1);
});

test('importação do Notion não cria eventos no passado', async () => {
  const r = make();
  r.addApplication({ empresa: 'X', cargo: 'Y', origem: 'notion-import', data_candidatura: '2026-12-01', follow_up: '2026-12-08', limite_retorno: '2026-12-31', entrevista_rh: '2026-12-03' });
  const g = fakeGoogle();
  await syncNow(r, g);
  assert.equal(g.calls.length, 2); // follow_up e limite (futuros); entrevista de 03/12 fica fora
});

test('estudo: cria a Google Task e o evento com hora', async () => {
  const r = make();
  const p = r.addStudyProject({ titulo: 'SQL' }).id;
  const t = r.addStudyTask({ project_id: p, titulo: 'Joins', due: '2026-12-10', horario: '19:00' }).id;
  const g = fakeGoogle();
  await syncNow(r, g);
  assert.ok(g.calls.some((c) => c.url.includes('/lists/list/tasks') && c.method === 'POST'));
  assert.ok(g.calls.some((c) => c.url.includes('/calendars/cal/events') && c.method === 'POST'));
  assert.ok(r.getStudyTask(t).gtask_id);
});

async function syncedTask() {
  const r = make();
  const p = r.addStudyProject({ titulo: 'SQL' }).id;
  const t = r.addStudyTask({ project_id: p, titulo: 'Joins', due: '2026-12-10' }).id;
  await syncNow(r, fakeGoogle());
  return { r, t, gid: r.getStudyTask(t).gtask_id };
}

test('pullTasks: marcada no celular depois da mudança local → feito=1', async () => {
  const { r, t, gid } = await syncedTask();
  const later = new Date(Date.now() + 60_000).toISOString();
  const res = await pullTasks(r, fakeGoogle({ tasks: [{ id: gid, status: 'completed', updated: later }] }));
  assert.equal(res.updated, 1);
  assert.equal(r.getStudyTask(t).feito, 1);
});

test('pullTasks: mudança local mais nova vence', async () => {
  const { r, t, gid } = await syncedTask();
  const older = new Date(Date.now() - 3_600_000).toISOString();
  const res = await pullTasks(r, fakeGoogle({ tasks: [{ id: gid, status: 'completed', updated: older }] }));
  assert.equal(res.updated, 0);
  assert.equal(r.getStudyTask(t).feito, 0);
});

test('pendência aberta vira Google Task na lista "Pendências — Busca Trampo" (e evento se tiver prazo)', async () => {
  const r = make();
  const { id } = r.addAction({ tipo: 'teste', titulo: 'GIF — teste online', prazo: '2026-12-09', url: 'https://x/t', nota: 'link no e-mail' });
  const g = fakeGoogle();
  await syncNow(r, g);
  const post = g.calls.find((c) => c.url.includes('/lists/plist/tasks') && c.method === 'POST');
  assert.ok(post, 'criou a task na lista de pendências');
  assert.match(post.body.title, /GIF — teste online/);
  assert.equal(post.body.due, '2026-12-09T00:00:00.000Z');
  assert.ok(post.body.notes.includes('https://x/t'));
  assert.ok(g.calls.some((c) => c.url.includes('/calendars/cal/events') && c.method === 'POST'));
  assert.ok(r.getLinks('action', id).some((l) => l.google_tipo === 'task'));
});

test('concluir no app marca a task como completed; pendência já concluída sem task não sobe', async () => {
  const r = make();
  const { id } = r.addAction({ tipo: 'mensagem', titulo: 'A — responder' });
  const g = fakeGoogle();
  await syncNow(r, g);
  r.completeAction(id, true);
  await syncNow(r, g);
  const patch = g.calls.filter((c) => c.method === 'PATCH' && c.url.includes('/lists/plist/tasks')).at(-1);
  assert.equal(patch.body.status, 'completed');
  const { id: id2 } = r.addAction({ tipo: 'mensagem', titulo: 'B — velha' });
  r.completeAction(id2, true);
  const g2 = fakeGoogle();
  await syncNow(r, g2);
  assert.ok(!g2.calls.some((c) => c.url.includes('/lists/plist/tasks') && c.method === 'POST'));
});

test('pullTasks: pendência concluída no celular conclui no app; inscrição conta como "me candidatei"', async () => {
  const r = make();
  const a = r.addAction({ tipo: 'teste', titulo: 'GIF — teste' }).id;
  const b = r.addAction({ tipo: 'inscricao', titulo: 'Zeta — Analista de Fraude: candidatar-se', url: 'https://x/w' }).id;
  await syncNow(r, fakeGoogle());
  const gid = (id) => r.getLinks('action', id).find((l) => l.google_tipo === 'task').google_id;
  const now = new Date().toISOString();
  const res = await pullTasks(r, fakeGoogle({ pendTasks: [
    { id: gid(a), status: 'completed', updated: now }, { id: gid(b), status: 'completed', updated: now }] }));
  assert.equal(res.updated, 2);
  assert.equal(r.getAction(a).feito, 1);
  assert.equal(r.getAction(b).decisao, 'candidatei');
  assert.ok(r.getAction(b).application_id);
});

test('pendência apagada (candidatura excluída) apaga a task no Google', async () => {
  const r = make();
  const app = r.addApplication({ empresa: 'X', cargo: 'Y' }).id;
  r.addAction({ tipo: 'teste', titulo: 'X — teste', application_id: app });
  const g = fakeGoogle();
  await syncNow(r, g);
  r.deleteApplication(app);
  await syncNow(r, g);
  assert.ok(g.calls.some((c) => c.method === 'DELETE' && c.url.includes('/lists/plist/tasks')));
});
