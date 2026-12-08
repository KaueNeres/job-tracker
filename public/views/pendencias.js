// JavaScript — tela Pendências: tarefas com prazo (testes, entrevistas, mensagens, follow-ups), agrupadas por tipo
import { api, state, toast, refreshStatus } from '../app.js';
import { enrich, byIndice, pendItem, bindDetails, bindDecisions, counts } from './pendencia-item.js';

const TIPOS = [['inscricao', 'Fazer inscrição ou cadastro'], ['teste', 'Fazer teste ou entrevista'], ['mensagem', 'Enviar mensagem ou responder'],
  ['perfil', 'Perfil e currículo'], ['acompanhar', 'Acompanhar andamento'], ['agenda', 'Agenda']];
const RESUMIDO = 3; // itens por categoria quando ela está recolhida
let showDone = false;
const expanded = new Set(); // categorias abertas por inteiro

function categoria(k, label, items, hoje) {
  const c = counts(items);
  const aberta = expanded.has(k);
  const shown = aberta ? items : items.slice(0, RESUMIDO);
  const resto = items.length - shown.length;
  return `<section class="card px cat" id="cat-${k}">
    <div class="row cat-head">
      ${items.length > RESUMIDO
        ? `<button class="disclosure" data-cat="${k}" aria-expanded="${aberta}"><span class="mk" aria-hidden="true">${aberta ? '▾' : '▸'}</span><h2>${label} <span class="mono">${c.total}</span></h2></button>`
        : `<h2 style="margin:0">${label} <span class="mono">${c.total}</span></h2>`}
      ${c.vencidas ? `<span class="tag bad">${c.vencidas} vencida${c.vencidas > 1 ? 's' : ''}</span>` : ''}
      ${c.logo ? `<span class="tag warn">${c.logo} vence${c.logo > 1 ? 'm' : ''} logo</span>` : ''}
    </div>
    ${shown.map((a) => pendItem(a, hoje)).join('')}
    ${resto ? `<button class="link more" data-cat="${k}">+ ${resto} ${resto > 1 ? 'outras' : 'outra'}</button>` : ''}
  </section>`;
}

function lateral(grupos) {
  const tot = counts(grupos.flatMap((g) => g.items));
  return `<aside class="card px side">
    <h3>Por categoria</h3>
    ${grupos.map(({ k, label, items }) => {
      const c = counts(items);
      return `<button class="side-row" data-goto="${k}">
        <span>${label}</span><span class="mono">${c.total}</span>
        ${c.vencidas || c.logo ? `<span class="side-sub">${c.vencidas ? `<span class="danger">${c.vencidas} vencida${c.vencidas > 1 ? 's' : ''}</span>` : ''}${c.vencidas && c.logo ? ' · ' : ''}${c.logo ? `<span class="warn">${c.logo} logo</span>` : ''}</span>` : ''}
      </button>`;
    }).join('')}
    <div class="side-row total"><span>Total</span><span class="mono">${tot.total}</span></div>
    <p class="caption legend"><span class="sw bad"></span> vencida <span class="sw warn"></span> vence em até 2 dias úteis</p>
    <p class="caption">Sem prazo escrito: cadastro vence em 3 dias úteis e mensagem em 1 dia útil, contando do dia em que a pendência foi criada.</p>
  </aside>`;
}

export async function render(el) {
  const hoje = state.status.today;
  const all = enrich(await api('GET', '/api/actions'), hoje);
  const list = all.filter((a) => showDone || !a.feito).sort(byIndice);
  const grupos = TIPOS.map(([k, label]) => ({ k, label, items: list.filter((a) => a.tipo === k) })).filter((g) => g.items.length);
  const algumaFechada = grupos.some((g) => g.items.length > RESUMIDO && !expanded.has(g.k));

  el.innerHTML = `
    <div class="row"><h1>Pendências <span class="mono">${counts(all).total}</span></h1>
      <span style="margin-left:auto"></span>
      <button id="all">${algumaFechada ? 'Expandir tudo ▾' : 'Recolher tudo ▴'}</button>
      <label><input type="checkbox" id="done" ${showDone ? 'checked' : ''}> Mostrar concluídas</label></div>
    <details class="card px"><summary><h2 style="display:inline">Nova pendência</h2></summary>
      <form id="nova" class="row">
        <select name="tipo">${TIPOS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
        <input name="titulo" placeholder="Empresa — o que fazer" required size="40">
        <label>Prazo <input type="date" name="prazo"></label>
        <select name="prio"><option value="1">Alta</option><option value="2" selected>Média</option><option value="3">Baixa</option></select>
        <input name="url" placeholder="Link (opcional)"><button class="primary">Salvar</button>
      </form>
      <p class="caption">Prazo vazio: cadastro vence em 3 dias úteis e mensagem em 1 dia útil.</p>
    </details>
    <div class="with-side">
      <div>${grupos.map((g) => categoria(g.k, g.label, g.items, hoje)).join('') || '<p class="muted">Nada pendente. Bom trabalho.</p>'}</div>
      ${grupos.length ? lateral(grupos) : ''}
    </div>`;

  bindDetails(el);
  el.querySelector('#done').addEventListener('change', (e) => { showDone = e.target.checked; render(el); });
  el.querySelector('#all').addEventListener('click', () => {
    if (algumaFechada) for (const g of grupos) expanded.add(g.k); else expanded.clear();
    render(el);
  });
  for (const b of el.querySelectorAll('[data-cat]')) {
    b.addEventListener('click', () => { const k = b.dataset.cat; if (expanded.has(k)) expanded.delete(k); else expanded.add(k); render(el); });
  }
  for (const b of el.querySelectorAll('[data-goto]')) {
    b.addEventListener('click', () => el.querySelector(`#cat-${b.dataset.goto}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }
  bindDecisions(el, () => render(el));
  for (const cb of el.querySelectorAll('[data-done]')) {
    cb.addEventListener('change', async () => {
      try { await api('PATCH', `/api/actions/${cb.dataset.done}`, { feito: cb.checked }); refreshStatus(); } catch (e) { toast(e.message, 'danger'); }
      render(el);
    });
  }
  el.querySelector('#nova').addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = Object.fromEntries([...new FormData(e.target)].filter(([, v]) => v));
    data.prio = Number(data.prio);
    try { await api('POST', '/api/actions', data); render(el); } catch (err) { toast(err.message, 'danger'); }
  });
}
