/**
 * Compresses large uploaded receipt / business card images client-side so
 * mobile camera shots never exceed Express JSON body limits or bloat SQLite.
 * Non-image files (e.g., PDF) are returned as plain data URLs unchanged.
 */
export async function readAndCompressFileDataUrl(file: File, maxDim = 1280, quality = 0.78): Promise<string> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('خواندن فایل ناموفق بود'));
    };
    reader.onerror = () => reject(new Error('خطا در خواندن فایل'));
    reader.readAsDataURL(file);
  });

  if (!file.type.startsWith('image/')) {
    return rawUrl;
  }

  return await new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(rawUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const compressed = canvas.toDataURL('image/jpeg', quality);
      resolve(compressed.length < rawUrl.length ? compressed : rawUrl);
    };
    img.onerror = () => resolve(rawUrl);
    img.src = rawUrl;
  });
}
