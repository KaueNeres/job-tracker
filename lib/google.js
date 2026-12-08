// JavaScript — conexão com o Google: OAuth (loopback + PKCE), renovação do token e chamadas REST
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const SCOPES = [
  'https://www.googleapis.com/auth/calendar.app.created',
  'https://www.googleapis.com/auth/tasks',
];
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
export const CAL_API = 'https://www.googleapis.com/calendar/v3';
export const TASKS_API = 'https://tasks.googleapis.com/tasks/v1';

export class GoogleAuthError extends Error {
  constructor(message) { super(message); this.name = 'GoogleAuthError'; }
}
export class GoogleHttpError extends Error {
  constructor(status, body) {
    super(`Google respondeu ${status}: ${typeof body === 'string' ? body : JSON.stringify(body)}`);
    this.name = 'GoogleHttpError';
    this.status = status;
  }
}

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const form = (obj) => new URLSearchParams(obj).toString();

export function createGoogle({ clientFile, tokenFile, fetch = globalThis.fetch, now = Date.now, meta }) {
  const pending = new Map(); // state -> code_verifier

  function client() {
    const raw = JSON.parse(fs.readFileSync(clientFile, 'utf8'));
    const c = raw.installed ?? raw.web ?? raw;
    return { id: c.client_id, secret: c.client_secret };
  }
  function readToken() {
    try { return JSON.parse(fs.readFileSync(tokenFile, 'utf8')); } catch { return null; }
  }
  function writeToken(t) {
    fs.mkdirSync(path.dirname(tokenFile), { recursive: true });
    fs.writeFileSync(tokenFile, JSON.stringify(t, null, 2), 'utf8');
  }

  const isConfigured = () => fs.existsSync(clientFile);
  const isConnected = () => !!readToken()?.refresh_token;

  function authUrl(redirectUri) {
    const { id } = client();
    const verifier = b64url(crypto.randomBytes(32));
    const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
    const state = b64url(crypto.randomBytes(16));
    pending.set(state, verifier);
    const params = new URLSearchParams({
      client_id: id, redirect_uri: redirectUri, response_type: 'code', scope: SCOPES.join(' '),
      access_type: 'offline', prompt: 'consent', code_challenge: challenge, code_challenge_method: 'S256', state,
    });
    return { url: `${AUTH_URL}?${params}`, state };
  }

  async function tokenCall(params) {
    const res = await fetch(TOKEN_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form(params),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (body.error === 'invalid_grant' || res.status === 401) throw new GoogleAuthError('O Google recusou a conexão. Reconecte em Configurações.');
      throw new GoogleHttpError(res.status, body);
    }
    return body;
  }

  async function handleCallback({ code, state }, redirectUri) {
    const verifier = pending.get(state);
    if (!verifier) throw new Error('Login do Google expirou (state desconhecido). Tente conectar de novo.');
    pending.delete(state);
    const { id, secret } = client();
    const t = await tokenCall({
      code, client_id: id, client_secret: secret, redirect_uri: redirectUri,
      grant_type: 'authorization_code', code_verifier: verifier,
    });
    writeToken({ access_token: t.access_token, refresh_token: t.refresh_token, expires_at: now() + t.expires_in * 1000 });
  }

  async function refresh(t) {
    const { id, secret } = client();
    const r = await tokenCall({ client_id: id, client_secret: secret, refresh_token: t.refresh_token, grant_type: 'refresh_token' });
    const next = { ...t, access_token: r.access_token, expires_at: now() + r.expires_in * 1000 };
    if (r.refresh_token) next.refresh_token = r.refresh_token;
    writeToken(next);
    return next;
  }

  async function accessToken(force = false) {
    let t = readToken();
    if (!t?.refresh_token) throw new GoogleAuthError('Google não conectado.');
    if (force || !t.access_token || t.expires_at - now() < 60_000) t = await refresh(t);
    return t.access_token;
  }

  async function request(method, url, body) {
    const call = async (token) => fetch(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    let res = await call(await accessToken());
    if (res.status === 401) res = await call(await accessToken(true));
    if (res.status === 401) throw new GoogleAuthError('O Google recusou o acesso. Reconecte em Configurações.');
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new GoogleHttpError(res.status, data);
    return data;
  }

  async function disconnect() {
    const t = readToken();
    if (t?.refresh_token) {
      try { await fetch(`${REVOKE_URL}?${form({ token: t.refresh_token })}`, { method: 'POST' }); } catch { /* sem rede: apaga mesmo assim */ }
    }
    fs.rmSync(tokenFile, { force: true });
    meta?.set('gcal_calendar_id', null);
    meta?.set('gtasks_list_id', null);
    meta?.set('gtasks_pend_list_id', null);
  }

  async function ensureCalendar(name = 'Busca Trampo', colorHex = '#030365') {
    const saved = meta?.get('gcal_calendar_id');
    if (saved) return saved;
    const cal = await request('POST', `${CAL_API}/calendars`, { summary: name, timeZone: 'America/Sao_Paulo' });
    meta?.set('gcal_calendar_id', cal.id);
    try {
      await request('PATCH', `${CAL_API}/users/me/calendarList/${encodeURIComponent(cal.id)}?colorRgbFormat=true`,
        { backgroundColor: colorHex, foregroundColor: '#e6e9ff' });
    } catch { /* cor do calendário é opcional */ }
    return cal.id;
  }

  // Só mexe nas listas que o próprio app criou: "Estudos — Busca Trampo" e "Pendências — Busca Trampo"
  const LIST_KEYS = { 'Estudos — Busca Trampo': 'gtasks_list_id', 'Pendências — Busca Trampo': 'gtasks_pend_list_id' };
  async function ensureTaskList(name = 'Estudos — Busca Trampo') {
    const key = LIST_KEYS[name];
    if (!key) throw new Error(`Lista do Google Tasks não permitida: ${name}`);
    const saved = meta?.get(key);
    if (saved) return saved;
    const list = await request('POST', `${TASKS_API}/users/@me/lists`, { title: name });
    meta?.set(key, list.id);
    return list.id;
  }

  return { isConfigured, isConnected, authUrl, handleCallback, request, disconnect, ensureCalendar, ensureTaskList };
}
