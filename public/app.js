// JavaScript — casca do app: navegação por hash, chamadas à API, topo (Google + Atualização diária)

const VIEWS = ['resumo', 'vagas', 'candidaturas', 'pendencias', 'agenda', 'entrevistas', 'desenvolvimento', 'config'];

export async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Job-Tracker': '1' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(data?.error ?? `Erro ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const safeUrl = (u) => (/^https?:\/\//i.test(u ?? '') ? u : null);
export const fmtDate = (iso) => {
  if (!iso) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  const t = iso.length > 10 ? ` ${iso.slice(11, 16)}` : '';
  return `${d}/${m}${y !== String(new Date().getFullYear()) ? `/${y.slice(2)}` : ''}${t}`;
};
export const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

let toastTimer;
export function toast(msg, kind = '') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `toast px mist ${kind}`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, kind === 'danger' ? 8000 : 4000);
}

/** Barra de vida em 5 blocos, sempre com o número escrito. */
export function statBar(label, value, max, { glow = false } = {}) {
  const on = max ? Math.round((value / max) * 5) : 0;
  const blocks = Array.from({ length: 5 }, (_, i) => `<i class="${i < on ? 'on' : ''}"></i>`).join('');
  return `<div class="statbar${glow ? ' glow' : ''}"><span class="lbl">${esc(label)}</span>
    <span class="blocks" role="img" aria-label="${esc(label)}: ${value} de ${max}">${blocks}</span><span class="val">${value}/${max}</span></div>`;
}

export const state = { status: null };

export async function refreshStatus() {
  try { state.status = await api('GET', '/api/status'); } catch { return; }
  const s = state.status;
  const g = s.google;
  const el = document.getElementById('gstate');
  let html;
  if (!g.configured) html = '<span class="dot"></span>Google não configurado';
  else if (!g.connected || g.lastError === 'auth') html = '<span class="dot bad"></span>Google desconectado — <a href="/oauth/start" target="_blank" rel="noopener">Reconectar</a>';
  else if (g.pending > 0) html = `<span class="dot warn"></span>${g.pending} ${g.pending === 1 ? 'item esperando' : 'itens esperando'} sincronização <button class="link" id="btn-sync">Sincronizar agora</button>`;
  else html = `<span class="dot ok"></span>Google conectado${g.lastSync ? ` · sincronizado às ${new Date(g.lastSync).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}`;
  el.innerHTML = html;
  document.getElementById('btn-sync')?.addEventListener('click', syncNow);
  const all = s.loginSites.every((x) => s.loginChecklist.done.includes(x.id));
  const btn = document.getElementById('btn-run');
  btn.disabled = !all;
  btn.title = all ? 'Abre o agente busca-trampo (o terminal fica minimizado)' : 'Marque o login nos 3 sites na tela Resumo';
  // agente rodando: aviso no topo + botão para trazer o terminal (lá ele pode pedir sua permissão)
  const ag = document.getElementById('agentstate');
  const rodando = !!s.agent?.running;
  ag.hidden = !rodando;
  ag.innerHTML = rodando ? '<span class="dot ok blink"></span>Agente rodando <button class="link" id="btn-show-agent">Mostrar terminal</button>' : '';
  document.getElementById('btn-show-agent')?.addEventListener('click', showAgent);
  // código novo no disco e servidor ainda antigo: oferece reiniciar
  const up = document.getElementById('updstate');
  up.hidden = !s.server?.updateReady;
  up.innerHTML = s.server?.updateReady ? '<span class="dot warn"></span>Atualização pronta <button class="link" id="btn-restart-top">Reiniciar servidor</button>' : '';
  document.getElementById('btn-restart-top')?.addEventListener('click', restartServer);
  // cor do "Abrir prompt": amarelo = trabalhando · verde = parado, sem pendência · vermelho piscando = esperando você
  const pb = document.getElementById('btn-prompt');
  const estado = s.agent?.running ? s.agent.state : null;
  const PROMPT = {
    working: ['⏳ Abrir prompt', 'O agente está trabalhando'],
    idle: ['✔ Abrir prompt', 'O agente está parado e sem pendências (terminou ou espera você digitar)'],
    waiting: ['⚠ Abrir prompt', `O agente está esperando você${s.agent?.reason ? `: ${s.agent.reason}` : ''}`],
  };
  for (const k of Object.keys(PROMPT)) pb.classList.toggle(`st-${k}`, estado === k);
  [pb.textContent, pb.title] = PROMPT[estado] ?? ['Abrir prompt', 'Abre o terminal do agente para conversar com ele'];
  clearTimeout(agentTimer);
  if (rodando) agentTimer = setTimeout(refreshStatus, 5_000); // enquanto roda, confere a cada 5 s
}
let agentTimer;

/** Abrir prompt: traz o terminal do agente ou abre o agente parado, esperando você. */
export async function openPrompt() {
  try {
    const r = await api('POST', '/api/agent/open');
    toast(r.shown ? 'Terminal do agente trazido para a frente.' : 'Terminal do agente aberto. Ele espera você digitar.');
    refreshStatus();
  } catch (e) { toast(e.message, 'danger'); }
}

/** Reinicia o servidor (para carregar o código novo) e recarrega a tela quando ele voltar. */
export async function restartServer() {
  const antes = state.status?.server?.startedAt;
  try { await api('POST', '/api/restart'); } catch (e) { toast(e.message, 'danger'); return; }
  toast('Reiniciando o servidor…');
  for (let i = 0; i < 40; i++) {
    await new Promise((ok) => setTimeout(ok, 500));
    try {
      const s = await api('GET', '/api/status');
      if (s.server?.startedAt && s.server.startedAt !== antes) { location.reload(); return; }
    } catch { /* ainda reiniciando */ }
  }
  toast('O servidor não voltou em 20 s. Feche e abra o app pelo atalho.', 'danger');
}

export async function showAgent() {
  try { await api('POST', '/api/agent/show'); } catch (e) { toast(e.message, 'danger'); refreshStatus(); }
}

export async function syncNow() {
  try {
    const r = await api('POST', '/api/sync');
    toast(r.error === 'not_connected' ? 'Google não conectado.' : r.error ? `Sincronização: ${r.error}` : `Sincronizado (${r.sent ?? 0} enviados).`, r.error ? 'danger' : '');
  } catch (e) { toast(e.message, 'danger'); }
  refreshStatus();
}

export async function runAgent(force = false) {
  try {
    const r = await api('POST', '/api/run-agent', { force });
    toast(r.minimized ? 'Agente rodando com o terminal minimizado. Se ele pedir permissão, clique em "Mostrar terminal" no topo.' : 'Terminal do agente aberto. Acompanhe por lá.');
    refreshStatus();
  } catch (e) { toast(e.message, 'danger'); }
}

const cache = {};
async function render() {
  // #entrevistas/3 → tela "entrevistas" com o argumento "3"
  const [first, ...rest] = location.hash.slice(1).split('/');
  const name = VIEWS.includes(first) ? first : 'resumo';
  for (const a of document.querySelectorAll('nav.tabs a')) a.toggleAttribute('aria-current', a.getAttribute('href') === `#${name}`);
  for (const a of document.querySelectorAll('nav.tabs a[aria-current]')) a.setAttribute('aria-current', 'page');
  const el = document.getElementById('view');
  el.innerHTML = '<p class="muted">Carregando…</p>';
  try {
    cache[name] ??= await import(`./views/${name}.js`);
    await cache[name].render(el, rest.join('/'));
  } catch (e) {
    el.innerHTML = `<p class="danger">Não consegui abrir esta tela: ${esc(e.message)}</p>`;
  }
}
export const rerender = render;

// altura do menu fixo, para os cabeçalhos de tabela grudarem logo abaixo dele
new ResizeObserver(([e]) => document.documentElement.style.setProperty('--stick-h', `${Math.ceil(e.target.offsetHeight)}px`))
  .observe(document.getElementById('sticky'));

document.getElementById('btn-run').addEventListener('click', () => runAgent(false));
document.getElementById('btn-prompt').addEventListener('click', openPrompt);
window.addEventListener('hashchange', render);
refreshStatus().then(render);
setInterval(refreshStatus, 60_000);
