// JavaScript — lê e marca checkboxes dos planos em Markdown; lê/grava a tabela de sites de empresas
import fs from 'node:fs';

const CHECKBOX = /^(\s*[-*] )\[( |x|X)\] (.*)$/;
const DATE_AT_END = /\s*\((\d{4}-\d{2}-\d{2})\)\s*$/;

function readText(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const bom = raw.startsWith('﻿') ? '﻿' : '';
  const text = raw.slice(bom.length);
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  return { bom, eol, lines: text.split(eol) };
}
const writeText = (file, { bom, eol, lines }) => fs.writeFileSync(file, bom + lines.join(eol), 'utf8');

/** Linhas numeradas a partir de 1. */
export function readPlan(file) {
  const { lines } = readText(file);
  let title = null;
  const sections = [];
  let current = null;
  lines.forEach((l, i) => {
    const h = l.match(/^(#{1,6}) (.*)$/);
    if (h) {
      if (h[1] === '#' && title === null) { title = h[2].trim(); return; }
      current = { heading: h[2].trim(), items: [] };
      sections.push(current);
      return;
    }
    const m = l.match(CHECKBOX);
    if (!m) return;
    if (!current) { current = { heading: 'Geral', items: [] }; sections.push(current); }
    const d = m[3].match(DATE_AT_END);
    current.items.push({ line: i + 1, text: m[3].replace(DATE_AT_END, '').trim(), done: m[2] !== ' ', date: d ? d[1] : null });
  });
  return { title, sections: sections.filter((s) => s.items.length > 0) };
}

export function togglePlanItem(file, line, done) {
  const t = readText(file);
  const m = (t.lines[line - 1] ?? '').match(CHECKBOX);
  if (!m) throw new Error('Plano mudou, recarregue');
  t.lines[line - 1] = `${m[1]}[${done ? 'x' : ' '}] ${m[3]}`;
  writeText(file, t);
}

const SITES_HEADING = /^## Sites de empresas extras/;
const isRow = (l) => /^\|.*\|\s*$/.test(l);
const isSeparator = (l) => /^\|[\s|:-]+\|\s*$/.test(l);
const cells = (l) => l.trim().slice(1, -1).split('|').map((c) => c.trim());

function sitesTable(lines) {
  const h = lines.findIndex((l) => SITES_HEADING.test(l));
  if (h < 0) return null;
  let i = h + 1;
  while (i < lines.length && !isRow(lines[i])) {
    if (/^#/.test(lines[i])) return { heading: h, rows: [], insertAt: h + 1, noTable: true };
    i++;
  }
  const rows = [];
  let last = i;
  for (let j = i; j < lines.length && isRow(lines[j]); j++) {
    last = j;
    if (j === i || isSeparator(lines[j])) continue;
    rows.push(j);
  }
  return { heading: h, rows, insertAt: last + 1 };
}

export function readCompanySites(file) {
  const { lines } = readText(file);
  const t = sitesTable(lines);
  if (!t) return [];
  return t.rows.map((j) => { const [empresa, link, adicionado] = cells(lines[j]); return { empresa, link, adicionado }; });
}

export function addCompanySite(file, { empresa, link, adicionado }) {
  if (!empresa || !/^https?:\/\//i.test(link ?? '')) throw new Error('Informe a empresa e um link que comece com http');
  const t = readText(file);
  const clean = (s) => String(s ?? '').replace(/\|/g, '/').trim();
  const row = `| ${clean(empresa)} | ${clean(link)} | ${clean(adicionado ?? new Date().toISOString().slice(0, 10))} |`;
  let table = sitesTable(t.lines);
  if (!table) {
    t.lines.push('', '## Sites de empresas extras (busca diária)', '', '| Empresa | Link do mural de vagas | Adicionado em |', '|---|---|---|', row);
  } else if (table.noTable) {
    t.lines.splice(table.insertAt, 0, '', '| Empresa | Link do mural de vagas | Adicionado em |', '|---|---|---|', row);
  } else {
    t.lines.splice(table.insertAt, 0, row);
  }
  writeText(file, t);
}
