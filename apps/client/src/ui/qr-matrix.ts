import QRCode from 'qrcode';

/** QR module matrix for `text`, rows of columns (error correction H, so the Bloop badge in the middle stays readable). */
export function qrModules(text: string): boolean[][] {
  const q = QRCode.create(text, { errorCorrectionLevel: 'H' });
  const n = q.modules.size;
  const d = q.modules.data;
  return Array.from({ length: n }, (_, j) => Array.from({ length: n }, (_, i) => Boolean(d[j * n + i])));
}
