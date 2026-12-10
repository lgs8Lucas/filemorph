import JSZip from 'jszip';
import { renderPage } from '../pdf';
import type { ConvertContext, ConvertResult } from './types';

export async function toImages(ctx: ConvertContext, kind: 'png' | 'jpg'): Promise<ConvertResult> {
  const type = kind === 'png' ? 'image/png' : 'image/jpeg';
  const { pdf } = ctx;
  const pad = String(pdf.numPages).length;

  if (pdf.numPages === 1) {
    const { blob } = await renderPage(pdf, 1, { maxWidth: ctx.options.imageWidth, type, quality: 0.9 });
    ctx.onProgress(1, 1);
    return { blob, fileName: `${ctx.fileBase}.${kind}` };
  }

  const zip = new JSZip();
  for (let n = 1; n <= pdf.numPages; n++) {
    const { blob } = await renderPage(pdf, n, { maxWidth: ctx.options.imageWidth, type, quality: 0.9 });
    zip.file(`${ctx.fileBase}-${String(n).padStart(pad, '0')}.${kind}`, blob);
    ctx.onProgress(n, pdf.numPages);
  }
  const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
  return { blob, fileName: `${ctx.fileBase}-${kind}.zip` };
}
