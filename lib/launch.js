// JavaScript — abre o Chrome (sites de login e o app) e o terminal com o agente
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function findChrome() {
  const candidates = [
    path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env.LOCALAPPDATA ?? '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ];
  return candidates.find((c) => fs.existsSync(c)) ?? null;
}

/** Atalho que o Chrome cria ao instalar o app ("Instalar Job Tracker"), ou null. */
export function installedAppShortcut(appData = process.env.APPDATA) {
  if (!appData) return null;
  const lnk = path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Chrome Apps', 'Job Tracker.lnk');
  return fs.existsSync(lnk) ? lnk : null;
}

const detached = (cmd, args, opts = {}) => {
  const child = spawn(cmd, args, { detached: true, stdio: 'ignore', ...opts });
  child.on('error', () => {});
  child.unref();
};
const safeUrl = (u) => /^https?:\/\//i.test(u);

// janela do agente: título fixo (o Claude não consegue trocar) para achar, minimizar e mostrar de novo
const AGENT_TITLE = 'Busca Trampo (agente)';
const WINDOW_SCRIPT = fileURLToPath(new URL('../scripts/agent-window.ps1', import.meta.url));
const PS = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', WINDOW_SCRIPT];
const windowAction = (action) => spawnSync('powershell.exe', [...PS, '-Title', AGENT_TITLE, '-Action', action], { encoding: 'utf8', windowsHide: true }).stdout?.trim();

export function createLauncher() {
  let aliveCache = null;
  return {
    /** Nome fixo da janela do agente: deixa o servidor reencontrá-la depois de reiniciar. */
    agentId: AGENT_TITLE,
    /** Abas normais do Chrome (perfil padrão, onde está a extensão Claude in Chrome). */
    openUrls(urls) {
      const list = urls.filter(safeUrl);
      const chrome = findChrome();
      if (chrome) detached(chrome, list);
      else for (const u of list) detached('cmd.exe', ['/c', 'start', '""', u]);
    },
    /** Janela do app, sem barra de endereço. */
    openApp(url) {
      // App instalado pelo Chrome (PWA) tem ícone próprio na barra de tarefas; senão, janela --app
      const lnk = installedAppShortcut();
      if (lnk) return detached('cmd.exe', ['/c', 'start', '""', lnk]);
      const chrome = findChrome();
      if (chrome) detached(chrome, [`--app=${url}`]);
      else detached('cmd.exe', ['/c', 'start', '""', url]);
    },
    /**
     * Terminal interativo com o agente (o prompt é sempre um texto fixo do programa).
     * Abre numa janela própria do Windows Terminal com título fixo e minimiza logo depois;
     * as perguntas de permissão continuam lá — "Mostrar terminal" traz a janela de volta.
     */
    runAgent(agentDir, prompt) {
      const hasWt = spawnSync('where', ['wt.exe'], { stdio: 'ignore' }).status === 0;
      if (hasWt) {
        // sem prompt ("Abrir prompt"): abre o agente parado, esperando você digitar — e não minimiza
        detached('wt.exe', ['-w', 'new', '--title', AGENT_TITLE, '--suppressApplicationTitle', '-d', agentDir,
          'cmd', '/k', 'claude', '--agent', 'busca-trampo', ...(prompt ? [prompt] : [])]);
        if (prompt) detached('powershell.exe', [...PS, '-Title', AGENT_TITLE, '-Action', 'min', '-WaitSeconds', '15'], { windowsHide: true });
        aliveCache = { at: Date.now(), value: true };
        return { id: AGENT_TITLE };
      } else {
        detached('cmd.exe', ['/c', `start "Busca Trampo" /D "${agentDir}" cmd /k claude --agent busca-trampo${prompt ? ` "${prompt}"` : ''}`],
          { windowsVerbatimArguments: true });
        return null; // sem Windows Terminal: abre normal, sem "Mostrar terminal"
      }
    },
    /** A janela do agente ainda está aberta? (guarda a resposta por 10 s: a consulta leva ~1 s) */
    isAlive(id) {
      if (id !== AGENT_TITLE) return false;
      const now = Date.now();
      if (!aliveCache || now - aliveCache.at > 10_000) aliveCache = { at: now, value: windowAction('check') === 'found' };
      return aliveCache.value;
    },
    showWindow(id) {
      if (id === AGENT_TITLE) windowAction('show');
    },
  };
}
