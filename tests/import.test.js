// JavaScript (Node test runner)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv } from '../lib/csv.js';
import { tipoOf } from '../lib/tipo-vaga.js';
import { mapNotionRow, notionDate, sameImportedRow } from '../tools/import-notion.mjs';

test('parseCsv: aspas, vírgula, quebra de linha e aspas duplas', () => {
  const rows = parseCsv('﻿a,b,c\r\n"x,y","linha1\nlinha2","diz ""oi"""\r\n');
  assert.deepEqual(rows, [['a', 'b', 'c'], ['x,y', 'linha1\nlinha2', 'diz "oi"']]);
});

test('parseCsv: acentos e linha final sem quebra', () => {
  assert.deepEqual(parseCsv('Nível,Observações\nJúnior,ação'), [['Nível', 'Observações'], ['Júnior', 'ação']]);
});

test('tipoOf usa o regex do Painel', () => {
  assert.equal(tipoOf('Analista de Prevenção a Fraude Jr'), 'fraude');
  assert.equal(tipoOf('Analista de Compliance PLD'), 'compliance');
  assert.equal(tipoOf('Analista de Dados Pleno'), 'dados_bi');
  assert.equal(tipoOf('Assistente administrativo'), 'outros');
});

test('notionDate entende os formatos do export', () => {
  assert.equal(notionDate('December 6, 2026'), '2026-12-06');
  assert.equal(notionDate('06/12/2026'), '2026-12-06');
  assert.equal(notionDate('December 10, 2026 2:00 PM'), '2026-12-10T14:00');
  assert.equal(notionDate('2026-12-06'), '2026-12-06');
  assert.equal(notionDate(''), null);
});

test('mapNotionRow converte uma linha de exemplo', () => {
  const a = mapNotionRow({
    'Empresa e Vaga': 'Empresa Alfa — Analista de Prevenção a Fraude Jr (Presencial Santo André, Gupy, também PcD)',
    Empresa: 'Empresa Alfa', 'Nível': 'Júnior', Status: 'Aberto', 'Etapa Processo': 'Inscrição',
    '% de Sucesso': '50%', CV: 'PT', Link: 'https://alfa.gupy.io/job/x',
    'Data candidatura': 'December 6, 2026', 'Follow-up em': 'December 13, 2026', Observacoes: 'Enviada 06/12',
  });
  assert.equal(a.empresa, 'Empresa Alfa');
  assert.equal(a.cargo, 'Analista de Prevenção a Fraude Jr');
  assert.equal(a.modalidade, 'Presencial');
  assert.equal(a.local, 'Santo André');
  assert.equal(a.plataforma, 'Gupy');
  assert.equal(a.pcd, 1);
  assert.equal(a.indice, 50);
  assert.equal(a.data_candidatura, '2026-12-06');
  assert.equal(a.follow_up, '2026-12-13');
  assert.equal(a.tipo_vaga, 'fraude');
  assert.equal(a.origem, 'notion-import');
});

test('mapNotionRow aceita valores antigos fora do padrão sem perder a linha', () => {
  const a = mapNotionRow({ 'Empresa e Vaga': 'XP Inc. — Analista de Dados Pleno (Pendente)', 'Nível': 'Jr', 'Etapa Processo': 'Teste/Desafio', '% de Sucesso': '0.7', CV: 'Perfil Gupy' });
  assert.equal(a.empresa, 'XP Inc.');
  assert.equal(a.nivel, 'Júnior');
  assert.equal(a.etapa, 'Teste / Desafio');
  assert.equal(a.indice, 70);
  assert.equal(a.cv_lang, undefined);
  assert.match(a.cargo, /Analista de Dados Pleno/);
});

test('notionDate entende o export em português (com e sem hora)', () => {
  assert.equal(notionDate('1 de junho de 2026'), '2026-06-01');
  assert.equal(notionDate('30 de março de 2026'), '2026-03-30');
  assert.equal(notionDate('10 de dezembro de 2026 14:00'), '2026-12-10T14:00');
  assert.equal(notionDate('10 de dezembro de 2026 às 9:05'), '2026-12-10T09:05');
});

test('import: só é repetida a linha igual (empresa, cargo, data e link), não a parecida', () => {
  const a = { empresa: 'Afya', cargo: 'Analista de Dados Júnior', data_candidatura: null, link: 'https://afya.gupy.io/jobs/1' };
  assert.equal(sameImportedRow(a, { ...a }), true);
  assert.equal(sameImportedRow(a, { ...a, link: 'https://afya.gupy.io/jobs/2' }), false);
  assert.equal(sameImportedRow(a, { ...a, cargo: 'Analista de Dados Júnior Pleno' }), false);
  assert.equal(sameImportedRow(a, { ...a, empresa: 'afya ' }), true);
});
