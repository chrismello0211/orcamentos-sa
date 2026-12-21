// Gera o site estático em dist/ (o que vai para o GitHub Pages).
// Uso: node build.mjs            (SITE_URL=https://.../ para links absolutos de pré-visualização)
import * as esbuild from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';

const SITE = process.env.SITE_URL || './';
const OUT = 'dist';
// Identifica esta publicação: o app compara com dist/version.json para saber se há versão nova.
const BUILD = process.env.BUILD_ID || `${new Date().toISOString().replace(/\D/g, '').slice(0, 12)}-${Math.random().toString(36).slice(2, 7)}`;

// esvazia dist/ sem apagar a pasta (um servidor local de teste pode estar servindo dela)
await fs.mkdir(OUT, { recursive: true });
for (const f of await fs.readdir(OUT)) await fs.rm(path.join(OUT, f), { recursive: true, force: true });

const result = await esbuild.build({
  entryPoints: ['src/main.jsx'],
  bundle: true,
  splitting: true,
  format: 'esm',
  outdir: `${OUT}/assets`,
  entryNames: 'app-[hash]',
  chunkNames: 'chunk-[hash]',
  assetNames: '[name]-[hash]',
  minify: true,
  target: ['es2022', 'safari15', 'chrome100', 'firefox100'],
  jsx: 'automatic',
  jsxImportSource: 'preact',
  loader: { '.woff2': 'file' },
  alias: { re2js: './src/stubs/re2js.js', html2canvas: './src/stubs/no-pdf-extras.js', canvg: './src/stubs/no-pdf-extras.js', dompurify: './src/stubs/no-pdf-extras.js' },
  define: { 'process.env.NODE_ENV': '"production"', __BUILD__: JSON.stringify(BUILD) },
  metafile: true,
  legalComments: 'none',
  logLevel: 'warning',
});

const outputs = Object.keys(result.metafile.outputs);
const rel = (p) => path.relative(OUT, p).split(path.sep).join('/');
const pick = (re) => {
  const f = outputs.find((o) => re.test(o));
  if (!f) throw new Error(`saída não encontrada: ${re}`);
  return rel(f);
};
const js = pick(/assets\/app-[^/]+\.js$/);
const css = pick(/assets\/app-[^/]+\.css$/);
const font = pick(/onest-latin-wght-normal-[^/]+\.woff2$/);

let html = await fs.readFile('index.html', 'utf8');
html = html.replaceAll('__JS__', js).replaceAll('__CSS__', css).replaceAll('__FONT__', font).replaceAll('__SITE__', SITE);
await fs.writeFile(`${OUT}/index.html`, html);
await fs.cp('public', OUT, { recursive: true });
await fs.writeFile(`${OUT}/.nojekyll`, '');
await fs.writeFile(`${OUT}/version.json`, JSON.stringify({ build: BUILD }));

// service worker: abre sem internet e instala como app; lista o que já fica guardado
// o gerador de Excel (grande) entra no cache só quando alguém usa
const isExcel = (o) => Object.keys(result.metafile.outputs[o].inputs || {}).some((i) => /node_modules\/(exceljs|jspdf|fflate)/.test(i));
const precache = ['./', 'manifest.webmanifest', 'favicon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'].concat(
  outputs.filter((o) => /\.(js|css|woff2)$/.test(o) && !isExcel(o)).map(rel),
);
const sw = (await fs.readFile('src/sw/sw.template.js', 'utf8')).replaceAll('__BUILD__', BUILD).replace('__PRECACHE__', JSON.stringify(precache));
await fs.writeFile(`${OUT}/sw.js`, sw);
console.log(`versão ${BUILD}`);

const sizes = await Promise.all(
  outputs.filter((o) => /\.(js|css)$/.test(o)).map(async (o) => [rel(o), (await fs.stat(o)).size]),
);
for (const [f, s] of sizes.sort((a, b) => b[1] - a[1])) console.log(`${(s / 1024).toFixed(1).padStart(8)} KB  ${f}`);
