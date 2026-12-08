// JavaScript — linha de comando que o agente busca-trampo usa para ler e gravar no banco.
// Saída sempre JSON: {"ok":true,"data":...} ou {"ok":false,"error":"..."} (exit 1).
// Exemplos:
//   node tools/db-cli.mjs find-duplicate --empresa "Empresa Alfa" --cargo "Fraude"
//   node tools/db-cli.mjs add-application --json "{\"empresa\":\"Empresa Alfa\",\"cargo\":\"Analista de Fraude Jr\"}"
//   node tools/db-cli.mjs add-lead --json-file C:\temp\lead.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../lib/db.js';
import { createRepo } from '../lib/repo.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const opts = {};
  for (let i = 0; i < rest.length; i++) {
    if (!rest[i].startsWith('--')) continue;
    const key = rest[i].slice(2);
    const next = rest[i + 1];
    if (next === undefined || next.startsWith('--')) opts[key] = true;
    else { opts[key] = next; i++; }
  }
  return { command, opts };
}

function payload(opts) {
  if (opts['json-file']) return JSON.parse(fs.readFileSync(opts['json-file'], 'utf8'));
  if (opts.json) return JSON.parse(opts.json);
  return {};
}
const idOf = (opts) => {
  const id = Number(opts.id);
  if (!Number.isInteger(id) || id <= 0) throw new Error('Informe --id N');
  return id;
};

const COMMANDS = {
  'find-duplicate': { run: (r, o) => r.findDuplicate({ empresa: o.empresa, cargo: o.cargo }) },
  'list-applications': { run: (r, o) => r.listApplications(o.json ? payload(o) : {}) },
  'add-application': { write: true, run: (r, o) => r.addApplication({ origem: 'agente', ...payload(o) }) },
  'update-application': { write: true, run: (r, o) => r.updateApplication(idOf(o), payload(o)) },
  'add-lead': { run: (r, o) => r.addLead(payload(o)) },
  'update-lead': { run: (r, o) => r.updateLead(idOf(o), payload(o)) },
  'list-leads': { run: (r, o) => r.listLeads(o.json ? payload(o) : {}) },
  'mark-lead-applied': { write: true, run: (r, o) => r.markLeadApplied(idOf(o), { origem: 'agente', ...payload(o) }) },
  'add-action': { write: true, run: (r, o) => r.addAction(payload(o)) },
  'update-action': { write: true, run: (r, o) => r.updateAction(idOf(o), payload(o)) },
  'list-actions': { run: (r, o) => r.listActions({ pending: !!o.pending }) },
  'complete-action': { write: true, run: (r, o) => r.completeAction(idOf(o)) },
  'add-study-project': { run: (r, o) => r.addStudyProject(payload(o)) },
  'add-study-task': { write: true, run: (r, o) => r.addStudyTask(payload(o)) },
  'list-study': {
    run: (r, o) => (o.pending ? r.listStudy().map((p) => ({ ...p, tasks: p.tasks.filter((t) => !t.feito) })) : r.listStudy()),
  },
  'apply-30-day-rule': { write: true, run: (r) => r.apply30DayRule() },
  'run-start': { run: (r) => r.runStart() },
  'run-finish': { run: (r, o) => r.runFinish(idOf(o), payload(o)) },
  sync: { write: true, run: () => ({}) },
  stats: { run: (r) => r.stats() },
};

async function trySync(repo) {
  if (process.env.JT_NO_SYNC) return undefined;
  try {
    const { syncFromCli } = await import('../lib/sync.js');
    return await syncFromCli(repo, ROOT);
  } catch (e) {
    if (e.code === 'ERR_MODULE_NOT_FOUND') return undefined;
    return { error: e.message, pending: repo.pendingQueue().length };
  }
}

async function main() {
  const { command, opts } = parseArgs(process.argv.slice(2));
  const out = (obj, code = 0) => { process.stdout.write(JSON.stringify(obj)); process.exitCode = code; };
  const cmd = COMMANDS[command];
  if (!cmd) return out({ ok: false, error: `Comando desconhecido: ${command}. Comandos: ${Object.keys(COMMANDS).join(', ')}` }, 1);
  let repo;
  try {
    repo = createRepo(openDb(process.env.JT_DB || path.join(ROOT, 'data', 'job-tracker.db')));
    const data = cmd.run(repo, opts);
    const result = { ok: true, data };
    if (cmd.write) { const s = await trySync(repo); if (s) result.sync = s; }
    out(result);
  } catch (e) {
    out({ ok: false, error: e.message }, 1);
  }
}

main();
