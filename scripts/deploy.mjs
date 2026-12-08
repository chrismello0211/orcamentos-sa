// Publica dist/ no branch gh-pages (GitHub Pages).
// Uso: npm run deploy
//
// Mantém os arquivos das últimas publicações em assets/: uma aba aberta há dias ainda roda a
// versão antiga e pode pedir um pedaço dela (o gerador de Excel, por exemplo) antes de se
// atualizar sozinha. A lista das publicações fica em deploys.json.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const KEEP = 5; // publicações anteriores cujos arquivos continuam no ar

const run = (cmd, opts = {}) => execSync(cmd, { stdio: 'inherit', ...opts });
const out = (cmd, opts = {}) => execSync(cmd, { encoding: 'utf8', ...opts }).trim();

const remote = out('git remote get-url origin');
const site = process.env.SITE_URL || 'https://chrismello0211.github.io/orcamentos-sa/';
run('node build.mjs', { env: { ...process.env, SITE_URL: site } });
const build = JSON.parse(fs.readFileSync('dist/version.json', 'utf8')).build;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-pages-'));
const prev = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-pages-prev-'));

// arquivos das publicações anteriores
let history = [];
try {
  run(`git clone -q --depth 1 --branch gh-pages "${remote}" "${prev}"`);
  const manifest = path.join(prev, 'deploys.json');
  if (fs.existsSync(manifest)) history = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  const keep = new Set(history.slice(-KEEP).flatMap((d) => d.files));
  const dir = path.join(prev, 'assets');
  const old = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  fs.mkdirSync(path.join(tmp, 'assets'), { recursive: true });
  let n = 0;
  for (const f of old) {
    // sem histórico (primeira vez com este script): guarda tudo o que estava no ar
    if (history.length && !keep.has(f)) continue;
    fs.copyFileSync(path.join(dir, f), path.join(tmp, 'assets', f));
    n++;
  }
  if (!history.length && old.length) history.push({ build: 'anterior', at: new Date().toISOString(), files: old });
  console.log(`mantidos ${n} arquivos de publicações anteriores`);
} catch {
  console.warn('sem publicação anterior para manter');
}

fs.cpSync('dist', tmp, { recursive: true });
history.push({ build, at: new Date().toISOString(), files: fs.readdirSync('dist/assets') });
fs.writeFileSync(path.join(tmp, 'deploys.json'), JSON.stringify(history.slice(-(KEEP + 1)), null, 1));

const sha = out('git rev-parse --short HEAD');
run('git init -q -b gh-pages', { cwd: tmp });
run('git add -A', { cwd: tmp });
run(`git -c user.name="deploy" -c user.email="deploy@users.noreply.github.com" commit -q -m "Publica ${sha} (${build})"`, { cwd: tmp });
run(`git push -f "${remote}" gh-pages`, { cwd: tmp });
fs.rmSync(tmp, { recursive: true, force: true });
fs.rmSync(prev, { recursive: true, force: true });
console.log(`\nPublicado: ${site} (versão ${build})`);
