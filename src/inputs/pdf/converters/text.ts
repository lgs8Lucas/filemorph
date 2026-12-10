import type { Block } from '../pdf';
import { escapeXml } from '../../../lib/util';
import { blocksToXhtml, READING_CSS } from './markup';
import type { ConvertContext, ConvertResult } from './types';

export async function toTxt(ctx: ConvertContext): Promise<ConvertResult> {
  const doc = await ctx.getText();
  const text = doc.pages.flatMap((p) => p.blocks.map((b) => b.text)).join('\n\n');
  return { blob: new Blob([text], { type: 'text/plain;charset=utf-8' }), fileName: `${ctx.fileBase}.txt` };
}

const escapeMd = (s: string) => s.replace(/([\\`*_[\]#<>|])/g, '\\$1').replace(/^(\d+)\. /, '$1\\. ').replace(/^([-+]) /, '\\$1 ');

function blockToMd(b: Block): string {
  return b.kind === 'heading' ? `${'#'.repeat(b.level)} ${escapeMd(b.text)}` : escapeMd(b.text);
}

export async function toMarkdown(ctx: ConvertContext): Promise<ConvertResult> {
  const doc = await ctx.getText();
  const header = `# ${escapeMd(ctx.options.title)}\n\n${ctx.options.author ? `*${escapeMd(ctx.options.author)}*\n\n` : ''}`;
  const md = header + doc.pages.flatMap((p) => p.blocks.map(blockToMd)).join('\n\n') + '\n';
  return { blob: new Blob([md], { type: 'text/markdown;charset=utf-8' }), fileName: `${ctx.fileBase}.md` };
}

export async function toHtml(ctx: ConvertContext): Promise<ConvertResult> {
  const doc = await ctx.getText();
  const body = doc.pages
    .map((p) => `<section id="page-${p.number}">\n${blocksToXhtml(p.blocks)}\n</section>`)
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
