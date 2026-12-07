// OWNER: nlp agent. Copies the kuromoji IPADIC dictionary into public/kuromoji/ (gitignored).
import { cpSync, existsSync, mkdirSync } from 'node:fs';
const src = 'node_modules/kuromoji/dict';
const dst = 'public/kuromoji';
if (!existsSync(dst)) mkdirSync(dst, { recursive: true });
cpSync(src, dst, { recursive: true });
console.log('kuromoji dict copied to', dst);
