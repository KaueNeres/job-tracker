// JavaScript (Node test runner)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readPlan, togglePlanItem, readCompanySites, addCompanySite } from '../lib/plans.js';

const tmp = (name, text) => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jt-p-')), name);
  fs.writeFileSync(f, text, 'utf8');
  return f;
};

const PLAN = '# Plano da vaga dos sonhos\r\n\r\n## Estudos\r\n- [ ] Curso de SQL avançado (2026-12-20)\r\n- [x] Revisar estatística\r\n\r\n### Projetos\r\n  - [ ] Projeto de fraude com Python\r\nTexto solto ação\r\n';

test('readPlan lê título, seções, itens, datas e acentos', () => {
  const p = readPlan(tmp('plano.md', PLAN));
  assert.equal(p.title, 'Plano da vaga dos sonhos');
  assert.deepEqual(p.sections.map((s) => s.heading), ['Estudos', 'Projetos']);
  assert.deepEqual(p.sections[0].items[0], { line: 4, text: 'Curso de SQL avançado', done: false, date: '2026-12-20' });
  assert.equal(p.sections[0].items[1].done, true);
  assert.equal(p.sections[1].items[0].line, 8);
});

test('togglePlanItem muda só a linha pedida e mantém \\r\\n', () => {
  const f = tmp('plano.md', PLAN);
  togglePlanItem(f, 4, true);
  const after = fs.readFileSync(f, 'utf8');
  const diff = PLAN.split('\r\n').filter((l, i) => l !== after.split('\r\n')[i]);
  assert.deepEqual(diff, ['- [ ] Curso de SQL avançado (2026-12-20)']);
  assert.ok(after.includes('- [x] Curso de SQL avançado (2026-12-20)\r\n'));
  togglePlanItem(f, 5, false);
  assert.ok(fs.readFileSync(f, 'utf8').includes('- [ ] Revisar estatística'));
});

test('togglePlanItem em linha que não é checkbox lança', () => {
  assert.throws(() => togglePlanItem(tmp('plano.md', PLAN), 9, true), /Plano mudou, recarregue/);
});

const BANK = '# Banco\n\n## Sites de empresas extras (busca diária)\n\n| Empresa | Link do mural de vagas | Adicionado em |\n|---|---|---|\n| Empresa Alfa | https://vagas.exemplo.com/alfa | 2026-12-07 |\n\n## Outra seção\n';

test('readCompanySites lê a tabela de sites de empresas', () => {
  assert.deepEqual(readCompanySites(tmp('bank.md', BANK)), [{ empresa: 'Empresa Alfa', link: 'https://vagas.exemplo.com/alfa', adicionado: '2026-12-07' }]);
});

test('addCompanySite acrescenta no fim da tabela, antes da próxima seção', () => {
  const f = tmp('bank.md', BANK);
  addCompanySite(f, { empresa: 'Wildlife', link: 'https://wildlife.gupy.io', adicionado: '2026-12-08' });
  assert.equal(readCompanySites(f).length, 2);
  assert.ok(fs.readFileSync(f, 'utf8').includes('| Wildlife | https://wildlife.gupy.io | 2026-12-08 |\n\n## Outra seção'));
  assert.throws(() => addCompanySite(f, { empresa: 'X', link: 'javascript:alert(1)' }), /http/);
});
