// Publica dist/ no branch gh-pages (GitHub Pages).
// Uso: npm run deploy
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const run = (cmd, opts = {}) => execSync(cmd, { stdio: 'inherit', ...opts });
const out = (cmd, opts = {}) => execSync(cmd, { encoding: 'utf8', ...opts }).trim();

const remote = out('git remote get-url origin');
const site = process.env.SITE_URL || 'https://chrismello0211.github.io/orcamentos-sa/';
run('node build.mjs', { env: { ...process.env, SITE_URL: site } });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-pages-'));
fs.cpSync('dist', tmp, { recursive: true });
const sha = out('git rev-parse --short HEAD');
run('git init -q -b gh-pages', { cwd: tmp });
run('git add -A', { cwd: tmp });
run(`git -c user.name="deploy" -c user.email="deploy@users.noreply.github.com" commit -q -m "Publica ${sha}"`, { cwd: tmp });
run(`git push -f "${remote}" gh-pages`, { cwd: tmp });
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\nPublicado: ${site}`);
