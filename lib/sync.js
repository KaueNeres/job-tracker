// JavaScript — envia a fila (sync_queue) para o Google Calendar/Tasks e puxa tarefas marcadas no celular
import path from 'node:path';
import { CAL_API, TASKS_API, GoogleAuthError, GoogleHttpError, createGoogle } from './google.js';
import { eventsForApplication, eventForAction, taskForAction, taskForStudy, eventForStudy } from './calendar-map.js';

const PEND_LIST = 'Pendências — Busca Trampo';

const eventsUrl = (cal, id) => `${CAL_API}/calendars/${encodeURIComponent(cal)}/events${id ? `/${encodeURIComponent(id)}` : ''}`;
const tasksUrl = (list, id) => `${TASKS_API}/lists/${encodeURIComponent(list)}/tasks${id ? `/${encodeURIComponent(id)}` : ''}`;

async function deleteQuiet(google, url) {
  try { await google.request('DELETE', url); } catch (e) {
    if (!(e instanceof GoogleHttpError && [404, 410].includes(e.status))) throw e;
  }
}

/** Deixa os eventos do Google iguais à lista "desired" (cria, atualiza e apaga pelo google_links). */
async function reconcileEvents(repo, google, entidade, entidadeId, desired, { skipCreate = () => false } = {}) {
  const cal = await google.ensureCalendar();
  const links = repo.getLinks(entidade, entidadeId).filter((l) => l.google_tipo === 'event');
  const byKind = new Map(links.map((l) => [l.kind, l]));
  for (const e of desired) {
    const link = byKind.get(e.key);
    if (link) {
      try {
        await google.request('PUT', eventsUrl(cal, link.google_id), e.body);
        repo.saveLink({ entidade, entidade_id: entidadeId, kind: e.key, google_tipo: 'event', google_id: link.google_id });
        continue;
      } catch (err) {
        // apagado à mão no Google: cria de novo
        if (!(err instanceof GoogleHttpError && [404, 410].includes(err.status))) throw err;
      }
    } else if (skipCreate(e)) continue;
    const created = await google.request('POST', eventsUrl(cal), e.body);
    repo.saveLink({ entidade, entidade_id: entidadeId, kind: e.key, google_tipo: 'event', google_id: created.id });
  }
  const keep = new Set(desired.map((e) => e.key));
  for (const l of links) {
    if (keep.has(l.kind)) continue;
    await deleteQuiet(google, eventsUrl(cal, l.google_id));
    repo.deleteLink(l.id);
  }
}

async function syncStudyTask(repo, google, id) {
  const task = repo.getStudyTask(id);
  const list = await google.ensureTaskList();
  const taskLink = repo.getLinks('study_task', id).find((l) => l.google_tipo === 'task');
  if (!task) {
    if (taskLink) { await deleteQuiet(google, tasksUrl(list, taskLink.google_id)); repo.deleteLink(taskLink.id); }
    return reconcileEvents(repo, google, 'study_task', id, []);
  }
  const project = repo.getStudyProject(task.project_id);
  const body = taskForStudy(task, project);
  let gid = taskLink?.google_id;
  if (gid) {
    try { await google.request('PATCH', tasksUrl(list, gid), body); } catch (err) {
      if (!(err instanceof GoogleHttpError && [404, 410].includes(err.status))) throw err;
      gid = null;
    }
  }
  if (!gid) gid = (await google.request('POST', tasksUrl(list), body)).id;
  repo.saveLink({ entidade: 'study_task', entidade_id: id, kind: 'task', google_tipo: 'task', google_id: gid });
  const ev = eventForStudy(task, project);
  await reconcileEvents(repo, google, 'study_task', id, ev ? [ev] : []);
  const evLink = repo.getLinks('study_task', id).find((l) => l.google_tipo === 'event');
  repo.setStudyTaskGoogle(id, { gtask_id: gid, gevent_id: evLink?.google_id ?? null });
}

/** Pendência ↔ Google Task. Apagada → apaga a task. Concluída sem task → não sobe (só as abertas viram task). */
async function syncActionTask(repo, google, id, a) {
  const link = repo.getLinks('action', id).find((l) => l.google_tipo === 'task');
  if (!a) {
    if (link) { await deleteQuiet(google, tasksUrl(await google.ensureTaskList(PEND_LIST), link.google_id)); repo.deleteLink(link.id); }
    return;
  }
  if (a.feito && !link) return;
  const list = await google.ensureTaskList(PEND_LIST);
  const body = taskForAction(a);
  let gid = link?.google_id;
  if (gid) {
    try { await google.request('PATCH', tasksUrl(list, gid), body); } catch (err) {
      if (!(err instanceof GoogleHttpError && [404, 410].includes(err.status))) throw err;
      gid = null;
      if (a.feito) { repo.deleteLink(link.id); return; } // apagada no Google e já feita: deixa assim
    }
  }
  if (!gid) gid = (await google.request('POST', tasksUrl(list), body)).id;
  repo.saveLink({ entidade: 'action', entidade_id: id, kind: 'task', google_tipo: 'task', google_id: gid });
}

async function syncItem(repo, google, q) {
  if (q.entidade === 'application') {
    const app = repo.getApplication(q.entidade_id);
    const desired = app ? eventsForApplication(app) : [];
    const today = repo.today();
    // Importação do Notion não cria eventos no passado
    return reconcileEvents(repo, google, 'application', q.entidade_id, desired,
      { skipCreate: (e) => app?.origem === 'notion-import' && e.date < today });
  }
  if (q.entidade === 'action') {
    const a = repo.getAction(q.entidade_id);
    const ev = a ? eventForAction(a) : null;
    await reconcileEvents(repo, google, 'action', q.entidade_id, ev ? [ev] : []);
    return syncActionTask(repo, google, q.entidade_id, a);
  }
  if (q.entidade === 'study_task') return syncStudyTask(repo, google, q.entidade_id);
  throw new Error(`Entidade desconhecida na fila: ${q.entidade}`);
}

/** Processa a fila. Nunca perde itens: falha → tentativas+1 e ultimo_erro. */
export async function syncNow(repo, google) {
  if (!google?.isConnected()) return { sent: 0, pending: repo.pendingQueue().length, error: 'not_connected' };
  let sent = 0;
  for (const q of repo.pendingQueue()) {
    try {
      await syncItem(repo, google, q);
      repo.dequeue(q.id);
      sent += 1;
    } catch (e) {
      repo.queueFailed(q.id, e.message ?? e);
      if (e instanceof GoogleAuthError) return { sent, pending: repo.pendingQueue().length, error: 'auth' };
    }
  }
  const pending = repo.pendingQueue().length;
  repo.setMeta('last_sync', new Date().toISOString());
  return { sent, pending, ...(pending ? { error: 'retry' } : {}) };
}

/** Lê a lista de estudos no Google e aplica o que foi marcado no celular (vence o "updated" mais novo). */
export async function pullTasks(repo, google) {
  if (!google?.isConnected()) return { updated: 0, error: 'not_connected' };
  const links = repo.allLinks('task');
  const idsOf = (entidade) => new Map(links.filter((l) => l.entidade === entidade).map((l) => [l.google_id, l.entidade_id]));
  let updated = 0;

  // Pendências: concluída no celular → concluída no app (inscrição conta como "me candidatei").
  // Reabrir no celular não reabre no app.
  const pendIds = idsOf('action');
  if (pendIds.size) {
    for await (const item of listTasks(google, await google.ensureTaskList(PEND_LIST))) {
      const id = pendIds.get(item.id);
      const local = id && repo.getAction(id);
      if (!local || local.feito || item.status !== 'completed') continue;
      if (local.tipo === 'inscricao') repo.decideApplication(id, 'candidatei');
      else repo.completeAction(id, true);
      updated += 1;
    }
  }

  const list = await google.ensureTaskList();
  const byGoogleId = idsOf('study_task');
  for await (const item of listTasks(google, list)) {
    const id = byGoogleId.get(item.id);
    if (!id) continue;
    const local = repo.getStudyTask(id);
    if (!local) continue;
    const googleDone = item.status === 'completed';
    if (googleDone === !!local.feito) continue;
    if (Date.parse(item.updated) <= Date.parse(local.atualizado_em)) continue;
    repo.completeStudyTask(id, googleDone, { fromGoogle: true, at: item.updated });
    if (local.horario) repo.enqueue('study_task', id, 'upsert'); // atualiza o ✅ do evento com hora
    updated += 1;
  }
  return { updated };
}

/** Todas as tasks de uma lista, página por página. */
async function* listTasks(google, list) {
  let pageToken;
  do {
    const qs = new URLSearchParams({ showCompleted: 'true', showHidden: 'true', maxResults: '100', ...(pageToken ? { pageToken } : {}) });
    const page = await google.request('GET', `${tasksUrl(list)}?${qs}`);
    yield* page?.items ?? [];
    pageToken = page?.nextPageToken;
  } while (pageToken);
}

/** Cria o cliente do Google com os arquivos de <root>/data. */
export function googleFor(root, repo) {
  return createGoogle({
    clientFile: path.join(root, 'data', 'google-client.json'),
    tokenFile: path.join(root, 'data', 'google-token.json'),
    meta: { get: repo.getMeta, set: repo.setMeta },
  });
}

/** Usado pelo db-cli: tenta enviar a fila logo depois de uma escrita do agente. */
export async function syncFromCli(repo, root) {
  const google = googleFor(root, repo);
  if (!google.isConfigured() || !google.isConnected()) return { pending: repo.pendingQueue().length, error: 'not_connected' };
  return syncNow(repo, google);
}
