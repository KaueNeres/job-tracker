// JavaScript — tela Resumo: aviso do dia, checklist de login, números e gráficos
import { api, esc, state, statBar, refreshStatus, runAgent, toast } from '../app.js';
import { enrich, byUrgency, pendItem, bindDetails, bindDecisions, counts } from './pendencia-item.js';

const RESUMIDO = 3; // pendências na seção recolhida
const EXPANDIDO = 10; // pendências na seção aberta (o resto em "ver todas")
let pendAberta = false;

const ETAPAS = ['Inscrição', 'Teste / Desafio', 'Entrevista RH', 'Entrevista Técnica', 'Entrevista Gestor / Final', 'Documentos / Proposta', 'Encerrado'];
const TIPO_LABEL = { fraude: 'Fraude e risco', compliance: 'Compliance', automacao: 'Automação', engenharia: 'Engenharia de dados', dados_bi: 'Dados e BI', games: 'Games', bizops: 'BizOps', financas: 'Finanças', ponte: 'Trilha ponte', outros: 'Outros' };

function lastDays(porDia, n = 30) {
  const map = Object.fromEntries(porDia.map((d) => [d.dia, d.n]));
  const out = [];
  const end = new Date(`${state.status.today}T12:00:00Z`);
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(end); d.setUTCDate(d.getUTCDate() - i);
    const iso = d.toISOString().slice(0, 10);
    out.push({ iso, n: map[iso] ?? 0 });
  }
  return out;
}

export async function render(el) {
  await refreshStatus();
  const [stats, acoes] = await Promise.all([api('GET', '/api/stats'), api('GET', '/api/actions')]);
  const s = state.status;
  // conta direto da lista (não depende da versão do servidor)
  const abertas = enrich(acoes, s.today).filter((a) => !a.feito).sort(byUrgency);
  const c = counts(abertas);
  const nPend = c.total;
  const top = abertas.slice(0, pendAberta ? EXPANDIDO : RESUMIDO);
  const run = s.lastRun;
  const hora = run?.started_at ? new Date(run.started_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
  const fala = s.ranToday
    ? `Busca de hoje feita às ${hora}. ${run.encontradas ?? 0} vagas encontradas e ${run.eliminadas ?? 0} descartadas pelos filtros. As melhores estão em Vagas do dia.`
    : 'Hoje ainda não rodou a busca. Confira o login nos 3 sites e aperte Atualização diária.';
  const allDone = s.loginSites.every((x) => s.loginChecklist.done.includes(x.id));
  const dias = lastDays(stats.porDia);
  const maxDia = Math.max(1, ...dias.map((d) => d.n));
  const etapaMax = Math.max(1, ...ETAPAS.map((e) => stats.porEtapa[e] ?? 0));

  el.innerHTML = `
    <section class="dialog px hero ${s.ranToday ? '' : 'more'}">
      <img src="img/avatar-pixel.png" alt="Avatar do Kauê em pixel art">
      <div>
        <span class="name">KAUÊ</span>
        <p>${esc(fala)}</p>
        <div class="row" role="group" aria-label="Login conferido hoje">
          ${s.loginSites.map((x) => `<label><input type="checkbox" data-site="${esc(x.id)}" ${s.loginChecklist.done.includes(x.id) ? 'checked' : ''}> ${esc(x.label)}</label>`).join('')}
        </div>
        <div class="row">
          <button id="open-sites">Abrir sites para login</button>
          <button class="primary" id="run" ${allDone ? '' : 'disabled'}>Atualização diária</button>
          ${allDone ? '' : '<button class="link" id="run-force">rodar mesmo assim (só fontes sem login)</button>'}
        </div>
        <p class="caption">Dica: use "Continuar com Google" nos três sites. O Chrome guarda o login por semanas.</p>
      </div>
    </section>

    <section class="kpis" aria-label="Números">
      ${[['Aplicadas', stats.aplicadas], ['Abertas', stats.abertas], ['Pendências', nPend, [c.vencidas && `<span class="danger">${c.vencidas} vencida${c.vencidas > 1 ? 's' : ''}</span>`, c.logo && `<span class="warn">${c.logo} vence${c.logo > 1 ? 'm' : ''} logo</span>`].filter(Boolean).join(' · ')], ['Encerradas', stats.encerradas]]
        .map(([t, n, sub]) => `<div class="kpi px"><div class="n">${n}</div><div class="t">${t}</div>${sub ? `<div class="caption">${sub}</div>` : ''}</div>`).join('')}
    </section>

    <section class="card px">
      <div class="row">${nPend > RESUMIDO
        ? `<button class="disclosure" id="pend-toggle" aria-expanded="${pendAberta}"><span class="mk" aria-hidden="true">${pendAberta ? '▾' : '▸'}</span><h2>Pendências mais urgentes</h2></button>`
        : '<h2 style="margin:0">Pendências mais urgentes</h2>'}
        ${c.vencidas ? `<span class="tag bad">${c.vencidas} vencida${c.vencidas > 1 ? 's' : ''}</span>` : ''}
        ${c.logo ? `<span class="tag warn">${c.logo} vence${c.logo > 1 ? 'm' : ''} logo</span>` : ''}
        <span style="margin-left:auto"></span><a href="#pendencias" class="caption">ver todas (${nPend})</a></div>
      ${top.map((a) => pendItem(a, s.today)).join('') || '<p class="muted">Nada pendente. Bom trabalho.</p>'}
      ${!pendAberta && nPend > RESUMIDO ? `<button class="link more" data-more>+ ${Math.min(nPend, EXPANDIDO) - RESUMIDO} mais urgentes</button>` : ''}
    </section>

    <div class="grid2">
      <section class="card px">
        <h2>Candidaturas por dia</h2>
        <div class="bars" role="img" aria-label="Candidaturas nos últimos 30 dias">
          ${dias.map((d) => `<i class="${d.n ? '' : 'zero'}" style="height:${(d.n / maxDia) * 100}%" title="${d.iso.slice(8)}/${d.iso.slice(5, 7)}: ${d.n}"></i>`).join('')}
        </div>
        <p class="caption">Últimos 30 dias · total ${dias.reduce((a, d) => a + d.n, 0)}</p>
      </section>
      <section class="card px">
        <h2>Funil por etapa</h2>
        ${ETAPAS.map((e) => statBar(e, stats.porEtapa[e] ?? 0, etapaMax)).join('')}
      </section>
    </div>

    <section class="card px">
      <h2>Entrevista por tipo de vaga</h2>
      <table><thead><tr><th>Tipo</th><th>Candidaturas</th><th>Com entrevista</th><th>Taxa</th></tr></thead><tbody>
      ${Object.entries(stats.entrevistaPorTipo).sort((a, b) => b[1].total - a[1].total).map(([k, v]) => `
        <tr><td>${esc(TIPO_LABEL[k] ?? k)}</td><td class="mono">${v.total}</td><td class="mono">${v.entrevistas}</td>
        <td class="mono">${v.total ? Math.round((v.entrevistas / v.total) * 100) : 0}%</td></tr>`).join('') || '<tr><td colspan="4" class="muted">Sem candidaturas ainda.</td></tr>'}
      </tbody></table>
    </section>`;

  for (const cb of el.querySelectorAll('input[data-site]')) {
    cb.addEventListener('change', async () => {
      try { await api('POST', '/api/login-checklist', { site: cb.dataset.site, done: cb.checked }); } catch (e) { toast(e.message, 'danger'); }
      render(el);
    });
  }
  bindDetails(el);
  for (const b of el.querySelectorAll('#pend-toggle, [data-more]')) b.addEventListener('click', () => { pendAberta = !pendAberta; render(el); });
  bindDecisions(el, () => render(el));
  for (const cb of el.querySelectorAll('[data-done]')) {
    cb.addEventListener('change', async () => {
      try { await api('PATCH', `/api/actions/${cb.dataset.done}`, { feito: true }); toast('Pendência concluída.'); } catch (e) { toast(e.message, 'danger'); }
      render(el);
    });
  }
  el.querySelector('#open-sites').addEventListener('click', async () => {
    await api('POST', '/api/open-login-sites');
    toast('Sites abertos no Chrome. Faça o login e marque os 3 aqui.');
  });
  el.querySelector('#run').addEventListener('click', () => runAgent(false));
  el.querySelector('#run-force')?.addEventListener('click', () => runAgent(true));
}
