// Endereços dentro do app (ficam depois do # para não irem ao servidor).
export const tabHref = (boardId, view) => `#/${boardId}${view && view !== 'orcamentos' ? `/${view}` : ''}`;
export const budgetHref = (boardId, budgetId, sub) => `#/${boardId}/o/${budgetId}${sub === 'where' ? '/onde-comprar' : ''}`;
