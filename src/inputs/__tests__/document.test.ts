import { describe, expect, it } from 'vitest';
import { joinPageBreaks, type Block, type ExtractedDocument } from '../document';

const p = (text: string): Block => ({ kind: 'paragraph', text });
const doc = (...pages: Block[][]): ExtractedDocument => ({
  title: '',
  author: '',
  language: 'en',
  numPages: pages.length,
  textLength: 0,
  pages: pages.map((blocks, i) => ({ number: i + 1, blocks })),
});

describe('joinPageBreaks', () => {
  it('joins a paragraph that runs on to the next page', () => {
    const out = joinPageBreaks(doc([p('Count Dracula lay there, and the last')], [p('light from the sun fell on his face.'), p('Next.')]));
    expect(out.pages[0].blocks).toEqual([p('Count Dracula lay there, and the last light from the sun fell on his face.')]);
    expect(out.pages[1].blocks).toEqual([p('Next.')]);
  });

  it('re-joins a hyphenated word and skips a picture at the page bottom', () => {
    const fig: Block = { kind: 'figure', image: new Blob(), width: 1, height: 1, widthRatio: 1, coverage: 0.1 };
    const out = joinPageBreaks(doc([p('a terrible conver-'), fig], [p('sation followed.')]));
    expect(out.pages[0].blocks).toEqual([p('a terrible conversation followed.'), fig]);
    expect(out.pages[1].blocks).toEqual([]);
  });

  it('keeps separate paragraphs that end and start normally', () => {
    const input = doc([p('The end of a sentence.')], [p('A new paragraph.')]);
    expect(joinPageBreaks(input).pages.map((x) => x.blocks)).toEqual([[p('The end of a sentence.')], [p('A new paragraph.')]]);
  });
});
