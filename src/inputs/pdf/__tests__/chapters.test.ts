import { describe, expect, it } from 'vitest';
import { splitChapters } from '../chapters';
import type { Block, ExtractedDocument } from '../pdf';

const doc = (blocks: Block[]): ExtractedDocument => ({
  title: 'Book',
  author: '',
  language: 'en',
  numPages: 1,
  textLength: 0,
  pages: [{ number: 1, blocks }],
});
const h = (level: 1 | 2 | 3, text: string): Block => ({ kind: 'heading', level, text });
const p = (text: string): Block => ({ kind: 'paragraph', text });

describe('splitChapters', () => {
  it('ignores a title repeated twice and splits on the real chapters, with section names in the title', () => {
    const chapters = splitChapters(
      doc([
        h(1, 'Dracula'), p('blurb'), h(1, 'Dracula'),
        h(2, 'Jonathan Harker’s Diary'), h(3, 'Count Dracula'), p('My story begins'),
        h(2, 'I am in danger'), p('text'),
        h(2, 'Lucy in danger'), p('text'),
      ]),
      () => '',
    );
    expect(chapters.map((c) => c.title)).toEqual(['Book', 'Jonathan Harker’s Diary — Count Dracula', 'I am in danger', 'Lucy in danger']);
  });
});
