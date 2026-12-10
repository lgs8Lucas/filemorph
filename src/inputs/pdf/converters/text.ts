import JSZip from 'jszip';
import type { Block, Figure } from '../pdf';
import { blobToDataUrl, escapeXml } from '../../../lib/util';
import { blocksToXhtml, blockText, READING_CSS } from './markup';
import type { ConvertContext, ConvertResult } from './types';

export async function toTxt(ctx: ConvertContext): Promise<ConvertResult> {
  const doc = await ctx.getText();
  const text = doc.pages
    .flatMap((p) => p.blocks.map(blockText))
    .filter(Boolean)
    .join('\n\n');
  return { blob: new Blob([text], { type: 'text/plain;charset=utf-8' }), fileName: `${ctx.fileBase}.txt` };
}

const escapeMd = (s: string) => s.replace(/([\\`*_[\]#<>|])/g, '\\$1').replace(/^(\d+)\. /, '$1\\. ').replace(/^([-+]) /, '\\$1 ');

function blockToMd(b: Block, src: (f: Figure) => string): string {
  if (b.kind === 'heading') return `${'#'.repeat(b.level)} ${escapeMd(b.text)}`;
  if (b.kind === 'figure') {
    const img = `![${escapeMd(b.caption ?? '')}](${src(b)})`;
    return b.caption ? `${img}\n\n*${escapeMd(b.caption)}*` : img;
  }
  return escapeMd(b.text);
}

/** Markdown; when the document has pictures, a ZIP with the .md and an images folder. */
export async function toMarkdown(ctx: ConvertContext): Promise<ConvertResult> {
  const doc = await ctx.getText();
  const figures: Figure[] = [];
  const src = (f: Figure) => {
    figures.push(f);
    return `images/figure-${figures.length}.jpg`;
  };
  const header = `# ${escapeMd(ctx.options.title)}\n\n${ctx.options.author ? `*${escapeMd(ctx.options.author)}*\n\n` : ''}`;
  const md = header + doc.pages.flatMap((p) => p.blocks.map((b) => blockToMd(b, src))).join('\n\n') + '\n';

  if (!figures.length) {
    return { blob: new Blob([md], { type: 'text/markdown;charset=utf-8' }), fileName: `${ctx.fileBase}.md` };
  }
  const zip = new JSZip();
  zip.file(`${ctx.fileBase}.md`, md);
  figures.forEach((f, i) => zip.file(`images/figure-${i + 1}.jpg`, f.image));
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  return { blob, fileName: `${ctx.fileBase}-markdown.zip` };
}

/** A single self-contained HTML file: pictures are embedded as data URLs. */
export async function toHtml(ctx: ConvertContext): Promise<ConvertResult> {
  const doc = await ctx.getText();
  const urls = new Map<Figure, string>();
  for (const p of doc.pages) for (const b of p.blocks) if (b.kind === 'figure') urls.set(b, await blobToDataUrl(b.image));

  const body = doc.pages
    .map((p) => `<section id="page-${p.number}">\n${blocksToXhtml(p.blocks, (f) => urls.get(f)!)}\n</section>`)
    .join('\n<hr class="page-break"/>\n');
  const html = `<!DOCTYPE html>
<html lang="${escapeXml(doc.language)}">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${escapeXml(ctx.options.title)}</title>
${ctx.options.author ? `<meta name="author" content="${escapeXml(ctx.options.author)}"/>` : ''}
<style>${READING_CSS}\nbody { max-width: 46em; margin: 2em auto; padding: 0 1em; }</style>
</head>
<body>
${body}
</body>
</html>`;
  return { blob: new Blob([html], { type: 'text/html;charset=utf-8' }), fileName: `${ctx.fileBase}.html` };
}
