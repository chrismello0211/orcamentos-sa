// Carrega o gerador de Excel só quando alguém clica em "Exportar Excel".
export async function exportExcel(d, title) {
  const mod = await import('./export.js');
  return mod.exportExcel(d, title);
}
