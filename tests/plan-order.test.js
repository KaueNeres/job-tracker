// JavaScript (Node test runner)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { padNumber, sortByNameNumber, sortSectionItems } from '../public/lib/order.js';

test('padNumber deixa o número do início com 2 dígitos', () => {
  assert.equal(padNumber('Projeto 6: Game analytics'), 'Projeto 06: Game analytics');
  assert.equal(padNumber('Fase 0: GitHub, Git'), 'Fase 00: GitHub, Git');
  assert.equal(padNumber('Projeto 12: algo'), 'Projeto 12: algo');
  assert.equal(padNumber('Planejar 2026 inteiro'), 'Planejar 2026 inteiro');
  assert.equal(padNumber('GitHub: fixar 3 repositórios'), 'GitHub: fixar 3 repositórios');
});

test('sortSectionItems ordena por nome e número quando todos os itens têm número', () => {
  const items = ['Fase 0: a', 'Projeto 6: b', 'Projeto 1: c', 'Projeto 10: d', 'Projeto 2: e'].map((text, line) => ({ text, line }));
  assert.deepEqual(sortSectionItems(items).map((i) => i.text), ['Fase 0: a', 'Projeto 1: c', 'Projeto 2: e', 'Projeto 6: b', 'Projeto 10: d']);
  assert.deepEqual(sortSectionItems(items).map((i) => i.line), [0, 2, 4, 1, 3]);
});

test('sortSectionItems mantém a ordem do arquivo quando algum item não tem número', () => {
  const items = ['GitHub: nome', 'LinkedIn: destaque', 'CV: projetos'].map((text, line) => ({ text, line }));
  assert.deepEqual(sortSectionItems(items).map((i) => i.text), ['GitHub: nome', 'LinkedIn: destaque', 'CV: projetos']);
});

test('sortByNameNumber ordena títulos com número de verdade (2 antes de 10)', () => {
  assert.deepEqual(['Projeto 10', 'projeto 2', 'Arquivo', 'Projeto 1'].sort(sortByNameNumber), ['Arquivo', 'Projeto 1', 'projeto 2', 'Projeto 10']);
});
