// JavaScript (Node test runner)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { today, addDays, isStale } from '../lib/dates.js';

test('addDays atravessa a virada do ano', () => {
  assert.equal(addDays('2026-12-28', 7), '2027-01-04');
});

test('addDays aceita data com hora e devolve só a data', () => {
  assert.equal(addDays('2026-12-10T14:00', 1), '2026-12-11');
});

test('today usa o fuso de São Paulo', () => {
  // 02:30 UTC do dia 8 ainda é 23:30 do dia 7 em São Paulo
  assert.equal(today(new Date('2026-12-08T02:30:00Z')), '2026-12-07');
});

const base = { status: 'Aberto', etapa: 'Inscrição', data_candidatura: '2026-11-07' };

test('isStale: 30 dias sem contato fecha', () => {
  assert.equal(isStale(base, '2026-12-07'), true);
});

test('isStale: 29 dias ainda não fecha', () => {
  assert.equal(isStale(base, '2026-12-06'), false);
});

test('isStale: entrevista recente conta como contato', () => {
  assert.equal(isStale({ ...base, entrevista_rh: '2026-11-20T10:00' }, '2026-12-07'), false);
});

test('isStale: Banco de Talentos e Encerrado nunca fecham', () => {
  assert.equal(isStale({ ...base, etapa: 'Banco de Talentos' }, '2026-12-07'), false);
  assert.equal(isStale({ ...base, status: 'Encerrado' }, '2026-12-07'), false);
});

test('isStale: sem nenhuma data não fecha', () => {
  assert.equal(isStale({ status: 'Aberto', etapa: 'Inscrição' }, '2026-12-07'), false);
});
