// Quadros abertos neste aparelho (só aqui: nada disso vai para o servidor).
const KEY = 'orc:boards';
const valid = (b) => b && typeof b.id === 'string' && /^[A-Za-z0-9]{20,40}$/.test(b.id);

function read() {
  let arr = [];
  try {
    arr = JSON.parse(localStorage.getItem(KEY) || '[]');
  } catch {
    arr = [];
  }
  if (!Array.isArray(arr)) arr = [];
  // versões antigas guardavam só o último quadro aberto
  try {
    const last = localStorage.getItem('orc:lastBoard');
    if (last) {
      if (!arr.some((b) => b?.id === last)) arr.push({ id: last, title: '', at: 0 });
      localStorage.removeItem('orc:lastBoard');
      localStorage.setItem(KEY, JSON.stringify(arr));
    }
  } catch {
    /* ignore */
  }
  return arr.filter(valid);
}
function write(arr) {
  try {
    localStorage.setItem(KEY, JSON.stringify(arr.slice(0, 30)));
  } catch {
    /* ignore */
  }
}

export const myBoards = {
  /** Do mais recente para o mais antigo. */
  list() {
    return read().sort((a, b) => (b.at || 0) - (a.at || 0));
  },
  touch(id, title) {
    const arr = read();
    const prev = arr.find((b) => b.id === id);
    const next = { id, title: (title || prev?.title || '').slice(0, 120), at: Date.now() };
    write([next, ...arr.filter((b) => b.id !== id)]);
  },
  forget(id) {
    write(read().filter((b) => b.id !== id));
  },
};
