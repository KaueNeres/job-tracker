// JavaScript — tela Candidaturas: lista (com filtros), página de uma vaga e página de uma empresa
//   #candidaturas                 → lista (encerradas ocultas por padrão)
//   #candidaturas/12              → tudo sobre a candidatura 12
//   #candidaturas/empresa/<nome>  → todas as vagas dessa empresa
import { api, esc, safeUrl, fmtDate, toast, refreshStatus } from '../app.js';
import { parseBRL, formatBRL, monthly } from '../lib/money.js';
import { BENEFICIOS, beneficiosList } from './entrevistas.js';

const STATUS = ['Aberto', 'Pendente', 'Encerrado'];
const ETAPAS = ['Inscrição', 'Teste / Desafio', 'Entrevista RH', 'Entrevista Técnica', 'Entrevista Gestor / Final', 'Documentos / Proposta', 'Banco de Talentos', 'Encerrado'];
const TIPOS = {
  fraude: 'Fraude e risco', compliance: 'Compliance', automacao: 'Automação', engenharia: 'Engenharia de dados',
  dados_bi: 'Dados e BI', games: 'Games', bizops: 'BizOps', financas: 'Finanças', ponte: 'Trilha ponte', outros: 'Outros',
};
const NIVEIS = ['Júnior', 'Pleno', 'Sênior', 'SSr (Semi-sênior)', 'Estágio', 'Não especificado'];
const f = { q: '', status: '', etapa: '', tipo_vaga: '', nivel: '' };
let sort = { key: 'data_candidatura', dir: -1 };
let showClosed = false;
let listY = null; // posição da lista, para voltar no mesmo lugar

const opts = (list, value, empty) => `${empty ? `<option value="">${empty}</option>` : ''}${list.map((v) => `<option ${v === value ? 'selected' : ''}>${esc(v)}</option>`).join('')}`;
const tipoOpts = (value, empty) => `${empty ? `<option value="">${empty}</option>` : ''}${Object.entries(TIPOS).map(([k, l]) => `<option value="${k}" ${k === value ? 'selected' : ''}>${esc(l)}</option>`).join('')}`;
/** Data como texto: 06/12/2026 (com hora, se tiver). */
const txtDate = (iso) => (iso ? esc(fullDate(iso)) : '<span class="muted">—</span>');
const norm = (t) => String(t ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
const companyHref = (empresa) => `#candidaturas/empresa/${encodeURIComponent(empresa)}`;

/** Etiqueta colorida do tipo de vaga (cada tipo com sua cor). */
export const tipoTag = (t) => `<span class="tag tipo tipo-${esc(t ?? 'outros')}">${esc(TIPOS[t] ?? TIPOS.outros)}</span>`;

/** Índice em %: vermelho (baixo) → amarelo → verde (alto). */
export function indice(n) {
  if (n == null || n === '') return '<span class="muted">—</span>';
  const v = Math.max(0, Math.min(100, Number(n)));
  return `<span class="mono idx" style="color: hsl(${Math.round(v * 1.2)} 75% 62%)">${v}%</span>`;
}

function row(a) {
  return `<tr class="${a.status === 'Encerrado' ? 'closed' : ''}">
    <td><a class="ttl app-link" href="${companyHref(a.empresa)}">${esc(a.empresa)}</a></td>
    <td><a class="app-link" href="#candidaturas/${a.id}">${esc(a.cargo)}</a><div class="caption">${esc([a.modalidade, a.local, a.plataforma].filter(Boolean).join(' · '))}${a.pcd ? ' · PcD' : ''}</div></td>
    <td>${tipoTag(a.tipo_vaga)}</td>
    <td>${indice(a.indice)}</td>
    <td>${esc(a.status ?? '—')}</td>
    <td>${esc(a.etapa ?? '—')}</td>
    <td class="nowrap">${txtDate(a.data_candidatura)}</td>
    <td class="nowrap">${txtDate(a.follow_up)}</td>
    <td class="nowrap">${txtDate(a.entrevista_rh)}</td>
  </tr>`;
}

function sorted(rows) {
  return [...rows].sort((a, b) => String(a[sort.key] ?? '').localeCompare(String(b[sort.key] ?? ''), 'pt-BR', { numeric: true }) * sort.dir);
}

function table(rows) {
  const th = (key, label) => `<th><button class="link" data-sort="${key}">${label}${sort.key === key ? (sort.dir > 0 ? ' ▲' : ' ▼') : ''}</button></th>`;
  return `<table><thead><tr>${th('empresa', 'Empresa')}${th('cargo', 'Cargo')}${th('tipo_vaga', 'Tipo')}${th('indice', 'Índice')}<th>Status</th><th>Etapa</th>
      ${th('data_candidatura', 'Candidatura')}${th('follow_up', 'Follow-up')}${th('entrevista_rh', 'Entrevista RH')}</tr></thead>
      <tbody>${sorted(rows).map(row).join('') || '<tr><td colspan="9" class="muted">Nada encontrado.</td></tr>'}</tbody></table>`;
}

function bindSort(el, again) {
  for (const b of el.querySelectorAll('[data-sort]')) b.addEventListener('click', () => { sort = { key: b.dataset.sort, dir: sort.key === b.dataset.sort ? -sort.dir : 1 }; again(); });
}

// ---------- lista ----------
async function renderList(el) {
  // a "moldura" (título, filtros, busca) é desenhada uma vez só; quem muda é a área de resultados.
  // Assim a caixa de busca nunca é recriada e o cursor não pula enquanto você digita.
  el.innerHTML = `
    <h1>Candidaturas <span class="mono" id="count"></span></h1>
    <details class="card px"><summary><h2 style="display:inline">Nova candidatura</h2></summary>
      <form id="nova" class="row">
        <input name="empresa" placeholder="Empresa" required><input name="cargo" placeholder="Cargo" required>
        <input name="link" placeholder="Link da vaga"><select name="nivel">${opts(NIVEIS, '', 'Nível')}</select>
        <label>Data <input type="date" name="data_candidatura"></label><button class="primary">Salvar</button>
      </form>
    </details>
    <div class="row">
      <input type="search" id="q" placeholder="Buscar empresa, cargo ou nota" value="${esc(f.q)}">
      <select id="status">${opts(STATUS, f.status, 'Status: todos')}</select>
      <select id="etapa">${opts(ETAPAS, f.etapa, 'Etapa: todas')}</select>
      <select id="tipo_vaga">${tipoOpts(f.tipo_vaga, 'Tipo: todos')}</select>
      <select id="nivel">${opts(NIVEIS, f.nivel, 'Nível: todos')}</select>
      <button id="closed" hidden></button>
    </div>
    <div id="results"></div>`;

  let seq = 0; // só a resposta da busca mais recente é desenhada
  const refresh = async () => {
    const my = ++seq;
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v));
    const all = await api('GET', `/api/applications?${qs}`);
    if (my !== seq) return;
    // encerradas ficam ocultas, a não ser que você peça (ou filtre por status Encerrado)
    const closed = all.filter((a) => a.status === 'Encerrado');
    const rows = showClosed || f.status === 'Encerrado' ? all : all.filter((a) => a.status !== 'Encerrado');
    el.querySelector('#count').textContent = rows.length;
    const btn = el.querySelector('#closed');
    btn.hidden = !(closed.length && f.status !== 'Encerrado');
    btn.textContent = showClosed ? 'Ocultar encerradas' : `Mostrar vagas ocultadas (${closed.length})`;
    const box = el.querySelector('#results');
    box.innerHTML = table(rows);
    for (const l of box.querySelectorAll('tbody a[href^="#candidaturas/"]')) l.addEventListener('click', () => { listY = window.scrollY; });
    bindSort(box, refresh);
  };

  let t;
  el.querySelector('#q').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => { f.q = e.target.value; refresh(); }, 300); });
  for (const k of ['status', 'etapa', 'tipo_vaga', 'nivel']) el.querySelector(`#${k}`).addEventListener('change', (e) => { f[k] = e.target.value; refresh(); });
  el.querySelector('#closed').addEventListener('click', () => { showClosed = !showClosed; refresh(); });
  el.querySelector('#nova').addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = Object.fromEntries([...new FormData(e.target)].filter(([, v]) => v));
    try { await api('POST', '/api/applications', data); toast('Candidatura criada.'); e.target.reset(); refresh(); } catch (err) { toast(err.message, 'danger'); }
  });
  await refresh();
  if (listY != null) { window.scrollTo(0, listY); listY = null; }
}

// ---------- uma empresa ----------
async function renderCompany(el, nome) {
  const all = await api('GET', '/api/applications');
  const rows = all.filter((a) => norm(a.empresa) === norm(nome));
  const abertas = rows.filter((a) => a.status !== 'Encerrado').length;
  el.innerHTML = `
    <p><a class="btn" href="#candidaturas">← Voltar para candidaturas</a></p>
    <h1>${esc(rows[0]?.empresa ?? nome)} <span class="mono">${rows.length}</span></h1>
    <p class="muted">${rows.length} vaga${rows.length === 1 ? '' : 's'} nesta empresa · ${abertas} aberta${abertas === 1 ? '' : 's'} · ${rows.length - abertas} encerrada${rows.length - abertas === 1 ? '' : 's'}</p>
    ${table(rows)}`;
  window.scrollTo(0, 0);
  bindSort(el, () => renderCompany(el, nome));
}

// ---------- uma candidatura ----------
// Cada quadro mostra as informações só para leitura; a ⚙ abre o modo edição daquele quadro (Salvar / Cancelar).
const fullDate = (iso) => {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}${iso.length > 10 ? ` às ${iso.slice(11, 16)}` : ''}`;
};
const PERIODO = { dia: 'por dia', mes: 'por mês' };

// [campo, rótulo, tipo, opções]
const CARDS = {
  andamento: { title: 'Andamento', fields: [
    ['status', 'Status', 'select', STATUS], ['etapa', 'Etapa', 'select', ETAPAS],
    ['data_candidatura', 'Candidatura', 'date'], ['follow_up', 'Follow-up', 'date'],
    ['devolutiva', 'Devolutiva', 'date'], ['limite_retorno', 'Limite de retorno', 'date'],
    ['entrevista_rh', 'Entrevista RH', 'datetime-local'], ['entrevista_tecnica', 'Entrevista técnica', 'datetime-local'],
    ['entrevista_final', 'Entrevista final', 'datetime-local'], ['previsao_inicio', 'Previsão de início', 'date'],
  ] },
  vaga: { title: 'Vaga', fields: [
    ['empresa', 'Empresa', 'text'], ['cargo', 'Cargo', 'text'], ['tipo_vaga', 'Tipo', 'tipo'],
    ['nivel', 'Nível', 'select', NIVEIS], ['indice', 'Índice', 'indice'], ['modalidade', 'Modalidade', 'text'],
    ['local', 'Local', 'text'], ['plataforma', 'Plataforma', 'text'], ['link', 'Link da vaga', 'link'],
    ['cv_arquivo', 'CV enviado', 'text'], ['carta_arquivo', 'Carta', 'text'], ['pcd', 'Vaga PcD', 'check'],
  ] },
  condicoes: { title: 'Salário e benefícios', sub: 'Vem da entrevista quando você clica em Finalizar', fields: [
    ['salario', 'Salário', 'money'], ['horario', 'Horário', 'text'],
    ['vr', 'VR', 'vale'], ['va', 'VA', 'vale'], ['plr', 'PLR', 'plr'],
    ['gerente', 'Gerente', 'text'], ['coordenador', 'Coordenador', 'text'], ['beneficios', 'Benefícios', 'beneficios'],
  ] },
};

function viewValue(a, [k, , type]) {
  const v = a[k];
  const vazio = '<span class="muted">—</span>';
  switch (type) {
    case 'date': case 'datetime-local': return v ? esc(fullDate(v)) : vazio;
    case 'tipo': return tipoTag(v);
    case 'indice': return indice(v);
    case 'check': return v ? 'Sim' : 'Não';
    case 'link': { const u = safeUrl(v); return u ? `<a href="${esc(u)}" target="_blank" rel="noopener">abrir ↗</a>` : vazio; }
    case 'vale': {
      if (!v) return vazio;
      const per = a[`${k}_periodo`] ?? (k === 'vr' ? 'dia' : 'mes');
      const mes = monthly(parseBRL(v), per);
      return `${esc(v)} ${PERIODO[per]}${per === 'dia' && mes != null ? ` <span class="caption">(≈ ${formatBRL(mes)}/mês)</span>` : ''}`;
    }
    case 'plr': return v == null ? vazio : v ? `Sim${a.plr_salarios ? ` · ${String(a.plr_salarios).replace('.', ',')} salário${a.plr_salarios === 1 ? '' : 's'}` : ''}` : 'Não';
    case 'beneficios': { const l = beneficiosList(v); return l.length ? `<div class="chips">${l.map((b) => `<span class="chip">${esc(b)}</span>`).join('')}</div>` : vazio; }
    default: return v != null && v !== '' ? esc(v) : vazio;
  }
}

function editInput(a, [k, label, type, list]) {
  const v = a[k];
  switch (type) {
    case 'select': return `<label>${label}<select name="${k}">${opts(list, v, k === 'nivel' ? '—' : '')}</select></label>`;
    case 'tipo': return `<label>${label}<select name="${k}">${tipoOpts(v ?? 'outros')}</select></label>`;
    case 'indice': return `<label>${label} (%)<input type="number" name="${k}" min="0" max="100" value="${esc(v ?? '')}"></label>`;
    case 'check': return `<label class="check"><input type="checkbox" name="${k}" ${v ? 'checked' : ''}> ${label}</label>`;
    case 'link': return `<label>${label}<input type="url" name="${k}" value="${esc(v ?? '')}"></label>`;
    case 'date': case 'datetime-local': return `<label>${label}<input type="${type}" name="${k}" value="${esc(v ?? '')}"></label>`;
    case 'money': return `<label>${label}<input name="${k}" data-money inputmode="decimal" placeholder="R$ 0,00" value="${esc(v ?? '')}"></label>`;
    case 'vale': {
      const per = a[`${k}_periodo`] ?? (k === 'vr' ? 'dia' : 'mes');
      return `<label>${label}<span class="money-line"><input name="${k}" data-money inputmode="decimal" placeholder="R$ 0,00" value="${esc(v ?? '')}">
        <select name="${k}_periodo" aria-label="${label} por dia ou por mês">${Object.entries(PERIODO).map(([p, t]) => `<option value="${p}" ${p === per ? 'selected' : ''}>${t}</option>`).join('')}</select></span></label>`;
    }
    case 'plr': return `<label>${label}<span class="money-line"><label class="check"><input type="checkbox" name="plr" ${v ? 'checked' : ''}> Tem PLR</label>
        <input type="number" name="plr_salarios" min="0" step="0.5" placeholder="nº de salários" value="${esc(a.plr_salarios ?? '')}" aria-label="Quantos salários de PLR"></span></label>`;
    case 'beneficios': {
      const l = beneficiosList(v);
      const outros = l.filter((b) => !BENEFICIOS.includes(b));
      return `<fieldset class="benef span-all"><legend>${label}</legend>
        ${BENEFICIOS.map((b) => `<label class="check"><input type="checkbox" data-benef value="${esc(b)}" ${l.includes(b) ? 'checked' : ''}> ${esc(b)}</label>`).join('')}
        <label class="span-all">Outros (separe com vírgula)<input name="benef_outros" value="${esc(outros.join(', '))}" placeholder="Ex.: Auxílio creche, Seguro de vida"></label></fieldset>`;
    }
    default: return `<label>${label}<input name="${k}" value="${esc(v ?? '')}"></label>`;
  }
}

/** Lê o formulário de um quadro e monta o PATCH (só os campos daquele quadro). */
function readForm(form, card) {
  const patch = {};
  const get = (n) => form.elements.namedItem(n);
  for (const [k, , type] of CARDS[card].fields) {
    if (!get(type === 'beneficios' ? 'benef_outros' : k)) continue; // campo escondido (servidor antigo)
    if (type === 'check') patch[k] = get(k).checked;
    else if (type === 'indice') patch[k] = get(k).value === '' ? null : Number(get(k).value);
    else if (type === 'money' || type === 'vale') {
      const n = parseBRL(get(k).value);
      patch[k] = n == null ? null : formatBRL(n);
      if (type === 'vale') patch[`${k}_periodo`] = get(`${k}_periodo`).value;
    } else if (type === 'plr') {
      patch.plr = get('plr').checked;
      patch.plr_salarios = get('plr').checked && get('plr_salarios').value !== '' ? Number(get('plr_salarios').value) : null;
    } else if (type === 'beneficios') {
      const marcados = [...form.querySelectorAll('[data-benef]:checked')].map((c) => c.value);
      const outros = get('benef_outros').value.split(',').map((s) => s.trim()).filter(Boolean);
      const lista = [...new Set([...marcados, ...outros])];
      patch[k] = lista.length ? JSON.stringify(lista) : null;
    } else patch[k] = get(k).value.trim() === '' ? (k === 'empresa' || k === 'cargo' ? get(k).value : null) : get(k).value.trim();
  }
  return patch;
}

let editing = null; // { id, card } — só um quadro em edição por vez

const gear = (card) => `<button class="gear" data-edit="${card}" title="Editar" aria-label="Editar ${esc(card)}">⚙</button>`;

function cardHtml(a, card) {
  const base = CARDS[card];
  const c = { ...base, fields: base.fields.filter(([k]) => k in a) }; // servidor antigo: esconde campos que ele não tem
  const on = editing?.id === a.id && editing.card === card;
  const head = `<div class="card-head"><h2>${c.title}</h2>${on ? '' : gear(card)}</div>${c.sub ? `<p class="caption" style="margin-top:-8px">${c.sub}</p>` : ''}`;
  if (on) {
    return `<section class="card px editing">${head}
      <form data-card="${card}"><div class="form-grid">${c.fields.map((f) => editInput(a, f)).join('')}</div>
      <div class="row" style="margin-top:12px"><button class="primary">Salvar</button><button type="button" data-cancel>Cancelar</button></div></form></section>`;
  }
  return `<section class="card px">${head}<dl class="kv">${c.fields.map((f) => `<div class="${f[2] === 'beneficios' ? 'span-all' : ''}"><dt>${f[1]}</dt><dd>${viewValue(a, f)}</dd></div>`).join('')}</dl></section>`;
}

function obsHtml(a) {
  const on = editing?.id === a.id && editing.card === 'obs';
  return `<section class="card px ${on ? 'editing' : ''}"><div class="card-head"><h2>Observações</h2>${on ? '' : gear('obs')}</div>
    ${on ? `<form data-card="obs"><textarea class="obs" name="observacoes" rows="10">${esc(a.observacoes ?? '')}</textarea>
      <div class="row" style="margin-top:12px"><button class="primary">Salvar</button><button type="button" data-cancel>Cancelar</button></div></form>`
    : a.observacoes ? `<div class="obs-view">${esc(a.observacoes)}</div>` : '<p class="muted">Nenhuma observação.</p>'}</section>`;
}

async function renderOne(el, id, { keepScroll = false } = {}) {
  if (editing && editing.id !== id) editing = null;
  const y = window.scrollY;
  const [all, acoes, entrevistas] = await Promise.all([
    api('GET', '/api/applications'),
    api('GET', '/api/actions'),
    api('GET', '/api/interviews').catch(() => null), // servidor antigo não tem entrevistas
  ]);
  const a = all.find((x) => x.id === id);
  if (!a) {
    el.innerHTML = '<p><a class="btn" href="#candidaturas">← Voltar para candidaturas</a></p><p class="muted">Candidatura não encontrada.</p>';
    return;
  }
  const link = safeUrl(a.link);
  const minhas = acoes.filter((x) => x.application_id === id);
  const ivs = (entrevistas ?? []).filter((x) => x.application_id === id);
  const outras = all.filter((x) => x.id !== id && norm(x.empresa) === norm(a.empresa)).length;
  const semColunas = !('salario' in a); // servidor ainda sem a migração 4

  el.innerHTML = `
    <p><a class="btn" href="#candidaturas">← Voltar para candidaturas</a></p>
    <div class="row app-head">
      <div>
        <h1 style="margin:0">${esc(a.cargo)}</h1>
        <p style="margin:4px 0 0"><a class="ttl" href="${companyHref(a.empresa)}">${esc(a.empresa)}</a>${outras ? ` <span class="caption">· mais ${outras} vaga${outras === 1 ? '' : 's'} nesta empresa</span>` : ''}</p>
      </div>
      <span style="margin-left:auto"></span>
      ${tipoTag(a.tipo_vaga)} ${indice(a.indice)}
      ${link ? `<a class="btn primary" href="${esc(link)}" target="_blank" rel="noopener">Abrir vaga ↗</a>` : ''}
    </div>

    <div class="app-grid">
      <div class="stack">
        ${cardHtml(a, 'andamento')}
        ${semColunas ? '<section class="card px"><h2>Salário e benefícios</h2><p class="caption">Aparece depois que o servidor reiniciar (reinicie o computador).</p></section>' : cardHtml(a, 'condicoes')}
      </div>
      ${cardHtml(a, 'vaga')}
    </div>

    ${obsHtml(a)}

    <div class="app-grid">
      <section class="card px">
        <h2>Entrevistas</h2>
        ${entrevistas === null ? '<p class="caption">As entrevistas aparecem aqui depois que o servidor reiniciar.</p>'
          : `${ivs.map((x) => `<a class="iv-link" href="#entrevistas/${x.id}"><span class="mono">${x.data ? fmtDate(x.data) : '—'}</span> ${esc(x.etapa ?? 'Entrevista')} <span class="caption">· ${x.n_perguntas} perguntas${x.finalizada_em ? ' · finalizada' : ''}</span></a>`).join('') || '<p class="muted">Nenhuma entrevista anotada.</p>'}
            <button id="nova-iv">+ Nova entrevista para esta vaga</button>`}
      </section>
      <section class="card px">
        <h2>Pendências desta vaga</h2>
        ${minhas.map((x) => `<div class="caption ${x.feito ? 'muted' : ''}">${x.feito ? '✓' : '•'} ${esc(x.titulo)}${x.prazo ? ` · prazo ${fmtDate(x.prazo)}` : ''}</div>`).join('') || '<p class="muted">Nenhuma pendência ligada a esta vaga.</p>'}
      </section>
    </div>

    <section class="card px danger-zone">
      <h2>Excluir candidatura</h2>
      <p class="caption">Para vagas de teste ou criadas por engano. Para uma vaga real que acabou, prefira mudar o status para <strong>Encerrado</strong>: ela some da lista, mas o histórico fica guardado.</p>
      <button class="danger" id="del-app">🗑 Excluir esta candidatura</button>
      <div id="del-app-confirm" class="confirm" hidden>
        <p><strong>Excluir "${esc(a.empresa)} — ${esc(a.cargo)}" de vez?</strong></p>
        <p class="caption">Também apaga ${ivs.length} entrevista${ivs.length === 1 ? '' : 's'} (com perguntas e áudios) e ${minhas.length} pendência${minhas.length === 1 ? '' : 's'} desta vaga, e tira os eventos dela do Google Calendar. Não dá para desfazer.</p>
        <div class="row"><button class="danger-btn" id="del-app-yes">Sim, excluir de vez</button><button id="del-app-no">Cancelar</button></div>
      </div>
    </section>`;

  window.scrollTo(0, keepScroll ? y : 0);
  const again = () => renderOne(el, id, { keepScroll: true });

  for (const b of el.querySelectorAll('[data-edit]')) {
    b.addEventListener('click', () => {
      if (editing) { toast('Salve ou cancele o quadro que está em edição primeiro.', 'danger'); return; }
      editing = { id, card: b.dataset.edit };
      again().then(() => el.querySelector('form[data-card] input, form[data-card] select, form[data-card] textarea')?.focus());
    });
  }
  const form = el.querySelector('form[data-card]');
  if (form) {
    for (const m of form.querySelectorAll('[data-money]')) m.addEventListener('blur', () => { const n = parseBRL(m.value); if (n != null) m.value = formatBRL(n); });
    form.querySelector('[data-cancel]').addEventListener('click', () => { editing = null; again(); });
    form.addEventListener('keydown', (e) => { if (e.key === 'Escape') { editing = null; again(); } });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const card = form.dataset.card;
      const patch = card === 'obs' ? { observacoes: form.elements.namedItem('observacoes').value || null } : readForm(form, card);
      // servidor antigo (sem a migração 4) não conhece os campos novos: manda só o que ele devolveu
      for (const k of Object.keys(patch)) if (!(k in a)) delete patch[k];
      try {
        await api('PATCH', `/api/applications/${id}`, patch);
        editing = null;
        toast('Salvo.');
        refreshStatus();
        again();
      } catch (err) { toast(err.message, 'danger'); }
    });
  }
  // excluir de vez (com confirmação)
  const delBox = el.querySelector('#del-app-confirm');
  el.querySelector('#del-app').addEventListener('click', () => { delBox.hidden = false; delBox.scrollIntoView({ block: 'center' }); });
  el.querySelector('#del-app-no').addEventListener('click', () => { delBox.hidden = true; });
  el.querySelector('#del-app-yes').addEventListener('click', async () => {
    try {
      const r = await api('DELETE', `/api/applications/${id}`, { confirmar: 'EXCLUIR' });
      toast(`Candidatura excluída${r.interviews ? ` (com ${r.interviews} entrevista${r.interviews === 1 ? '' : 's'})` : ''}.`);
      refreshStatus();
      location.hash = '#candidaturas';
    } catch (e) { toast(e.message, 'danger'); }
  });
  el.querySelector('#nova-iv')?.addEventListener('click', async () => {
    try {
      const { id: ivId } = await api('POST', '/api/interviews', { application_id: id, etapa: ['Entrevista RH', 'Entrevista Técnica', 'Entrevista Gestor / Final'].includes(a.etapa) ? a.etapa : 'Entrevista RH' });
      location.hash = `#entrevistas/${ivId}`;
    } catch (e) { toast(e.message, 'danger'); }
  });
}

export async function render(el, arg = '') {
  if (arg.startsWith('empresa/')) return renderCompany(el, decodeURIComponent(arg.slice('empresa/'.length)));
  const id = Number(arg);
  if (Number.isInteger(id) && id > 0) return renderOne(el, id);
  editing = null;
  return renderList(el);
}
