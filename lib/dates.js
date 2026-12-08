// JavaScript — regras de datas (follow-up, limite de retorno, regra dos 30 dias)

const TZ = 'America/Sao_Paulo';
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

/** Data de hoje em São Paulo, formato AAAA-MM-DD. */
export function today(now = new Date()) {
  return fmt.format(now);
}

/** Soma n dias a uma data AAAA-MM-DD (ou AAAA-MM-DDTHH:MM) e devolve AAAA-MM-DD. */
export function addDays(date, n) {
  const d = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Dias entre duas datas AAAA-MM-DD (b - a). */
export function daysBetween(a, b) {
  return Math.round((Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / 86400000);
}

const CONTACT_FIELDS = ['data_candidatura', 'devolutiva', 'entrevista_rh', 'entrevista_tecnica', 'entrevista_final'];

/** true quando a candidatura está há 30+ dias sem contato e ainda não foi encerrada. */
export function isStale(app, ref) {
  if (app.status === 'Encerrado' || app.etapa === 'Banco de Talentos' || app.etapa === 'Encerrado') return false;
  const dates = CONTACT_FIELDS.map((f) => app[f]).filter(Boolean).map((d) => d.slice(0, 10)).sort();
  if (dates.length === 0) return false;
  return daysBetween(dates[dates.length - 1], ref) >= 30;
}
