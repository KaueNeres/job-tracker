// JavaScript — atalho na pasta de Inicialização do Windows ("Abrir ao ligar o computador")
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ps = (s) => `'${String(s).replace(/'/g, "''")}'`;

/** Cria um atalho .lnk que roda start.vbs (sem janela preta). Usado aqui e no install-shortcuts. */
export function createShortcut(lnkPath, root) {
  fs.mkdirSync(path.dirname(lnkPath), { recursive: true });
  const script = [
    '$sh = New-Object -ComObject WScript.Shell',
    `$l = $sh.CreateShortcut(${ps(lnkPath)})`,
    `$l.TargetPath = ${ps(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'wscript.exe'))}`,
    `$l.Arguments = ${ps(`"${path.join(root, 'start.vbs')}"`)}`,
    `$l.WorkingDirectory = ${ps(root)}`,
    `$l.IconLocation = ${ps(path.join(root, 'public', 'img', 'app.ico'))}`,
    "$l.Description = 'Job Tracker — busca de vagas'",
    '$l.Save()',
  ].join('; ');
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`Não consegui criar o atalho: ${r.stderr || r.error}`);
}

export function createStartup({ appData = process.env.APPDATA, root }) {
  const lnk = path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'Job Tracker.lnk');
  return {
    path: () => lnk,
    isEnabled: () => fs.existsSync(lnk),
    set(enabled) {
      if (enabled) { if (!fs.existsSync(lnk)) createShortcut(lnk, root); }
      else fs.rmSync(lnk, { force: true });
      return fs.existsSync(lnk);
    },
  };
}
