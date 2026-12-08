// JavaScript — ordem e formato dos itens na tela (usado no navegador e nos testes)

// "Projeto 6: ..." / "Fase 0 ..." → nome + número no começo do texto (até 2 dígitos)
const LEAD = /^(\p{L}+)\s+(\d{1,2})(?!\d)/u;

/** "Projeto 6: x" → "Projeto 06: x". Só mexe no número logo depois da primeira palavra. */
export function padNumber(text) {
  return String(text).replace(LEAD, (_, word, n) => `${word} ${n.padStart(2, '0')}`);
}

/** Comparação por nome e depois por número de verdade ("Projeto 2" antes de "Projeto 10"). */
export function sortByNameNumber(a, b) {
  return String(a).localeCompare(String(b), 'pt-BR', { numeric: true, sensitivity: 'base' });
}

/** Ordena os itens de uma seção por nome e número, mas só se TODOS começarem com "Nome Número".
 *  Senão, a ordem do arquivo é proposital e fica como está. */
export function sortSectionItems(items) {
  if (items.length < 2 || !items.every((i) => LEAD.test(i.text))) return items;
  return [...items].sort((a, b) => sortByNameNumber(a.text, b.text));
}
