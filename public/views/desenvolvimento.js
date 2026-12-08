// JavaScript — tela Desenvolvimento: projetos de estudo (Google Tasks) e planos em Markdown
import { api, esc, fmtDate, statBar, state, toast, refreshStatus } from '../app.js';
import { padNumber, sortByNameNumber, sortSectionItems } from '../lib/order.js';

const STATUS = ['planejado', 'ativo', 'concluido', 'pausado'];
let showArchived = false;
let confirmDelete = null; // id do projeto esperando a 2ª confirmação
const openPlans = new Set(); // planos expandidos (continuam abertos quando a tela recarrega)
let pickerFor = null; // "arquivo#linha" do item com a escolha de projeto aberta

function project(p) {
  const done = p.tasks.filter((t) => t.feito).length;
  return `<section class="card px">
    <div class="row"><h2 style="margin:0">${esc(padNumber(p.titulo))}</h2>
      ${p.status === 'arquivado'
        ? '<span class="tag line">arquivado</span>'
        : `<select data-pstatus="${p.id}" aria-label="Status do projeto">${STATUS.map((s) => `<option ${s === p.status ? 'selected' : ''}>${s}</option>`).join('')}</select>`}
      <span style="margin-left:auto"></span>
      ${p.status === 'arquivado'
        ? `<button data-unarchive="${p.id}">Desarquivar</button>`
        : `<button data-archive="${p.id}">Arquivar</button>`}
      ${confirmDelete === p.id
        ? `<span class="caption danger">Apaga o projeto e as ${p.tasks.length} tarefas (também no Google Tasks). Não dá para desfazer.</span>
           <button class="danger-btn" data-delete-yes="${p.id}">Excluir de vez</button><button class="link" data-delete-no>cancelar</button>`
        : `<button class="link danger" data-delete="${p.id}">Excluir</button>`}</div>
    ${p.objetivo ? `<p class="muted">${esc(p.objetivo)}</p>` : ''}
    ${statBar('Progresso', done, p.tasks.length || 0, { glow: p.status === 'concluido' })}
    ${p.tasks.map((t) => {
      const late = t.due && !t.feito && t.due < state.status.today;
      return `<div class="item ${t.feito ? 'done' : ''}">
        <input type="checkbox" data-task="${t.id}" ${t.feito ? 'checked' : ''} aria-label="Feita">
        <div><div class="ttl">${esc(padNumber(t.titulo))}</div>
          <div class="caption ${late ? 'danger' : ''}">${t.due ? fmtDate(t.due) : 'sem data'}${t.horario ? ` às ${esc(t.horario)}` : ''}${t.duracao_min ? ` · ${t.duracao_min} min` : ''}${t.gtask_id ? ' · no Google Tasks' : ''}</div></div>
        <span></span></div>`;
    }).join('')}
    <form class="row" data-newtask="${p.id}">
      <input name="titulo" placeholder="Nova tarefa" required>
      <label>Data <input type="date" name="due"></label>
      <label>Hora <input type="time" name="horario"></label>
      <input name="duracao_min" type="number" min="15" step="15" placeholder="min" style="width:80px">
      <button>Adicionar</button>
    </form>
  </section>`;
}

/** "virar lembrete" → abre ali mesmo a escolha do projeto (Criar lembrete / cancelar). */
function reminderControl(file, item, projects) {
  if (pickerFor !== `${file}#${item.line}`) {
    return `<button class="link" data-pick="${esc(file)}" data-line="${item.line}">virar lembrete</button>`;
  }
  if (!projects.length) {
    return `<div class="row"><span class="caption">Crie um projeto de estudo (lá em cima) para receber o lembrete.</span><button class="link" data-pick-cancel>ok</button></div>`;
  }
  return `<div class="row picker">
    <label class="caption">Vai para o projeto
      <select data-pick-project aria-label="Projeto que recebe o lembrete">${projects.map((p) => `<option value="${p.id}">${esc(padNumber(p.titulo))}</option>`).join('')}</select></label>
    <button class="primary" data-totask="${esc(file)}" data-line="${item.line}">Criar lembrete</button>
    <button class="link" data-pick-cancel>cancelar</button>
  </div>`;
}

function plan(pl, projects) {
  if (pl.error) return `<section class="card px"><h3>${esc(pl.file.split(/[\\/]/).pop())}</h3><p class="caption">${esc(pl.error)}</p></section>`;
  const items = pl.sections.flatMap((s) => s.items);
  const done = items.filter((i) => i.done).length;
  return `<details class="card px plan" data-planfile="${esc(pl.file)}" ${openPlans.has(pl.file) ? 'open' : ''}>
    <summary><span class="ttl-plan">${esc(pl.title ?? pl.file.split(/[\\/]/).pop())}</span><span class="mono">${done}/${items.length}</span></summary>
    ${statBar('Plano', done, items.length)}
    ${pl.sections.map((s) => `<div class="day">${esc(s.heading)}</div>${sortSectionItems(s.items).map((i) => `
      <div class="item ${i.done ? 'done' : ''}">
        <input type="checkbox" data-plan="${esc(pl.file)}" data-line="${i.line}" ${i.done ? 'checked' : ''} aria-label="Feito">
        <div><div class="ttl">${esc(padNumber(i.text))}</div>${i.date ? `<div class="caption">${fmtDate(i.date)}</div>` : ''}</div>
        ${reminderControl(pl.file, i, projects)}
      </div>`).join('')}`).join('')}
  </details>`;
}

export async function render(el) {
  const [all, plans] = await Promise.all([api('GET', '/api/study'), api('GET', '/api/plans')]);
  all.sort((a, b) => sortByNameNumber(a.titulo, b.titulo));
  const archived = all.filter((p) => p.status === 'arquivado');
  const projects = all.filter((p) => p.status !== 'arquivado');
  const shown = showArchived ? all : projects;
  el.innerHTML = `
    <h1>Desenvolvimento</h1>
    <p class="muted">Projetos de estudo viram tarefas no Google Tasks (lista "Estudos — Busca Trampo") e aparecem no Google Calendar do celular e do tablet. Tarefa com hora também vira evento com aviso.</p>
    <details class="card px"><summary><h2 style="display:inline">Novo projeto de estudo</h2></summary>
      <form id="novo" class="row"><input name="titulo" placeholder="Ex.: SQL avançado para fraude" required size="40">
        <input name="objetivo" placeholder="Que lacuna fecha?" size="40"><button class="primary">Criar</button></form>
    </details>
    ${archived.length ? `<label><input type="checkbox" id="arch" ${showArchived ? 'checked' : ''}> Mostrar arquivados (${archived.length})</label>` : ''}
    ${shown.map(project).join('') || '<p class="muted">Nenhum projeto ativo. Eles nascem na entrevista com o agente ou aqui.</p>'}
    <h2>Planos</h2>
    <p class="caption">Clique em "virar lembrete" num item para mandá-lo ao Google Tasks dentro de um projeto de estudo.</p>
    ${plans.map((pl) => plan(pl, projects)).join('')}`;

  const changed = () => { refreshStatus(); render(el); };
  for (const d of el.querySelectorAll('details.plan')) {
    d.addEventListener('toggle', () => { if (d.open) openPlans.add(d.dataset.planfile); else openPlans.delete(d.dataset.planfile); });
  }
  el.querySelector('#novo').addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = Object.fromEntries([...new FormData(e.target)].filter(([, v]) => v));
    try { await api('POST', '/api/study/projects', { ...data, status: 'ativo' }); changed(); } catch (err) { toast(err.message, 'danger'); }
  });
  el.querySelector('#arch')?.addEventListener('change', (e) => { showArchived = e.target.checked; render(el); });
  const setStatus = async (id, status, msg) => {
    try { await api('PATCH', `/api/study/projects/${id}`, { status }); if (msg) toast(msg); } catch (err) { toast(err.message, 'danger'); }
    changed();
  };
  for (const b of el.querySelectorAll('[data-archive]')) b.addEventListener('click', () => setStatus(b.dataset.archive, 'arquivado', 'Projeto arquivado.'));
  for (const b of el.querySelectorAll('[data-unarchive]')) b.addEventListener('click', () => setStatus(b.dataset.unarchive, 'ativo', 'Projeto de volta.'));
  for (const b of el.querySelectorAll('[data-delete]')) b.addEventListener('click', () => { confirmDelete = Number(b.dataset.delete); render(el); });
  el.querySelector('[data-delete-no]')?.addEventListener('click', () => { confirmDelete = null; render(el); });
  el.querySelector('[data-delete-yes]')?.addEventListener('click', async (e) => {
    try { await api('DELETE', `/api/study/projects/${e.target.dataset.deleteYes}`); toast('Projeto excluído.'); } catch (err) { toast(err.message, 'danger'); }
    confirmDelete = null; changed();
  });
  for (const s of el.querySelectorAll('[data-pstatus]')) s.addEventListener('change', () => setStatus(s.dataset.pstatus, s.value));
  for (const cb of el.querySelectorAll('[data-task]')) {
    cb.addEventListener('change', async () => {
      try { await api('PATCH', `/api/study/tasks/${cb.dataset.task}`, { feito: cb.checked }); } catch (e) { toast(e.message, 'danger'); }
      changed();
    });
  }
  for (const form of el.querySelectorAll('[data-newtask]')) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = Object.fromEntries([...new FormData(form)].filter(([, v]) => v));
      if (data.duracao_min) data.duracao_min = Number(data.duracao_min);
      try { await api('POST', '/api/study/tasks', { ...data, project_id: Number(form.dataset.newtask) }); changed(); } catch (err) { toast(err.message, 'danger'); }
    });
  }
  for (const cb of el.querySelectorAll('[data-plan]')) {
    cb.addEventListener('change', async () => {
      try { await api('POST', '/api/plans/toggle', { file: cb.dataset.plan, line: Number(cb.dataset.line), done: cb.checked }); } catch (e) { toast(e.message, 'danger'); }
      render(el);
    });
  }
  for (const b of el.querySelectorAll('[data-pick]')) {
    b.addEventListener('click', () => { pickerFor = `${b.dataset.pick}#${b.dataset.line}`; render(el); });
  }
  el.querySelector('[data-pick-cancel]')?.addEventListener('click', () => { pickerFor = null; render(el); });
  el.querySelector('[data-totask]')?.addEventListener('click', async (e) => {
    const b = e.currentTarget;
    try {
      const projectId = Number(el.querySelector('[data-pick-project]').value);
      await api('POST', '/api/plans/to-task', { file: b.dataset.totask, line: Number(b.dataset.line), projectId });
      toast('Lembrete criado no projeto. Vai para o Google Tasks.');
      pickerFor = null;
      changed();
    } catch (err) { toast(err.message, 'danger'); }
  });
}
