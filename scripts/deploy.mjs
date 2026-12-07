// Publish dist/ to the gh-pages branch (GitHub Pages serves it directly; no Actions workflow).
// Run via `npm run deploy`, which tests and builds first. The branch is force-pushed with a
// single commit each time, so it never accumulates history.
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';

const out = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();

if (!existsSync('dist/index.html')) {
  console.error('deploy: dist/ is missing; run `npm run build` first.');
  process.exit(1);
}

const remote = out('git', ['remote', 'get-url', 'origin']);
const sha = out('git', ['rev-parse', '--short', 'HEAD']);
const dirty = out('git', ['status', '--porcelain']) ? ' (uncommitted changes)' : '';
const name = out('git', ['config', 'user.name']);
const email = out('git', ['config', 'user.email']);

// Skip Jekyll so every file is served as-is.
writeFileSync('dist/.nojekyll', '');

const git = (...args) =>
  execFileSync('git', ['-C', 'dist', '-c', `user.name=${name}`, '-c', `user.email=${email}`, ...args], {
    stdio: 'inherit',
  });

rmSync('dist/.git', { recursive: true, force: true });
try {
  git('init', '-q', '-b', 'gh-pages');
  git('add', '-A');
  git('commit', '-q', '-m', `Deploy ${sha}${dirty}`);
  git('push', '-q', '--force', remote, 'gh-pages');
} finally {
  rmSync('dist/.git', { recursive: true, force: true });
}
console.log(`deploy: pushed ${sha}${dirty} to gh-pages`);
