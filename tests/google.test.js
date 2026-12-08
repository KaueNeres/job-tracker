// JavaScript (Node test runner)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createGoogle, GoogleAuthError, GoogleHttpError } from '../lib/google.js';

function setup({ token } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-g-'));
  const clientFile = path.join(dir, 'google-client.json');
  const tokenFile = path.join(dir, 'google-token.json');
  fs.writeFileSync(clientFile, JSON.stringify({ installed: { client_id: 'cid', client_secret: 'sec' } }));
  if (token) fs.writeFileSync(tokenFile, JSON.stringify(token));
  const meta = new Map();
  const calls = [];
  const responses = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const r = responses.shift() ?? { status: 200, body: {} };
    return {
      ok: r.status >= 200 && r.status < 300, status: r.status,
      json: async () => r.body, text: async () => JSON.stringify(r.body),
    };
  };
  let now = 1_000_000;
  const g = createGoogle({
    clientFile, tokenFile, fetch, now: () => now,
    meta: { get: (k) => meta.get(k) ?? null, set: (k, v) => meta.set(k, v) },
  });
  return { g, calls, responses, meta, tokenFile, tick: (ms) => { now += ms; } };
}

test('authUrl usa PKCE S256, offline e os 2 escopos', () => {
  const { g } = setup();
  const { url } = g.authUrl('http://127.0.0.1:5180/oauth/callback');
  const u = new URL(url);
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(u.searchParams.get('access_type'), 'offline');
  assert.match(u.searchParams.get('scope'), /calendar\.app\.created/);
  assert.match(u.searchParams.get('scope'), /auth\/tasks/);
});

test('handleCallback troca o code e grava o token', async () => {
  const { g, responses, tokenFile, calls } = setup();
  const { state } = g.authUrl('http://127.0.0.1:5180/oauth/callback');
  responses.push({ status: 200, body: { access_token: 'a1', refresh_token: 'r1', expires_in: 3600 } });
  await g.handleCallback({ code: 'c', state }, 'http://127.0.0.1:5180/oauth/callback');
  assert.equal(JSON.parse(fs.readFileSync(tokenFile, 'utf8')).refresh_token, 'r1');
  assert.match(calls[0].init.body, /code_verifier=/);
  assert.equal(g.isConnected(), true);
});

test('handleCallback recusa state desconhecido', async () => {
  const { g } = setup();
  await assert.rejects(g.handleCallback({ code: 'c', state: 'x' }, 'http://x'), /state/);
});

test('request renova o access token quando faltam menos de 60 s', async () => {
  const { g, calls, responses } = setup({ token: { access_token: 'old', refresh_token: 'r1', expires_at: 1_000_000 + 30_000 } });
  responses.push({ status: 200, body: { access_token: 'new', expires_in: 3600 } }, { status: 200, body: { items: [] } });
  await g.request('GET', 'https://www.googleapis.com/calendar/v3/x');
  assert.match(calls[0].init.body, /grant_type=refresh_token/);
  assert.equal(calls[1].init.headers.Authorization, 'Bearer new');
});

test('invalid_grant no refresh vira GoogleAuthError', async () => {
  const { g, responses } = setup({ token: { access_token: 'old', refresh_token: 'r1', expires_at: 0 } });
  responses.push({ status: 400, body: { error: 'invalid_grant' } });
  await assert.rejects(g.request('GET', 'https://x'), GoogleAuthError);
});

test('erro 500 vira GoogleHttpError com o status', async () => {
  const { g, responses } = setup({ token: { access_token: 'a', refresh_token: 'r', expires_at: 9e15 } });
  responses.push({ status: 500, body: { error: 'boom' } });
  await assert.rejects(g.request('GET', 'https://x'), (e) => e instanceof GoogleHttpError && e.status === 500);
});

test('sem token: request lança GoogleAuthError sem chamar a rede', async () => {
  const { g, calls } = setup();
  await assert.rejects(g.request('GET', 'https://x'), GoogleAuthError);
  assert.equal(calls.length, 0);
});

test('ensureCalendar cria uma vez e depois usa o id guardado', async () => {
  const { g, responses, calls } = setup({ token: { access_token: 'a', refresh_token: 'r', expires_at: 9e15 } });
  responses.push({ status: 200, body: { id: 'cal-1' } }, { status: 200, body: {} });
  assert.equal(await g.ensureCalendar(), 'cal-1');
  const n = calls.length;
  assert.equal(await g.ensureCalendar(), 'cal-1');
  assert.equal(calls.length, n);
  assert.match(calls[0].init.body, /Busca Trampo/);
});

test('ensureTaskList cria a lista de estudos', async () => {
  const { g, responses, calls } = setup({ token: { access_token: 'a', refresh_token: 'r', expires_at: 9e15 } });
  responses.push({ status: 200, body: { id: 'list-1' } });
  assert.equal(await g.ensureTaskList(), 'list-1');
  assert.match(calls[0].init.body, /Estudos — Busca Trampo/);
});
