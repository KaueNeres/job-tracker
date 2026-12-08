// JavaScript — lê e grava config.json (fora do git) com valores padrão
// Caminhos pessoais ficam só no config.json de cada computador. Aqui ficam valores genéricos.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULTS = {
  port: 5180,
  agentDir: os.homedir(), // pasta onde o agente do Claude Code roda
  backupDir: path.join(os.homedir(), 'job-tracker-backup'),
  companySitesFile: path.join(os.homedir(), 'job-tracker-company-sites.md'),
  loginSites: [
    { id: 'linkedin', label: 'LinkedIn', url: 'https://www.linkedin.com/login' },
    { id: 'gupy', label: 'Gupy', url: 'https://login.gupy.io/candidates/signin' },
    { id: 'indeed', label: 'Indeed', url: 'https://secure.indeed.com/auth' },
  ],
  loginChecklist: { date: null, done: [] },
  planFiles: [], // planos de estudo em Markdown (caminhos completos)
};

const fileOf = (dir) => path.join(dir, 'config.json');

export function loadConfig(dir) {
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(fileOf(dir), 'utf8'));
  } catch {
    saved = {};
  }
  return { ...structuredClone(DEFAULTS), ...saved };
}

export function saveConfig(dir, partial) {
  const next = { ...loadConfig(dir), ...partial };
  fs.writeFileSync(fileOf(dir), JSON.stringify(next, null, 2), 'utf8');
  return next;
}
