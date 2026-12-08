// JavaScript — dinheiro em reais (usado na tela de entrevistas, no servidor e nos testes)

/** Dias úteis usados para transformar "R$ X por dia" em valor por mês. */
export const DIAS_POR_MES = 22;

/** "R$ 5.500,50" / "5.500" / "5500" / "40,5" → número. Texto sem número → null. */
export function parseBRL(text) {
  if (text == null) return null;
  let s = String(text).replace(/[^\d.,]/g, '');
  if (!/\d/.test(s)) return null;
  if (s.includes(',')) {
    // vírgula = centavos; pontos = milhar
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (/\.\d{3}(\.|$)/.test(s)) {
    s = s.replace(/\./g, ''); // "5.500" = cinco mil e quinhentos
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** 5500 → "R$ 5.500,00" (ponto no milhar, vírgula nos centavos). */
export function formatBRL(n) {
  if (n == null || !Number.isFinite(Number(n))) return '';
  const [int, cents] = Math.abs(Number(n)).toFixed(2).split('.');
  return `${Number(n) < 0 ? '-' : ''}R$ ${int.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${cents}`;
}

/** Valor por mês: "dia" multiplica pelos dias úteis do mês. */
export function monthly(valor, periodo) {
  if (valor == null) return null;
  return periodo === 'dia' ? Math.round(valor * DIAS_POR_MES * 100) / 100 : valor;
}
