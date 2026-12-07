// Reduz uma imagem (arquivo ou colada) para um logotipo leve, guardado como data URL.
// PNG mantém transparência; se ficar pesado, vira JPEG com fundo branco.

export function imageToLogo(file, max = 160) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) {
      reject(new Error('not-image'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const nw = img.naturalWidth || max;
        const nh = img.naturalHeight || max;
        const scale = Math.min(1, max / Math.max(nw, nh));
        const w = Math.max(1, Math.round(nw * scale));
        const h = Math.max(1, Math.round(nh * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);
        let data = canvas.toDataURL('image/png');
        if (data.length > 90000) {
          const c2 = document.createElement('canvas');
          c2.width = w;
          c2.height = h;
          const x = c2.getContext('2d');
          x.fillStyle = '#fff';
          x.fillRect(0, 0, w, h);
          x.drawImage(img, 0, 0, w, h);
          data = c2.toDataURL('image/jpeg', 0.86);
        }
        resolve(data);
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('load'));
    };
    img.src = url;
  });
}

/** Primeiro arquivo de imagem de um evento de colar ou soltar. */
export function imageFromTransfer(dt) {
  if (!dt) return null;
  for (const f of dt.files || []) if (/^image\//.test(f.type)) return f;
  for (const item of dt.items || []) {
    if (item.kind === 'file' && /^image\//.test(item.type)) {
      const f = item.getAsFile();
      if (f) return f;
    }
  }
  return null;
}
