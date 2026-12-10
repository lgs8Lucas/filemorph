import type { Block, ExtractedDocument } from './pdf';

export interface Chapter {
  title: string;
  blocks: Block[];
}

const PAGES_PER_CHUNK = 10;

/**
 * Split extracted content into chapters: on the highest heading level that
 * appears more than once, or in fixed page ranges when the PDF has no headings.
 */
export function splitChapters(doc: ExtractedDocument, rangeLabel: (from: number, to: number) => string): Chapter[] {
  const all = doc.pages.flatMap((p) => p.blocks);
  const counts = [1, 2, 3].map((lvl) => all.filter((b) => b.kind === 'heading' && b.level === lvl).length);
  const splitLevel = counts.findIndex((c) => c >= 2) + 1;

  if (splitLevel > 0) {
    const chapters: Chapter[] = [];
    let current: Chapter = { title: doc.title, blocks: [] };
    for (const b of all) {
      if (b.kind === 'heading' && b.level === splitLevel) {
        if (current.blocks.length) chapters.push(current);
        current = { title: b.text, blocks: [b] };
      } else current.blocks.push(b);
    }
    if (current.blocks.length) chapters.push(current);
    return chapters;
  }

  const chapters: Chapter[] = [];
  for (let i = 0; i < doc.pages.length; i += PAGES_PER_CHUNK) {
    const slice = doc.pages.slice(i, i + PAGES_PER_CHUNK);
    chapters.push({
      title: rangeLabel(slice[0].number, slice[slice.length - 1].number),
      blocks: slice.flatMap((p) => p.blocks),
    });
  }
  return chapters;
}
