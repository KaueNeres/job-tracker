// JavaScript — converte candidaturas, pendências e estudos em eventos do Google Calendar e Google Tasks
// Cores e emojis: spec 5.5 (cores Google mais próximas da identidade visual).
import { addDays } from './dates.js';

export const TZ = 'America/Sao_Paulo';
export const KINDS = {
  entrevista: { emoji: '🎤', colorId: '7', label: 'Entrevista', cor: 'Peacock (ciano)' },
  teste: { emoji: '🧪', colorId: '3', label: 'Teste / desafio', cor: 'Grape (violeta)' },
  pendencia: { emoji: '⏰', colorId: '11', label: 'Pendência', cor: 'Tomato (vermelho)' },
  follow_up: { emoji: '📬', colorId: '1', label: 'Follow-up', cor: 'Lavender (azul claro)' },
  limite_retorno: { emoji: '🏁', colorId: '8', label: 'Limite de retorno', cor: 'Graphite (cinza)' },
  proposta: { emoji: '💰', colorId: '2', label: 'Proposta / documentos', cor: 'Sage (verde)' },
  estudo: { emoji: '📚', colorId: '9', label: 'Estudo', cor: 'Blueberry (azul)' },
};

const FOOTER = 'Criado pelo Job Tracker';
const describe = (...lines) => [...lines.filter(Boolean), FOOTER].join('\n');

function plusMinutes(dateTime, minutes) {
  const d = new Date(`${dateTime}:00Z`);
  d.setUTCMinutes(d.getUTCMinutes() + minutes);
  return d.toISOString().slice(0, 16);
}

/** Evento de dia inteiro (date) ou com hora (dateTime) conforme o valor tem "T". */
function timing(value, minutes = 60) {
  if (value.includes('T')) {
    const start = value.slice(0, 16);
    return {
      start: { dateTime: `${start}:00`, timeZone: TZ },
      end: { dateTime: `${plusMinutes(start, minutes)}:00`, timeZone: TZ },
    };
  }
  return { start: { date: value }, end: { date: addDays(value, 1) } };
}
const popups = (...minutes) => ({ useDefault: false, overrides: minutes.map((m) => ({ method: 'popup', minutes: m })) });

function event(kind, key, title, when, { description, reminders, minutes, date } = {}) {
  const k = KINDS[kind];
  return {
    kind, key, date: date ?? when.slice(0, 10),
    body: {
      summary: `${k.emoji} ${title}`, colorId: k.colorId, description, ...timing(when, minutes),
      ...(reminders ? { reminders } : {}),
    },
  };
}

const INTERVIEWS = [['entrevista_rh', 'Entrevista RH'], ['entrevista_tecnica', 'Entrevista Técnica'], ['entrevista_final', 'Entrevista Final']];

export function eventsForApplication(app) {
  const desc = describe(app.link, app.observacoes ? app.observacoes.slice(0, 500) : null);
  const out = [];
  const open = app.status !== 'Encerrado';
  for (const [field, label] of INTERVIEWS) {
    if (!app[field]) continue;
    out.push(event('entrevista', field, `${label} — ${app.empresa} (${app.cargo})`, app[field],
      { description: desc, reminders: popups(1440, 60) }));
  }
  if (open && app.follow_up) out.push(event('follow_up', 'follow_up', `Follow-up — ${app.empresa}`, app.follow_up, { description: desc }));
  if (open && app.limite_retorno) out.push(event('limite_retorno', 'limite_retorno', `Limite de retorno — ${app.empresa}`, app.limite_retorno, { description: desc }));
  if (app.etapa === 'Documentos / Proposta' && app.devolutiva) {
    out.push(event('proposta', 'proposta', `Proposta / documentos — ${app.empresa}`, app.devolutiva, { description: desc }));
  }
  return out;
}

/** Pendência: evento às 9h (30 min) com aviso na hora. null quando não tem prazo. */
export function eventForAction(action) {
  if (!action.prazo) return null;
  const isTest = action.tipo === 'teste';
  const kind = isTest ? 'teste' : 'pendencia';
  const title = `${isTest ? 'Prazo do teste' : 'Pendência'}: ${action.titulo}`;
  const e = event(kind, 'pendencia', title, `${action.prazo.slice(0, 10)}T09:00`,
    { description: describe(action.nota, action.url), reminders: popups(0), minutes: 30 });
  if (action.feito) e.body.summary = `✅ ${e.body.summary}`;
  return e;
}

/** Pendência no Google Tasks (lista "Pendências — Busca Trampo"): título, prazo, nota e link. */
export function taskForAction(action) {
  return {
    title: action.titulo,
    notes: [action.nota, action.url].filter(Boolean).join('\n\n'),
    due: action.prazo ? `${action.prazo.slice(0, 10)}T00:00:00.000Z` : undefined,
    status: action.feito ? 'completed' : 'needsAction',
  };
}

export function taskForStudy(task, project) {
  return {
    title: `${KINDS.estudo.emoji} ${project.titulo}: ${task.titulo}`,
    notes: task.nota ?? '',
    due: task.due ? `${task.due}T00:00:00.000Z` : undefined,
    status: task.feito ? 'completed' : 'needsAction',
  };
}

/** Evento de estudo só quando a tarefa tem data e horário (o Google Tasks não guarda hora). */
export function eventForStudy(task, project) {
  if (!task.due || !task.horario) return null;
  const e = event('estudo', 'estudo', `Estudo: ${task.titulo} (${project.titulo})`, `${task.due}T${task.horario}`,
    { description: describe(task.nota), reminders: popups(10), minutes: task.duracao_min || 60 });
  if (task.feito) e.body.summary = `✅ ${e.body.summary}`;
  return e;
}
