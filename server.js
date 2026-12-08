// JavaScript — servidor local do Job Tracker (http://127.0.0.1:5180)
// Rodar: npm start  (ou start.vbs, que sobe sem janela preta e abre o app no Chrome)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applicationPatch } from './lib/interviews.js';
import { loadConfig, saveConfig } from './lib/config.js';
import { readPlan, togglePlanItem, readCompanySites, addCompanySite } from './lib/plans.js';
import { eventsForApplication, eventForAction, eventForStudy, KINDS } from './lib/calendar-map.js';
import { addDays, today as dayInSaoPaulo } from './lib/dates.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.json': 'application/json',
};
const AGENT_PROMPT = 'Rodar a atualização diária';
const AGENT_PROMPT_NO_LOGIN = 'Rodar a atualização diária só com as fontes que não pedem login (login dos sites não conferido hoje)';
const EMOJI = /^(✅ )?\p{Extended_Pictographic}️?\s*/u;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function send(res, status, data, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(data === undefined ? '' : JSON.stringify(data));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 2_000_000) throw new HttpError(413, 'Corpo muito grande');
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new HttpError(400, 'JSON inválido'); }
}

async function readRaw(req, max) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > max) throw new HttpError(413, 'Pedaço de áudio muito grande');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

function serveAudio(req, res, { file, mime }) {
  if (!fs.existsSync(file)) return send(res, 404, { error: 'Arquivo de áudio não encontrado' });
  const size = fs.statSync(file).size;
  const headers = { 'Content-Type': mime, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  if (m && size > 0) {
    let start = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1]);
    let end = m[1] !== '' && m[2] !== '' ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start > end || start >= size) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      return res.end();
    }
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
    return fs.createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...headers, 'Content-Length': size });
  return fs.createReadStream(file).pipe(res);
}

function serveStatic(req, res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return send(res, 400, { error: 'Caminho inválido' }); }
  if (rel === '/') rel = '/index.html';
  const file = path.resolve(PUBLIC, `.${rel}`);
  if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    return send(res, 404, { error: 'Não encontrado' });
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
}

/**
 * deps: { repo, google, launcher, startup, configDir, planFiles?, sync? }
 * sync: async () => resultado (usado por POST /api/sync e depois do OAuth)
 */
// quando este processo ligou e qual era o código mais novo naquele momento (para avisar "atualização pronta")
const STARTED_AT = new Date().toISOString();
function newestCode() {
  const files = ['server.js', ...fs.readdirSync(path.join(ROOT, 'lib')).filter((f) => f.endsWith('.js')).map((f) => path.join('lib', f))];
  return Math.max(...files.map((f) => { try { return fs.statSync(path.join(ROOT, f)).mtimeMs; } catch { return 0; } }));
}
const CODE_AT_START = newestCode();

export function createServer({ repo, interviews, google, launcher, startup, configDir, planFiles, sync = async () => ({}), restart }) {
  const config = () => loadConfig(configDir);
  // terminal do agente: abre minimizado; guardamos o processo para saber se ainda roda e para trazer a janela
  let agentPid = null;
  // depois de reiniciar o servidor, ainda acha a janela pelo título fixo (launcher.agentId)
  const agentRunning = () => {
    const id = agentPid ?? launcher.agentId ?? null;
    return id != null && !!launcher.isAlive?.(id);
  };
  // os hooks do Claude Code dizem em que pé o agente está:
  //   working = trabalhando (amarelo) · idle = parado, sem pendência (verde) · waiting = esperando você (vermelho)
  const AGENT_STATES = ['working', 'idle', 'waiting'];
  let attention = { state: null, reason: null, at: null };
  const setAttention = (state, reason = null) => { attention = { state, reason: state === 'waiting' ? reason : null, at: new Date().toISOString() }; };
  const plans = () => planFiles ?? config().planFiles;
  const checklist = () => {
    const c = config().loginChecklist ?? {};
    return c.date === repo.today() ? { date: c.date, done: c.done ?? [] } : { date: repo.today(), done: [] };
  };
  const checkPlanFile = (file) => {
    const ok = plans().some((p) => path.resolve(p) === path.resolve(String(file ?? '')));
    if (!ok) throw new HttpError(400, 'Arquivo de plano não está na lista de Configurações');
    return file;
  };
  let redirectUri = null;

  function agenda(days) {
    const from = repo.today();
    const to = addDays(from, days);
    const items = [];
    const push = (e, entidade, id, extra = {}) => {
      if (!e || e.date < from || e.date > to) return;
      const when = e.body.start.dateTime ?? e.body.start.date;
      items.push({
        date: e.date, time: e.body.start.dateTime ? when.slice(11, 16) : null, kind: e.kind,
        label: KINDS[e.kind].label, cor: KINDS[e.kind].cor, title: e.body.summary.replace(EMOJI, ''),
        done: e.body.summary.startsWith('✅'), entidade, id, ...extra,
      });
    };
    for (const a of repo.listApplications({})) for (const e of eventsForApplication(a)) push(e, 'application', a.id);
    for (const a of repo.listActions({})) push(eventForAction(a), 'action', a.id);
    for (const p of repo.listStudy()) {
      for (const t of p.tasks) {
        const ev = eventForStudy(t, p);
        if (ev) push(ev, 'study_task', t.id);
        else if (t.due) push({ kind: 'estudo', date: t.due, body: { summary: `${t.feito ? '✅ ' : ''}Estudo: ${t.titulo} (${p.titulo})`, start: { date: t.due } } }, 'study_task', t.id);
      }
    }
    return items.sort((a, b) => `${a.date}${a.time ?? ''}`.localeCompare(`${b.date}${b.time ?? ''}`));
  }

  function status() {
    const run = repo.lastRun();
    return {
      today: repo.today(),
      lastRun: run,
      ranToday: !!run?.started_at && dayInSaoPaulo(new Date(run.started_at)) === repo.today(),
      google: {
        configured: google.isConfigured(), connected: google.isConnected(),
        pending: repo.pendingQueue().length, lastSync: repo.getMeta('last_sync'), lastError: repo.getMeta('last_sync_error'),
      },
      startupEnabled: startup.isEnabled(),
      loginChecklist: checklist(),
      loginSites: config().loginSites,
      agent: (() => {
        const running = agentRunning();
        // agente aberto mas sem notícia dos hooks ainda (ex.: servidor reiniciou): considera trabalhando
        const state = running ? (attention.state ?? 'working') : null;
        return { running, state, waiting: state === 'waiting', reason: state === 'waiting' ? attention.reason : null };
      })(),
      server: { startedAt: STARTED_AT, updateReady: newestCode() > CODE_AT_START },
    };
  }

  const iv = () => { if (!interviews) throw new HttpError(503, 'Entrevistas indisponíveis'); return interviews; };
  const routes = [
    ['GET', /^\/api\/interviews$/, () => iv().list()],
    ['POST', /^\/api\/interviews$/, (m, b) => iv().add(b)],
    ['GET', /^\/api\/interviews\/(\d+)$/, (m) => iv().get(Number(m[1]))],
    ['PATCH', /^\/api\/interviews\/(\d+)$/, (m, b) => iv().update(Number(m[1]), b)],
    ['POST', /^\/api\/interviews\/(\d+)\/questions$/, (m, b) => iv().addQuestion(Number(m[1]), b)],
    ['PATCH', /^\/api\/interview-questions\/(\d+)$/, (m, b) => iv().updateQuestion(Number(m[1]), b)],
    ['DELETE', /^\/api\/interview-questions\/(\d+)$/, (m) => iv().deleteQuestion(Number(m[1]))],
    ['POST', /^\/api\/interviews\/(\d+)\/recordings$/, (m, b) => iv().startRecording(Number(m[1]), b)],
    ['POST', /^\/api\/interviews\/(\d+)\/archive$/, (m, b) => iv().archive(Number(m[1]), b?.arquivar !== false)],
    ['DELETE', /^\/api\/interviews\/(\d+)$/, (m) => iv().remove(Number(m[1]))],
    ['POST', /^\/api\/interviews\/(\d+)\/finish$/, (m) => {
      const e = iv().get(Number(m[1]));
      if (!e.application_id) throw new HttpError(400, 'Ligue a entrevista a uma candidatura antes de finalizar');
      const app = repo.getApplication(e.application_id);
      const application = repo.updateApplication(app.id, applicationPatch(e, app));
      return { interview: iv().markFinished(e.id), application };
    }],
    ['POST', /^\/api\/recordings\/(\d+)\/finish$/, (m, b) => iv().finishRecording(Number(m[1]), b)],
    ['GET', /^\/api\/status$/, () => status()],
    ['GET', /^\/api\/stats$/, () => repo.stats()],
    ['GET', /^\/api\/applications$/, (m, b, q) => repo.listApplications(Object.fromEntries(q))],
    ['POST', /^\/api\/applications$/, (m, b) => repo.addApplication(b)],
    ['PATCH', /^\/api\/applications\/(\d+)$/, (m, b) => repo.updateApplication(Number(m[1]), b)],
    // Excluir de vez: só o botão da página da candidatura manda { confirmar: 'EXCLUIR' } (o agente encerra, nunca apaga)
    ['DELETE', /^\/api\/applications\/(\d+)$/, (m, b) => {
      if (b?.confirmar !== 'EXCLUIR') throw new HttpError(400, 'Para excluir de vez, confirme na página da candidatura.');
      const id = Number(m[1]);
      if (!repo.getApplication(id)) throw new HttpError(404, 'Candidatura não encontrada');
      const ivs = interviews ? interviews.list().filter((e) => e.application_id === id) : [];
      for (const e of ivs) interviews.remove(e.id); // apaga perguntas e áudios também
      return { ...repo.deleteApplication(id), interviews: ivs.length };
    }],
    ['GET', /^\/api\/leads$/, (m, b, q) => repo.listLeads({ data_busca: q.get('data') ?? undefined, status: q.get('status') ?? undefined })],
    ['PATCH', /^\/api\/leads\/(\d+)$/, (m, b) => repo.updateLead(Number(m[1]), b)],
    ['POST', /^\/api\/leads\/(\d+)\/applied$/, (m, b) => repo.markLeadApplied(Number(m[1]), b)],
    ['GET', /^\/api\/actions$/, (m, b, q) => repo.listActions({ pending: q.get('pending') === '1' })],
    ['POST', /^\/api\/actions$/, (m, b) => repo.addAction(b)],
    // botões 👍 / 👎 da pendência de inscrição
    ['POST', /^\/api\/actions\/(\d+)\/decision$/, (m, b) => repo.decideApplication(Number(m[1]), b?.decisao)],
    ['PATCH', /^\/api\/actions\/(\d+)$/, (m, b) => {
      const id = Number(m[1]);
      const { feito, ...rest } = b;
      if (Object.keys(rest).length) repo.updateAction(id, rest);
      return feito === undefined ? repo.getAction(id) : repo.completeAction(id, !!feito);
    }],
    ['GET', /^\/api\/study$/, () => repo.listStudy()],
    ['POST', /^\/api\/study\/projects$/, (m, b) => repo.addStudyProject(b)],
    ['PATCH', /^\/api\/study\/projects\/(\d+)$/, (m, b) => repo.updateStudyProject(Number(m[1]), b)],
    ['DELETE', /^\/api\/study\/projects\/(\d+)$/, (m) => repo.deleteStudyProject(Number(m[1]))],
    ['POST', /^\/api\/study\/tasks$/, (m, b) => repo.addStudyTask(b)],
    ['PATCH', /^\/api\/study\/tasks\/(\d+)$/, (m, b) => {
      const id = Number(m[1]);
      const { feito, ...rest } = b;
      if (Object.keys(rest).length) repo.updateStudyTask(id, rest);
      return feito === undefined ? repo.getStudyTask(id) : repo.completeStudyTask(id, !!feito);
    }],
    ['GET', /^\/api\/plans$/, () => plans().map((file) => {
      try { return { file, ...readPlan(file) }; } catch (e) { return { file, error: e.code === 'ENOENT' ? 'Arquivo não encontrado' : e.message, sections: [] }; }
    })],
    ['POST', /^\/api\/plans\/toggle$/, (m, b) => { togglePlanItem(checkPlanFile(b.file), Number(b.line), !!b.done); return { ok: true }; }],
    ['POST', /^\/api\/plans\/to-task$/, (m, b) => {
      const plan = readPlan(checkPlanFile(b.file));
      const item = plan.sections.flatMap((s) => s.items).find((i) => i.line === Number(b.line));
      if (!item) throw new HttpError(400, 'Plano mudou, recarregue');
      return repo.addStudyTask({ project_id: Number(b.projectId), titulo: item.text, due: item.date ?? undefined, nota: `Do plano: ${path.basename(b.file)}` });
    }],
    ['GET', /^\/api\/agenda$/, (m, b, q) => agenda(Math.min(Number(q.get('days') ?? 30), 365))],
    ['POST', /^\/api\/login-checklist$/, (m, b) => {
      const ids = config().loginSites.map((s) => s.id);
      if (!ids.includes(b.site)) throw new HttpError(400, `Site desconhecido: ${b.site}`);
      const c = checklist();
      const done = new Set(c.done);
      if (b.done) done.add(b.site); else done.delete(b.site);
      saveConfig(configDir, { loginChecklist: { date: repo.today(), done: [...done] } });
      return checklist();
    }],
    ['POST', /^\/api\/open-login-sites$/, () => { launcher.openUrls(config().loginSites.map((s) => s.url)); return { ok: true }; }],
    ['POST', /^\/api\/run-agent$/, (m, b) => {
      const ids = config().loginSites.map((s) => s.id);
      const complete = ids.every((id) => checklist().done.includes(id));
      if (!complete && !b.force) throw new HttpError(409, 'Confira o login em LinkedIn, Gupy e Indeed antes (ou use "rodar mesmo assim").');
      if (agentRunning()) throw new HttpError(409, 'O agente já está rodando. Use "Mostrar terminal" no topo.');
      agentPid = launcher.runAgent(config().agentDir, complete ? AGENT_PROMPT : AGENT_PROMPT_NO_LOGIN)?.id ?? null;
      setAttention('working'); // começou a tarefa do dia
      return { ok: true, minimized: agentPid != null };
    }],
    // "Abrir prompt": traz o terminal se o agente já roda; senão abre o agente sem tarefa, para conversar
    ['POST', /^\/api\/agent\/open$/, () => {
      if (agentRunning()) { launcher.showWindow(agentPid); return { shown: true }; }
      agentPid = launcher.runAgent(config().agentDir, null)?.id ?? null;
      setAttention('idle'); // aberto sem tarefa: espera você digitar, sem pendência
      return { opened: true };
    }],
    // "Reiniciar servidor": responde primeiro, depois troca o processo (carrega o código novo)
    ['POST', /^\/api\/restart$/, () => {
      setTimeout(() => restart?.(), 200);
      return { ok: true };
    }],
    // chamado pelos hooks do agente (tools/agent-hook.mjs): { state: working | idle | waiting, reason }
    ['POST', /^\/api\/agent\/attention$/, (m, b) => {
      const state = b?.state ?? (b?.waiting === true ? 'waiting' : b?.waiting === false ? 'working' : null); // formato antigo { waiting }
      if (!AGENT_STATES.includes(state)) throw new HttpError(400, `Estado desconhecido: ${state}. Permitidos: ${AGENT_STATES.join(', ')}`);
      setAttention(state, String(b.reason ?? '').slice(0, 200) || null);
      return { ok: true };
    }],
    ['POST', /^\/api\/agent\/show$/, () => {
      if (!agentRunning()) throw new HttpError(409, 'O terminal do agente não está aberto.');
      launcher.showWindow(agentPid);
      return { ok: true };
    }],
    ['POST', /^\/api\/sync$/, async () => sync()],
    ['POST', /^\/api\/google\/client$/, (m, b) => {
      const c = b.installed ?? b.web;
      if (!c?.client_id || !c?.client_secret) throw new HttpError(400, 'Esse não parece o JSON do "OAuth client ID" do tipo Desktop app.');
      const file = path.join(configDir, 'data', 'google-client.json');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(b, null, 2), 'utf8');
      return { ok: true };
    }],
    ['POST', /^\/api\/google\/disconnect$/, async () => { await google.disconnect(); return { ok: true }; }],
    ['GET', /^\/api\/settings$/, () => {
      const c = config();
      return { backupDir: c.backupDir, agentDir: c.agentDir, loginSites: c.loginSites, planFiles: plans(), startupEnabled: startup.isEnabled() };
    }],
    ['POST', /^\/api\/settings$/, (m, b) => {
      const { startupEnabled, ...rest } = b;
      const allowed = ['backupDir', 'loginSites', 'planFiles'];
      const patch = Object.fromEntries(Object.entries(rest).filter(([k]) => allowed.includes(k)));
      if (Object.keys(patch).length) saveConfig(configDir, patch);
      if (startupEnabled !== undefined) startup.set(!!startupEnabled);
      return { ok: true, startupEnabled: startup.isEnabled() };
    }],
    ['GET', /^\/api\/company-sites$/, () => readCompanySites(config().companySitesFile)],
    ['POST', /^\/api\/company-sites$/, (m, b) => { addCompanySite(config().companySitesFile, { ...b, adicionado: repo.today() }); return readCompanySites(config().companySitesFile); }],
  ];

  async function handleOAuth(req, res, url) {
    if (url.pathname === '/oauth/start') {
      if (!google.isConfigured()) return send(res, 400, { error: 'Falta o arquivo do Google (passo 4 em Configurações).' });
      redirectUri = `http://127.0.0.1:${req.socket.localPort}/oauth/callback`;
      res.writeHead(302, { Location: google.authUrl(redirectUri).url });
      return res.end();
    }
    const page = (msg) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><meta charset="utf-8"><title>Job Tracker</title><body style="font-family:sans-serif;background:#05051f;color:#e6e9ff;padding:48px"><h1>${msg}</h1><p>Pode fechar esta aba e voltar ao Job Tracker.</p>`);
    };
    if (url.searchParams.get('error')) return page('O Google não autorizou a conexão.');
    try {
      await google.handleCallback({ code: url.searchParams.get('code'), state: url.searchParams.get('state') }, redirectUri);
      sync().catch(() => {});
      return page('Google conectado!');
    } catch (e) {
      return page(`Não deu certo: ${String(e.message).replace(/[<>&]/g, '')}`);
    }
  }

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    try {
      // Só aceita chamadas feitas para o próprio computador (protege contra DNS rebinding)
      const host = (req.headers.host ?? '').split(':')[0];
      if (!['127.0.0.1', 'localhost'].includes(host)) return send(res, 403, { error: 'Host não permitido' });
      if (url.pathname.startsWith('/oauth/')) return await handleOAuth(req, res, url);
      if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url.pathname);
      // Escritas precisam do cabeçalho do app: outro site aberto no navegador não consegue mandá-lo
      if (req.method !== 'GET' && req.headers['x-job-tracker'] !== '1') return send(res, 403, { error: 'Chamada recusada' });
      // áudio da entrevista: pedaços chegam crus (não é JSON) e o áudio sai com Range para dar para pular
      const chunk = req.method === 'POST' && url.pathname.match(/^\/api\/recordings\/(\d+)\/chunk$/);
      if (chunk) return send(res, 200, iv().appendChunk(Number(chunk[1]), await readRaw(req, 25_000_000)));
      const audio = req.method === 'GET' && url.pathname.match(/^\/api\/recordings\/(\d+)\/audio$/);
      if (audio) return serveAudio(req, res, iv().recordingFile(Number(audio[1])));
      const route = routes.find(([method, rx]) => method === req.method && rx.test(url.pathname));
      if (!route) return send(res, 404, { error: 'Não encontrado' });
      const body = req.method === 'GET' ? {} : await readBody(req);
      const data = await route[2](url.pathname.match(route[1]), body, url.searchParams);
      return send(res, 200, data ?? { ok: true });
    } catch (e) {
      const statusCode = e.status ?? (/Permitidos|obrigat|desconhecido|inválid|deve ser|Plano mudou|Informe/.test(e.message) ? 400 : 500);
      if (statusCode === 500) console.error(e);
      return send(res, statusCode, { error: e.message });
    }
  });
}

// ---------- execução real (npm start / start.vbs) ----------
async function main() {
  const { openDb } = await import('./lib/db.js');
  const { createRepo } = await import('./lib/repo.js');
  const { createInterviews } = await import('./lib/interviews.js');
  const { syncNow, pullTasks, googleFor } = await import('./lib/sync.js');
  const { dailyBackup } = await import('./lib/backup.js');
  const { createLauncher } = await import('./lib/launch.js');
  const { createStartup } = await import('./lib/startup.js');

  const cfg = loadConfig(ROOT);
  // JT_DB / JT_PORT / JT_NO_JOBS: só para testar com um banco de mentira
  const dbFile = process.env.JT_DB || path.join(ROOT, 'data', 'job-tracker.db');
  cfg.port = Number(process.env.JT_PORT || cfg.port);
  const db = openDb(dbFile);
  const repo = createRepo(db);
  // áudios das entrevistas ficam ao lado do banco (data/interviews), só neste computador
  const interviews = createInterviews(db, { mediaDir: path.join(path.dirname(dbFile), 'interviews') });
  const google = googleFor(ROOT, repo);
  let syncing = null;
  const sync = () => {
    syncing ??= (async () => {
      try {
        const pushed = await syncNow(repo, google);
        const pulled = await pullTasks(repo, google).catch((e) => ({ error: e.message }));
        const push2 = pulled.updated ? await syncNow(repo, google) : pushed;
        repo.setMeta('last_sync_error', push2.error ?? null);
        return { ...push2, pulled: pulled.updated ?? 0 };
      } catch (e) {
        repo.setMeta('last_sync_error', e.message);
        return { error: e.message };
      } finally { syncing = null; }
    })();
    return syncing;
  };
  const daily = () => {
    try { repo.apply30DayRule(); } catch (e) { console.error('Regra dos 30 dias:', e.message); }
    try { dailyBackup(dbFile, cfg.backupDir, repo.today()); } catch (e) { console.error('Backup:', e.message); }
  };

  // Reiniciar: liga um processo novo (mesmos argumentos e variáveis) e encerra este.
  // O novo espera a porta ficar livre (JT_RESTARTING) em vez de desistir.
  const restart = async () => {
    const { spawn } = await import('node:child_process');
    const child = spawn(process.execPath, [...process.execArgv, ...process.argv.slice(1)], {
      cwd: ROOT, env: { ...process.env, JT_RESTARTING: '1' }, detached: true, stdio: 'ignore', windowsHide: true,
    });
    child.unref();
    server.close();
    server.closeAllConnections?.();
    setTimeout(() => process.exit(0), 300);
  };
  const server = createServer({
    repo, interviews, google, launcher: createLauncher(), startup: createStartup({ root: ROOT }), configDir: ROOT, sync, restart,
  });
  let tries = 0;
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE' && process.env.JT_RESTARTING && tries++ < 40) { setTimeout(() => server.listen(cfg.port, '127.0.0.1'), 250); return; }
    if (e.code === 'EADDRINUSE') { console.log(`Já está rodando na porta ${cfg.port}.`); process.exit(0); }
    throw e;
  });
  server.listen(cfg.port, '127.0.0.1', () => {
    console.log(`Job Tracker em http://127.0.0.1:${cfg.port}`);
    if (process.env.JT_NO_JOBS) return;
    daily();
    sync();
    setInterval(() => { daily(); sync(); }, 5 * 60 * 1000);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
