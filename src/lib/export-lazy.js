// Carrega o gerador de Excel só quando alguém clica em "Exportar".
export async function exportExcel(d, title) {
  const mod = await import('./export.js');
  return mod.exportExcel(d, title);
}

export async function exportGeneral(w, title) {
  const mod = await import('./export.js');
  return mod.exportGeneral(w, title);
}
