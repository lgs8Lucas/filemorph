import type { ConvertContext, ConvertResult, FormatId } from './types';

/** Converters are loaded on demand to keep the initial bundle small. */
export async function convert(format: FormatId, ctx: ConvertContext): Promise<ConvertResult> {
  switch (format) {
    case 'epub':
      return (await import('./epub')).toEpub(ctx);
    case 'docx':
      return (await import('./docx')).toDocx(ctx);
    case 'html':
      return (await import('./text')).toHtml(ctx);
    case 'md':
      return (await import('./text')).toMarkdown(ctx);
    case 'txt':
      return (await import('./text')).toTxt(ctx);
    case 'png':
    case 'jpg':
      return (await import('./images')).toImages(ctx, format);
  }
}

