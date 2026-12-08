// JavaScript — chamado pelos hooks do Claude Code na pasta do agente busca-trampo.
// Diz ao Job Tracker a cor do botão "Abrir prompt":
//   amarelo = trabalhando · verde = parado, sem pendência · vermelho piscando = esperando você
// Uso: node agent-hook.mjs notify|ask|stop|working   (o Claude Code manda um JSON no stdin)
// Nunca trava nem falha o agente: espera no máximo 1,5 s e sempre sai com código 0, sem imprimir nada.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../lib/config.js';
import { decide, lastAssistantText } from '../lib/agent-state.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// nomes antigos (waiting/busy) continuam valendo, caso o settings.json antigo ainda esteja em uso
const event = { waiting: 'notify', busy: 'working' }[process.argv[2]] ?? process.argv[2];

async function readStdin() {
  if (process.stdin.isTTY) return {};
  let data = '';
  const timer = setTimeout(() => process.stdin.destroy(), 500);
  try { for await (const c of process.stdin) data += c; } catch { /* sem stdin */ }
  clearTimeout(timer);
  try { return JSON.parse(data); } catch { return {}; }
}

try {
  const input = await readStdin();
  const result = decide(event, input, event === 'stop' ? lastAssistantText(input) : '');
  if (result) {
    const port = process.env.JT_PORT || loadConfig(ROOT).port;
    await fetch(`http://127.0.0.1:${port}/api/agent/attention`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Job-Tracker': '1' },
      body: JSON.stringify(result),
      signal: AbortSignal.timeout(1500),
    });
  }
} catch { /* app fechado ou fora do ar: tudo bem */ }
process.exit(0);
