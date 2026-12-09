// Prepara o que a pessoa mandou (PDF, foto, print, Word, Excel, texto) para a leitura:
// descobre o tipo pelo conteúdo, reduz fotos grandes, transforma Word/Excel em texto
// e guarda o arquivo para a prévia e para anexar ao orçamento.

export const ACCEPT = '.pdf,application/pdf,image/*,.heic,.heif,.docx,.xlsx,.csv,.txt,text/plain,text/csv';

const MB = 1024 * 1024;
const MAX_IMAGE_SIDE = 2400; // nítido o bastante para ler letra miúda de nota fiscal
const MAX_REQUEST = 13.5 * MB; // o pedido inteiro (em base64) precisa caber em 20 MB
const MAX_FILES = 10;

export class FileProblem extends Error {
  constructor(message, file) {
    super(message);
    this.name = 'FileProblem';
    this.file = file;
  }
}

async function sniff(file) {
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const s = String.fromCharCode(...head);
  if (s.startsWith('%PDF')) return 'pdf';
  if (head[0] === 0x89 && s.slice(1, 4) === 'PNG') return 'png';
  if (head[0] === 0xff && head[1] === 0xd8) return 'jpeg';
  if (s.startsWith('GIF8')) return 'gif';
  if (s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP') return 'webp';
  if (s.slice(4, 8) === 'ftyp') return /^(avif|avis)/.test(s.slice(8, 12)) ? 'avif' : 'heic';
  if (s.startsWith('BM')) return 'bmp';
  if (s.startsWith('II*\0') || s.startsWith('MM\0*')) return 'tiff';
  if (s.startsWith('PK\x03\x04')) return 'zip';
  if (head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0) return 'ole';
  return 'other';
}

const IMAGE_MIME = { png: 'image/png', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', avif: 'image/avif', bmp: 'image/bmp', tiff: 'image/tiff' };

function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('decode'));
    };
    img.src = url;
  });
}

function canvasBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** Foto ou print: reduz se for grande e devolve { blob, mime, w, h, previewUrl }. */
async function prepareImage(file, kind) {
  let loaded;
  try {
    loaded = await loadImage(file);
  } catch {
    // HEIC no Chrome/Windows não abre no navegador, mas a leitura entende o arquivo original
    if ((kind === 'heic' || kind === 'avif') && file.size <= 5 * MB) return { blob: file, mime: IMAGE_MIME[kind], previewUrl: null };
    throw new FileProblem('Não deu para abrir esta imagem. Tente tirar um print ou mandar em JPG/PNG.', file);
  }
  const { img, url } = loaded;
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const big = Math.max(w, h) > MAX_IMAGE_SIDE;
  const keep = !big && (kind === 'jpeg' || kind === 'png' || kind === 'webp') && file.size <= 3.5 * MB;
  if (keep) return { blob: file, mime: IMAGE_MIME[kind], w, h, previewUrl: url };
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, cw, ch);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, cw, ch);
  let out = await canvasBlob(canvas, 'image/jpeg', 0.86);
  if (out && out.size > 4 * MB) out = await canvasBlob(canvas, 'image/jpeg', 0.72);
  URL.revokeObjectURL(url);
  if (!out) throw new FileProblem('Não deu para preparar esta imagem.', file);
  return { blob: out, mime: 'image/jpeg', w: cw, h: ch, previewUrl: URL.createObjectURL(out) };
}

/* ---------- Word (.docx) e Excel (.xlsx) viram texto ---------- */

async function unzipText(buf, wanted) {
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('zip');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const names = [];
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(buf, p + 46, nameLen));
    names.push(name);
    if (wanted && name === wanted) {
      const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
      const data = new Uint8Array(buf, start, csize);
      if (method === 0) return dec.decode(data);
      if (method === 8 && typeof DecompressionStream !== 'undefined') {
        const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        return dec.decode(await new Response(stream).arrayBuffer());
      }
      throw new Error('zip-method');
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return wanted ? null : names;
}

function docxXmlToText(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const out = [];
  const textOf = (node) => {
    let s = '';
    const walk = (n) => {
      for (const c of n.childNodes) {
        if (c.namespaceURI === W && c.localName === 't') s += c.textContent;
        else if (c.namespaceURI === W && c.localName === 'tab') s += '\t';
        else if (c.namespaceURI === W && (c.localName === 'br' || c.localName === 'cr')) s += ' ';
        else if (c.nodeType === 1) walk(c);
      }
    };
    walk(node);
    return s.replace(/\s+/g, ' ').trim();
  };
  const body = doc.getElementsByTagNameNS(W, 'body')[0];
  if (!body) return '';
  const visit = (n) => {
    for (const c of n.childNodes) {
      if (c.namespaceURI !== W) continue;
      if (c.localName === 'p') {
        const t = textOf(c);
        if (t) out.push(t);
      } else if (c.localName === 'tbl') {
        for (const tr of c.childNodes) {
          if (tr.localName !== 'tr') continue;
          const cells = [...tr.childNodes].filter((tc) => tc.localName === 'tc').map((tc) => textOf(tc));
          if (cells.some(Boolean)) out.push(cells.join(' | '));
        }
      } else if (c.localName === 'sdt' || c.localName === 'sdtContent') visit(c);
    }
  };
  visit(body);
  return out.join('\n');
}

async function xlsxToText(file) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const out = [];
  wb.worksheets.slice(0, 4).forEach((ws) => {
    out.push(`# Planilha: ${ws.name}`);
    let rows = 0;
    ws.eachRow({ includeEmpty: false }, (row) => {
      if (rows++ > 400) return;
      const cells = [];
      row.eachCell({ includeEmpty: true }, (cell) => {
        let v = cell.text;
        if (v == null || v === '') {
          const raw = cell.value;
          v = raw && typeof raw === 'object' && 'result' in raw ? String(raw.result ?? '') : String(raw ?? '');
        }
        cells.push(String(v).replace(/\s+/g, ' ').trim());
      });
      if (cells.some(Boolean)) out.push(cells.join(' | '));
    });
  });
  return out.join('\n');
}

async function readText(file) {
  const buf = await file.arrayBuffer();
  const utf = new TextDecoder('utf-8').decode(buf);
  if (!utf.includes('�')) return utf;
  try {
    return new TextDecoder('windows-1252').decode(buf);
  } catch {
    return utf;
  }
}

/** Um arquivo pronto: { kind: 'pdf'|'image'|'text', name, mime, blob, text?, previewUrl? }. */
async function prepareOne(file) {
  const ext = (file.name.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
  const kind = await sniff(file);
  const name = file.name || 'arquivo';
  if (kind === 'pdf') {
    if (file.size > MAX_REQUEST) throw new FileProblem(`O PDF “${name}” é grande demais (máximo 13 MB). Tente mandar só as páginas do orçamento.`, file);
    return { kind: 'pdf', name, mime: 'application/pdf', blob: file, previewUrl: URL.createObjectURL(file) };
  }
  if (IMAGE_MIME[kind]) {
    const im = await prepareImage(file, kind);
    return { kind: 'image', name, ...im, original: file };
  }
  if (kind === 'zip') {
    const buf = await file.arrayBuffer();
    const names = await unzipText(buf, null);
    if (names.includes('word/document.xml')) {
      const xml = await unzipText(buf, 'word/document.xml');
      const text = docxXmlToText(xml || '');
      if (!text.trim()) throw new FileProblem(`O arquivo do Word “${name}” está vazio.`, file);
      return { kind: 'text', name, mime: file.type || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', blob: file, text, from: 'word' };
    }
    if (names.includes('xl/workbook.xml')) {
      const text = await xlsxToText(file);
      return { kind: 'text', name, mime: file.type || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', blob: file, text, from: 'excel' };
    }
    throw new FileProblem(`Não reconheci o arquivo “${name}”. Mande em PDF, foto ou print.`, file);
  }
  if (kind === 'ole') throw new FileProblem(`“${name}” é um arquivo antigo do Word/Excel (.doc/.xls). Salve como PDF ou tire um print da tela.`, file);
  if (/^text\//.test(file.type) || ['txt', 'csv', 'tsv'].includes(ext)) {
    const text = (await readText(file)).slice(0, 60000);
    if (!text.trim()) throw new FileProblem(`O arquivo “${name}” está vazio.`, file);
    return { kind: 'text', name, mime: file.type || 'text/plain', blob: file, text, from: 'text' };
  }
  throw new FileProblem(`Não dá para ler “${name}”. Mande o orçamento em PDF, foto, print, Word ou Excel.`, file);
}

/** Prepara vários arquivos (páginas do mesmo orçamento). */
export async function prepareFiles(list) {
  const files = [...list].filter(Boolean);
  if (!files.length) throw new FileProblem('Nenhum arquivo.');
  if (files.length > MAX_FILES) throw new FileProblem(`Mande no máximo ${MAX_FILES} arquivos de uma vez (as páginas do mesmo orçamento).`);
  const parts = [];
  for (const f of files) parts.push(await prepareOne(f));
  const total = parts.reduce((a, p) => a + (p.kind === 'text' ? p.text.length * 2 : p.blob.size), 0);
  if (total > MAX_REQUEST) throw new FileProblem('Os arquivos juntos ficaram grandes demais. Mande menos páginas por vez.');
  return parts;
}

/** Texto colado (mensagem do WhatsApp, e-mail) como parte da leitura. */
export function textPart(text, name = 'Texto colado') {
  const t = String(text || '').slice(0, 60000);
  return { kind: 'text', name, mime: 'text/plain', blob: new Blob([t], { type: 'text/plain' }), text: t, from: 'paste' };
}

export function releaseParts(parts) {
  for (const p of parts || []) if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
}

/** Base64 de um Blob (sem o prefixo data:). */
export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** Arquivos de um evento de soltar/colar (inclusive imagens coladas do WhatsApp Web). */
export function filesFromTransfer(dt) {
  if (!dt) return [];
  const out = [...(dt.files || [])];
  if (!out.length) {
    for (const item of dt.items || []) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) out.push(f);
      }
    }
  }
  return out.map((f, i) => (f.name ? f : new File([f], `colado-${i + 1}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: f.type })));
}
