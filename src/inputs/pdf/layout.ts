/**
 * Page layout analysis shared by the text-layer and OCR pipelines.
 * Pure functions on plain data (no DOM, no pdf.js), so they can be unit tested.
 * All coordinates are pixels of the rendered page, y pointing down.
 */

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface TextLine extends Box {
  text: string;
  /** The line starts with a drop cap (a big initial): usually a chapter start. */
  dropCap?: boolean;
}

/** Binary ink map of a rendered page: 1 where a pixel is dark. */
export interface InkMap {
  width: number;
  height: number;
  data: Uint8Array;
}

export function inkMapFromRgba(rgba: Uint8ClampedArray, width: number, height: number, threshold = 170): InkMap {
  const data = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < data.length; i++, p += 4) {
    // Rec. 601 luma, integer approximation.
    const luma = (rgba[p] * 299 + rgba[p + 1] * 587 + rgba[p + 2] * 114) / 1000;
    data[i] = luma < threshold ? 1 : 0;
  }
  return { width, height, data };
}

export function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

const area = (b: Box) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);

function intersects(a: Box, b: Box): boolean {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}

function union(a: Box, b: Box): Box {
  return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
}

/** True when the centre of `inner` lies inside `outer`. */
export function centreInside(inner: Box, outer: Box): boolean {
  const cx = (inner.x0 + inner.x1) / 2;
  const cy = (inner.y0 + inner.y1) / 2;
  return cx >= outer.x0 && cx <= outer.x1 && cy >= outer.y0 && cy <= outer.y1;
}

export interface FigureOptions {
  /** Typical text line height on the page, in pixels. */
  lineHeight: number;
}

/**
 * Find pictures on a page: regions with ink that are not covered by text.
 *
 * The page is divided into small cells; cells covered by recognized text are
 * ignored, the remaining inked cells are joined into connected regions, and
 * regions that are big enough are returned as figures. Small specks, thin rules
 * and unrecognized single lines are discarded.
 */
export function findFigures(ink: InkMap, text: Box[], { lineHeight }: FigureOptions): Box[] {
  const { width: W, height: H, data } = ink;
  const lh = Math.max(lineHeight, H / 120);
  const cell = Math.max(4, Math.round(W / 160));
  const cols = Math.ceil(W / cell);
  const rows = Math.ceil(H / cell);

  // 1. Cells covered by text are excluded.
  const blocked = new Uint8Array(cols * rows);
  for (const t of text) {
    const padY = (t.y1 - t.y0) * 0.2;
    const c0 = Math.max(0, Math.floor(t.x0 / cell));
    const c1 = Math.min(cols - 1, Math.floor(t.x1 / cell));
    const r0 = Math.max(0, Math.floor((t.y0 - padY) / cell));
    const r1 = Math.min(rows - 1, Math.floor((t.y1 + padY) / cell));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) blocked[r * cols + c] = 1;
  }

  // 2. Mark inked cells (sampling every other pixel keeps this fast).
  const inked = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (blocked[r * cols + c]) continue;
      let hits = 0;
      let samples = 0;
      const yEnd = Math.min(H, (r + 1) * cell);
      const xEnd = Math.min(W, (c + 1) * cell);
      for (let y = r * cell; y < yEnd; y += 2) {
        for (let x = c * cell; x < xEnd; x += 2) {
          hits += data[y * W + x];
          samples++;
        }
      }
      if (samples && hits / samples > 0.03) inked[r * cols + c] = 1;
    }
  }

  // 3. Connected regions, bridging gaps of up to two cells.
  const label = new Int32Array(cols * rows).fill(-1);
  const regions: Box[] = [];
  const reach = 2;
  for (let start = 0; start < inked.length; start++) {
    if (!inked[start] || label[start] !== -1) continue;
    const id = regions.length;
    const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    const stack = [start];
    label[start] = id;
    while (stack.length) {
      const i = stack.pop()!;
      const r = Math.floor(i / cols);
      const c = i % cols;
      box.x0 = Math.min(box.x0, c);
      box.y0 = Math.min(box.y0, r);
      box.x1 = Math.max(box.x1, c + 1);
      box.y1 = Math.max(box.y1, r + 1);
      for (let dr = -reach; dr <= reach; dr++) {
        const rr = r + dr;
        if (rr < 0 || rr >= rows) continue;
        for (let dc = -reach; dc <= reach; dc++) {
          const cc = c + dc;
          if (cc < 0 || cc >= cols) continue;
          const j = rr * cols + cc;
          if (inked[j] && label[j] === -1) {
            label[j] = id;
            stack.push(j);
          }
        }
      }
    }
    regions.push({ x0: box.x0 * cell, y0: box.y0 * cell, x1: Math.min(W, box.x1 * cell), y1: Math.min(H, box.y1 * cell) });
  }

  // 4. Keep regions that look like pictures or ornaments, not noise.
  const minSide = lh * 1.8;
  let figures = regions.filter((b) => {
    const w = b.x1 - b.x0;
    const h = b.y1 - b.y0;
    return w >= minSide && h >= minSide && area(b) >= lh * lh * 6;
  });

  // 5. Merge overlapping figures (e.g. a picture split by a recognized word).
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < figures.length; i++) {
      for (let j = i + 1; j < figures.length; j++) {
        if (intersects(figures[i], figures[j])) {
          figures[i] = union(figures[i], figures[j]);
          figures.splice(j, 1);
          merged = true;
          break outer;
        }
      }
    }
  }

  // 6. Tighten each box to its actual ink, with a small margin.
  figures = figures.map((b) => tighten(ink, b, cell));
  return figures.sort((a, b) => a.y0 - b.y0);
}

function tighten(ink: InkMap, b: Box, margin: number): Box {
  const { width: W, data } = ink;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let y = b.y0; y < b.y1; y++) {
    for (let x = b.x0; x < b.x1; x++) {
      if (data[y * W + x]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x0 === Infinity) return b;
  const m = Math.round(margin / 2);
  return {
    x0: Math.max(0, x0 - m),
    y0: Math.max(0, y0 - m),
    x1: Math.min(ink.width, x1 + 1 + m),
    y1: Math.min(ink.height, y1 + 1 + m),
  };
}

/**
 * Text set right against a picture is often swallowed into it by OCR. Look for
 * line-sized strips at the top and bottom of a figure that are separated from
 * the rest by a blank gap; they are candidates to re-read as text.
 * Returns the strips and the figure box without them.
 */
export function edgeStrips(ink: InkMap, box: Box, lineHeight: number): { box: Box; strips: Box[] } {
  const { width: W, data } = ink;
  const rows: number[] = [];
  for (let y = box.y0; y < box.y1; y++) {
    let n = 0;
    for (let x = box.x0; x < box.x1; x += 2) n += data[y * W + x];
    rows.push(n / ((box.x1 - box.x0) / 2));
  }
  const blank = (i: number) => rows[i] < 0.004;
  const minGap = Math.max(2, Math.round(lineHeight * 0.12));
  const maxBand = lineHeight * 1.8;
  const strips: Box[] = [];
  let top = 0;
  let bottom = rows.length;

  // From the top: [ink band <= 1.8 lines][blank gap], up to two lines.
  for (let pass = 0; pass < 2; pass++) {
    let i = top;
    while (i < bottom && blank(i)) i++;
    const start = i;
    while (i < bottom && !blank(i)) i++;
    const end = i;
    let gap = 0;
    while (i < bottom && blank(i)) {
      i++;
      gap++;
    }
    if (end - start < lineHeight * 0.5 || end - start > maxBand || gap < minGap || i >= bottom) break;
    strips.push({ x0: box.x0, y0: box.y0 + start, x1: box.x1, y1: box.y0 + end });
    top = i;
  }
  // From the bottom, the same in reverse (captions are usually caught already).
  for (let pass = 0; pass < 2; pass++) {
    let i = bottom - 1;
    while (i > top && blank(i)) i--;
    const end = i + 1;
    while (i > top && !blank(i)) i--;
    const start = i + 1;
    let gap = 0;
    while (i > top && blank(i)) {
      i--;
      gap++;
    }
    if (end - start < lineHeight * 0.5 || end - start > maxBand || gap < minGap || i <= top) break;
    strips.push({ x0: box.x0, y0: box.y0 + start, x1: box.x1, y1: box.y0 + end });
    bottom = i + 1;
  }
  return { box: { ...box, y0: box.y0 + top, y1: box.y0 + bottom }, strips };
}

/** Normalized form of a header/footer line: letters only, lower case. */
function headerKey(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}]+/gu, '');
}

export interface PageLines<L extends TextLine = TextLine> {
  height: number;
  lines: L[];
}

/**
 * Find running headers, footers and page numbers: short lines at the very top
 * or bottom of the page that are just a number or repeat on several pages
 * ("2  Dracula", "Jonathan Harker's Diary  3"). Returns the lines to drop.
 */
export function findRunningHeaders<L extends TextLine>(pages: PageLines<L>[]): Set<L> {
  const body = median(pages.flatMap((p) => p.lines.map((l) => l.y1 - l.y0)));
  // Headers and footers are set at body size or smaller; bigger text at the
  // top of a page is a title ("Chapter 3"), even when it repeats.
  const isEdge = (l: TextLine, h: number) => (l.y0 < h * 0.12 || l.y0 > h * 0.9) && l.y1 - l.y0 <= body * 1.15;
  const counts = new Map<string, number>();
  for (const p of pages) {
    const seen = new Set<string>();
    for (const l of p.lines) {
      if (!isEdge(l, p.height) || l.text.length > 80) continue;
      const k = headerKey(l.text);
      if (k && !seen.has(k)) {
        seen.add(k);
        counts.set(k, (counts.get(k) ?? 0) + 1);
      }
    }
  }
  // Section headers ("Mina's Story") may repeat on only a few pages.
  const minRepeats = 3;
  const drop = new Set<L>();
  for (const p of pages) {
    for (const l of p.lines) {
      if (!isEdge(l, p.height) || l.text.length > 80) continue;
      const text = l.text.trim();
      const k = headerKey(text);
      const pageNumber = !k && /^[\divxlc\s.–—-]{1,8}$/i.test(text);
      // "Mina's Story 17" / "38 Dracula": a short line in body size with a page number at one end.
      const numbered = text.length <= 50 && /^\d{1,3}\s+\D|\D\s+\d{1,3}$/.test(text);
      if (pageNumber || numbered || (k && (counts.get(k) ?? 0) >= minRepeats)) drop.add(l);
    }
  }
  return drop;
}

/** Join a line to a paragraph, re-joining words hyphenated across the break. */
export function appendLine(paragraph: string, line: string): string {
  if (!paragraph) return line;
  if (/\p{L}-$/u.test(paragraph) && /^\p{Ll}/u.test(line)) return paragraph.slice(0, -1) + line;
  return `${paragraph} ${line}`;
}

export interface LineGroup extends Box {
  text: string;
  dropCap?: boolean;
  /** Median height of the group's lines. */
  lineHeight: number;
  lineCount: number;
}

/** Left and right edges of the text column, taken from the long lines. */
export function textColumn(lines: Box[]): { left: number; right: number } | undefined {
  const widest = Math.max(0, ...lines.map((l) => l.x1 - l.x0));
  const long = lines.filter((l) => l.x1 - l.x0 >= widest * 0.6);
  if (!long.length) return undefined;
  return { left: Math.min(...long.map((l) => l.x0)), right: Math.max(...long.map((l) => l.x1)) };
}

/**
 * Group consecutive lines (in reading order) into paragraphs, starting a new
 * one on a vertical gap, a change of line height or an indented first line.
 */
export function groupLines(lines: TextLine[], bodyHeight: number, column?: { left: number; right: number }): LineGroup[] {
  const groups: LineGroup[] = [];
  let cur: (LineGroup & { heights: number[] }) | null = null;
  let prevLine: TextLine | null = null;
  const flush = () => {
    if (cur) {
      const { heights, ...g } = cur;
      groups.push({ ...g, lineHeight: median(heights) });
    }
    cur = null;
  };
  for (const line of lines) {
    const h = line.y1 - line.y0;
    const c = cur as (LineGroup & { heights: number[] }) | null;
    if (c) {
      const prevH = median(c.heights);
      const gap = line.y0 - c.y1;
      const sizeChange = Math.max(h, prevH) / Math.max(1, Math.min(h, prevH)) > 1.35;
      // A first-line indent (common in books) starts a new paragraph when the
      // previous paragraph had a full line or its last line ended short.
      const indented =
        !!column &&
        line.x0 - column.left > bodyHeight * 0.5 &&
        (c.x0 - column.left < bodyHeight * 0.25 || (!!prevLine && column.right - prevLine.x1 > bodyHeight * 1.5));
      if (gap > Math.min(prevH, h) * 0.8 || gap < -prevH || sizeChange || indented || line.dropCap) flush();
    }
    if (!cur) cur = { text: '', x0: line.x0, y0: line.y0, x1: line.x1, y1: line.y1, lineHeight: h, lineCount: 0, heights: [] };
    const g = cur as LineGroup & { heights: number[] };
    if (line.dropCap) g.dropCap = true;
    g.text = appendLine(g.text, line.text);
    g.heights.push(h);
    g.lineCount++;
    g.x0 = Math.min(g.x0, line.x0);
    g.x1 = Math.max(g.x1, line.x1);
    g.y1 = Math.max(g.y1, line.y1);
    prevLine = line;
  }
  flush();
  return groups;
}
