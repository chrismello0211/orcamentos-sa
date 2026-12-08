// Carrega o gerador de Excel só quando alguém clica em "Exportar".
import { lazy, safeReload } from './update.js';
import { toast } from '../ui/kit.jsx';

const staleHelp = () =>
  toast('O app foi atualizado enquanto esta aba estava aberta. Recarregue para exportar (nada se perde).', {
    duration: 12000,
    action: { label: 'Recarregar', fn: () => safeReload() },
  });

async function load() {
  try {
    return await lazy(() => import('./export.js'));
  } catch (err) {
    if (err?.code === 'stale') {
      staleHelp();
      return null;
    }
    throw err;
  }
}

export async function exportExcel(d, title) {
  const mod = await load();
  return mod?.exportExcel(d, title);
}

export async function exportGeneral(w, title) {
  const mod = await load();
  return mod?.exportGeneral(w, title);
}
