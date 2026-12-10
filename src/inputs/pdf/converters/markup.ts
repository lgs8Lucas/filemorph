import type { Block, Figure } from '../pdf';
import { escapeXml } from '../../../lib/util';

/** Width of a figure as a percentage of the text column, keeping its size on the page. */
export function figureWidth(f: Figure): number {
  // Pages have margins: the text column is roughly 75% of the page width.
  return Math.min(100, Math.round((f.widthRatio / 0.75) * 100));
}

export function figureToXhtml(f: Figure, src: string): string {
  const caption = f.caption ? `\n<figcaption>${escapeXml(f.caption)}</figcaption>` : '';
  return `<figure style="width: ${figureWidth(f)}%"><img src="${src}" alt="${escapeXml(f.caption ?? '')}" width="${f.width}" height="${f.height}"/>${caption}</figure>`;
}

/**
 * Render blocks as XHTML. `src` maps each figure to the URL of its image
 * (a file inside an EPUB, or a data URL in a standalone HTML page).
 */
export function blocksToXhtml(blocks: Block[], src: (f: Figure) => string): string {
  return blocks
    .map((b) => {
      if (b.kind === 'heading') return `<h${b.level}>${escapeXml(b.text)}</h${b.level}>`;
      if (b.kind === 'figure') return figureToXhtml(b, src(b));
      return `<p>${escapeXml(b.text)}</p>`;
    })
    .join('\n');
}

/** Plain-text content of a block (captions for figures). */
export function blockText(b: Block): string {
  return b.kind === 'figure' ? (b.caption ?? '') : b.text;
}

export const READING_CSS = `body { font-family: Georgia, 'Times New Roman', serif; line-height: 1.6; margin: 0 5%; }
h1, h2, h3 { font-family: system-ui, sans-serif; line-height: 1.25; margin: 1.5em 0 0.6em; }
p { margin: 0 0 0.9em; text-align: justify; }
figure { margin: 1.5em auto; max-width: 100%; text-align: center; page-break-inside: avoid; break-inside: avoid; }
figure img { display: block; width: 100%; height: auto; margin: 0 auto; }
figcaption { font-style: italic; font-size: 0.9em; margin-top: 0.5em; }
.page-img { display: block; margin: 0 auto; max-width: 100%; max-height: 100vh; }
.page-break { border: 0; border-top: 1px dashed #ccc; margin: 2em 0; }`;
