import { describe, expect, it } from 'vitest';
import { edgeStrips, findFigures, findRunningHeaders, groupLines, type InkMap, type TextLine } from '../layout';

function blankPage(width: number, height: number): InkMap {
  return { width, height, data: new Uint8Array(width * height) };
}
function paint(ink: InkMap, x0: number, y0: number, x1: number, y1: number, density = 1) {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if ((x * 7 + y * 13) % 10 < density * 10) ink.data[y * ink.width + x] = 1;
}

describe('findFigures', () => {
  const W = 800;
  const H = 1200;
  const lineHeight = 20;

  it('finds a picture between text lines and ignores the text', () => {
    const ink = blankPage(W, H);
    const lines: TextLine[] = [];
    for (let i = 0; i < 10; i++) {
      const y = 100 + i * 30;
      paint(ink, 100, y, 700, y + lineHeight, 0.4);
      lines.push({ text: 'line', x0: 100, y0: y, x1: 700, y1: y + lineHeight });
    }
    paint(ink, 120, 500, 680, 900, 0.5); // the illustration
    const figures = findFigures(ink, lines, { lineHeight });
    expect(figures).toHaveLength(1);
    const [f] = figures;
    expect(f.x0).toBeLessThanOrEqual(122);
    expect(f.y0).toBeLessThanOrEqual(502);
    expect(f.x1).toBeGreaterThanOrEqual(678);
    expect(f.y1).toBeGreaterThanOrEqual(898);
  });

  it('ignores specks, thin rules and an unrecognized line of text', () => {
    const ink = blankPage(W, H);
    paint(ink, 400, 400, 404, 404); // speck
    paint(ink, 100, 600, 700, 603); // horizontal rule
    paint(ink, 100, 800, 700, 820, 0.4); // one line OCR could not read
    expect(findFigures(ink, [], { lineHeight })).toHaveLength(0);
  });
});

describe('findRunningHeaders', () => {
  it('drops repeated headers and page numbers but keeps body text and captions', () => {
    const pages = Array.from({ length: 6 }, (_, i) => ({
      height: 1000,
      lines: [
        { text: i % 2 ? `${i + 1} Dracula` : `Jonathan Harker’s Diary ${i + 1}`, x0: 0, y0: 20, x1: 300, y1: 40 },
        { text: `Body text of page ${i}`, x0: 0, y0: 200, x1: 300, y1: 220 },
        { text: `Caption ${'abcdefgh'[i]}`, x0: 0, y0: 950, x1: 300, y1: 970 },
        { text: String(i + 1), x0: 0, y0: 975, x1: 20, y1: 990 },
      ],
    }));
    const drop = findRunningHeaders(pages);
    const kept = pages.flatMap((p) => p.lines.filter((l) => !drop.has(l)).map((l) => l.text));
    expect(kept.some((t) => /Dracula|Diary/.test(t))).toBe(false);
    expect(kept.some((t) => /^\d+$/.test(t))).toBe(false);
    expect(kept.filter((t) => t.startsWith('Body'))).toHaveLength(6);
    expect(kept.filter((t) => t.startsWith('Caption'))).toHaveLength(6);
  });
});

describe('findRunningHeaders (numbered)', () => {
  it('drops a numbered section header that appears only once, but not a big chapter title', () => {
    const pages = [
      { height: 1000, lines: [{ text: 'Mina’s Story 17', x0: 0, y0: 30, x1: 300, y1: 50 }, { text: 'Body', x0: 0, y0: 200, x1: 300, y1: 220 }] },
      { height: 1000, lines: [{ text: 'Chapter 3', x0: 0, y0: 40, x1: 300, y1: 90 }, { text: 'Body', x0: 0, y0: 200, x1: 300, y1: 220 }] },
    ];
    const kept = pages.flatMap((p) => p.lines.filter((l) => !findRunningHeaders(pages).has(l)).map((l) => l.text));
    expect(kept).toEqual(['Body', 'Chapter 3', 'Body']);
  });
});

describe('findRunningHeaders (titles)', () => {
  it('keeps big chapter titles even when they repeat at the top of pages', () => {
    const pages = [1, 2, 3, 4].map((n) => ({
      height: 1000,
      lines: [
        { text: `Chapter ${n}`, x0: 0, y0: 40, x1: 300, y1: 90 },
        { text: 'Body text', x0: 0, y0: 200, x1: 300, y1: 220 },
        { text: 'More body text', x0: 0, y0: 230, x1: 300, y1: 250 },
      ],
    }));
    const drop = findRunningHeaders(pages);
    expect(drop.size).toBe(0);
  });
});

describe('groupLines', () => {
  const line = (text: string, y: number, x0 = 100): TextLine => ({ text, x0, y0: y, x1: 700, y1: y + 20 });

  it('splits paragraphs on first-line indents and re-joins hyphenation', () => {
    const groups = groupLines(
      [line('First paragraph conver-', 100), line('sion done.', 125), line('Second paragraph', 150, 140), line('continues here.', 175)],
      20,
      { left: 100, right: 700 },
    );
    expect(groups.map((g) => g.text)).toEqual(['First paragraph conversion done.', 'Second paragraph continues here.']);
  });

  it('splits consecutive one-line indented paragraphs (dialogue)', () => {
    const short = (text: string, y: number): TextLine => ({ text, x0: 140, y0: y, x1: 400, y1: y + 20 });
    const groups = groupLines([short('‘To Castle Dracula,’ I replied.', 100), line('Suddenly the room was silent and', 125, 140), line('everyone turned to look.', 150)], 20, {
      left: 100,
      right: 700,
    });
    expect(groups.map((g) => g.text)).toEqual(['‘To Castle Dracula,’ I replied.', 'Suddenly the room was silent and everyone turned to look.']);
  });
});

describe('edgeStrips', () => {
  it('separates a text line sitting on top of a picture', () => {
    const ink = blankPage(800, 1200);
    paint(ink, 100, 100, 700, 120, 0.4); // text line swallowed by OCR
    paint(ink, 100, 130, 700, 600, 0.5); // picture, 10px below
    const { box, strips } = edgeStrips(ink, { x0: 100, y0: 100, x1: 700, y1: 600 }, 20);
    expect(strips).toHaveLength(1);
    expect(strips[0].y0).toBe(100);
    expect(strips[0].y1).toBe(120);
    expect(box.y0).toBeGreaterThanOrEqual(120);
    expect(box.y1).toBe(600);
  });

  it('leaves a picture without text strips alone', () => {
    const ink = blankPage(800, 1200);
    paint(ink, 100, 100, 700, 600, 0.5);
    const { box, strips } = edgeStrips(ink, { x0: 100, y0: 100, x1: 700, y1: 600 }, 20);
    expect(strips).toHaveLength(0);
    expect(box).toEqual({ x0: 100, y0: 100, x1: 700, y1: 600 });
  });
});
