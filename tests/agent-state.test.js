// JavaScript (Node test runner)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { decide, lastAssistantText } from '../lib/agent-state.js';

test('permissão e caixa de opções → vermelho (waiting)', () => {
  assert.deepEqual(decide('notify', { notification_type: 'permission_prompt', message: 'Claude needs your permission to use Bash' }),
    { state: 'waiting', reason: 'Claude needs your permission to use Bash' });
  assert.equal(decide('notify', { notification_type: 'elicitation_dialog', message: 'x' }).state, 'waiting');
  assert.equal(decide('ask', {}).state, 'waiting');
});

test('aviso de "parado há 60 s" não muda a cor', () => {
  assert.equal(decide('notify', { notification_type: 'idle_prompt', message: 'Claude is waiting for your input' }), null);
});

test('terminou: pergunta no fim → vermelho; senão → verde', () => {
  assert.equal(decide('stop', {}, 'Pronto! Candidatei em 8 vagas.').state, 'idle');
  assert.deepEqual(decide('stop', {}, 'Achei 3 vagas boas. Quer que eu prepare as cartas?'),
    { state: 'waiting', reason: 'Fez uma pergunta: Quer que eu prepare as cartas?' });
  assert.equal(decide('stop', {}, 'Posso seguir? **').state, 'waiting'); // markdown no fim não engana
  assert.equal(decide('stop', {}, '').state, 'idle');
});

test('voltou a trabalhar → amarelo', () => {
  assert.equal(decide('working', {}).state, 'working');
});

test('lê o último texto do assistente no transcript (JSONL)', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jt-tr-')), 't.jsonl');
  fs.writeFileSync(f, [
    { type: 'assistant', message: { content: [{ type: 'text', text: 'primeira' }] } },
    { type: 'user', message: { content: 'oi' } },
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash' }] } },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'Quer que eu continue?' }] } },
  ].map((l) => JSON.stringify(l)).join('\n') + '\n');
  assert.equal(lastAssistantText({ transcript_path: f }), 'Quer que eu continue?');
  assert.equal(lastAssistantText({ last_assistant_message: 'direto' }), 'direto');
  assert.equal(lastAssistantText({ transcript_path: 'não-existe.jsonl' }), '');
});
