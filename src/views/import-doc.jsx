// "Ler orçamento da loja": a pessoa manda o PDF, a foto, o print ou o texto da mensagem;
// a leitura separa loja, itens, frete e total; aqui ela confere tudo ao lado do original
// e salva os preços como cotações daquela loja neste orçamento.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useBoard, useDerived } from '../ctx.js';
import { useStore } from '../data/store.js';
import { Icon, toast, useScrollLock, useMedia, confirmAction, Dialog, autoGrow } from '../ui/kit.jsx';
import { money, num, parseNumber, plural, normalize, dateStr } from '../lib/format.js';
import { cleanUnit, knownUnit, qtyLabel, unitShort, UNIT_SUGGESTIONS } from '../lib/units.js';
import { prepareFiles, textPart, releaseParts, filesFromTransfer, FileProblem, ACCEPT, readDocument, analyze, warmUp } from '../lib/reader/index.js';
import { DOC_TYPES } from '../lib/reader/prompt.js';
import { MATCH_SURE } from '../lib/reader/match.js';
import { brDate, r2, r4, near, guessKind } from '../lib/reader/normalize.js';
import { parseList } from '../lib/paste.js';
import { complianceOf } from '../lib/analysis.js';
import { titleCity, cityFromAddress, nameWithCity } from '../lib/places.js';
import {
  FileScan,
  Camera,
  MessageSquareText,
  X,
  CircleAlert,
  CircleCheck,
  TriangleAlert,
  CornerDownRight,
  Truck,
  Percent,
  FileText,
  ExternalLink,
  Store,
  Keyboard,
  RotateCcw,
  ChevronDown,
  Info,
  Plus,
  Trash2,
  Eye,
  ZoomIn,
  ZoomOut,
} from 'lucide';

/* ---------------- abertura (botão, arrastar arquivo, colar print) ---------------- */

export function openImport(ui, payload = {}) {
  ui.set({ importDoc: { key: Date.now(), ...payload } });
}

export function ImportDocHost() {
  const { ui } = useBoard();
  const req = useStore(ui, (s) => s.importDoc);
  if (!req) return null;
  return <ImportDoc key={req.key} req={req} close={() => ui.set({ importDoc: null })} />;
}

const isEditable = (el) => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
const overlayOpen = () => !!document.querySelector('.dialog-layer, .drawer-layer, .imp');

/** No orçamento aberto: soltar um arquivo ou colar um print abre a leitura. */
export function useDocDrop(enabled) {
  const { ui } = useBoard();
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (!enabled) return undefined;
    let depth = 0;
    const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
    const onEnter = (e) => {
      if (!hasFiles(e) || overlayOpen()) return;
      depth++;
      setOver(true);
    };
    const onOver = (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); // sem isso, o navegador abre o arquivo no lugar do app
      if (!overlayOpen()) e.dataTransfer.dropEffect = 'copy';
    };
    const onLeave = (e) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setOver(false);
    };
    const onDrop = (e) => {
      if (!hasFiles(e)) return;
      depth = 0;
      setOver(false);
      e.preventDefault();
      if (overlayOpen()) return;
      const files = filesFromTransfer(e.dataTransfer);
      if (files.length) openImport(ui, { files });
    };
    const onPaste = (e) => {
      if (overlayOpen() || isEditable(document.activeElement)) return;
      const files = filesFromTransfer(e.clipboardData);
      if (!files.length) return;
      e.preventDefault();
      openImport(ui, { files });
    };
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('paste', onPaste);
    };
  }, [enabled]);
  return over;
}

export function DropHint() {
  return (
    <div class="drophint" aria-hidden="true">
      <div class="drophint__card">
        <Icon i={FileScan} size={34} />
        <strong>Solte para ler o orçamento da loja</strong>
        <span>PDF, foto, print, Word ou Excel</span>
      </div>
    </div>
  );
}

/* ---------------- a tela ---------------- */

function ImportDoc({ req, close }) {
  const d = useDerived();
  const [stage, setStage] = useState('pick'); // pick | reading | review | error
  const [parts, setParts] = useState([]);
  const [result, setResult] = useState(null);
  const [readNo, setReadNo] = useState(0);
  const [error, setError] = useState(null);
  const [pickError, setPickError] = useState(null);
  const [stepNo, setStepNo] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const ctrl = useRef(null);
  const partsRef = useRef([]);
  const dirty = useRef(false);
  const last = useRef(null);
  useScrollLock(true);

  const tryClose = async () => {
    if (stage === 'review' && dirty.current) {
      const ok = await confirmAction({ title: 'Sair sem salvar?', message: 'Os preços lidos deste documento não serão salvos.', confirm: 'Sair sem salvar', danger: true });
      if (!ok) return;
    }
    ctrl.current?.abort();
    close();
  };
  const closeRef = useRef(tryClose);
  closeRef.current = tryClose;
  useEffect(() => {
    // Esc fecha a tela, menos quando há uma confirmação aberta por cima
    const on = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('.dialog-layer')) return;
      e.preventDefault();
      closeRef.current();
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  const setPrepared = (list) => {
    releaseParts(partsRef.current.filter((p) => !list.includes(p)));
    partsRef.current = list;
    setParts(list);
  };

  const read = async (prepared) => {
    setError(null);
    setStage('reading');
    setStepNo(0);
    setRetrying(false);
    const ac = new AbortController();
    ctrl.current = ac;
    try {
      const res = await readDocument(prepared, { items: d.itemList, suppliers: d.suppliers }, { signal: ac.signal, onStage: (s) => !ac.signal.aborted && setRetrying(s === 'retrying') });
      if (ac.signal.aborted) return;
      dirty.current = true;
      setResult(res);
      setReadNo((n) => n + 1);
      setStage('review');
    } catch (err) {
      if (ac.signal.aborted) return;
      if (err?.code === 'off' || err?.code === 'credits') console.warn('[leitura]', err.message, err.cause?.message || '');
      else console.error('[leitura]', err, err?.cause?.customErrorData?.status || '', String(err?.cause?.message || '').slice(0, 240));
      setError(err);
      setStage('error');
    }
  };

  const start = async ({ files, text }) => {
    setPickError(null);
    last.current = { files, text };
    setPrepared([]);
    setStage('reading'); // já mostra que começou (fotos grandes levam um instante para preparar)
    let prepared;
    try {
      prepared = text ? [textPart(text)] : await prepareFiles(files);
    } catch (err) {
      setPickError(err instanceof FileProblem ? err.message : 'Não deu para abrir este arquivo.');
      setStage('pick');
      return;
    }
    setPrepared(prepared);
    await read(prepared);
  };

  const manual = () => {
    dirty.current = true;
    // texto (mensagem, Word, Excel): sem a leitura automática, ainda dá para separar as linhas com preço
    const items = textFallback(partsRef.current);
    setResult(analyze({ docType: items.length ? 'mensagem' : 'orcamento', supplier: {}, items }, { items: d.itemList, suppliers: d.suppliers, meta: { model: 'manual' } }));
    setReadNo((n) => n + 1);
    setStage('review');
  };

  const cancelReading = () => {
    ctrl.current?.abort();
    setStage('pick');
  };

  useEffect(() => {
    warmUp();
    if (req.files?.length || req.text) start(req);
    return () => {
      ctrl.current?.abort();
      releaseParts(partsRef.current);
    };
  }, []);

  useEffect(() => {
    if (stage !== 'reading') return undefined;
    const t = setInterval(() => setStepNo((n) => n + 1), 2600);
    return () => clearInterval(t);
  }, [stage]);

  return (
    <div
      class="imp"
      role="dialog"
      aria-modal="true"
      aria-labelledby="imp-title"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        // arquivo solto fora da área de soltar: não deixa o navegador abrir o arquivo no lugar do app
        e.preventDefault();
        if (stage !== 'pick') return;
        const files = filesFromTransfer(e.dataTransfer);
        if (files.length) start({ files });
      }}
    >
      <header class="imp__bar">
        <div class="imp__titles">
          <h2 id="imp-title" class="imp__title">Ler orçamento da loja</h2>
          {d.budget && <span class="imp__budget">para “{d.budget.name}”</span>}
        </div>
        <button class="icon-btn" aria-label="Fechar" onClick={tryClose}>
          <Icon i={X} />
        </button>
      </header>
      {stage === 'pick' && <PickStep onStart={start} onManual={manual} error={pickError} />}
      {stage === 'reading' && <ReadingStep parts={parts} stepNo={stepNo} retrying={retrying} onCancel={cancelReading} />}
      {stage === 'error' && (
        <ErrorStep
          error={error}
          onRetry={() => (parts.length ? read(parts) : setStage('pick'))}
          onManual={manual}
          onOther={() => {
            setPrepared([]);
            setStage('pick');
          }}
        />
      )}
      {stage === 'review' && result && (
        <ReviewStep
          key={readNo}
          result={result}
          parts={parts}
          onDone={close}
          onOther={async () => {
            const ok = await confirmAction({ title: 'Ler outro arquivo?', message: 'O que foi lido deste documento não será salvo.', confirm: 'Ler outro' });
            if (!ok) return;
            dirty.current = false;
            setPrepared([]);
            setResult(null);
            setStage('pick');
          }}
        />
      )}
    </div>
  );
}

/** Linhas com preço de um texto colado, sem IA (mesma leitura do "colar lista"). */
function textFallback(parts) {
  const text = (parts || [])
    .filter((p) => p.kind === 'text')
    .map((p) => p.text)
    .join('\n');
  if (!text.trim()) return [];
  try {
    return parseList(text)
      .filter((r) => r.approved != null)
      .slice(0, 200)
      .map((r) => {
        // "Tijolo 8 furos milheiro R$ 850" / "Areia m³ R$ 120": a unidade veio no meio do nome
        let unit = r.qty ? r.unit : null;
        if (!unit) {
          const w = r.name.split(/[\s/()-]+/).find((x) => knownUnit(x) && !/^(m|l|g)$/i.test(x) && knownUnit(x) !== 'un');
          if (w) unit = knownUnit(w);
        }
        return { desc: r.name, qty: r.qty, unit, unitPrice: r.approved, total: null, kind: guessKind(r.name) };
      });
  } catch {
    return [];
  }
}

/* ---------------- 1. escolher o arquivo ---------------- */

function PickStep({ onStart, onManual, error }) {
  const [over, setOver] = useState(false);
  const [text, setText] = useState('');
  const [showText, setShowText] = useState(false);
  const touch = useMedia('(pointer: coarse)');
  const fileRef = useRef(null);
  useEffect(() => {
    const onPaste = (e) => {
      if (isEditable(document.activeElement)) return;
      const files = filesFromTransfer(e.clipboardData);
      if (files.length) {
        e.preventDefault();
        onStart({ files });
        return;
      }
      const t = e.clipboardData?.getData('text/plain');
      if (t && t.trim().length > 20) {
        e.preventDefault();
        setShowText(true);
        setText(t);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);
  const pick = (e) => {
    const files = [...(e.currentTarget.files || [])];
    e.currentTarget.value = '';
    if (files.length) onStart({ files });
  };
  return (
    <div class="imp__scroll">
      <div class="imp-pick">
        <label
          class={`imp-drop ${over ? 'is-over' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setOver(false);
            const files = filesFromTransfer(e.dataTransfer);
            if (files.length) onStart({ files });
          }}
        >
          <input ref={fileRef} type="file" multiple accept={ACCEPT} class="sr-only" onChange={pick} data-autofocus />
          <span class="imp-drop__icon" aria-hidden="true">
            <Icon i={FileScan} size={34} />
          </span>
          <strong class="imp-drop__title">{touch ? 'Escolher o PDF ou a foto do orçamento' : 'Arraste o PDF ou a foto do orçamento para cá'}</strong>
          <span class="imp-drop__sub">{touch ? 'Do WhatsApp, dos arquivos ou da galeria' : 'ou clique para escolher. Também dá para colar um print com Ctrl+V.'}</span>
        </label>
        {touch && (
          <label class="btn btn--lg imp-pick__camera">
            <Icon i={Camera} />
            Tirar foto do orçamento
            <input type="file" accept="image/*" capture="environment" class="sr-only" onChange={pick} />
          </label>
        )}
        {error && (
          <p class="imp-alert imp-alert--bad" role="alert">
            <Icon i={CircleAlert} size={17} />
            {error}
          </p>
        )}
        <p class="imp-pick__hint">PDF, foto, print, Word ou Excel. Se o orçamento veio em várias fotos, escolha todas de uma vez.</p>

        <div class={`imp-paste ${showText ? 'is-open' : ''}`}>
          <button class="imp-paste__toggle" aria-expanded={showText} onClick={() => setShowText(!showText)}>
            <Icon i={MessageSquareText} size={18} />
            Veio por mensagem? Cole o texto
            <Icon i={ChevronDown} size={16} class="imp-paste__chev" />
          </button>
          {showText && (
            <div class="imp-paste__body">
              <textarea
                class="input imp-paste__area"
                rows={6}
                value={text}
                placeholder={'Ex.: Bom dia! Segue o orçamento:\nCimento 50kg - R$ 48,00\nAreia média m³ - R$ 120,00\nFrete R$ 50,00'}
                onInput={(e) => setText(e.currentTarget.value)}
                aria-label="Texto do orçamento"
              />
              <button class="btn btn--primary" disabled={text.trim().length < 5} onClick={() => onStart({ text })}>
                Ler o texto
              </button>
            </div>
          )}
        </div>

        <button class="btn btn--ghost imp-pick__manual" onClick={onManual}>
          <Icon i={Keyboard} size={17} />
          Prefiro digitar os preços
        </button>
      </div>
    </div>
  );
}

/* ---------------- 2. lendo ---------------- */

const STEPS = ['Procurando a loja e o número do orçamento', 'Separando os itens, quantidades e preços', 'Conferindo quantidade × preço = total', 'Ligando os itens aos materiais deste orçamento', 'Somando frete, desconto e total', 'Quase lá'];

function ReadingStep({ parts, stepNo, retrying, onCancel }) {
  const first = parts.find((p) => p.kind === 'image' && p.previewUrl) || parts[0];
  return (
    <div class="imp__scroll">
      <div class="imp-reading" role="status" aria-live="polite">
        <div class={`imp-paper ${first?.kind === 'image' && first.previewUrl ? 'imp-paper--img' : ''}`}>
          {first?.kind === 'image' && first.previewUrl ? (
            <img src={first.previewUrl} alt="" />
          ) : (
            <div class="imp-paper__fake" aria-hidden="true">
              <span class="imp-paper__name">
                <Icon i={FileText} size={16} />
                {first?.name || 'Documento'}
              </span>
              {Array.from({ length: 11 }, (_, i) => (
                <span key={i} class="imp-paper__line" style={{ width: `${[92, 70, 84, 60, 88, 76, 94, 58, 80, 66, 72][i]}%` }} />
              ))}
            </div>
          )}
          <span class="imp-sweep" aria-hidden="true" />
        </div>
        <p class="imp-reading__title">Lendo o orçamento…</p>
        <p class="imp-reading__step">{retrying ? 'O serviço estava ocupado. Tentando de novo…' : STEPS[Math.min(stepNo, STEPS.length - 1)]}</p>
        {parts.length > 1 && <p class="imp-reading__meta">{plural(parts.length, 'arquivo', 'arquivos')} do mesmo orçamento</p>}
        {/* passos de 2,6 s: depois de uns 35 s, avisa que está lento e qual é a saída */}
        {stepNo >= 14 && <p class="imp-reading__slow">Está demorando mais que o normal. Dá para esperar mais um pouco, ou cancelar e preencher à mão.</p>}
        <button class="btn btn--ghost" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

/* ---------------- erro ---------------- */

function ErrorStep({ error, onRetry, onManual, onOther }) {
  // sem a leitura (desligada, sem crédito ou no limite do mês): o caminho é preencher à mão
  const off = error?.code === 'off' || error?.code === 'credits';
  return (
    <div class="imp__scroll">
      <div class="imp-error" role="alert">
        <span class="imp-error__icon">
          <Icon i={off ? Info : CircleAlert} size={28} />
        </span>
        <h3 class="imp-error__title">
          {error?.code === 'credits' ? error.message : off ? 'A leitura automática ainda não está ligada' : 'Não deu para ler este documento'}
        </h3>
        <p class="imp-error__text">
          {off ? 'Enquanto isso, dá para preencher os preços à mão olhando o documento ao lado.' : error?.message || 'Tente de novo em instantes.'}
        </p>
        <div class="imp-error__actions">
          {!off && (
            <button class="btn btn--primary" onClick={onRetry}>
              <Icon i={RotateCcw} size={17} />
              Tentar de novo
            </button>
          )}
          <button class={`btn ${off ? 'btn--primary' : ''}`} onClick={onManual}>
            <Icon i={Keyboard} size={17} />
            Preencher à mão
          </button>
          <button class="btn btn--ghost" onClick={onOther}>
            Escolher outro arquivo
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- 3. conferir ---------------- */

const priceFmt = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const priceInput = (v) => (v == null || !Number.isFinite(v) ? '' : priceFmt.format(v));
const moneyLong = (v) => (v == null || !Number.isFinite(v) ? '—' : `R$ ${priceFmt.format(v)}`);
/** Preço para mostrar: centavos, ou até 4 casas quando é coisa barata (R$ 0,4567 o parafuso). */
const priceShow = (v) => (v == null || !Number.isFinite(v) ? '—' : Math.abs(v) < 10 ? moneyLong(v) : money(v));

const ACRONYM = /^(pvc|cpvc|ppr|mdf|mdp|osb|led|cp|ii|iii|iv|v|ip|utp|cat\d+e?|hd|hdmi|usb|nvr|dvr|cftv|abnt|nbr|epi|wdm|poe|sc|rj45|ac|dc|pe|pp|aco|inox|tv|ia|vip)$/;

/** "TIJOLO 8F" -> "Tijolo 8F" (nome mais fácil de ler para material novo). */
export function tidyName(desc) {
  const s = String(desc || '').trim();
  const letters = s.replace(/[^A-Za-zÀ-ú]/g, '');
  const upper = letters.replace(/[^A-ZÀ-Ý]/g, '').length;
  if (!letters || upper / letters.length < 0.6) return s.slice(0, 160);
  const out = s
    .toLowerCase()
    .split(/(\s+)/)
    .map((w) => {
      const bare = w.replace(/[^a-z0-9à-ú]/g, '');
      if (ACRONYM.test(bare)) return w.toUpperCase();
      if (/^\d+[a-z]{1,2}$/.test(bare) && !/^\d+(kg|mm|cm|m|g|l|ml|m2|m3)$/.test(bare)) return w.toUpperCase();
      return w;
    })
    .join('');
  return (out.charAt(0).toUpperCase() + out.slice(1)).slice(0, 160);
}

const unitKey = (u) => knownUnit(u) || normalize(u || '');
// "UN" no sistema da loja é uma peça daquilo: um saco de cimento, uma lata de tinta, uma barra de ferro.
// Já caixa, pacote, milheiro, dúzia e kit juntam várias unidades.
const SINGLE = new Set(['saco', 'peça', 'lata', 'galão', 'balde', 'barra', 'rolo', 'tubo', 'folha', 'bloco', 'frasco', 'resma']);
// conversões exatas: preço por unidade da loja × fator = preço por unidade do orçamento
const EXACT = { 'milheiro>un': 1 / 1000, 'un>milheiro': 1000, 'dúzia>un': 1 / 12, 'un>dúzia': 12, 'kg>g': 1 / 1000, 'g>kg': 1000, 'L>ml': 1 / 1000, 'ml>L': 1000 };
export function exactFactor(from, to) {
  if (!from || !to) return null;
  return EXACT[`${unitKey(from)}>${unitKey(to)}`] || null;
}
/** Unidades que não dá para comparar direto (saco × m³, metro × barra, milheiro × un). */
export function unitsDiffer(a, b) {
  if (!a || !b) return false;
  const ka = unitKey(a);
  const kb = unitKey(b);
  if (ka === kb) return false;
  if ((ka === 'un' && SINGLE.has(kb)) || (kb === 'un' && SINGLE.has(ka))) return false;
  return true;
}

const lineTotal = (l) => (l.unitPrice != null && l.unitPrice >= 0 ? r2(l.unitPrice * (l.qty || 1)) : null);

/** Preço que vai para a cotação (por unidade do material do orçamento). */
function savePrice(l, item, factor) {
  if (!(l.unitPrice > 0)) return null;
  const tot = lineTotal(l);
  const exact = item && l.action === 'quote' ? exactFactor(l.unit, item.unit) : null;
  if (exact) return { price: r4(l.unitPrice * exact * factor), byTotal: false, conv: false, exact };
  let conv = item && l.action === 'quote' && unitsDiffer(l.unit, item.unit) && tot != null && item.qty > 0;
  // as duas contas dão o mesmo preço (mesma quantidade): não precisa perguntar
  if (conv && Math.abs(tot / item.qty - l.unitPrice) < 0.005) conv = false;
  const byTotal = conv && l.priceMode !== 'unit';
  const base = byTotal ? tot / item.qty : l.unitPrice;
  return { price: r4(base * factor), byTotal, conv };
}

/**
 * Preço de um material que veio em mais de uma linha do documento (partes dele, como um
 * par A/B): soma o que a loja cobrou e divide pela quantidade, na unidade do orçamento.
 */
function groupPrice(group, item, factor) {
  const sps = group.map((l) => savePrice(l, item, factor));
  if (group.length < 2) return sps[0] || null;
  if (sps.some((s) => !s)) return null;
  const total = r2(group.reduce((a, l) => a + (lineTotal(l) || 0), 0));
  if (sps.some((s) => s.byTotal)) return { price: r4((total * factor) / item.qty), byTotal: true, total, joined: true };
  const qty = group.reduce((a, l, i) => a + (sps[i].exact ? (l.qty || 1) / sps[i].exact : l.qty || 1), 0);
  return { price: r4((total * factor) / qty), byTotal: false, total, qty, joined: true };
}

function initialLines(result, d) {
  return result.lines.map((l) => {
    let action;
    let itemId = null;
    if (l.kind === 'frete') action = 'freight';
    else if (l.kind === 'desconto') action = 'discount';
    else if (l.match?.itemId && d.items[l.match.itemId]) {
      action = 'quote';
      itemId = l.match.itemId;
    } else if (!d.itemList.length) action = 'new';
    else action = 'pending';
    return {
      key: l.key,
      desc: l.desc,
      code: l.code,
      qty: l.qty,
      unit: l.unit,
      unitRaw: l.unitRaw,
      unitPrice: l.unitPrice,
      docTotal: l.docTotal,
      docUnitPrice: l.docUnitPrice,
      docQty: l.docQty ?? null,
      kind: l.kind,
      notes: l.notes,
      check: l.check,
      alternatives: l.alternatives || null,
      action,
      itemId,
      score: l.match?.score || 0,
      by: l.match?.by || null,
      suggestions: l.match?.suggestions || [],
      aiNote: l.ai?.note || null,
      newName: tidyName(l.desc),
      priceMode: null,
      edited: false,
    };
  });
}

function initialSupplier(result, d) {
  const f = result.supplier;
  const m = result.supplierMatch;
  const fields = {
    name: f.display || f.name || '',
    cnpj: f.cnpj || '',
    phone: f.phone || '',
    email: f.email || '',
    address: f.address || '',
    city: titleCity(f.city) || cityFromAddress(f.address),
    contact: f.seller || '',
    url: f.website || '',
  };
  return { id: m?.id && d.suppliers[m.id] ? m.id : null, by: m?.by || null, fields, fill: true };
}

/** O que o documento traz e o cadastro da loja ainda não tem. */
function missingFields(sup, fields) {
  if (!sup) return {};
  const out = {};
  for (const k of ['cnpj', 'phone', 'email', 'address', 'city', 'contact', 'url']) {
    if (fields[k] && !String(sup[k] || '').trim()) out[k] = fields[k];
  }
  return out;
}

const FIELD_LABEL = { cnpj: 'CNPJ', phone: 'Telefone', email: 'E-mail', address: 'Endereço', city: 'Cidade', contact: 'Vendedor', url: 'Site' };

function ReviewStep({ result, parts, onDone, onOther }) {
  const { session } = useBoard();
  const d = useDerived();
  const wide = useMedia('(min-width: 1000px)');
  const [lines, setLines] = useState(() => initialLines(result, d));
  const [sup, setSup] = useState(() => initialSupplier(result, d));
  const [meta, setMeta] = useState(() => ({ ...result.doc }));
  const [freight, setFreight] = useState(result.money.freight);
  const [useFreight, setUseFreight] = useState(result.money.freight != null);
  const [useDiscount, setUseDiscount] = useState((result.money.discount || 0) > 0);
  const [saving, setSaving] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const isManual = result.meta?.model === 'manual';

  const update = (key, patch) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch, edited: true } : l)));
  const apply = (key, value, join = false) =>
    setLines((ls) => {
      const next = ls.map((l) => ({ ...l }));
      const line = next.find((l) => l.key === key);
      if (value === '__skip') Object.assign(line, { action: 'skip', itemId: null });
      else if (value === '__new') Object.assign(line, { action: 'new', itemId: null });
      else if (value === '__freight') Object.assign(line, { action: 'freight', itemId: null });
      else {
        // sem somar, o material passa para esta linha e a outra volta a pedir decisão
        if (!join) for (const o of next) if (o !== line && o.action === 'quote' && o.itemId === value) Object.assign(o, { action: 'pending', itemId: null });
        Object.assign(line, { action: 'quote', itemId: value, score: 1, by: 'person', priceMode: null });
      }
      line.edited = true;
      return next;
    });
  const choose = async (key, value) => {
    const others = lines.filter((o) => o.key !== key && o.action === 'quote' && o.itemId === value);
    if (!others.length || !d.items[value]) return apply(key, value);
    const where = others.map((o) => lines.indexOf(o) + 1);
    const ans = await confirmAction({
      title: `Este material já está na linha ${where.join(' e ')}`,
      message: `“${d.items[value].name}” já recebeu ${where.length > 1 ? 'outras linhas' : 'outra linha'} deste documento. Se forem partes do mesmo material (como as duas peças de um par), some as linhas num preço só. Se não, o material fica só nesta linha.`,
      confirm: 'Somar as linhas',
      alt: 'Só nesta linha',
    });
    if (ans === true) apply(key, value, true);
    else if (ans === 'alt') apply(key, value);
  };

  const goods = lines.filter((l) => l.kind !== 'frete' && l.kind !== 'desconto');
  const goodsSum = r2(goods.reduce((a, l) => a + (lineTotal(l) || 0), 0));
  const discount = result.money.discount || 0;
  const factor = useDiscount && discount > 0 && goodsSum > discount ? (goodsSum - discount) / goodsSum : 1;
  const freightLinesSum = r2(lines.filter((l) => l.kind === 'frete' && l.action === 'freight').reduce((a, l) => a + (lineTotal(l) || 0), 0));
  const docTotal = result.money.total;
  const computedTotal = r2(goodsSum - discount + (freight || 0) + (result.money.other || 0));
  const totalOk = docTotal == null ? null : near(computedTotal, docTotal);
  const pending = lines.filter((l) => l.action === 'pending');
  const toSave = lines.filter((l) => l.action === 'quote' || l.action === 'new');
  // linhas somadas no mesmo material viram um preço só
  const priceCount = new Set(toSave.map((l) => (l.action === 'quote' ? l.itemId : l.key))).size;
  const noPrice = toSave.filter((l) => !(l.unitPrice > 0));
  const noName = lines.filter((l) => l.action === 'new' && !l.newName.trim());
  const supplierName = sup.id ? d.suppliers[sup.id]?.name : sup.fields.name.trim();
  const blockers = [];
  if (!supplierName) blockers.push('Informe o nome da loja.');
  if (pending.length) blockers.push(`Decida ${plural(pending.length, 'item', 'itens')}: escolha o material ou marque para não salvar.`);
  if (noPrice.length) blockers.push(`${plural(noPrice.length, 'item está', 'itens estão')} sem preço.`);
  if (noName.length) blockers.push('Dê um nome aos materiais novos.');
  if (!toSave.length && !(useFreight && freight != null)) blockers.push('Nenhum preço para salvar.');

  // material -> linhas ligadas a ele (mais de uma: partes somadas num preço só)
  const usedBy = useMemo(() => {
    const m = new Map();
    lines.forEach((l, i) => {
      if (l.action === 'quote' && l.itemId) m.set(l.itemId, [...(m.get(l.itemId) || []), { key: l.key, n: i + 1, line: l }]);
    });
    return m;
  }, [lines]);

  const existingSup = sup.id ? d.suppliers[sup.id] : null;
  const fill = existingSup ? missingFields(existingSup, sup.fields) : {};
  const sameNumber = (a, b) => !!a && !!b && normalize(a).replace(/\D/g, '') === normalize(b).replace(/\D/g, '') && /\d/.test(a);
  const dupDoc = sup.id ? d.docList.find((r) => r.supplierId === sup.id && sameNumber(r.number, meta.number)) : null;
  const today = new Date();
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const expired = !!meta.validUntil && meta.validUntil < todayIso;

  const save = async () => {
    if (blockers.length) {
      setShowErrors(true);
      document.querySelector('.iline.is-pending, .iline.has-error, .imp-sup.has-error')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    setSaving(true);
    const payload = lines.map((l) => {
      const item = l.action === 'quote' ? d.items[l.itemId] : null;
      const group = item ? usedBy.get(l.itemId).map((g) => g.line) : [l];
      const tot = lineTotal(l);
      const record = { key: l.key, desc: l.desc, code: l.code, qty: l.qty, unit: l.unitRaw || l.unit, unitPrice: l.unitPrice, total: tot };
      // partes do mesmo material: a primeira linha leva o preço somado; as outras só ficam no registro
      if (group.length > 1 && group[0] !== l) return { key: l.key, action: 'joined', itemId: l.itemId, record };
      const sp = group.length > 1 ? groupPrice(group, item, factor) : savePrice(l, item, factor);
      const bits = [];
      if (group.length > 1) bits.push(`${group.length} linhas somadas: ${group.map((g) => `${qtyLabel(g.qty || 1, g.unit || 'un')} × ${moneyLong(g.unitPrice)}`).join(' + ')} = ${money(sp?.total)}`);
      else if (sp?.byTotal) bits.push(`${qtyLabel(l.qty || 1, l.unit || 'un')} × ${moneyLong(l.unitPrice)} = ${money(tot)}`);
      if (factor < 1) bits.push(`já com ${pctText(1 - factor)} de desconto do orçamento`);
      for (const g of group) if (g.notes) bits.push(g.notes);
      const sameUnit = group.every((g) => (g.unitRaw || g.unit || '') === (l.unitRaw || l.unit || ''));
      return {
        key: l.key,
        action: l.action === 'discount' ? 'skip' : l.action,
        itemId: l.itemId,
        item: l.action === 'new' ? { name: l.newName.trim(), qty: l.qty || 1, unit: l.unit || 'un' } : null,
        price: sp?.price ?? null,
        notes: bits.join(' · '),
        docQty: group.length > 1 ? (sameUnit ? r2(group.reduce((a, g) => a + (g.qty || 1), 0)) : null) : l.qty,
        docUnit: l.unitRaw || l.unit || null,
        docDesc: group.map((g) => g.desc).join(' + '),
        record,
      };
    });
    try {
      const res = session.actions.importDocument({
        supplier: sup.id ? { id: sup.id, patch: sup.fill ? fill : {} } : { data: { ...sup.fields, name: sup.fields.name.trim() } },
        lines: payload,
        doc: {
          ...meta,
          subtotal: result.money.subtotal,
          discount: discount || null,
          freight,
          total: docTotal,
          goodsSum,
          model: result.meta?.model || null,
          lines: payload.map((p) => ({ ...p.record, action: p.action === 'joined' ? 'quote' : p.action, itemId: p.action === 'new' ? null : p.itemId })),
        },
        freight: { value: freight, apply: useFreight && freight != null },
      });
      // guarda os arquivos originais junto do documento (sem segurar a tela)
      if (parts.length && session.actions.uploadDocFiles) {
        const files = parts.map((p) => ({ name: p.kind === 'text' && p.from === 'paste' ? 'mensagem.txt' : p.name, type: p.mime, blob: p.blob }));
        res.done
          .then((recOk) => (recOk ? session.actions.uploadDocFiles(res.budgetId, res.docId, files) : null))
          .catch((err) => {
            console.warn('[leitura] arquivos', err);
            toast('Os preços foram salvos, mas o arquivo original não foi guardado.', { tone: 'bad' });
          });
      }
      const nameShown = supplierName.length > 40 ? `${supplierName.slice(0, 38)}…` : supplierName;
      const parts2 = [plural(res.saved, 'preço salvo', 'preços salvos')];
      if (res.created) parts2.push(plural(res.created, 'material novo', 'materiais novos'));
      toast(`${parts2.join(' e ')} de ${nameShown}`);
      onDone();
    } catch (err) {
      console.error(err);
      setSaving(false);
      toast('Não deu para salvar. Tente de novo.', { tone: 'bad' });
    }
  };

  const docPane = <DocPane parts={parts} />;

  return (
    <>
      <UnitList />
      <div class="imp__scroll imp__scroll--review">
        <div class={`imp-review ${parts.length && wide ? '' : 'imp-review--single'}`}>
          {parts.length > 0 && wide && <aside class="imp-review__doc">{docPane}</aside>}
          <div class="imp-review__form">
            {parts.length > 0 && !wide && (
              <details class="imp-docbox">
                <summary>
                  <Icon i={Eye} size={17} />
                  Ver o documento original
                  <Icon i={ChevronDown} size={16} class="imp-docbox__chev" />
                </summary>
                {docPane}
              </details>
            )}

            {!isManual && result.meta && <ReadSummary result={result} lines={lines} emptyBudget={!d.itemList.length} />}
            {dupDoc && (
              <p class="imp-alert imp-alert--warn">
                <Icon i={Info} size={17} />
                <span>
                  Este documento já foi lido{dupDoc.createdBy ? ` por ${dupDoc.createdBy}` : ''}
                  {dupDoc.createdAt ? ` em ${dateStr(dupDoc.createdAt)}` : ''}. Salvar de novo só atualiza os preços desta loja.
                </span>
              </p>
            )}
            {expired && (
              <p class="imp-alert imp-alert--warn">
                <Icon i={TriangleAlert} size={17} />
                <span>A validade deste orçamento acabou em {brDate(meta.validUntil)}. Os preços podem ter mudado: vale confirmar com a loja.</span>
              </p>
            )}

            <SupplierSection sup={sup} setSup={setSup} d={d} fill={fill} showErrors={showErrors && !supplierName} result={result} />

            <section class="imp-sec" aria-labelledby="imp-lines-t">
              <div class="imp-sec__head">
                <h3 id="imp-lines-t" class="imp-sec__title">
                  Itens do documento
                </h3>
                <span class="imp-sec__aside">{plural(lines.length, 'linha', 'linhas')}</span>
              </div>
              {pending.length > 0 && (
                <div class="imp-pending">
                  <p>
                    <Icon i={TriangleAlert} size={17} />
                    {pending.length === 1 ? '1 item não parece com nenhum material deste orçamento.' : `${pending.length} itens não parecem com nenhum material deste orçamento.`} Escolha o material certo em cada um, ou:
                  </p>
                  <div class="imp-pending__actions">
                    <button class="btn btn--sm" onClick={() => setLines((ls) => ls.map((l) => (l.action === 'pending' ? { ...l, action: 'new' } : l)))}>
                      <Icon i={Plus} size={15} />
                      Adicionar como materiais novos
                    </button>
                    <button class="btn btn--sm btn--ghost" onClick={() => setLines((ls) => ls.map((l) => (l.action === 'pending' ? { ...l, action: 'skip' } : l)))}>
                      Não salvar esses
                    </button>
                  </div>
                </div>
              )}
              <ol class="imp-lines">
                {lines.map((l, i) => (
                  <LineRow key={l.key} n={i + 1} line={l} d={d} update={update} choose={choose} usedBy={usedBy} factor={factor} supplierId={sup.id} showErrors={showErrors} remove={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} />
                ))}
              </ol>
              <button
                class="btn btn--dashed btn--block imp-addline"
                onClick={() =>
                  setLines((ls) => [
                    ...ls,
                    { ...initialLines({ lines: [{ key: `m${Date.now()}`, desc: '', kind: 'material', check: 'noprice', ai: {}, match: null }] }, d)[0], action: d.itemList.length ? 'pending' : 'new', edited: true },
                  ])
                }
              >
                <Icon i={Plus} size={16} />
                Adicionar linha
              </button>
            </section>

            <section class="imp-sec imp-totals" aria-labelledby="imp-tot-t">
              <h3 id="imp-tot-t" class="imp-sec__title">
                Totais
              </h3>
              <dl class="imp-totals__list">
                <div>
                  <dt>Soma dos itens</dt>
                  <dd class="num">{money(goodsSum)}</dd>
                </div>
                {discount > 0 && (
                  <div>
                    <dt>Desconto</dt>
                    <dd class="num">−{money(discount)}</dd>
                  </div>
                )}
                <div>
                  <dt>
                    <label for="imp-freight">Frete</label>
                  </dt>
                  <dd>
                    <MoneyInput id="imp-freight" value={freight} onChange={(v) => setFreight(v)} placeholder="não informado" />
                  </dd>
                </div>
                {(result.money.other || 0) > 0 && (
                  <div>
                    <dt>Outras despesas</dt>
                    <dd class="num">{money(result.money.other)}</dd>
                  </div>
                )}
                <div class="imp-totals__total">
                  <dt>Total</dt>
                  <dd class="num">
                    {money(computedTotal)}
                    {totalOk === true && (
                      <span class="imp-ok" title="Bate com o total do documento">
                        <Icon i={CircleCheck} size={16} />
                        confere
                      </span>
                    )}
                  </dd>
                </div>
              </dl>
              {totalOk === false && (
                <p class="imp-alert imp-alert--warn">
                  <Icon i={TriangleAlert} size={17} />
                  O documento diz {money(docTotal)} no total, e a conta daqui dá {money(computedTotal)}. Confira se algum item ficou de fora ou foi lido errado.
                </p>
              )}
              {freightLinesSum > 0 && freight !== freightLinesSum && freight != null && <p class="imp-note">O documento trazia {money(freightLinesSum)} de frete como item.</p>}
              <label class="imp-check">
                <input type="checkbox" checked={useFreight && freight != null} disabled={freight == null} onChange={(e) => setUseFreight(e.currentTarget.checked)} />
                <span>
                  <Icon i={Truck} size={16} />
                  Usar este frete no “Onde comprar” deste orçamento
                  {existingSup && Number.isFinite(existingSup.freight) && <small> (o cadastro da loja diz {money(existingSup.freight)})</small>}
                </span>
              </label>
              {discount > 0 && (
                <label class="imp-check">
                  <input type="checkbox" checked={useDiscount} onChange={(e) => setUseDiscount(e.currentTarget.checked)} />
                  <span>
                    <Icon i={Percent} size={16} />
                    Descontar {pctText(discount / (goodsSum || 1))} dos preços (o desconto do documento)
                  </span>
                </label>
              )}
            </section>

            <DetailsSection meta={meta} setMeta={setMeta} result={result} />
          </div>
        </div>
      </div>
      <footer class="imp__foot">
        <div class="imp__sum">
          {toSave.length > 0 ? (
            <>
              <strong>{plural(priceCount, 'preço', 'preços')}</strong> {supplierName ? <>de {supplierName}</> : ''}
              {lines.some((l) => l.action === 'new') && <> · {plural(lines.filter((l) => l.action === 'new').length, 'material novo', 'materiais novos')}</>}
              {useFreight && freight != null && <> · frete {money(freight)}</>}
            </>
          ) : (
            'Nada marcado para salvar'
          )}
          {showErrors && blockers.length > 0 && <span class="imp__block">{blockers[0]}</span>}
        </div>
        <div class="imp__actions">
          <button class="btn" onClick={onOther} disabled={saving}>
            Ler outro arquivo
          </button>
          <button class="btn btn--primary btn--lg" onClick={save} disabled={saving} data-blocked={blockers.length > 0 ? "" : undefined}>
            {saving ? 'Salvando…' : 'Salvar preços'}
          </button>
        </div>
      </footer>
    </>
  );
}

const pctText = (ratio) => {
  const p = Math.round(ratio * 1000) / 10;
  return `${num(p)}%`;
};

/** Resumo da leitura: o que foi encontrado e quanto confere sozinho. */
function ReadSummary({ result, lines, emptyBudget }) {
  const matched = lines.filter((l) => l.action === 'quote').length;
  const mats = lines.filter((l) => l.kind !== 'frete' && l.kind !== 'desconto').length;
  const fixed = result.lines.filter((l) => l.check === 'fixed').length;
  const bad = result.lines.filter((l) => l.check === 'mismatch').length;
  const type = DOC_TYPES[result.doc.type] || 'Documento';
  return (
    <div class="imp-readsum">
      <p>
        <strong>{type}</strong>
        {result.doc.number ? ` nº ${result.doc.number}` : ''} lido: {plural(mats, 'item', 'itens')}
        {mats > 0 && !emptyBudget ? `, ${matched} já ${matched === 1 ? 'ligado' : 'ligados'} a materiais deste orçamento` : ''}
        {mats > 0 && emptyBudget ? '. Como o orçamento ainda está vazio, eles entram como materiais novos' : ''}.
        {fixed > 0 && ` ${fixed === 1 ? 'Uma conta foi corrigida' : `${fixed} contas foram corrigidas`} pelo total da linha.`}
        {bad > 0 && ` ${bad === 1 ? '1 item tem conta que não fecha' : `${bad} itens têm conta que não fecha`}: confira.`}
      </p>
      {result.warnings.length > 0 && (
        <ul class="imp-readsum__warn">
          {result.warnings.map((w, i) => (
            <li key={i}>
              <Icon i={TriangleAlert} size={15} />
              {w}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ----- loja ----- */

function SupplierSection({ sup, setSup, d, fill, showErrors, result }) {
  const existing = sup.id ? d.suppliers[sup.id] : null;
  const f = sup.fields;
  const set = (k, v) => setSup((s) => ({ ...s, fields: { ...s.fields, [k]: v } }));
  const byText = { cnpj: 'pelo CNPJ', phone: 'pelo telefone', email: 'pelo e-mail', name: 'pelo nome', ai: 'pela leitura' }[sup.by] || null;
  const fillKeys = Object.keys(fill);
  return (
    <section class={`imp-sec imp-sup ${showErrors ? 'has-error' : ''}`} aria-labelledby="imp-sup-t">
      <div class="imp-sec__head">
        <h3 id="imp-sup-t" class="imp-sec__title">
          Loja
        </h3>
        {existing && byText && sup.by !== 'person' && (
          <span class={`imp-chip ${sup.by === 'name' || sup.by === 'ai' ? 'imp-chip--warn' : 'imp-chip--ok'}`}>
            {sup.by === 'name' || sup.by === 'ai' ? 'confira' : 'reconhecida'} {byText}
          </span>
        )}
      </div>
      <div class="imp-sup__pick">
        <span class="imp-sup__icon" aria-hidden="true">
          <Icon i={Store} size={20} />
        </span>
        <select
          class="select imp-sup__select"
          value={sup.id || '__new'}
          aria-label="Loja do documento"
          onChange={(e) => {
            const v = e.currentTarget.value;
            setSup((s) => ({ ...s, id: v === '__new' ? null : v, by: v === '__new' ? null : 'person' }));
          }}
        >
          <option value="__new">{f.name ? `Cadastrar “${f.name.slice(0, 50)}” como loja nova` : 'Cadastrar loja nova'}</option>
          {d.supplierList.length > 0 && (
            <optgroup label="Lojas do cadastro">
              {d.supplierList.map((s) => (
                <option key={s.id} value={s.id}>
                  {nameWithCity(s)}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </div>
      {!existing ? (
        <NewSupplierFields f={f} set={set} />
      ) : (
        <div class="imp-sup__known">
          {fillKeys.length > 0 ? (
            <label class="imp-check">
              <input type="checkbox" checked={sup.fill} onChange={(e) => setSup((s) => ({ ...s, fill: e.currentTarget.checked }))} />
              <span>
                Completar o cadastro com o que veio no documento:{' '}
                {fillKeys.map((k, i) => (
                  <span key={k}>
                    {i > 0 ? ', ' : ''}
                    {FIELD_LABEL[k]} <b>{fill[k]}</b>
                  </span>
                ))}
              </span>
            </label>
          ) : (
            <p class="imp-note">
              {[existing.cnpj && `CNPJ ${existing.cnpj}`, existing.phone, existing.contact && `vendedor ${existing.contact}`].filter(Boolean).join(' · ') || 'Loja do cadastro.'}
            </p>
          )}
          {f.name && normalize(f.name) !== normalize(existing.name) && <p class="imp-note">No documento: {f.name}</p>}
        </div>
      )}
      {result.customer?.name && <p class="imp-note imp-sup__customer">Cliente no documento: {result.customer.name}</p>}
    </section>
  );
}

const SUP_FIELDS = [
  ['cnpj', 'CNPJ', 30, 'text'],
  ['phone', 'Telefone / WhatsApp', 60, 'tel'],
  ['contact', 'Vendedor', 120, 'text'],
  ['email', 'E-mail', 200, 'email'],
  ['address', 'Endereço', 500, 'text'],
  ['city', 'Cidade', 120, 'text'],
];

function NewSupplierFields({ f, set }) {
  const found = SUP_FIELDS.filter(([k]) => f[k] && !(k === 'city' && normalize(f.address).includes(normalize(f.city))));
  const [open, setOpen] = useState(found.length === 0);
  return (
    <>
      <label class="field imp-sup__namefield">
        <span class="field__label">Nome da loja</span>
        <input class="input" value={f.name} maxLength={120} onInput={(e) => set('name', e.currentTarget.value)} placeholder="Como vocês chamam a loja" />
      </label>
      {open ? (
        <div class="imp-sup__grid">
          {SUP_FIELDS.map(([k, label, max, mode]) => (
            <label key={k} class={`field ${k === 'address' ? 'imp-sup__wide' : ''}`}>
              <span class="field__label">{label}</span>
              <input class="input" value={f[k]} maxLength={max} inputMode={mode === 'text' ? undefined : mode} onInput={(e) => set(k, e.currentTarget.value)} />
            </label>
          ))}
        </div>
      ) : (
        <p class="imp-sup__found">
          <span>
            {found.map(([k, label], i) => (
              <span key={k}>
                {i > 0 ? ' · ' : ''}
                {k === 'phone' || k === 'email' || k === 'address' || k === 'city' ? f[k] : `${label === 'Vendedor' ? 'vendedor' : label} ${f[k]}`}
              </span>
            ))}
          </span>
          <button class="linklike" onClick={() => setOpen(true)}>
            Editar dados
          </button>
        </p>
      )}
    </>
  );
}

/* ----- uma linha do documento ----- */

function LineRow({ n, line: l, d, update, choose, usedBy, factor, supplierId, showErrors, remove }) {
  const item = l.action === 'quote' ? d.items[l.itemId] : null;
  const tot = lineTotal(l);
  // outras linhas somadas neste mesmo material (partes dele)
  const mates = item ? (usedBy.get(item.id) || []).filter((g) => g.key !== l.key) : [];
  const sp = mates.length ? groupPrice((usedBy.get(item.id) || []).map((g) => g.line), item, factor) : savePrice(l, item, factor);
  const isFreight = l.kind === 'frete';
  const isDiscount = l.kind === 'discount' || l.kind === 'desconto';
  const docTotalOff = l.docTotal != null && tot != null && !near(tot, l.docTotal);
  const prev = item && supplierId ? d.quotes[`${item.id}_${supplierId}`] : null;
  // confere com as outras lojas e com o valor aprovado (pega leitura errada e unidade trocada)
  const otherPrices = item ? (d.index.get(item.id) || []).filter((o) => o.valid).map((o) => o.price) : [];
  const lo = otherPrices.length ? Math.min(...otherPrices) : null;
  const hi = otherPrices.length ? Math.max(...otherPrices) : null;
  const odd = sp && lo != null && (sp.price > hi * 2.5 || sp.price < lo / 2.5);
  const approval = item ? d.approvals.get(item.id) : null;
  const comp = approval && sp ? complianceOf(approval, item, sp.price) : null;
  const unsure = l.action === 'quote' && l.by !== 'person' && l.score < MATCH_SURE;
  const err = showErrors && ((l.action === 'quote' || l.action === 'new') && !(l.unitPrice > 0));
  const sugIds = new Set(l.suggestions.map((s) => s.itemId));
  const others = d.itemList.filter((it) => !sugIds.has(it.id)).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const value = l.action === 'quote' ? l.itemId : l.action === 'new' ? '__new' : l.action === 'freight' ? '__freight' : l.action === 'skip' ? '__skip' : '';
  const label = (it) => {
    const elsewhere = (usedBy.get(it.id) || []).filter((g) => g.key !== l.key);
    const where = elsewhere.map((g) => g.n).join(' e ');
    const tag = !elsewhere.length ? '' : l.action === 'quote' && l.itemId === it.id ? ` (somado com a linha ${where})` : ` (na linha ${where})`;
    return `${it.name} — ${qtyLabel(it.qty ?? 1, it.unit || 'un')}${tag}`;
  };
  // a escolha passa pela pergunta de somar/trocar: a lista volta ao valor atual até decidir
  const pick = (e) => {
    const v = e.currentTarget.value;
    e.currentTarget.value = value;
    choose(l.key, v);
  };

  if (isDiscount) {
    return (
      <li class="iline is-info">
        <div class="iline__doc">
          <span class="iline__n">{n}</span>
          <span class="iline__desc">{l.desc || 'Desconto'}</span>
          <span class="iline__nums num">−{money(tot ?? l.docTotal)}</span>
        </div>
        <p class="iline__hint">Entra no desconto do documento.</p>
      </li>
    );
  }

  return (
    <li class={`iline is-${l.action} ${err ? 'has-error' : ''} ${l.action === 'skip' ? 'is-off' : ''}`}>
      <div class="iline__doc">
        <span class="iline__n">{n}</span>
        <div class="iline__descbox">
          <GrowArea
            class="iline__desc input"
            value={l.desc}
            placeholder="Descrição como está no documento"
            label={`Descrição do item ${n}`}
            onInput={(v) => update(l.key, { desc: v, newName: l.newName || tidyName(v) })}
          />
          {l.code && <span class="iline__code">cód. {l.code}</span>}
        </div>
        <div class="iline__nums">
          <NumInput class="iline__qty" value={l.qty} label={`Quantidade do item ${n}`} placeholder="qtd" onChange={(v) => update(l.key, { qty: v })} />
          <input class="input input--num iline__unit" value={l.unitRaw ?? l.unit ?? ''} placeholder="un" list="imp-units" aria-label={`Unidade do item ${n}`} onInput={(e) => update(l.key, { unitRaw: e.currentTarget.value, unit: e.currentTarget.value ? cleanUnit(e.currentTarget.value) : null })} />
          <span class="iline__op" aria-hidden="true">
            ×
          </span>
          <MoneyInput class="iline__price" value={l.unitPrice} label={`Preço unitário do item ${n}`} placeholder="preço" onChange={(v) => update(l.key, { unitPrice: v })} />
          <span class="iline__op iline__eq" aria-hidden="true">
            =
          </span>
          <span class="iline__total num">{tot != null ? money(tot) : '—'}</span>
        </div>
        <button class="icon-btn icon-btn--sm iline__del" aria-label={`Tirar a linha ${n}`} title="Tirar esta linha" onClick={remove}>
          <Icon i={Trash2} size={15} />
        </button>
      </div>

      {(l.check === 'fixed' || docTotalOff || l.alternatives || (l.check === 'partial' && !isFreight)) && (
        <div class="iline__checks">
          {l.check === 'fixed' && !l.edited && (
            <span class="imp-chip imp-chip--info">
              {l.docQty != null ? `quantidade corrigida (o documento parecia dizer ${num(l.docQty)})` : `preço corrigido pelo total (lido ${moneyLong(l.docUnitPrice)})`}
            </span>
          )}
          {docTotalOff && !l.alternatives && <span class="imp-chip imp-chip--warn">o documento diz {money(l.docTotal)} nesta linha</span>}
          {l.check === 'partial' && !l.edited && !isFreight && <span class="imp-chip imp-chip--warn">sem quantidade no documento</span>}
          {l.alternatives && (
            <span class="iline__alts">
              A conta não fecha. Qual é o certo?
              {l.alternatives.map((a, i) => (
                <button key={i} class="btn btn--sm" onClick={() => update(l.key, { qty: a.qty, unitPrice: a.unitPrice, alternatives: null, docTotal: null })}>
                  {qtyLabel(a.qty, l.unit || 'un')} a {moneyLong(a.unitPrice)}
                </button>
              ))}
            </span>
          )}
        </div>
      )}

      <div class="iline__map">
        <Icon i={CornerDownRight} size={16} class="iline__arrow" />
        {isFreight ? (
          <select class="select select--sm iline__select" value={value} onChange={pick} aria-label={`O que fazer com a linha ${n}`}>
            <option value="__freight">Frete — entra no frete da loja</option>
            <option value="__skip">Não usar</option>
          </select>
        ) : (
          <select class={`select select--sm iline__select ${l.action === 'pending' ? 'is-empty' : ''}`} value={value} onChange={pick} aria-label={`Material do orçamento para a linha ${n}`}>
            <option value="" disabled hidden>
              Escolha o material do orçamento…
            </option>
            {l.suggestions.length > 0 && (
              <optgroup label="Parecidos">
                {l.suggestions.map((s) => d.items[s.itemId] && <option key={s.itemId} value={s.itemId}>{label(d.items[s.itemId])}</option>)}
              </optgroup>
            )}
            {others.length > 0 && (
              <optgroup label={l.suggestions.length ? 'Outros materiais do orçamento' : 'Materiais do orçamento'}>
                {others.map((it) => (
                  <option key={it.id} value={it.id}>
                    {label(it)}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="Outra opção">
              <option value="__new">Adicionar como material novo</option>
              <option value="__skip">Não salvar este item</option>
            </optgroup>
          </select>
        )}
        {(l.action === 'quote' || l.action === 'new') && sp && (
          <span class="iline__save">
            <span class="iline__savelabel">cotação</span>
            <span class="iline__saveval">
              <strong class="num">{priceShow(sp.price)}</strong>/{unitShort((l.action === 'quote' ? item?.unit : l.unit) || 'un')}
            </span>
          </span>
        )}
      </div>

      {l.action === 'quote' && item && (
        <p class="iline__hint">
          {unsure && (
            <span class="imp-chip imp-chip--warn">
              <Icon i={TriangleAlert} size={13} />
              confira se é o mesmo material
            </span>
          )}
          {odd && (
            <span class="imp-chip imp-chip--warn">
              <Icon i={TriangleAlert} size={13} />
              bem diferente {otherPrices.length === 1 && prev ? 'do preço anterior' : 'dos outros preços deste material'} ({lo === hi ? priceShow(lo) : `${priceShow(lo)} a ${priceShow(hi)}`}): confira
            </span>
          )}
          {mates.length > 0 && sp && (
            <span class="imp-chip imp-chip--info">
              soma com a linha {mates.map((g) => g.n).join(' e ')}: {money(sp.total)}
              {sp.qty != null ? ` por ${qtyLabel(r2(sp.qty), item.unit || 'un')}` : ''}
            </span>
          )}
          {comp === 'auth' && <span class="imp-chip imp-chip--bad">acima do aprovado: precisa de autorização</span>}
          {comp === 'tol' && <span class="imp-chip imp-chip--warn">acima do aprovado, dentro da tolerância</span>}
          <span>Pedido no orçamento: {qtyLabel(item.qty ?? 1, item.unit || 'un')}</span>
          {prev && Number.isFinite(prev.price) && prev.price > 0 && (
            <span>
              {' '}
              · antes, desta loja: <span class="num">{moneyLong(prev.price)}</span>
            </span>
          )}
          {l.aiNote && <span> · {l.aiNote}</span>}
        </p>
      )}

      {l.action === 'quote' && sp?.exact && (
        <p class="iline__hint">
          <span class="imp-chip imp-chip--info">
            convertido: {priceShow(l.unitPrice)} por {unitShort(l.unit)} = {priceShow(sp.price)} por {unitShort(item.unit)}
          </span>
        </p>
      )}
      {l.action === 'quote' && sp?.conv && (
        <div class="iline__conv" role="group" aria-label="Como comparar o preço">
          <span class="iline__convlabel">
            Unidades diferentes ({unitShort(l.unit)} na loja, {unitShort(item.unit)} no orçamento). Como comparar:
          </span>
          <label class="imp-radio">
            <input type="radio" name={`conv-${l.key}`} checked={l.priceMode !== 'unit'} onChange={() => update(l.key, { priceMode: 'total' })} />
            <span>
              <b class="num">{priceShow(r4((tot / item.qty) * factor))}</b> por {unitShort(item.unit)}: o total da linha ({money(tot)}) dividido pelos {qtyLabel(item.qty, item.unit)} pedidos
            </span>
          </label>
          <label class="imp-radio">
            <input type="radio" name={`conv-${l.key}`} checked={l.priceMode === 'unit'} onChange={() => update(l.key, { priceMode: 'unit' })} />
            <span>
              <b class="num">{priceShow(r4(l.unitPrice * factor))}</b> por {unitShort(l.unit)}, como a loja escreveu
            </span>
          </label>
        </div>
      )}

      {l.action === 'new' && (
        <div class="iline__new">
          <label class="field">
            <span class="field__label">Nome do material novo</span>
            <input class="input" value={l.newName} maxLength={300} onInput={(e) => update(l.key, { newName: e.currentTarget.value })} />
          </label>
          <span class="iline__newqty">{qtyLabel(l.qty || 1, l.unit || 'un')}</span>
        </div>
      )}
      {l.action === 'pending' && (
        <div class="iline__quick">
          <button class="btn btn--sm" onClick={() => choose(l.key, '__new')}>
            <Icon i={Plus} size={14} />
            Material novo
          </button>
          <button class="btn btn--sm btn--ghost" onClick={() => choose(l.key, '__skip')}>
            Não salvar
          </button>
        </div>
      )}
      {err && <p class="iline__err">Informe o preço deste item ou marque para não salvar.</p>}
      {l.notes && l.action !== 'skip' && <p class="iline__hint">Obs.: {l.notes}</p>}
    </li>
  );
}

/* ----- dados do documento ----- */

function DetailsSection({ meta, setMeta, result }) {
  const set = (k, v) => setMeta((m) => ({ ...m, [k]: v }));
  const summary = [DOC_TYPES[meta.type] || 'Documento', meta.number && `nº ${meta.number}`, meta.date && brDate(meta.date), meta.validUntil && `válido até ${brDate(meta.validUntil)}`].filter(Boolean).join(' · ');
  return (
    <details class="imp-sec imp-details">
      <summary>
        <span class="imp-sec__title">Dados do documento</span>
        <span class="imp-details__sum">{summary}</span>
        <Icon i={ChevronDown} size={16} class="imp-details__chev" />
      </summary>
      <div class="imp-details__grid">
        <label class="field">
          <span class="field__label">Tipo</span>
          <select class="select" value={meta.type} onChange={(e) => set('type', e.currentTarget.value)}>
            {Object.entries(DOC_TYPES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label class="field">
          <span class="field__label">Número</span>
          <input class="input" value={meta.number || ''} maxLength={60} onInput={(e) => set('number', e.currentTarget.value)} />
        </label>
        <label class="field">
          <span class="field__label">Data</span>
          <input class="input" type="date" value={meta.date || ''} onInput={(e) => set('date', e.currentTarget.value || null)} />
        </label>
        <label class="field">
          <span class="field__label">Válido até</span>
          <input class="input" type="date" value={meta.validUntil || ''} onInput={(e) => set('validUntil', e.currentTarget.value || null)} />
        </label>
        <label class="field imp-details__wide">
          <span class="field__label">Pagamento</span>
          <input class="input" value={meta.payment || ''} maxLength={200} onInput={(e) => set('payment', e.currentTarget.value)} />
        </label>
        <label class="field imp-details__wide">
          <span class="field__label">Entrega</span>
          <input class="input" value={meta.delivery || ''} maxLength={200} onInput={(e) => set('delivery', e.currentTarget.value)} />
        </label>
      </div>
      {result.notes.length > 0 && (
        <ul class="imp-details__notes">
          {result.notes.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ul>
      )}
    </details>
  );
}

/* ----- o documento original ao lado ----- */

const isAndroid = () => /Android/i.test(navigator.userAgent);

export function DocPane({ parts }) {
  const [i, setI] = useState(0);
  const [zoom, setZoom] = useState(false);
  const p = parts[Math.min(i, parts.length - 1)];
  if (!p) return null;
  return (
    <div class="docpane">
      {parts.length > 1 && (
        <div class="docpane__tabs" role="tablist" aria-label="Arquivos">
          {parts.map((x, k) => (
            <button key={k} role="tab" aria-selected={k === i} class={`docpane__tab ${k === i ? 'is-on' : ''}`} onClick={() => setI(k)}>
              {k + 1}
            </button>
          ))}
        </div>
      )}
      {p.kind === 'image' && p.previewUrl && (
        <button class={`docpane__img ${zoom ? 'is-zoom' : ''}`} onClick={() => setZoom(!zoom)} aria-label={zoom ? 'Diminuir a imagem' : 'Ampliar a imagem'}>
          <img src={p.previewUrl} alt={`Documento: ${p.name}`} />
          <span class="docpane__zoom" aria-hidden="true">
            <Icon i={zoom ? ZoomOut : ZoomIn} size={15} />
            {zoom ? 'Diminuir' : 'Ampliar'}
          </span>
        </button>
      )}
      {p.kind === 'image' && !p.previewUrl && <p class="docpane__none">Este navegador não mostra esse tipo de imagem, mas a leitura funciona.</p>}
      {p.kind === 'pdf' &&
        (isAndroid() ? (
          <div class="docpane__none">
            <Icon i={FileText} size={28} />
            <p>{p.name}</p>
            <a class="btn" href={p.previewUrl} target="_blank" rel="noopener">
              <Icon i={ExternalLink} size={16} />
              Abrir o PDF
            </a>
          </div>
        ) : (
          <iframe class="docpane__pdf" src={`${p.previewUrl}#navpanes=0&view=FitH`} title={`Documento: ${p.name}`} />
        ))}
      {p.kind === 'text' && <pre class="docpane__text">{p.text}</pre>}
    </div>
  );
}

/* ----- campos ----- */

/** Texto de uma linha que quebra e cresce quando a descrição é comprida. */
function GrowArea({ value, onInput, label, placeholder, class: cls = '' }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    if (ref.current) autoGrow(ref.current);
  }, [value]);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    let w = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth !== w) {
        w = el.clientWidth;
        autoGrow(el);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <textarea
      ref={ref}
      rows={1}
      class={cls}
      value={value}
      placeholder={placeholder}
      aria-label={label}
      onInput={(e) => onInput(e.currentTarget.value.replace(/\n/g, ' '))}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
    />
  );
}


function NumInput({ value, onChange, label, placeholder, class: cls = '' }) {
  const fmt = (v) => (v == null || !Number.isFinite(v) ? '' : num(v));
  const [text, setText] = useState(fmt(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(fmt(value));
  }, [value]);
  return (
    <input
      class={`input input--num ${cls}`}
      inputMode="decimal"
      aria-label={label}
      placeholder={placeholder}
      value={text}
      onFocus={(e) => {
        focused.current = true;
        e.currentTarget.select();
      }}
      onInput={(e) => setText(e.currentTarget.value)}
      onBlur={() => {
        focused.current = false;
        if (text === fmt(value)) return;
        const v = parseNumber(text);
        onChange(v != null && v > 0 ? v : null);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
    />
  );
}

function MoneyInput({ value, onChange, label, placeholder, id, class: cls = '' }) {
  const [text, setText] = useState(priceInput(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(priceInput(value));
  }, [value]);
  return (
    <span class={`moneyin ${cls}`}>
      <span class="moneyin__pre" aria-hidden="true">
        R$
      </span>
      <input
        id={id}
        class="input input--num"
        inputMode="decimal"
        aria-label={label}
        placeholder={placeholder}
        value={text}
        onFocus={(e) => {
          focused.current = true;
          e.currentTarget.select();
        }}
        onInput={(e) => setText(e.currentTarget.value)}
        onBlur={() => {
          focused.current = false;
          if (text === priceInput(value)) return;
          const v = parseNumber(text);
          onChange(v != null && v >= 0 ? v : null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
    </span>
  );
}

export function UnitList() {
  return (
    <datalist id="imp-units">
      {[...UNIT_SUGGESTIONS, 'm³', 'milheiro', 'barra'].map((u) => (
        <option key={u} value={u} />
      ))}
    </datalist>
  );
}

/* ---------------- documentos já lidos ---------------- */

/** Abre um arquivo guardado numa aba nova (a aba abre na hora, para o navegador não bloquear). */
export function openStoredFile(session, file) {
  const w = window.open('', '_blank');
  if (w) {
    try {
      w.document.title = file.name || 'Documento';
      w.document.body.style.font = '15px system-ui, sans-serif';
      w.document.body.textContent = 'Abrindo o documento…';
    } catch {
      /* ignore */
    }
  }
  session.actions
    .fileUrl(file.path)
    .then((url) => {
      if (w) {
        w.opener = null;
        w.location.href = url;
      } else window.open(url, '_blank', 'noopener');
    })
    .catch((err) => {
      console.error(err);
      w?.close();
      toast(err?.code === 'storage/object-not-found' ? 'O arquivo original não está mais guardado.' : 'Não deu para abrir o arquivo agora.', { tone: 'bad' });
    });
}

const docTitle = (rec) => [DOC_TYPES[rec?.type] || 'Documento', rec?.number && `nº ${rec.number}`].filter(Boolean).join(' ');

/** Na cotação: de qual documento o preço veio (e o arquivo original, se guardado). */
export function DocSource({ quote, d }) {
  const { session } = useBoard();
  const rec = d.docs[quote.docId];
  const file = rec?.files?.[0];
  return (
    <p class="qcard__doc">
      <Icon i={FileText} size={14} />
      <span>
        {rec ? docTitle(rec) : 'Documento lido'}
        {quote.docDesc ? `: “${quote.docDesc}”` : ''}
        {Number.isFinite(quote.docQty) && quote.docUnit ? ` (${num(quote.docQty)} ${quote.docUnit})` : ''}
      </span>
      {file && (
        <button class="qcard__doclink" onClick={() => openStoredFile(session, file)}>
          ver original
        </button>
      )}
    </p>
  );
}

export function DocsDialog() {
  const { ui, session } = useBoard();
  const open = useStore(ui, (s) => s.docs);
  const d = useDerived();
  const close = () => ui.set({ docs: false });
  const remove = async (rec) => {
    const n = d.quoteList.filter((q) => q.docId === rec.id).length;
    const ok = await confirmAction({
      title: 'Apagar este documento?',
      message: n
        ? `${n === 1 ? 'O preço que veio dele sai' : `Os ${n} preços que vieram dele saem`} das cotações deste orçamento, e o arquivo original deixa de ser guardado. Os materiais continuam.`
        : 'Ele sai da lista de documentos lidos e o arquivo original deixa de ser guardado.',
      confirm: n ? 'Apagar documento e preços' : 'Apagar documento',
      danger: true,
    });
    if (!ok) return;
    const undo = session.actions.deleteDocRecord(rec.id);
    toast(n ? `Documento e ${n === 1 ? '1 preço apagados' : `${n} preços apagados`}` : 'Documento apagado', { action: { label: 'Desfazer', fn: undo }, duration: 9000 });
  };
  return (
    <Dialog open={!!open} onClose={close} title="Documentos lidos neste orçamento" size="lg">
      {!d.docList.length ? (
        <p class="dialog__text">Nenhum documento lido ainda. Use “Ler orçamento da loja” para trazer os preços de um PDF ou de uma foto.</p>
      ) : (
        <ul class="doclist">
          {d.docList.map((rec) => {
            const sup = d.suppliers[rec.supplierId];
            const saved = (rec.lines || []).filter((l) => l.action === 'quote' || l.action === 'new').length;
            return (
              <li key={rec.id} class="doclist__item">
                <div class="doclist__main">
                  <strong class="doclist__sup">{sup?.name || 'Loja excluída'}</strong>
                  <span class="doclist__title">
                    {docTitle(rec)}
                    {rec.date ? ` · ${brDate(rec.date)}` : ''}
                    {rec.validUntil ? ` · válido até ${brDate(rec.validUntil)}` : ''}
                  </span>
                  <span class="doclist__meta">
                    {plural(saved, 'preço salvo', 'preços salvos')}
                    {Number.isFinite(rec.total) ? ` · total ${money(rec.total)}` : ''}
                    {Number.isFinite(rec.freight) ? ` · frete ${money(rec.freight)}` : ''}
                    {rec.payment ? ` · pagamento: ${rec.payment}` : ''}
                  </span>
                  <span class="doclist__by">
                    Lido por {rec.createdBy || 'alguém'}
                    {rec.createdAt ? ` em ${dateStr(rec.createdAt)}` : ''}
                  </span>
                </div>
                <div class="doclist__actions">
                  {(rec.files || []).map((f, i) => (
                    <button key={f.path} class="btn btn--sm" onClick={() => openStoredFile(session, f)}>
                      <Icon i={ExternalLink} size={15} />
                      {rec.files.length > 1 ? `Original ${i + 1}` : 'Ver original'}
                    </button>
                  ))}
                  <button class="icon-btn icon-btn--sm" aria-label="Apagar documento" title="Apagar documento" onClick={() => remove(rec)}>
                    <Icon i={Trash2} size={16} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Dialog>
  );
}
