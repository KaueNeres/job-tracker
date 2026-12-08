// JavaScript (Node test runner)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KINDS, eventsForApplication, eventForAction, taskForStudy, eventForStudy } from '../lib/calendar-map.js';

const app = (extra = {}) => ({ id: 1, empresa: 'Empresa Beta', cargo: 'Analista de Fraude Jr', status: 'Aberto', etapa: 'Inscrição', link: 'https://x/beta', ...extra });

test('KINDS segue a tabela do spec 5.5', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, [v.emoji, v.colorId]])), {
    entrevista: ['🎤', '7'], teste: ['🧪', '3'], pendencia: ['⏰', '11'], follow_up: ['📬', '1'],
    limite_retorno: ['🏁', '8'], proposta: ['💰', '2'], estudo: ['📚', '9'],
  });
});

test('follow_up vira evento de dia inteiro lavanda', () => {
  const [e] = eventsForApplication(app({ follow_up: '2026-12-14' }));
  assert.equal(e.key, 'follow_up');
  assert.equal(e.body.summary, '📬 Follow-up — Empresa Beta');
  assert.equal(e.body.colorId, '1');
  assert.deepEqual(e.body.start, { date: '2026-12-14' });
  assert.deepEqual(e.body.end, { date: '2026-12-15' });
  assert.match(e.body.description, /https:\/\/x\/beta/);
  assert.match(e.body.description, /Criado pelo Job Tracker/);
});

test('entrevista com hora vira evento com hora e 2 lembretes', () => {
  const [e] = eventsForApplication(app({ entrevista_tecnica: '2026-12-10T14:00' }));
  assert.equal(e.body.summary, '🎤 Entrevista Técnica — Empresa Beta (Analista de Fraude Jr)');
  assert.equal(e.body.colorId, '7');
  assert.deepEqual(e.body.start, { dateTime: '2026-12-10T14:00:00', timeZone: 'America/Sao_Paulo' });
  assert.deepEqual(e.body.end, { dateTime: '2026-12-10T15:00:00', timeZone: 'America/Sao_Paulo' });
  assert.deepEqual(e.body.reminders.overrides, [{ method: 'popup', minutes: 1440 }, { method: 'popup', minutes: 60 }]);
});

test('candidatura encerrada não gera follow-up nem limite, mas mantém entrevista', () => {
  const evs = eventsForApplication(app({ status: 'Encerrado', limite_retorno: '2027-01-06', entrevista_rh: '2026-12-02' }));
  assert.deepEqual(evs.map((e) => e.key), ['entrevista_rh']);
});

test('pendência às 9h com aviso na hora; concluída ganha ✅', () => {
  const a = { id: 5, tipo: 'inscricao', titulo: 'Enviar documentos — Empresa Alfa', prazo: '2026-12-09', feito: 0 };
  const e = eventForAction(a);
  assert.equal(e.body.summary, '⏰ Pendência: Enviar documentos — Empresa Alfa');
  assert.equal(e.body.colorId, '11');
  assert.equal(e.body.start.dateTime, '2026-12-09T09:00:00');
  assert.deepEqual(e.body.reminders.overrides, [{ method: 'popup', minutes: 0 }]);
  assert.ok(eventForAction({ ...a, feito: 1 }).body.summary.startsWith('✅ '));
  assert.equal(eventForAction({ ...a, prazo: null }), null);
});

test('pendência do tipo teste usa 🧪 violeta', () => {
  const e = eventForAction({ id: 6, tipo: 'teste', titulo: 'iFood', prazo: '2026-12-09', feito: 0 });
  assert.equal(e.body.summary, '🧪 Prazo do teste: iFood');
  assert.equal(e.body.colorId, '3');
});

test('tarefa de estudo vira Google Task; com horário também vira evento', () => {
  const p = { id: 1, titulo: 'SQL avançado' };
  const t = { id: 2, titulo: 'Window functions', due: '2026-12-10', horario: '19:00', duracao_min: 90, feito: 0 };
  assert.deepEqual(taskForStudy(t, p), { title: '📚 SQL avançado: Window functions', notes: '', due: '2026-12-10T00:00:00.000Z', status: 'needsAction' });
  const e = eventForStudy(t, p);
  assert.equal(e.body.colorId, '9');
  assert.equal(e.body.end.dateTime, '2026-12-10T20:30:00');
  assert.equal(eventForStudy({ ...t, horario: null }, p), null);
  assert.equal(taskForStudy({ ...t, feito: 1 }, p).status, 'completed');
});
