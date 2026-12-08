// JavaScript — prazos das pendências em dias úteis (usado no navegador, no servidor e nos testes)
// Dias úteis = segunda a sexta. Feriados não entram na conta.

/** Prazo padrão por tipo de pendência, em dias úteis a partir do dia em que ela foi criada. */
export const RULE_DAYS = { inscricao: 3, mensagem: 1 };

const spDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });
const toDate = (iso) => new Date(`${iso.slice(0, 10)}T12:00:00Z`);
const isWeekend = (d) => d.getUTCDay() === 0 || d.getUTCDay() === 6;

/** Soma n dias úteis a uma data AAAA-MM-DD. */
export function addBusinessDays(iso, n) {
  const d = toDate(iso);
  let left = n;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (!isWeekend(d)) left--;
  }
  return d.toISOString().slice(0, 10);
}

/** Quantos dias úteis existem depois de a até b (inclui b). */
export function businessDaysBetween(a, b) {
  const d = toDate(a);
  const end = toDate(b);
  let n = 0;
  while (d < end) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (!isWeekend(d)) n++;
  }
  return n;
}

/** Prazo que vale para a pendência: o escrito nela ou, se não tiver, o da regra do tipo. */
export function prazoEfetivo(a) {
  if (a.prazo) return { data: a.prazo.slice(0, 10), auto: false };
  const dias = RULE_DAYS[a.tipo];
  if (!dias || !a.criado_em) return { data: null, auto: false };
  return { data: addBusinessDays(spDay.format(new Date(a.criado_em)), dias), auto: true };
}

/** 'vencida' | 'hoje' | 'perto' (até 2 dias úteis) | 'ok' | 'sem' (sem prazo). */
export function urgencia(prazo, hoje) {
  if (!prazo) return 'sem';
  if (prazo < hoje) return 'vencida';
  if (prazo === hoje) return 'hoje';
  return businessDaysBetween(hoje, prazo) <= 2 ? 'perto' : 'ok';
}
