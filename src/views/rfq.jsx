// "Lista em PDF para as lojas": o pedido de orçamento que vai para quem não tem acesso ao quadro.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { useBoard, useDerived } from '../ctx.js';
import { useStore } from '../data/store.js';
import { Dialog, Icon, Segmented, toast } from '../ui/kit.jsx';
import { plural } from '../lib/format.js';
import { lazy, safeReload } from '../lib/update.js';
import { Download, Send, FileText } from 'lucide';

async function loadPdf() {
  try {
    return await lazy(() => import('../lib/rfq-pdf.js'));
  } catch (err) {
    if (err?.code === 'stale') {
      toast('O app foi atualizado enquanto esta aba estava aberta. Recarregue para gerar o PDF (nada se perde).', {
        duration: 12000,
        action: { label: 'Recarregar', fn: () => safeReload() },
      });
      return null;
    }
    throw err;
  }
}

function download(file) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function RfqDialog() {
  const { ui, me } = useBoard();
  const open = useStore(ui, (s) => s.rfq);
  const d = useDerived();
  const close = () => ui.set({ rfq: false });
  const [which, setWhich] = useState('all');
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');

  const pending = useMemo(() => d.itemList.filter((it) => !it.bought), [d.itemList]);
  const missing = useMemo(() => pending.filter((it) => ['none', 'one'].includes(d.status.get(it.id))), [pending, d.status]);
  const items = which === 'missing' ? missing : pending;
  const bought = d.itemList.length - pending.length;
  const title = d.budget?.name || '';

  useEffect(() => {
    if (!open) return;
    if (!missing.length && which === 'missing') setWhich('all');
  }, [open, missing.length]);

  // O PDF fica pronto antes do clique: o celular só deixa compartilhar logo depois de um toque.
  useEffect(() => {
    if (!open || !items.length) return;
    let alive = true;
    setFile(null);
    setError('');
    loadPdf()
      .then((mod) => {
        if (!mod || !alive) return;
        const blob = mod.buildRfqPdf(items, { title, by: me?.name || '' });
        setFile(new File([blob], mod.rfqFileName(title), { type: 'application/pdf' }));
      })
      .catch((err) => {
        console.warn('[orçamentos] pdf', err);
        if (alive) setError('Não deu para gerar o PDF. Recarregue a página e tente de novo.');
      });
    return () => {
      alive = false;
    };
  }, [open, items, title, me?.name]);

  if (!open) return null;
  const canShare = !!(file && navigator.canShare?.({ files: [file] }));
  const share = async () => {
    try {
      await navigator.share({ files: [file], title: file.name.replace(/\.pdf$/, '') });
    } catch (err) {
      if (err?.name !== 'AbortError') download(file);
    }
  };

  return (
    <Dialog open onClose={close} title="Lista em PDF para as lojas" size="md">
      <p class="dialog__text">
        Um pedido de orçamento com os materiais e as quantidades, para mandar às lojas. Vai sem preços de outras lojas, sem valores aprovados e sem o link do quadro.
      </p>
      {missing.length > 0 && missing.length < pending.length && (
        <div class="rfq__which">
          <span class="rfq__label">Quais materiais</span>
          <Segmented
            label="Quais materiais"
            value={which}
            onChange={setWhich}
            options={[
              { value: 'all', label: `Todos (${pending.length})` },
              { value: 'missing', label: `Só os que faltam cotar (${missing.length})` },
            ]}
          />
        </div>
      )}
      <div class="rfq__file">
        <Icon i={FileText} size={22} />
        <span>
          <strong>{file ? file.name : 'Preparando o PDF…'}</strong>
          <span class="muted">
            {plural(items.length, 'material', 'materiais')}
            {bought > 0 && ` (${plural(bought, 'já comprado fica', 'já comprados ficam')} de fora)`}
          </span>
        </span>
      </div>
      {!items.length && <p class="dialog__text">Não há materiais para pedir: todos já foram comprados.</p>}
      {error && (
        <p class="qform__error" role="alert">
          {error}
        </p>
      )}
      <div class="rfq__actions">
        {canShare && (
          <button class="btn btn--primary" data-autofocus onClick={share}>
            <Icon i={Send} size={17} />
            Enviar o PDF
          </button>
        )}
        <button class={`btn ${canShare ? '' : 'btn--primary'}`} disabled={!file} onClick={() => download(file)}>
          <Icon i={Download} size={17} />
          Baixar PDF
        </button>
      </div>
      <p class="field__hint">
        {canShare ? '“Enviar o PDF” abre as opções do aparelho (WhatsApp, e-mail…).' : 'Depois de baixar, é só anexar o arquivo no WhatsApp ou no e-mail da loja.'} Quando a loja responder, use “Ler orçamento da loja” para lançar os preços.
      </p>
    </Dialog>
  );
}
