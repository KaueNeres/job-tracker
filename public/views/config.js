// JavaScript — tela Configurações: inicialização, Google, backup, sites
import { api, esc, safeUrl, state, toast, refreshStatus, restartServer } from '../app.js';

/** Quadro "Servidor": quando ligou, se há atualização pronta e o botão de reiniciar. */
function serverCard(srv) {
  const quando = srv ? new Date(srv.startedAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : null;
  const estado = !srv ? 'versão antiga, sem esta informação' : srv.updateReady ? '<span class="tag warn">atualização pronta</span>' : 'versão em dia';
  return `<section class="card px">
      <h2>Servidor</h2>
      <p>${quando ? `Ligado em <strong>${quando}</strong> · ` : ''}${estado}</p>
      <button id="restart">↻ Reiniciar servidor</button>
      <p class="caption">Use depois de uma atualização do programa: carrega o código novo sem reiniciar o computador. Seus dados ficam no banco e não são apagados. Leva poucos segundos e a tela recarrega sozinha.</p>
    </section>`;
}

export async function render(el) {
  await refreshStatus();
  const [cfg, sites] = await Promise.all([api('GET', '/api/settings'), api('GET', '/api/company-sites').catch(() => [])]);
  const g = state.status.google;
  el.innerHTML = `
    <h1>Configurações</h1>
    <section class="card px">
      <h2>Inicialização</h2>
      <label><input type="checkbox" id="startup" ${cfg.startupEnabled ? 'checked' : ''}> Abrir ao ligar o computador</label>
      <p class="caption">Desligar apaga só o atalho da Inicialização do Windows. O atalho da barra de tarefas continua.</p>
    </section>

    ${serverCard(state.status.server)}

    <section class="card px">
      <h2>Google Calendar e Google Tasks</h2>
      <p>Estado: <strong>${!g.configured ? 'não configurado' : g.connected ? 'conectado' : 'desconectado'}</strong>${g.pending ? ` · ${g.pending} itens na fila` : ''}</p>
      ${g.connected
        ? '<button id="gdisc">Desconectar</button>'
        : `<ol class="steps">
            <li>Entre em <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noopener">console.cloud.google.com</a> com sua conta Google e crie um projeto (nome: Job Tracker).</li>
            <li>Em "APIs e serviços › Biblioteca", ative <strong>Google Calendar API</strong> e <strong>Google Tasks API</strong>.</li>
            <li>Em "Tela de consentimento OAuth": tipo <strong>Externo</strong>, coloque seu e-mail como usuário de teste e depois clique em <strong>Publicar app</strong> ("Em produção"). Em modo teste o Google desconecta a cada 7 dias.</li>
            <li>Em "Credenciais › Criar credenciais › ID do cliente OAuth": tipo <strong>App para computador</strong>. Baixe o JSON, abra no Bloco de Notas, copie tudo e cole abaixo.</li>
            <li>Clique em <strong>Conectar Google</strong>. Vai aparecer "app não verificado": é o seu próprio app, pode continuar.</li>
          </ol>
          <textarea id="gjson" rows="4" cols="60" placeholder='{"installed":{"client_id":"...","client_secret":"..."}}'></textarea><br>
          <button id="gsave" ${g.configured ? '' : ''}>Salvar arquivo do Google</button>
          <a class="btn primary" href="/oauth/start" target="_blank" rel="noopener" id="gconn" ${g.configured ? '' : 'hidden'}>Conectar Google</a>`}
      <p class="caption">O programa só mexe no calendário "Busca Trampo" e nas listas "Estudos — Busca Trampo" e "Pendências — Busca Trampo". Não guarda senha.</p>
    </section>

    <section class="card px">
      <h2>Backup diário</h2>
      <div class="row"><input id="backup" value="${esc(cfg.backupDir)}" size="60"><button id="bsave">Salvar</button></div>
      <p class="caption">Uma cópia por dia, guarda as últimas 30.</p>
    </section>

    <section class="card px">
      <h2>Sites de login</h2>
      ${cfg.loginSites.map((s) => `<div>${esc(s.label)} · <span class="caption">${esc(s.url)}</span></div>`).join('')}
    </section>

    <section class="card px">
      <h2>Sites de empresas (busca diária)</h2>
      ${sites.map((s) => `<div>${esc(s.empresa)} · ${safeUrl(s.link) ? `<a href="${esc(s.link)}" target="_blank" rel="noopener" class="caption">${esc(s.link)}</a>` : esc(s.link)}</div>`).join('') || '<p class="muted">Nenhum.</p>'}
      <form id="site" class="row"><input name="empresa" placeholder="Empresa" required><input name="link" placeholder="https://..." required size="40"><button>Adicionar</button></form>
      <p class="caption">Fica salvo no arquivo indicado em companySitesFile (config.json).</p>
    </section>`;

  el.querySelector('#restart').addEventListener('click', restartServer);
  el.querySelector('#startup').addEventListener('change', async (e) => {
    try { const r = await api('POST', '/api/settings', { startupEnabled: e.target.checked }); toast(r.startupEnabled ? 'Vai abrir ao ligar o computador.' : 'Não abre mais sozinho.'); } catch (err) { toast(err.message, 'danger'); }
    render(el);
  });
  el.querySelector('#gdisc')?.addEventListener('click', async () => { await api('POST', '/api/google/disconnect'); render(el); });
  el.querySelector('#gsave')?.addEventListener('click', async () => {
    try { await api('POST', '/api/google/client', JSON.parse(el.querySelector('#gjson').value)); toast('Arquivo salvo. Agora clique em Conectar Google.'); render(el); } catch (err) { toast(err instanceof SyntaxError ? 'Isso não é um JSON válido.' : err.message, 'danger'); }
  });
  el.querySelector('#gconn')?.addEventListener('click', () => setTimeout(() => render(el), 15000));
  el.querySelector('#bsave').addEventListener('click', async () => { await api('POST', '/api/settings', { backupDir: el.querySelector('#backup').value }); toast('Pasta de backup salva.'); });
  el.querySelector('#site').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('POST', '/api/company-sites', Object.fromEntries(new FormData(e.target))); render(el); } catch (err) { toast(err.message, 'danger'); }
  });
}
