// JavaScript — um item de pendência (usado no Resumo e na tela Pendências)
import { api, esc, safeUrl, fmtDate, toast, refreshStatus } from '../app.js';
import { indice } from './candidaturas.js';
import { RULE_DAYS, prazoEfetivo, urgencia, businessDaysBetween } from '../lib/deadline.js';

export const PRIO = { 1: 'alta', 2: 'média', 3: 'baixa' };
const RANK = { vencida: 0, hoje: 1, perto: 2, ok: 3, sem: 4 };
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

// detalhes abertos continuam abertos quando a tela recarrega
const openDetails = new Set();

/** Junta em cada pendência o prazo que vale (_prazo), se veio da regra (_auto) e a urgência (_urg). */
export function enrich(acoes, hoje) {
  return acoes.map((a) => {
    const p = prazoEfetivo(a);
    return { ...a, _prazo: p.data, _auto: p.auto, _urg: a.feito ? 'sem' : urgencia(p.data, hoje) };
  });
}

/** Abertas primeiro; depois vencidas, vence hoje, vence logo, no prazo, sem prazo; depois data e prioridade. */
export function byUrgency(a, b) {
  return (a.feito - b.feito) || (RANK[a._urg] - RANK[b._urg])
    || String(a._prazo ?? '9999').localeCompare(String(b._prazo ?? '9999')) || (a.prio - b.prio);
}

/** Maior índice da vaga primeiro (sem índice no fim); empate → mais urgente. */
export function byIndice(a, b) {
  return (a.feito - b.feito) || ((b.indice ?? -1) - (a.indice ?? -1)) || byUrgency(a, b);
}

/** Etiqueta colorida: vencida (vermelho), vence hoje / vence logo (âmbar). */
export function urgTag(a, hoje) {
  if (a._urg === 'vencida') return `<span class="tag bad">vencida há ${plural(businessDaysBetween(a._prazo, hoje), 'dia útil', 'dias úteis')}</span>`;
  if (a._urg === 'hoje') return '<span class="tag warn">vence hoje</span>';
  if (a._urg === 'perto') return `<span class="tag warn">vence em ${plural(businessDaysBetween(hoje, a._prazo), 'dia útil', 'dias úteis')}</span>`;
  return '';
}

/** Inscrição em aberto: 👍 me candidatei / 👎 ignorei. Demais pendências: a caixinha de sempre. */
function decisionControl(a) {
  if (a.tipo === 'inscricao' && !a.feito) {
    return `<div class="decide">
      <button class="yes" data-decide="candidatei" data-id="${a.id}" title="Me candidatei: cria a candidatura agora">👍</button>
      <button class="no" data-decide="ignorei" data-id="${a.id}" title="Não gostei: ignora a vaga">👎</button>
    </div>`;
  }
  if (a.decisao) return `<span class="decided" title="${a.decisao === 'candidatei' ? 'Me candidatei' : 'Ignorei'}">${a.decisao === 'candidatei' ? '👍' : '👎'}</span>`;
  return `<input type="checkbox" data-done="${a.id}" ${a.feito ? 'checked' : ''} aria-label="Concluída">`;
}

/** Liga os botões 👍/👎. after = o que fazer depois (redesenhar a tela). */
export function bindDecisions(el, after) {
  for (const b of el.querySelectorAll('[data-decide]')) {
    b.addEventListener('click', async () => {
      for (const x of b.parentElement.querySelectorAll('button')) x.disabled = true;
      try {
        const r = await api('POST', `/api/actions/${b.dataset.id}/decision`, { decisao: b.dataset.decide });
        toast(r.applicationId ? 'Candidatura criada em Candidaturas. ✔' : 'Vaga ignorada.');
        refreshStatus();
      } catch (e) { toast(e.message, 'danger'); }
      after();
    });
  }
}

export function pendItem(a, hoje) {
  const url = safeUrl(a.url);
  const prazo = a._prazo
    ? `prazo ${fmtDate(a._prazo)}${a._auto ? ` <span title="Sem prazo escrito: regra de ${RULE_DAYS[a.tipo]} dia(s) útil(eis) depois de criada">(regra)</span>` : ''}`
    : 'sem prazo';
  const extra = [a.cv && `CV ${esc(a.cv)}`, a.carta && `carta ${esc(a.carta)}`, a.feito_em && `feita em ${fmtDate(a.feito_em)}`].filter(Boolean);
  const temDetalhe = a.nota || extra.length;
  return `<div class="item pend u-${a._urg} ${a.feito ? 'done' : ''}">
    ${decisionControl(a)}
    <div>
      <div class="ttl">${a.indice != null ? `${indice(a.indice)} ` : ''}${esc(a.titulo)}</div>
      <div class="caption">${urgTag(a, hoje)}${prazo} · prioridade ${PRIO[a.prio] ?? '—'}</div>
      ${temDetalhe ? `<details class="det" data-det="${a.id}" ${openDetails.has(a.id) ? 'open' : ''}><summary>detalhes</summary>
        ${extra.length ? `<div class="caption">${extra.join(' · ')}</div>` : ''}
        ${a.nota ? `<div class="notes">${esc(a.nota)}</div>` : ''}</details>` : ''}
    </div>
    ${url ? `<a class="btn" href="${esc(url)}" target="_blank" rel="noopener">${esc(a.url_label || 'Abrir')}</a>` : '<span></span>'}
  </div>`;
}

/** Lembra quais "detalhes" estão abertos. Chamar depois de montar a tela. */
export function bindDetails(el) {
  for (const d of el.querySelectorAll('details.det')) {
    d.addEventListener('toggle', () => { const id = Number(d.dataset.det); if (d.open) openDetails.add(id); else openDetails.delete(id); });
  }
}

/** Contagem por urgência, para os números e o card lateral. */
export function counts(list) {
  const abertas = list.filter((a) => !a.feito);
  return {
    total: abertas.length,
    vencidas: abertas.filter((a) => a._urg === 'vencida').length,
    logo: abertas.filter((a) => a._urg === 'hoje' || a._urg === 'perto').length,
  };
}
