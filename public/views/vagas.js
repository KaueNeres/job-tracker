// JavaScript — tela Vagas do dia: vagas encontradas pelo agente, da maior para a menor compatibilidade
import { api, esc, safeUrl, state, toast } from '../app.js';

let dia = null;

function card(l) {
  const link = safeUrl(l.link);
  const status = { nova: '', candidatada: '<span class="tag ok">Candidatada</span>', descartada: '<span class="tag line">Descartada</span>', expirada: '<span class="tag line">Expirada</span>' }[l.status];
  return `<div class="item">
    <span class="mono" title="Índice de compatibilidade">${l.indice ?? '—'}</span>
    <div>
      <div class="ttl">${esc(l.empresa)} — ${esc(l.cargo)}</div>
      <div class="caption">${esc(l.plataforma ?? '')}${l.tipo_vaga ? ` · ${esc(l.tipo_vaga)}` : ''}${l.prazo ? ` · prazo ${esc(l.prazo)}` : ''}</div>
      ${l.motivo ? `<div class="muted">${esc(l.motivo)}</div>` : ''}
      ${l.cv_arquivo ? `<div class="caption">CV: ${esc(l.cv_arquivo)}${l.carta_arquivo ? ` · Carta: ${esc(l.carta_arquivo)}` : ''}</div>` : ''}
      ${status}
    </div>
    <div class="row">
      ${link ? `<a class="btn" href="${esc(link)}" target="_blank" rel="noopener">Abrir vaga</a>` : ''}
      ${l.status === 'nova' ? `<button data-apply="${l.id}">Marcar como candidatada</button><button class="link" data-discard="${l.id}">descartar</button>` : ''}
    </div>
  </div>`;
}

export async function render(el) {
  dia ??= state.status.today;
  const leads = await api('GET', `/api/leads?data=${encodeURIComponent(dia)}`);
  const ordem = [...leads].sort((a, b) => (b.indice ?? -1) - (a.indice ?? -1));
  const novas = ordem.filter((l) => l.status === 'nova');
  const decididas = ordem.filter((l) => l.status !== 'nova');
  el.innerHTML = `
    <div class="row"><h1>Vagas do dia</h1><label>Dia <input type="date" id="dia" value="${esc(dia)}"></label></div>
    ${leads.length ? '' : '<p class="muted">Nenhuma vaga registrada neste dia. Rode a Atualização diária.</p>'}
    <div class="grid2">
      <section class="card px"><h2>Para avaliar <span class="mono">${novas.length}</span></h2>
        <p class="caption">Da maior para a menor compatibilidade com o currículo. O motivo da nota aparece em cada vaga.</p>
        ${novas.map(card).join('') || '<p class="muted">Nenhuma.</p>'}</section>
      <section class="card px"><h2>Já decididas <span class="mono">${decididas.length}</span></h2>
        <p class="caption">Candidatadas, descartadas ou expiradas.</p>
        ${decididas.map(card).join('') || '<p class="muted">Nenhuma.</p>'}</section>
    </div>`;
  el.querySelector('#dia').addEventListener('change', (e) => { dia = e.target.value; render(el); });
  for (const b of el.querySelectorAll('[data-apply]')) {
    b.addEventListener('click', async () => {
      try { await api('POST', `/api/leads/${b.dataset.apply}/applied`, {}); toast('Registrada em Candidaturas.'); } catch (e) { toast(e.message, 'danger'); }
      render(el);
    });
  }
  for (const b of el.querySelectorAll('[data-discard]')) {
    b.addEventListener('click', async () => { await api('PATCH', `/api/leads/${b.dataset.discard}`, { status: 'descartada' }); render(el); });
  }
}
