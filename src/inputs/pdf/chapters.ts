import type { Block, ExtractedDocument } from './pdf';

export interface Chapter {
  title: string;
  blocks: Block[];
}

const PAGES_PER_CHUNK = 10;

/**
 * Split extracted content into chapters: on the highest heading level that
 * appears at least three times (a title page repeated twice is not a chapter
 * structure), else twice, or in fixed page ranges when there are no headings.
 */
export function splitChapters(doc: ExtractedDocument, rangeLabel: (from: number, to: number) => string): Chapter[] {
  const all = doc.pages.flatMap((p) => p.blocks);
  const counts = [1, 2, 3].map((lvl) => all.filter((b) => b.kind === 'heading' && b.level === lvl).length);
  const at = (min: number) => counts.findIndex((c) => c >= min) + 1;
  const splitLevel = at(3) || at(2);

  if (splitLevel > 0) {
    const chapters: Chapter[] = [];
    let current: Chapter = { title: doc.title, blocks: [] };
    all.forEach((b, i) => {
      if (b.kind === 'heading' && b.level === splitLevel) {
        if (current.blocks.length) chapters.push(current);
        // The title includes sub-headings right after it ("Jonathan Harker's Diary — Count Dracula").
        const parts = [b.text];
        for (let j = i + 1; j < all.length; j++) {
          const n = all[j];
          if (n.kind === 'figure') continue;
          if (n.kind !== 'heading' || n.level <= splitLevel) break;
          parts.push(n.text);
        }
        current = { title: parts.join(' — '), blocks: [b] };
      } else current.blocks.push(b);
    });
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
