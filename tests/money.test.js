// JavaScript (Node test runner)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBRL, formatBRL, monthly, DIAS_POR_MES } from '../public/lib/money.js';

test('parseBRL entende o jeito brasileiro de escrever valor', () => {
  assert.equal(parseBRL('5500'), 5500);
  assert.equal(parseBRL('5.500'), 5500);
  assert.equal(parseBRL('5.500,50'), 5500.5);
  assert.equal(parseBRL('R$ 5.500,00'), 5500);
  assert.equal(parseBRL('40,5'), 40.5);
  assert.equal(parseBRL('1.234.567,89'), 1234567.89);
  assert.equal(parseBRL(''), null);
  assert.equal(parseBRL('a combinar'), null);
  assert.equal(parseBRL(null), null);
});

test('formatBRL: ponto no milhar, vírgula nos centavos', () => {
  assert.equal(formatBRL(5500), 'R$ 5.500,00');
  assert.equal(formatBRL(40.5), 'R$ 40,50');
  assert.equal(formatBRL(1234567.891), 'R$ 1.234.567,89');
  assert.equal(formatBRL(0), 'R$ 0,00');
  assert.equal(formatBRL(null), '');
});

test('monthly: valor por dia vira mês com 22 dias úteis', () => {
  assert.equal(DIAS_POR_MES, 22);
  assert.equal(monthly(40, 'dia'), 880);
  assert.equal(monthly(600, 'mes'), 600);
  assert.equal(monthly(null, 'dia'), null);
});
