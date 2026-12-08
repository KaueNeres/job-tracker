// JavaScript — tela Entrevistas: anotar a vaga, as perguntas na ordem e gravar o áudio
// Gravações ficam só neste computador (data/interviews). Gravar a entrevista inteira só com autorização.
import { api, esc, fmtDate, toast } from '../app.js';
import { parseBRL, formatBRL, monthly, DIAS_POR_MES } from '../lib/money.js';

const ETAPAS = ['Entrevista RH', 'Entrevista Técnica', 'Entrevista Gestor / Final', 'Teste / Desafio', 'Outra'];
// benefícios que quase sempre aparecem (Gympass mudou de nome para Wellhub: é o mesmo benefício)
export const BENEFICIOS = ['Plano de saúde', 'Odontológico', 'Wellhub (Gympass)', 'Day off'];
const PADRAO_PERIODO = { vr: 'dia', va: 'mes' };

export function beneficiosList(v) {
  if (!v) return [];
  try { const a = JSON.parse(v); if (Array.isArray(a)) return a.map(String); } catch { /* texto antigo */ }
  return [String(v)];
}

/** Candidaturas abertas como sugestões da busca: "Empresa — Cargo" → id. */
function appOptions(apps) {
  const map = new Map();
  for (const a of apps.filter((x) => x.status !== 'Encerrado').sort((x, y) => x.empresa.localeCompare(y.empresa, 'pt-BR'))) {
    let label = `${a.empresa} — ${a.cargo}`;
    if (map.has(label)) label += ` (#${a.id})`;
    map.set(label, a.id);
  }
  return map;
}
// campo de busca com sugestões: digita parte do nome (com ou sem acento) e escolhe na lista
const norm = (t) => String(t).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const searchBox = (placeholder, size = '') => `<div class="ac"><input name="busca" placeholder="${placeholder}" autocomplete="off" required ${size} role="combobox" aria-autocomplete="list" aria-expanded="false"><div class="ac-list" role="listbox" hidden></div></div>`;

function bindSearch(box, opts) {
  const input = box.querySelector('input');
  const list = box.querySelector('.ac-list');
  let items = [];
  let active = -1;
  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); active = -1; };
  const paint = () => {
    list.innerHTML = items.map((l, i) => `<button type="button" role="option" class="ac-item ${i === active ? 'on' : ''}" data-i="${i}">${esc(l)}</button>`).join('')
      || '<p class="caption ac-none">Nenhuma candidatura com esse nome. A entrevista fica com o nome digitado.</p>';
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  };
  const pick = (i) => { input.value = items[i]; close(); };
  input.addEventListener('input', () => {
    const q = norm(input.value.trim());
    if (!q) return close();
    items = [...opts.keys()].filter((l) => norm(l).includes(q)).slice(0, 8);
    active = items.length ? 0 : -1;
    paint();
  });
  input.addEventListener('keydown', (ev) => {
    if (list.hidden) return;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (items.length) { active = (active + (ev.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; paint(); }
    } else if (ev.key === 'Enter' && active >= 0) { ev.preventDefault(); pick(active); } else if (ev.key === 'Escape') close();
  });
  list.addEventListener('mousedown', (ev) => { const b = ev.target.closest('[data-i]'); if (b) { ev.preventDefault(); pick(Number(b.dataset.i)); } });
  input.addEventListener('blur', () => setTimeout(close, 100));
}
const TIPO_LABEL = { minha_voz: 'Minha voz', completa: 'Entrevista completa' };

// ---------- gravação (vive fora da tela: continua se você trocar de aba no app) ----------
let rec = null; // { id, interviewId, tipo, mime, recorder, streams, ctx, startedAt, chunks, queue, failed }
let autorizou = false;

const mmss = (s) => {
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600);
  const m = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${m}:${ss}` : `${m}:${ss}`;
};
const elapsed = () => (rec ? (performance.now() - rec.startedAt) / 1000 : 0);

window.addEventListener('beforeunload', (e) => { if (rec) e.preventDefault(); });
setInterval(() => {
  const t = document.getElementById('rec-time');
  if (t && rec) t.textContent = mmss(elapsed());
}, 500);

async function upload(id, mime, blob) {
  const res = await fetch(`/api/recordings/${id}/chunk`, { method: 'POST', headers: { 'X-Job-Tracker': '1', 'Content-Type': mime }, body: blob });
  if (!res.ok) throw new Error(`Erro ${res.status}`);
}

async function startRec(interviewId, tipo, onChange) {
  if (rec) return toast('Já existe uma gravação em andamento.', 'danger');
  const streams = [];
  const stopAll = () => streams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
  let ctx = null;
  try {
    let display = null;
    if (tipo === 'completa') {
      // primeiro a tela/aba da chamada (o Chrome exige que venha logo depois do clique)
      display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true, systemAudio: 'include', selfBrowserSurface: 'exclude' });
      streams.push(display);
      if (!display.getAudioTracks().length) {
        stopAll();
        throw new Error('Sem o som da chamada. Escolha de novo e marque "Compartilhar áudio" (aba) ou "Compartilhar áudio do sistema" (tela inteira).');
      }
    }
    const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    streams.push(mic);
    let stream = mic;
    if (display) {
      ctx = new AudioContext();
      const dest = ctx.createMediaStreamDestination();
      ctx.createMediaStreamSource(mic).connect(dest);
      ctx.createMediaStreamSource(new MediaStream(display.getAudioTracks())).connect(dest);
      stream = dest.stream;
      // se você clicar em "Parar compartilhamento" no Chrome, a gravação para junto
      for (const t of display.getTracks()) t.addEventListener('ended', () => stopRec(onChange));
    }
    const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm';
    const { id } = await api('POST', `/api/interviews/${interviewId}/recordings`, { tipo, mime });
    const recorder = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 64000 });
    rec = { id, interviewId, tipo, mime, recorder, streams, ctx, startedAt: performance.now(), chunks: [], queue: Promise.resolve(), failed: false };
    const r = rec;
    // a cada 5 segundos um pedaço vai para o disco: se o app fechar, o que foi gravado fica salvo
    recorder.addEventListener('dataavailable', (e) => {
      if (!e.data.size) return;
      r.chunks.push(e.data);
      r.queue = r.queue.then(() => (r.failed ? null : upload(r.id, r.mime, e.data))).catch(() => { r.failed = true; });
    });
    recorder.start(5000);
    toast(tipo === 'completa' ? 'Gravando a entrevista completa.' : 'Gravando sua voz.');
  } catch (e) {
    stopAll();
    ctx?.close();
    toast(e.name === 'NotAllowedError' ? 'Sem permissão para o microfone ou a tela. Libere no cadeado da barra de endereço.' : e.message, 'danger');
  }
  onChange();
}

function stopRec(onChange) {
  const r = rec;
  if (!r || r.stopping) return;
  r.stopping = true;
  const dur = elapsed();
  r.recorder.addEventListener('stop', async () => {
    await r.queue;
    r.streams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    r.ctx?.close();
    try { await api('POST', `/api/recordings/${r.id}/finish`, { duracao_seg: dur }); } catch { r.failed = true; }
    rec = null;
    if (r.failed) {
      // não conseguiu salvar tudo no disco: oferece a cópia que ficou na memória
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(r.chunks, { type: r.mime }));
      a.download = `entrevista-${r.interviewId}-${r.tipo}.webm`;
      a.textContent = 'Baixar cópia da gravação';
      a.className = 'btn';
      document.getElementById('rec-fallback')?.replaceChildren(a);
      toast('Parte da gravação não foi salva no app. Baixe a cópia agora.', 'danger');
    } else toast(`Gravação salva (${mmss(dur)}).`);
    onChange();
  }, { once: true });
  r.recorder.stop();
  onChange();
}

// Áudio gravado pelo navegador vem sem duração: este truque faz o Chrome calcular, e aí dá para pular.
function fixDuration(audio) {
  if (audio.duration !== Infinity) return Promise.resolve();
  return new Promise((resolve) => {
    audio.addEventListener('timeupdate', () => { audio.currentTime = 0; resolve(); }, { once: true });
    audio.currentTime = 1e101;
  });
}

// ---------- lista ----------
let showArchived = false;

async function renderList(el) {
  const [todas, apps] = await Promise.all([api('GET', '/api/interviews'), api('GET', '/api/applications')]);
  // arquivadas ficam fora da lista, a não ser que você peça
  const arquivadas = todas.filter((e) => e.arquivada_em);
  const list = showArchived ? todas : todas.filter((e) => !e.arquivada_em);
  const opts = appOptions(apps);
  el.innerHTML = `
    <h1>Entrevistas</h1>
    ${rec ? `<p class="card px rec-banner"><span class="rec-dot"></span> Gravando agora. <a href="#entrevistas/${rec.interviewId}">Voltar para a entrevista</a></p>` : ''}
    <details class="card px" ${list.length ? '' : 'open'}><summary><h2 style="display:inline">Nova entrevista</h2></summary>
      <form id="nova" class="form-grid">
        <label class="wide2">Candidatura ou empresa ${searchBox('digite o nome da empresa…')}</label>
        <label>Cargo <input name="cargo" placeholder="só se a empresa não estiver na lista"></label>
        <label>Etapa <select name="etapa">${ETAPAS.map((e) => `<option>${e}</option>`).join('')}</select></label>
        <label>Data e hora <input type="datetime-local" name="data"></label>
        <label class="check wide2" id="criar-junto" hidden><input type="checkbox" name="criar_app" checked> Essa vaga não está na lista: criar a candidatura (Empresa + Cargo) e ligar</label>
        <div><button class="primary">Começar</button></div>
      </form>
      <p class="caption">Escolha da lista para ligar à candidatura. Se a vaga não estiver na lista, digite a empresa e o cargo: o programa cria a candidatura junto (ou desmarque a caixa para ficar só com o nome).</p>
    </details>
    ${list.map((e) => `<a class="card px iv-row" href="#entrevistas/${e.id}">
      <span class="mono">${e.data ? fmtDate(e.data) : '—'}</span>
      <span><strong>${esc(e.empresa)}</strong>${e.cargo ? ` — ${esc(e.cargo)}` : ''}<br><span class="caption">${esc(e.etapa ?? '')}</span></span>
      <span class="caption">${e.arquivada_em ? '<span class="tag">arquivada</span> ' : ''}${e.n_perguntas} pergunta${e.n_perguntas === 1 ? '' : 's'} · ${e.n_gravacoes} gravaç${e.n_gravacoes === 1 ? 'ão' : 'ões'}</span>
    </a>`).join('') || '<p class="muted">Nenhuma entrevista ainda.</p>'}
    ${arquivadas.length ? `<p><button id="show-arch">${showArchived ? 'Ocultar arquivadas' : `Mostrar arquivadas (${arquivadas.length})`}</button></p>` : ''}`;

  bindSearch(el.querySelector('#nova .ac'), opts);
  el.querySelector('#show-arch')?.addEventListener('click', () => { showArchived = !showArchived; renderList(el); });
  // a caixa "criar a candidatura" só aparece quando o nome digitado não é uma candidatura da lista
  const nova = el.querySelector('#nova');
  const junto = el.querySelector('#criar-junto');
  const toggleJunto = () => { const v = nova.elements.busca.value.trim(); junto.hidden = !v || opts.has(v); };
  for (const ev of ['input', 'change', 'blur']) nova.elements.busca.addEventListener(ev, () => setTimeout(toggleJunto, 0));
  nova.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const { busca, criar_app: criarApp, ...data } = Object.fromEntries([...new FormData(ev.target)].filter(([, v]) => v));
    const appId = opts.get(busca?.trim());
    try {
      if (appId) { data.application_id = appId; delete data.cargo; } else {
        data.empresa = busca?.trim();
        if (criarApp) {
          if (!data.cargo?.trim()) { toast('Para criar a candidatura, preencha o Cargo.', 'danger'); nova.elements.cargo.focus(); return; }
          const { id: novaApp } = await api('POST', '/api/applications', { empresa: data.empresa, cargo: data.cargo.trim() });
          data.application_id = novaApp;
          toast('Candidatura criada. Depois complete as informações da vaga.');
        }
      }
      const { id } = await api('POST', '/api/interviews', data);
      location.hash = `#entrevistas/${id}`;
    } catch (err) { toast(err.message, 'danger'); }
  });
}

// ---------- uma entrevista ----------
function recCard(e) {
  const aqui = rec && rec.interviewId === e.id;
  const outra = rec && !aqui;
  return `<section class="card px rec-card">
    <div class="row">
      ${aqui
        ? `<span class="rec-dot"></span><strong>${rec.stopping ? 'Salvando…' : `Gravando ${TIPO_LABEL[rec.tipo].toLowerCase()}`}</strong>
           <span class="mono" id="rec-time">${mmss(elapsed())}</span>
           <button class="danger-btn" id="rec-stop" ${rec.stopping ? 'disabled' : ''}>Parar e salvar</button>`
        : `<button id="rec-me" ${outra ? 'disabled' : ''}>🎙 Gravar minha voz</button>
           <button id="rec-all" ${outra || !autorizou ? 'disabled' : ''}>⏺ Gravar entrevista completa</button>
           <label class="caption"><input type="checkbox" id="autorizou" ${autorizou ? 'checked' : ''}> Os entrevistadores autorizaram a gravação</label>`}
    </div>
    ${outra ? `<p class="caption">Há uma gravação em andamento em outra entrevista. <a href="#entrevistas/${rec.interviewId}">Ir para ela</a></p>` : ''}
    ${aqui ? '' : `<p class="caption">Minha voz: só o seu microfone, para revisar depois o que melhorar. Entrevista completa: seu microfone + o som da chamada; o Chrome pede para escolher a aba ou a tela da chamada, marque "Compartilhar áudio". Os áudios ficam só neste computador.</p>`}
    <div id="rec-fallback"></div>
    ${e.recordings.map((r) => `<div class="rec-item">
      <span class="caption">${TIPO_LABEL[r.tipo]} · ${new Date(r.inicio).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}${r.duracao_seg != null ? ` · ${mmss(r.duracao_seg)}` : ''}${r.finalizada ? '' : ' · incompleta'}</span>
      ${r.bytes ? `<audio controls preload="metadata" data-rec="${r.id}" src="/api/recordings/${r.id}/audio"></audio>
        <a class="caption" href="/api/recordings/${r.id}/audio" download="entrevista-${e.id}-${r.id}-${r.tipo}.webm">baixar</a>` : '<span class="caption">sem áudio</span>'}
    </div>`).join('')}
  </section>`;
}

function questionsCard(e) {
  return `<section class="card px">
    <h2>Perguntas, na ordem</h2>
    <form id="nova-q" class="row q-new">
      <input name="pergunta" placeholder="Digite a pergunta que fizeram e aperte Enter" autocomplete="off" required>
      <button class="primary">Anotar</button>
    </form>
    <p class="caption">${rec && rec.interviewId === e.id ? 'Gravando: cada pergunta guarda o minuto da gravação, para você achar a sua resposta depois.' : 'Se estiver gravando, cada pergunta guarda o minuto da gravação.'}</p>
    ${e.questions.map((q) => `<div class="q">
      <span class="mono q-n">${String(q.ordem).padStart(2, '0')}</span>
      <div class="q-body">
        <input class="q-text" data-q="${q.id}" value="${esc(q.pergunta)}" aria-label="Pergunta ${q.ordem}">
        <textarea class="q-note" data-qnote="${q.id}" rows="1" placeholder="Como respondi / o que melhorar">${esc(q.nota ?? '')}</textarea>
      </div>
      <div class="q-side">
        ${q.t_seg != null && q.rec_id ? `<button class="link" data-seek="${q.rec_id}" data-t="${q.t_seg}" title="Ouvir a partir daqui">▶ ${mmss(q.t_seg)}</button>` : ''}
        <button class="link danger" data-qdel="${q.id}">remover</button>
      </div>
    </div>`).join('') || '<p class="muted">Nenhuma pergunta anotada ainda.</p>'}
  </section>`;
}

const text = (e, k, label, ph = '', cls = '') => `<label${cls ? ` class="${cls}"` : ''}>${label}<input data-f="${k}" value="${esc(e[k] ?? '')}" placeholder="${esc(ph)}"></label>`;
const money = (e, k, label) => `<label>${label}<input data-f="${k}" data-money value="${esc(e[k] ?? '')}" placeholder="R$ 0,00" inputmode="decimal"></label>`;

function vale(e, k, label) {
  const p = e[`${k}_periodo`] ?? PADRAO_PERIODO[k];
  return `<div class="wide money-line">
    ${money(e, k, label)}
    <label>Cálculo<select data-f="${k}_periodo"><option value="dia" ${p === 'dia' ? 'selected' : ''}>por dia</option><option value="mes" ${p === 'mes' ? 'selected' : ''}>por mês</option></select></label>
    <span class="total" id="tot-${k}"></span>
  </div>`;
}

function infoCard(e) {
  const lista = beneficiosList(e.beneficios);
  const outros = lista.filter((b) => !BENEFICIOS.includes(b));
  return `<section class="card px">
    <h2>Informações da vaga <span class="caption" id="saved"></span></h2>
    <div class="info-grid">
      ${text(e, 'modelo_trabalho', 'Modelo de trabalho', 'presencial, híbrido 3x, remoto')}
      ${text(e, 'horario', 'Horário', 'ex.: 9h às 18h')}
      ${text(e, 'local', 'Local', 'endereço / bairro', 'wide')}
      <div class="wide money-line">${money(e, 'salario', 'Salário')}<span class="caption">digite só o número: 5500 vira R$ 5.500,00</span></div>
      ${vale(e, 'vr', 'VR (vale-refeição)')}
      ${vale(e, 'va', 'VA (vale-alimentação)')}
      <p class="wide total-line" id="tot-vrva"></p>
      <div class="wide money-line">
        <label class="check"><input type="checkbox" data-f="plr" ${e.plr ? 'checked' : ''}> Tem PLR</label>
        <label>Quantos salários<input data-f="plr_salarios" type="number" min="0" step="0.5" value="${e.plr_salarios ?? ''}" ${e.plr ? '' : 'disabled'}></label>
        <span class="total" id="tot-plr"></span>
      </div>
      <fieldset class="wide benef"><legend>Benefícios</legend>
        ${BENEFICIOS.map((b) => `<label class="check"><input type="checkbox" data-benef value="${esc(b)}" ${lista.includes(b) ? 'checked' : ''}> ${esc(b)}</label>`).join('')}
        <div class="chips">${outros.map((b) => `<span class="tag line chip">${esc(b)} <button class="link" data-benef-del="${esc(b)}" aria-label="Remover ${esc(b)}">×</button></span>`).join('')}</div>
        <div class="row"><input id="benef-novo" placeholder="Outro benefício (ex.: auxílio creche, vale-transporte)"><button id="benef-add">Adicionar</button></div>
      </fieldset>
      ${text(e, 'gerente', 'Nome do gerente')}
      ${text(e, 'coordenador', 'Nome do coordenador')}
      ${text(e, 'entrevistadores', 'Entrevistadores', 'nome e cargo de quem entrevistou', 'wide')}
      <label class="wide">Anotações gerais<textarea data-f="notas" rows="4" placeholder="o que mais você ouviu: equipe, ferramentas, próximos passos…">${esc(e.notas ?? '')}</textarea></label>
    </div>
  </section>`;
}

/** Atualiza os totais na tela (VR/VA por mês, soma, PLR em reais). */
function totals(el) {
  const val = (k) => parseBRL(el.querySelector(`[data-f="${k}"]`)?.value);
  const per = (k) => el.querySelector(`[data-f="${k}_periodo"]`)?.value;
  const mes = {};
  for (const k of ['vr', 'va']) {
    mes[k] = monthly(val(k), per(k));
    const span = el.querySelector(`#tot-${k}`);
    if (span) span.textContent = mes[k] == null ? '' : `= ${formatBRL(mes[k])}/mês${per(k) === 'dia' ? ` (${DIAS_POR_MES} dias)` : ''}`;
  }
  const soma = el.querySelector('#tot-vrva');
  if (soma) soma.textContent = mes.vr != null || mes.va != null ? `VR + VA por mês: ${formatBRL((mes.vr ?? 0) + (mes.va ?? 0))}` : '';
  const plr = el.querySelector('#tot-plr');
  const n = Number(el.querySelector('[data-f="plr_salarios"]')?.value);
  const sal = val('salario');
  if (plr) plr.textContent = el.querySelector('[data-f="plr"]')?.checked && n && sal ? `≈ ${formatBRL(sal * n)} por ano` : '';
}

async function renderInterview(el, id, { first = true } = {}) {
  const y = window.scrollY;
  const [e, apps] = await Promise.all([api('GET', `/api/interviews/${id}`), api('GET', '/api/applications')]);
  const app = apps.find((a) => a.id === e.application_id);
  const opts = appOptions(apps);
  const gravandoAqui = rec && rec.interviewId === id;
  // só redesenha se você ainda estiver nesta entrevista (a gravação pode terminar com você em outra tela)
  const again = () => (location.hash === `#entrevistas/${id}` ? renderInterview(el, id, { first: false }) : null);
  el.innerHTML = `
    <p><a href="#entrevistas">← Entrevistas</a></p>
    <div class="row"><h1 style="margin:0">${esc(e.empresa)}${e.cargo ? ` <span class="muted">— ${esc(e.cargo)}</span>` : ''}</h1>
      <span style="margin-left:auto"></span>
      ${e.arquivada_em ? '<span class="tag">arquivada</span>' : ''}
      <button id="arch" ${gravandoAqui ? 'disabled' : ''}>${e.arquivada_em ? '↩ Desarquivar' : '🗄 Arquivar'}</button>
      <button id="del" class="danger" ${gravandoAqui ? 'disabled' : ''}>🗑 Excluir</button>
      ${e.finalizada_em ? `<span class="tag ok">finalizada ${fmtDate(e.finalizada_em.slice(0, 10))}</span>` : ''}
      <button class="primary" id="finish" ${!app || gravandoAqui ? 'disabled' : ''}>${e.finalizada_em ? '↻ Atualizar candidatura de novo' : '✔ Finalizar entrevista'}</button>
    </div>
    <div id="del-confirm" class="card px confirm" hidden>
      <strong>Excluir esta entrevista de vez?</strong>
      <p class="caption">Apaga as ${e.questions.length} pergunta${e.questions.length === 1 ? '' : 's'}, as anotações e ${e.recordings.length} gravaç${e.recordings.length === 1 ? 'ão' : 'ões'} de áudio deste computador. Não dá para desfazer. A candidatura ligada não é alterada. Se quiser só tirar da lista, use Arquivar.</p>
      <div class="row"><button class="danger-btn" id="del-yes">Sim, excluir de vez</button><button id="del-no">Cancelar</button></div>
    </div>
    <p class="caption">${gravandoAqui ? 'Pare a gravação antes de finalizar.' : app
      ? `Candidatura: <a href="#candidaturas/${app.id}"><strong>${esc(app.empresa)} — ${esc(app.cargo)}</strong></a> (${esc(app.etapa)}) · <a href="#candidaturas/${app.id}">completar informações da vaga →</a>. Finalizar leva para ela a etapa, a data da entrevista, o modelo de trabalho, o local e um resumo (salário, VR, VA, benefícios, PLR e nomes) nas observações.`
      : 'Esta entrevista não está ligada a uma candidatura. Ligue abaixo para poder finalizar.'}</p>
    ${app ? '' : `<form id="ligar" class="row">${searchBox('digite o nome da empresa…', 'size="40"')}<button>Ligar à candidatura</button></form>
    <details class="card px" id="criar-box"><summary><strong>Não tem a vaga na lista? Criar candidatura</strong></summary>
      <form id="criar" class="row" style="margin-top:12px">
        <input name="empresa" placeholder="Empresa" required value="${esc(e.empresa ?? '')}">
        <input name="cargo" placeholder="Cargo" required value="${esc(e.cargo ?? '')}">
        <input name="link" type="url" placeholder="Link da vaga (opcional)">
        <button class="primary">Criar e ligar</button>
      </form>
      <p class="caption">Cria a candidatura com Empresa e Cargo e liga esta entrevista a ela. Depois é só abrir a candidatura e completar as informações da vaga.</p>
    </details>`}
    <div class="row">
      <label>Etapa <select data-f="etapa">${[...new Set([...ETAPAS, e.etapa].filter(Boolean))].map((x) => `<option ${x === e.etapa ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
      <label>Data e hora <input type="datetime-local" data-f="data" value="${esc(e.data ?? '')}"></label>
    </div>
    ${recCard(e)}
    <div class="iv-grid">${questionsCard(e)}${infoCard(e)}</div>`;
  // redesenho (salvar benefício, apagar pergunta…) mantém a tela no mesmo lugar
  if (!first) window.scrollTo(0, y);

  // campos: salvam sozinhos (ao sair do campo e meio segundo depois de parar de digitar)
  const timers = {};
  const valueOf = (input) => (input.type === 'checkbox' ? input.checked : input.value);
  const saved = () => {
    const s = el.querySelector('#saved');
    if (s) s.textContent = `salvo às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
  };
  const patch = async (body) => {
    try { await api('PATCH', `/api/interviews/${id}`, body); saved(); } catch (err) { toast(err.message, 'danger'); }
  };
  const save = (input) => {
    delete timers[input.dataset.f];
    const k = input.dataset.f;
    const body = { [k]: valueOf(input) };
    // VR/VA: guarda junto se o valor é por dia ou por mês
    if (k === 'vr' || k === 'va') body[`${k}_periodo`] = el.querySelector(`[data-f="${k}_periodo"]`).value;
    return patch(body);
  };
  for (const input of el.querySelectorAll('[data-f]')) {
    input.addEventListener('input', () => {
      totals(el);
      clearTimeout(timers[input.dataset.f]?.t);
      timers[input.dataset.f] = { input, t: setTimeout(() => save(input), 600) };
    });
    input.addEventListener('change', () => { clearTimeout(timers[input.dataset.f]?.t); totals(el); save(input); });
  }
  // dinheiro: ao sair do campo, 5500 vira "R$ 5.500,00" (texto sem número fica como está)
  for (const input of el.querySelectorAll('[data-money]')) {
    input.addEventListener('blur', () => {
      const n = parseBRL(input.value);
      if (n != null && input.value !== formatBRL(n)) { input.value = formatBRL(n); clearTimeout(timers[input.dataset.f]?.t); save(input); totals(el); }
    });
  }
  el.querySelector('[data-f="plr"]')?.addEventListener('change', (ev) => { el.querySelector('[data-f="plr_salarios"]').disabled = !ev.target.checked; });
  totals(el);

  // benefícios: caixas padrão + outros que você adiciona (tudo vai como lista)
  const saveBenef = (extra = [], remove = null) => {
    const marcados = [...el.querySelectorAll('[data-benef]:checked')].map((c) => c.value);
    const outros = beneficiosList(e.beneficios).filter((b) => !BENEFICIOS.includes(b) && b !== remove);
    const lista = [...new Set([...marcados, ...outros, ...extra])];
    return patch({ beneficios: lista.length ? JSON.stringify(lista) : null });
  };
  for (const c of el.querySelectorAll('[data-benef]')) c.addEventListener('change', () => saveBenef());
  const addBenef = async () => {
    const v = el.querySelector('#benef-novo').value.trim();
    if (!v) return;
    await saveBenef([v]);
    again();
  };
  el.querySelector('#benef-add').addEventListener('click', addBenef);
  el.querySelector('#benef-novo').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); addBenef(); } });
  for (const b of el.querySelectorAll('[data-benef-del]')) b.addEventListener('click', async () => { await saveBenef([], b.dataset.benefDel); again(); });

  // ligar a uma candidatura / finalizar
  if (el.querySelector('#ligar')) bindSearch(el.querySelector('#ligar .ac'), opts);
  el.querySelector('#ligar')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const appId = opts.get(new FormData(ev.target).get('busca').trim());
    if (!appId) return toast('Escolha uma candidatura da lista.', 'danger');
    await patch({ application_id: appId });
    again();
  });
  el.querySelector('#arch').addEventListener('click', async () => {
    try {
      await api('POST', `/api/interviews/${id}/archive`, { arquivar: !e.arquivada_em });
      toast(e.arquivada_em ? 'Entrevista de volta na lista.' : 'Entrevista arquivada. Ela continua guardada em "Mostrar arquivadas".');
      location.hash = '#entrevistas';
    } catch (err) { toast(err.message, 'danger'); }
  });
  el.querySelector('#del').addEventListener('click', () => { const c = el.querySelector('#del-confirm'); c.hidden = false; c.scrollIntoView({ block: 'center' }); });
  el.querySelector('#del-no').addEventListener('click', () => { el.querySelector('#del-confirm').hidden = true; });
  el.querySelector('#del-yes').addEventListener('click', async () => {
    try { await api('DELETE', `/api/interviews/${id}`); toast('Entrevista excluída.'); location.hash = '#entrevistas'; } catch (err) { toast(err.message, 'danger'); }
  });
  el.querySelector('#criar')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const data = Object.fromEntries([...new FormData(ev.target)].map(([k, v]) => [k, String(v).trim()]).filter(([, v]) => v));
    try {
      const { id: appId } = await api('POST', '/api/applications', data);
      await patch({ application_id: appId, empresa: data.empresa, cargo: data.cargo });
      toast('Candidatura criada e ligada. Complete as informações da vaga quando puder.');
      again();
    } catch (err) { toast(err.message, 'danger'); }
  });
  el.querySelector('#finish')?.addEventListener('click', async () => {
    // salva o que ainda estava esperando o meio segundo
    await Promise.all(Object.values(timers).map(({ input, t }) => { clearTimeout(t); return save(input); }));
    try {
      const r = await api('POST', `/api/interviews/${id}/finish`);
      toast(`Candidatura atualizada (etapa: ${r.application.etapa}).`);
    } catch (err) { return toast(err.message, 'danger'); }
    again();
  });

  // gravação
  el.querySelector('#autorizou')?.addEventListener('change', (ev) => { autorizou = ev.target.checked; again(); });
  el.querySelector('#rec-me')?.addEventListener('click', () => startRec(id, 'minha_voz', again));
  el.querySelector('#rec-all')?.addEventListener('click', () => startRec(id, 'completa', again));
  el.querySelector('#rec-stop')?.addEventListener('click', () => stopRec(again));

  // perguntas
  const qInput = el.querySelector('#nova-q input');
  el.querySelector('#nova-q').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const pergunta = qInput.value.trim();
    if (!pergunta) return;
    const marca = rec && rec.interviewId === id ? { rec_id: rec.id, t_seg: Math.floor(elapsed()) } : {};
    try { await api('POST', `/api/interviews/${id}/questions`, { pergunta, ...marca }); } catch (err) { return toast(err.message, 'danger'); }
    await again();
    el.querySelector('#nova-q input')?.focus();
  });
  for (const input of el.querySelectorAll('[data-q]')) {
    input.addEventListener('change', async () => {
      try { await api('PATCH', `/api/interview-questions/${input.dataset.q}`, { pergunta: input.value }); } catch (err) { toast(err.message, 'danger'); }
    });
  }
  for (const ta of el.querySelectorAll('[data-qnote]')) {
    const grow = () => { ta.style.height = 'auto'; ta.style.height = `${ta.scrollHeight}px`; };
    grow();
    ta.addEventListener('input', grow);
    ta.addEventListener('change', async () => {
      try { await api('PATCH', `/api/interview-questions/${ta.dataset.qnote}`, { nota: ta.value }); } catch (err) { toast(err.message, 'danger'); }
    });
  }
  for (const b of el.querySelectorAll('[data-qdel]')) {
    b.addEventListener('click', async () => {
      try { await api('DELETE', `/api/interview-questions/${b.dataset.qdel}`); } catch (err) { return toast(err.message, 'danger'); }
      again();
    });
  }
  for (const b of el.querySelectorAll('[data-seek]')) {
    b.addEventListener('click', async () => {
      const audio = el.querySelector(`audio[data-rec="${b.dataset.seek}"]`);
      if (!audio) return toast('Essa gravação ainda não terminou ou não tem áudio.', 'danger');
      await fixDuration(audio);
      audio.currentTime = Number(b.dataset.t);
      audio.scrollIntoView({ block: 'center', behavior: 'smooth' });
      audio.play();
    });
  }
  if (first && !rec) qInput.focus();
}

export async function render(el, arg) {
  const id = Number(arg);
  try {
    if (Number.isInteger(id) && id > 0) return await renderInterview(el, id);
    return await renderList(el);
  } catch (e) {
    // servidor antigo ainda rodando: não conhece as rotas de entrevista
    if (e.status === 404 && !(id > 0)) {
      el.innerHTML = `<h1>Entrevistas</h1><section class="card px"><p>Esta tela precisa da versão nova do servidor do Job Tracker, que ainda não foi carregada.</p>
        <p class="caption">Reinicie o computador: o Job Tracker abre sozinho já com a versão nova.</p></section>`;
      return;
    }
    throw e;
  }
}
