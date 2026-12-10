import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import type { ConvertContext, ConvertResult } from './types';

const LEVELS = { 1: HeadingLevel.HEADING_1, 2: HeadingLevel.HEADING_2, 3: HeadingLevel.HEADING_3 } as const;

export async function toDocx(ctx: ConvertContext): Promise<ConvertResult> {
  const doc = await ctx.getText();
  const children: Paragraph[] = [];
  doc.pages.forEach((page, i) => {
    page.blocks.forEach((b, j) => {
      const pageBreakBefore = i > 0 && j === 0;
      children.push(
        b.kind === 'heading'
          ? new Paragraph({ heading: LEVELS[b.level], text: b.text, pageBreakBefore })
          : new Paragraph({ children: [new TextRun(b.text)], spacing: { after: 160 }, pageBreakBefore }),
      );
    });
    ctx.onProgress(i + 1, doc.pages.length);
  });

  const file = new Document({
    title: ctx.options.title,
    creator: ctx.options.author || undefined,
    sections: [{ children }],
  });
  const blob = await Packer.toBlob(file);
  return { blob, fileName: `${ctx.fileBase}.docx` };
}
