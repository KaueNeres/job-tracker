// JavaScript — migração única: CSV exportado do Notion ("📋 Candidaturas") → SQLite
// Uso: node tools/import-notion.mjs "<arquivo.csv>"
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { csvObjects } from '../lib/csv.js';
import { tipoOf } from '../lib/tipo-vaga.js';
import { ENUMS } from '../lib/enums.js';
import { normalize } from '../lib/repo.js';

const MONTHS = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8,
  september: 9, october: 10, november: 11, december: 12 };
const MESES = { janeiro: 1, fevereiro: 2, 'março': 3, marco: 3, abril: 4, maio: 5, junho: 6, julho: 7, agosto: 8,
  setembro: 9, outubro: 10, novembro: 11, dezembro: 12 };
const pad = (n) => String(n).padStart(2, '0');

/** Re-importar não duplica: repetida só se empresa, cargo, data e link forem iguais (não "parecidos"). */
export function sameImportedRow(a, b) {
  const n = (s) => normalize(s ?? '');
  return n(a.empresa) === n(b.empresa) && n(a.cargo) === n(b.cargo)
    && (a.data_candidatura ?? '') === (b.data_candidatura ?? '') && (a.link ?? '') === (b.link ?? '');
}

/** Converte as datas do export do Notion para AAAA-MM-DD (ou AAAA-MM-DDTHH:MM quando tem hora). */
export function notionDate(value) {
  const v = String(value ?? '').trim();
  if (!v) return null;
  let m = v.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}))?/);
  if (m) return m[2] ? `${m[1]}T${m[2]}` : m[1];
  m = v.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  // Notion em português: "1 de junho de 2026" ou "10 de dezembro de 2026 (às) 14:00"
  m = v.match(/^(\d{1,2}) de ([a-zç]+) de (\d{4})(?:\s+(?:às\s+)?(\d{1,2}):(\d{2}))?/i);
  if (m && MESES[m[2].toLowerCase()]) {
    const date = `${m[3]}-${pad(MESES[m[2].toLowerCase()])}-${pad(m[1])}`;
    return m[4] ? `${date}T${pad(m[4])}:${m[5]}` : date;
  }
  m = v.match(/^([A-Za-z]+) (\d{1,2}), (\d{4})(?: (\d{1,2}):(\d{2}) ?(AM|PM))?/);
  if (m && MONTHS[m[1].toLowerCase()]) {
    const date = `${m[3]}-${pad(MONTHS[m[1].toLowerCase()])}-${pad(m[2])}`;
    if (!m[4]) return date;
    let h = Number(m[4]) % 12;
    if (m[6] === 'PM') h += 12;
    return `${date}T${pad(h)}:${m[5]}`;
  }
  return null;
}

const MODALIDADES = ['presencial', 'hibrido', 'remoto'];
const PLATAFORMAS = ['gupy', 'linkedin', 'indeed', 'greenhouse', 'workday', 'ashby', 'lever', 'workable', 'jobbol',
  'cornerstone', 'empregos.com.br', 'site', 'email', 'e-mail', 'catho', 'infojobs', 'vagas.com'];
const plain = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function parseTitle(title) {
  const out = {};
  const sep = title.indexOf(' — ');
  let rest = sep >= 0 ? title.slice(sep + 3) : title;
  if (sep >= 0) out.empresa = title.slice(0, sep).trim();
  const paren = rest.match(/^(.*?)\s*\(([^()]*)\)\s*$/);
  if (!paren) { out.cargo = rest.trim(); return out; }
  const parts = paren[2].split(',').map((p) => p.trim()).filter(Boolean);
  const leftover = [];
  for (const p of parts) {
    const lp = plain(p);
    if (/\bpcd\b/.test(lp)) { out.pcd = 1; continue; }
    const first = lp.split(/\s+/)[0];
    if (!out.modalidade && MODALIDADES.includes(first)) {
      out.modalidade = p.split(/\s+/)[0];
      const local = p.split(/\s+/).slice(1).join(' ');
      if (local) out.local = local;
      continue;
    }
    if (!out.plataforma && PLATAFORMAS.includes(lp)) { out.plataforma = p; continue; }
    leftover.push(p);
  }
  // Se o parêntese não trazia modalidade/plataforma/PcD, ele faz parte do cargo
  if (leftover.length === parts.length) out.cargo = rest.trim();
  else {
    out.cargo = paren[1].trim();
    if (leftover.length) out.local = [out.local, ...leftover].filter(Boolean).join(', ');
  }
  return out;
}

const NIVEL_ALIASES = { jr: 'Júnior', junior: 'Júnior', pl: 'Pleno', sr: 'Sênior', senior: 'Sênior', ssr: 'SSr (Semi-sênior)', estagio: 'Estágio' };

function fixEnum(list, value, aliases = {}) {
  if (!value) return undefined;
  if (list.includes(value)) return value;
  const p = plain(value).replace(/\s+/g, '');
  const byPlain = list.find((v) => plain(v).replace(/\s+/g, '') === p);
  return byPlain ?? aliases[plain(value).trim()];
}

function percent(v) {
  const s = String(v ?? '').trim().replace(',', '.');
  if (!s) return undefined;
  const n = parseFloat(s);
  if (Number.isNaN(n)) return undefined;
  return Math.round(s.endsWith('%') || n > 1 ? n : n * 100);
}

/** Converte uma linha do CSV do Notion num objeto para repo.addApplication. */
export function mapNotionRow(r) {
  const t = parseTitle(String(r['Empresa e Vaga'] ?? '').trim());
  const app = {
    empresa: (r.Empresa || t.empresa || '').trim() || 'Sem empresa',
    cargo: t.cargo || String(r['Empresa e Vaga'] ?? '').trim() || 'Sem cargo',
    modalidade: t.modalidade, local: t.local, plataforma: t.plataforma,
    nivel: fixEnum(ENUMS.nivel, r['Nível'], NIVEL_ALIASES) ?? (r['Nível'] ? 'Não especificado' : undefined),
    status: fixEnum(ENUMS.status, r.Status) ?? 'Aberto',
    etapa: fixEnum(ENUMS.etapa, r['Etapa Processo']) ?? 'Inscrição',
    indice: percent(r['% de Sucesso']),
    cv_lang: ['PT', 'EN'].includes(String(r.CV ?? '').trim()) ? r.CV.trim() : undefined,
    cv_arquivo: r['Versão CV Sugerida'] || undefined,
    link: r.Link || undefined,
    observacoes: r.Observacoes || undefined,
    data_candidatura: notionDate(r['Data candidatura'])?.slice(0, 10) ?? undefined,
    follow_up: notionDate(r['Follow-up em'])?.slice(0, 10) ?? undefined,
    devolutiva: notionDate(r.Devolutiva)?.slice(0, 10) ?? undefined,
    entrevista_rh: notionDate(r['Entrevista RH']) ?? undefined,
    entrevista_tecnica: notionDate(r['Entrevista Técnica']) ?? undefined,
    entrevista_final: notionDate(r['Entrevista Final']) ?? undefined,
    pcd: t.pcd ?? 0,
    origem: 'notion-import',
  };
  app.tipo_vaga = tipoOf(app.cargo);
  // Encerrada não precisa de follow-up nem limite (evita evento à toa)
  if (app.status === 'Encerrado') { app.follow_up = null; app.limite_retorno = null; }
  for (const k of Object.keys(app)) if (app[k] === undefined) delete app[k];
  return app;
}

async function main() {
  const file = process.argv[2];
  if (!file) { console.error('Uso: node tools/import-notion.mjs "<arquivo.csv>"'); process.exit(1); }
  const { openDb } = await import('../lib/db.js');
  const { createRepo } = await import('../lib/repo.js');
  const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const repo = createRepo(openDb(process.env.JT_DB || path.join(root, 'data', 'job-tracker.db')));
  const rows = csvObjects(fs.readFileSync(file, 'utf8'));
  let imported = 0; let skipped = 0; const errors = [];
  for (const [i, r] of rows.entries()) {
    try {
      const a = mapNotionRow(r);
      const same = repo.findDuplicate({ empresa: a.empresa, cargo: a.cargo }).some((x) => sameImportedRow(x, a));
      if (same) { skipped++; continue; }
      repo.addApplication(a);
      imported++;
    } catch (e) {
      errors.push(`linha ${i + 2}: ${e.message}`);
    }
  }
  const byStatus = {};
  for (const a of repo.listApplications({})) byStatus[a.status] = (byStatus[a.status] ?? 0) + 1;
  console.log(JSON.stringify({ linhas_no_csv: rows.length, importadas: imported, ja_existiam: skipped, erros: errors, por_status_no_banco: byStatus }, null, 2));
  if (errors.length) process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
