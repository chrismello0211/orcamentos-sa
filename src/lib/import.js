// Lê um arquivo de planilha (.xlsx ou .csv) e devolve texto separado por tabulação,
// no mesmo formato de quando se copia do Excel — assim passa pelo mesmo leitor da lista colada.
import { csvToTsv } from './paste.js';
import { lazy } from './update.js';

function cellText(cell) {
  const v = cell.value;
  if (v == null) return '';
  const num = (n) => String(Math.round(n * 1e6) / 1e6).replace('.', ',');
  if (typeof v === 'number') return num(v);
  if (v instanceof Date) return v.toLocaleDateString('pt-BR');
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('');
    if (v.result != null) return typeof v.result === 'number' ? num(v.result) : String(v.result);
    if (v.text != null) return String(v.text);
    if (v.hyperlink) return String(v.hyperlink);
  }
  return String(cell.text ?? v);
}

export async function fileToText(file) {
  const name = (file?.name || '').toLowerCase();
  if (/\.(csv|txt|tsv)$/.test(name) || /text\//.test(file?.type || '')) {
    return csvToTsv(await file.text());
  }
  if (/\.xlsx$/.test(name) || /spreadsheetml/.test(file?.type || '')) {
    const { default: ExcelJS } = await lazy(() => import('exceljs'));
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await file.arrayBuffer());
    const ws = wb.worksheets.find((w) => w.state !== 'hidden' && w.actualRowCount > 0) || wb.worksheets[0];
    if (!ws) return '';
    const lines = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const vals = [];
      for (let c = 1; c <= row.cellCount; c++) vals.push(cellText(row.getCell(c)).replace(/[\t\r\n]+/g, ' ').trim());
      if (vals.some(Boolean)) lines.push(vals.join('\t'));
    });
    return lines.join('\n');
  }
  if (/\.xls$/.test(name)) throw Object.assign(new Error('xls'), { code: 'xls' });
  throw Object.assign(new Error('tipo'), { code: 'tipo' });
}
