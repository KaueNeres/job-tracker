// JavaScript — regra da cor do botão "Abrir prompt", a partir dos hooks do Claude Code
//   working (amarelo) = trabalhando · idle (verde) = parado, sem pendência · waiting (vermelho) = esperando você
import fs from 'node:fs';

/** Notificações que exigem você: pedido de permissão e caixa de perguntas com opções. */
const PRECISA_DE_VOCE = ['permission_prompt', 'elicitation_dialog'];

/**
 * Decide o estado a partir do evento do hook.
 * @param {'notify'|'ask'|'stop'|'working'} event
 * @param {object} input JSON que o Claude Code manda no stdin
 * @param {string} lastText última resposta em texto do agente (só para 'stop')
 * @returns {{state: string, reason: string|null} | null} null = não muda nada
 */
export function decide(event, input = {}, lastText = '') {
  if (event === 'working') return { state: 'working', reason: null };
  if (event === 'ask') return { state: 'waiting', reason: 'Fez uma pergunta com opções' };
  if (event === 'notify') {
    const tipo = input.notification_type;
    if (PRECISA_DE_VOCE.includes(tipo)) return { state: 'waiting', reason: input.message ?? 'Precisa de você' };
    if (tipo) return null; // ex.: idle_prompt ("parado há 60 s") não muda a cor
    // versão sem notification_type: decide pela mensagem
    return /permission|permiss/i.test(input.message ?? '') ? { state: 'waiting', reason: input.message } : null;
  }
  if (event === 'stop') {
    // terminou a vez dele: se a última frase é uma pergunta, ela é para você
    const texto = String(lastText ?? '').trim().replace(/[\s*_`)\]>"'”»]+$/u, '');
    if (texto.endsWith('?')) {
      const ultima = texto.split(/(?<=[.!?:])\s+|\n+/).filter(Boolean).pop();
      return { state: 'waiting', reason: `Fez uma pergunta: ${ultima}`.slice(0, 200) };
    }
    return { state: 'idle', reason: null };
  }
  return null;
}

/** Último texto escrito pelo agente: vem no próprio input ou no transcript (arquivo .jsonl da conversa). */
export function lastAssistantText(input = {}) {
  if (typeof input.last_assistant_message === 'string') return input.last_assistant_message;
  if (!input.transcript_path) return '';
  try {
    // lê só o fim do arquivo (a conversa pode ser grande)
    const fd = fs.openSync(input.transcript_path, 'r');
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, 256 * 1024);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    fs.closeSync(fd);
    const lines = buf.toString('utf8').split('\n').reverse();
    for (const line of lines) {
      let row;
      try { row = JSON.parse(line); } catch { continue; }
      if (row.type !== 'assistant') continue;
      const content = row.message?.content;
      const text = Array.isArray(content) ? content.filter((c) => c.type === 'text').map((c) => c.text).join('\n') : typeof content === 'string' ? content : '';
      if (text.trim()) return text;
    }
  } catch { /* sem transcript */ }
  return '';
}
