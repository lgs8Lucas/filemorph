import type { Block } from '../pdf';
import { escapeXml } from '../../../lib/util';

export function blocksToXhtml(blocks: Block[]): string {
  return blocks
    .map((b) =>
      b.kind === 'heading'
        ? `<h${b.level}>${escapeXml(b.text)}</h${b.level}>`
        : `<p>${escapeXml(b.text)}</p>`,
    )
    .join('\n');
}

export const READING_CSS = `body { font-family: Georgia, 'Times New Roman', serif; line-height: 1.6; margin: 0 5%; }
h1, h2, h3 { font-family: system-ui, sans-serif; line-height: 1.25; margin: 1.5em 0 0.6em; }
p { margin: 0 0 0.9em; text-align: justify; }
img { max-width: 100%; }
.page-img { display: block; margin: 0 auto; max-width: 100%; max-height: 100vh; }
.page-break { border: 0; border-top: 1px dashed #ccc; margin: 2em 0; }`;
