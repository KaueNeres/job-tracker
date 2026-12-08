// JavaScript — tela Agenda: próximos 30 dias + legenda das cores do Google Calendar
import { api, esc, fmtDate, WEEKDAYS, state, syncNow } from '../app.js';

// Cores oficiais do Google Calendar para cada colorId usado (spec 5.5)
const LEGENDA = [
  ['entrevista', 'Entrevista', 'Peacock (ciano)', '#039be5'],
  ['teste', 'Teste / desafio', 'Grape (violeta)', '#8e24aa'],
  ['pendencia', 'Pendência', 'Tomato (vermelho)', '#d50000'],
  ['follow_up', 'Follow-up', 'Lavender (azul claro)', '#7986cb'],
  ['limite_retorno', 'Limite de retorno', 'Graphite (cinza)', '#616161'],
  ['proposta', 'Proposta / documentos', 'Sage (verde)', '#33b679'],
  ['estudo', 'Estudo', 'Blueberry (azul)', '#3f51b5'],
];
const COLOR = Object.fromEntries(LEGENDA.map(([k, , , hex]) => [k, hex]));

export async function render(el) {
  const items = await api('GET', '/api/agenda?days=30');
  const g = state.status.google;
  const byDay = {};
  for (const i of items) (byDay[i.date] ??= []).push(i);
  el.innerHTML = `
    <h1>Agenda <span class="caption">próximos 30 dias</span></h1>
    <div class="grid2">
      <section>
        ${Object.entries(byDay).map(([d, list]) => `
          <div class="day">${WEEKDAYS[new Date(`${d}T12:00:00Z`).getUTCDay()]}, ${fmtDate(d)}${d === state.status.today ? ' · hoje' : ''}</div>
          ${list.map((i) => `<div class="item ${i.done ? 'done' : ''}">
            <span class="swatch" style="background:${COLOR[i.kind]}" aria-hidden="true"></span>
            <div><div class="ttl">${esc(i.title)}</div><div class="caption">${esc(i.label)}${i.time ? ` · ${i.time}` : ' · dia inteiro'}${i.done ? ' · feito' : ''}</div></div>
            <span></span></div>`).join('')}`).join('') || '<p class="muted">Nada nos próximos 30 dias.</p>'}
      </section>
      <aside>
        <section class="card px">
          <h2>Cores no Google Calendar</h2>
          ${LEGENDA.map(([, label, cor, hex]) => `<div><span class="swatch" style="background:${hex}"></span>${esc(label)} <span class="caption">${esc(cor)}</span></div>`).join('')}
          <p class="caption">Tudo fica no calendário "Busca Trampo". No Google Calendar, os títulos têm emoji para achar rápido no celular.</p>
        </section>
        <section class="card px">
          <h2>Sincronização</h2>
          <p>${!g.configured ? 'Google ainda não configurado (veja Configurações).' : !g.connected ? 'Google desconectado.' : g.pending ? `${g.pending} itens esperando.` : 'Tudo sincronizado.'}</p>
          <button id="sync" ${g.connected ? '' : 'disabled'}>Sincronizar agora</button>
        </section>
      </aside>
    </div>`;
  el.querySelector('#sync').addEventListener('click', async () => { await syncNow(); render(el); });
}
