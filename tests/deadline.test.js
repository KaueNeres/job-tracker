// JavaScript (Node test runner)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addBusinessDays, businessDaysBetween, prazoEfetivo, urgencia, RULE_DAYS } from '../public/lib/deadline.js';

test('addBusinessDays pula sábado e domingo', () => {
  assert.equal(addBusinessDays('2026-12-07', 3), '2026-12-10'); // seg → qui
  assert.equal(addBusinessDays('2026-12-10', 3), '2026-12-15'); // qui → ter
  assert.equal(addBusinessDays('2026-12-11', 1), '2026-12-14'); // sex → seg
  assert.equal(addBusinessDays('2026-12-12', 1), '2026-12-14'); // sáb → seg
});

test('businessDaysBetween conta só dias úteis', () => {
  assert.equal(businessDaysBetween('2026-12-11', '2026-12-14'), 1);
  assert.equal(businessDaysBetween('2026-12-07', '2026-12-10'), 3);
});

test('regra: cadastro 3 dias úteis, mensagem 1 dia útil, demais sem regra', () => {
  assert.deepEqual(RULE_DAYS, { inscricao: 3, mensagem: 1 });
  // criado às 23h de SP (02h UTC do dia seguinte) conta o dia de SP
  assert.deepEqual(prazoEfetivo({ tipo: 'inscricao', prazo: null, criado_em: '2026-12-08T02:00:00.000Z' }), { data: '2026-12-10', auto: true });
  assert.deepEqual(prazoEfetivo({ tipo: 'mensagem', prazo: null, criado_em: '2026-12-11T15:00:00.000Z' }), { data: '2026-12-14', auto: true });
  assert.deepEqual(prazoEfetivo({ tipo: 'mensagem', prazo: '2026-12-20', criado_em: '2026-12-11T15:00:00.000Z' }), { data: '2026-12-20', auto: false });
  assert.deepEqual(prazoEfetivo({ tipo: 'acompanhar', prazo: null, criado_em: '2026-12-11T15:00:00.000Z' }), { data: null, auto: false });
});

test('urgencia: vencida, hoje, perto (até 2 dias úteis), ok, sem', () => {
  const hoje = '2026-12-11'; // sexta
  assert.equal(urgencia('2026-12-10', hoje), 'vencida');
  assert.equal(urgencia('2026-12-11', hoje), 'hoje');
  assert.equal(urgencia('2026-12-15', hoje), 'perto'); // ter = 2 dias úteis
  assert.equal(urgencia('2026-12-16', hoje), 'ok');
  assert.equal(urgencia(null, hoje), 'sem');
});
