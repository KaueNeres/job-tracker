// JavaScript — abre a janela do app no Chrome (modo --app). Usado pelo start.vbs.
import { createLauncher } from '../lib/launch.js';
import { loadConfig } from '../lib/config.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
createLauncher().openApp(`http://127.0.0.1:${loadConfig(root).port}/`);
