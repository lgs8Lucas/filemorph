import { AlignmentType, Document, HeadingLevel, ImageRun, Packer, Paragraph, TextRun } from 'docx';
import { figureWidth } from './markup';
import type { ConvertContext, ConvertResult } from './types';

const LEVELS = { 1: HeadingLevel.HEADING_1, 2: HeadingLevel.HEADING_2, 3: HeadingLevel.HEADING_3 } as const;

/** Usable width of an A4/Letter page with default margins, in pixels at 96 dpi. */
const TEXT_WIDTH_PX = 600;

export async function toDocx(ctx: ConvertContext): Promise<ConvertResult> {
  const doc = await ctx.getText();
  const children: Paragraph[] = [];
  for (const [i, page] of doc.pages.entries()) {
    for (const [j, b] of page.blocks.entries()) {
      const pageBreakBefore = i > 0 && j === 0;
      if (b.kind === 'heading') {
        children.push(new Paragraph({ heading: LEVELS[b.level], text: b.text, pageBreakBefore }));
      } else if (b.kind === 'paragraph') {
        children.push(new Paragraph({ children: [new TextRun(b.text)], spacing: { after: 160 }, pageBreakBefore }));
      } else {
        const width = Math.round((TEXT_WIDTH_PX * figureWidth(b)) / 100);
        const height = Math.round((width * b.height) / b.width);
        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            pageBreakBefore,
            children: [new ImageRun({ type: 'jpg', data: await b.image.arrayBuffer(), transformation: { width, height } })],
          }),
        );
        if (b.caption) {
          children.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { after: 240 },
              children: [new TextRun({ text: b.caption, italics: true })],
            }),
          );
        }
      }
    }
    ctx.onProgress(i + 1, doc.pages.length);
  }

  const file = new Document({
    title: ctx.options.title,
    creator: ctx.options.author || undefined,
    sections: [{ children }],
  });
  const blob = await Packer.toBlob(file);
  return { blob, fileName: `${ctx.fileBase}.docx` };
}
