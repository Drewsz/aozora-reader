// OWNER: nlp agent. Copies the kuromoji IPADIC dictionary into public/kuromoji/ (gitignored) and
// writes public/kuromoji/manifest.json ({ version, files: [{ name, size }], total }) so the app can
// show the download size and per-file progress. The files stay gzipped (*.dat.gz); the app gunzips
// them itself in the tokeniser worker.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const candidates = ['node_modules/@sglkc/kuromoji', 'node_modules/kuromoji'];
const pkgDir = candidates.map((p) => join(root, p)).find((p) => existsSync(join(p, 'dict', 'base.dat.gz')));
if (!pkgDir) {
  console.error('kuromoji dictionary not found in', candidates.join(' or '), '- run npm install');
  process.exit(1);
}
const src = join(pkgDir, 'dict');
const dst = join(root, 'public', 'kuromoji');
mkdirSync(dst, { recursive: true });

const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
const files = [];
for (const name of readdirSync(src).filter((n) => n.endsWith('.dat.gz')).sort()) {
  const from = join(src, name);
  const to = join(dst, name);
  const size = statSync(from).size;
  if (!existsSync(to) || statSync(to).size !== size) copyFileSync(from, to);
  files.push({ name, size });
}
const total = files.reduce((n, f) => n + f.size, 0);
const manifest = { version: `${pkg.name}@${pkg.version} ipadic`, files, total };
writeFileSync(join(dst, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`kuromoji dict copied to public/kuromoji (${files.length} files, ${(total / 1048576).toFixed(1)} MiB)`);
