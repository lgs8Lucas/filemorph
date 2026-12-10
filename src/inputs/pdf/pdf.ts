import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy, TextItem } from 'pdfjs-dist/types/src/display/api';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  centreInside,
  findFigures,
  findRunningHeaders,
  groupLines,
  inkMapFromRgba,
  textColumn,
  median,
  type Box,
  type LineGroup,
  type TextLine,
} from './layout';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export interface Figure {
  kind: 'figure';
  image: Blob;
  /** Pixel size of the image. */
  width: number;
  height: number;
  /** Width relative to the page width (0–1), to keep the original proportions. */
  widthRatio: number;
  /** Share of the page area the figure covers (0–1). */
  coverage: number;
  caption?: string;
}

export type Block =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'paragraph'; text: string }
  | Figure;

export interface PageContent {
  number: number;
  blocks: Block[];
}

export interface ExtractedDocument {
  title: string;
  author: string;
  language: string;
  numPages: number;
  pages: PageContent[];
  /** Total characters of extracted text; ~0 usually means a scanned PDF. */
  textLength: number;
}

export type ProgressFn = (done: number, total: number) => void;

export async function openPdf(data: ArrayBuffer): Promise<PDFDocumentProxy> {
  // pdf.js transfers the buffer to its worker, so hand it a copy.
  return pdfjs.getDocument({ data: new Uint8Array(data.slice(0)) }).promise;
}

export interface RenderedPage {
  canvas: HTMLCanvasElement;
  /** Pixels per PDF unit. */
  scale: number;
}

export async function renderPageCanvas(pdf: PDFDocumentProxy, pageNumber: number, maxWidth: number): Promise<RenderedPage> {
  const page = await pdf.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(4, maxWidth / base.width);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  // JPEG has no alpha: paint a white background first.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, viewport }).promise;
  page.cleanup();
  return { canvas, scale };
}

export function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Image encoding failed'))), type, quality),
  );
}

export async function renderPage(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  opts: { maxWidth: number; type: 'image/png' | 'image/jpeg'; quality?: number },
): Promise<{ blob: Blob; width: number; height: number }> {
  const { canvas } = await renderPageCanvas(pdf, pageNumber, opts.maxWidth);
  const blob = await canvasToBlob(canvas, opts.type, opts.quality);
  const result = { blob, width: canvas.width, height: canvas.height };
  canvas.width = canvas.height = 0;
  return result;
}

/** Crop a region of a rendered page into a JPEG figure. */
export async function cropFigure(canvas: HTMLCanvasElement, box: Box): Promise<Figure> {
  const w = Math.round(box.x1 - box.x0);
  const h = Math.round(box.y1 - box.y0);
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  out.getContext('2d')!.drawImage(canvas, box.x0, box.y0, w, h, 0, 0, w, h);
  const image = await canvasToBlob(out, 'image/jpeg', 0.88);
  out.width = out.height = 0;
  return {
    kind: 'figure',
    image,
    width: w,
    height: h,
    widthRatio: w / canvas.width,
    coverage: (w * h) / (canvas.width * canvas.height),
  };
}

export function inkMapOf(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return inkMapFromRgba(data, canvas.width, canvas.height);
}

/** Lines of a page plus the figures found on it, in page pixel coordinates. */
export interface AnalyzedPage<L extends TextLine = TextLine> {
  number: number;
  width: number;
  height: number;
  lines: L[];
  figures: { box: Box; figure: Figure }[];
}

/**
 * Turn analyzed pages into blocks: drops running headers, groups paragraphs,
 * detects headings by relative line height, attaches captions to figures and
 * places figures where they appear on the page.
 */
export function buildPages(pages: AnalyzedPage[], fixText: (s: string) => string = (s) => s): { pages: PageContent[]; textLength: number } {
  const headers = findRunningHeaders(pages);
  const allHeights: number[] = [];
  for (const p of pages) for (const l of p.lines) if (!headers.has(l)) for (let k = 0; k < l.text.length; k++) allHeights.push(l.y1 - l.y0);
  const body = median(allHeights) || 1;
  let textLength = 0;

  const result = pages.map((p): PageContent => {
    const lines = p.lines
      .filter((l) => !headers.has(l) && !p.figures.some((f) => centreInside(l, f.box)))
      .filter((l) => l.text.trim());

    // Clean-up runs on whole paragraphs: a misread word and the word that
    // disambiguates it are often on different lines ("so 1" / "shall be").
    const groups = groupLines(lines, body, textColumn(lines))
      .map((g) => ({ ...g, text: fixText(g.text) }))
      .filter((g) => g.text);

    type Item = { y: number; block: Block; group?: LineGroup };
    const items: Item[] = groups.map((g) => {
      textLength += g.text.length;
      const ratio = g.lineHeight / body;
      const block: Block =
        ratio >= 1.25 && g.lineCount <= 3 && g.text.length < 200
          ? { kind: 'heading', level: ratio >= 1.8 ? 1 : ratio >= 1.45 ? 2 : 3, text: g.text }
          : { kind: 'paragraph', text: g.text };
      return { y: g.y0, block, group: g };
    });

    // In scanned books a drop cap opens a chapter: the short lines just above
    // it ("Jonathan Harker's Diary", "Count Dracula") are the chapter heading.
    const column = textColumn(lines);
    const centre = column ? (column.left + column.right) / 2 : p.width / 2;
    items.forEach((it, idx) => {
      if (!it.group?.dropCap) return;
      const cluster: Item[] = [];
      for (let j = idx - 1; j >= 0 && cluster.length < 3; j--) {
        const g = items[j].group!;
        const centred = Math.abs((g.x0 + g.x1) / 2 - centre) < p.width * 0.06;
        if (!centred || g.lineCount > 2 || g.text.length > 60 || /[.,;:!?…’”'"]$/.test(g.text)) break;
        cluster.unshift(items[j]);
      }
      cluster.forEach((c, k) => {
        c.block = { kind: 'heading', level: k === 0 ? 2 : 3, text: c.group!.text };
      });
    });

    for (const { box, figure } of p.figures) {
      // A short, centred paragraph right below a figure is its caption.
      const below = items
        .filter((it) => it.group && it.group.y0 >= box.y1 - body * 0.5)
        .sort((a, b) => a.y - b.y)[0];
      const g = below?.group;
      if (g && g.y0 - box.y1 < body * 3 && g.lineCount <= 2 && g.text.length <= 200 && below.block.kind === 'paragraph') {
        const centre = (box.x0 + box.x1) / 2;
        if (Math.abs((g.x0 + g.x1) / 2 - centre) < p.width * 0.08 && g.x1 - g.x0 < (box.x1 - box.x0) * 1.05) {
          figure.caption = g.text;
          items.splice(items.indexOf(below), 1);
        }
      }
      items.push({ y: box.y0, block: figure });
    }

    items.sort((a, b) => a.y - b.y);
    return { number: p.number, blocks: items.map((i) => i.block) };
  });
  return { pages: result, textLength };
}

interface RawLine {
  text: string;
  size: number;
  baseline: number;
  x0: number;
  x1: number;
}

function itemSize(item: TextItem): number {
  const [, , c, d] = item.transform;
  return Math.hypot(c, d) || item.height || 0;
}

function joinFragment(line: string, next: string, gap: number, size: number): string {
  if (!line) return next;
  if (line.endsWith(' ') || next.startsWith(' ')) return line + next;
  return gap > size * 0.15 ? `${line} ${next}` : line + next;
}

/** Group pdf.js text items into visual lines, in reading order (PDF user space). */
function toLines(items: TextItem[]): RawLine[] {
  const lines: RawLine[] = [];
  let current: RawLine | null = null;
  let lastEndX = 0;
  let breakNext = false;

  for (const item of items) {
    const size = itemSize(item);
    const x = item.transform[4];
    const y = item.transform[5];
    if (!item.str && !item.hasEOL) continue;

    const sameLine =
      current !== null && !breakNext && Math.abs(current.baseline - y) < Math.max(current.size, size) * 0.5;

    if (!sameLine) {
      if (current && current.text.trim()) lines.push(current);
      current = { text: item.str, size, baseline: y, x0: x, x1: x + item.width };
    } else if (current) {
      current.text = joinFragment(current.text, item.str, x - lastEndX, size);
      if (item.str.trim()) current.size = Math.max(current.size, size);
      current.x0 = Math.min(current.x0, x);
      current.x1 = Math.max(current.x1, x + item.width);
    }
    lastEndX = x + item.width;
    breakNext = item.hasEOL;
  }
  if (current && current.text.trim()) lines.push(current);
  for (const l of lines) l.text = l.text.replace(/\s+/g, ' ').trim();
  return lines;
}

/** Width used to render pages when looking for pictures in text PDFs. */
const FIGURE_SCAN_WIDTH = 1400;

/**
 * Read the PDF's text layer. With `figures`, each page is also rendered to find
 * pictures, which are cropped and placed between the paragraphs.
 */
export async function extractDocument(
  pdf: PDFDocumentProxy,
  fileName: string,
  onProgress?: ProgressFn,
  opts: { figures?: boolean } = {},
): Promise<ExtractedDocument> {
  const analyzed: AnalyzedPage[] = [];

  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const scale = opts.figures ? FIGURE_SCAN_WIDTH / page.getViewport({ scale: 1 }).width : 1;
    const viewport = page.getViewport({ scale });
    const content = await page.getTextContent();
    const items = content.items.filter((i): i is TextItem => 'str' in i);

    // Convert each line to page pixels (handles rotation and offsets).
    const lines: TextLine[] = toLines(items).map((l) => {
      const [ax, ay] = viewport.convertToViewportPoint(l.x0, l.baseline + l.size * 0.85);
      const [bx, by] = viewport.convertToViewportPoint(l.x1, l.baseline - l.size * 0.25);
      return { text: l.text, x0: Math.min(ax, bx), y0: Math.min(ay, by), x1: Math.max(ax, bx), y1: Math.max(ay, by) };
    });
    page.cleanup();

    const figures: AnalyzedPage['figures'] = [];
    if (opts.figures) {
      const { canvas } = await renderPageCanvas(pdf, n, FIGURE_SCAN_WIDTH);
      const lineHeight = median(lines.map((l) => l.y1 - l.y0)) || canvas.height / 60;
      for (const box of findFigures(inkMapOf(canvas), lines, { lineHeight })) {
        figures.push({ box, figure: await cropFigure(canvas, box) });
      }
      canvas.width = canvas.height = 0;
    }
    analyzed.push({ number: n, width: viewport.width, height: viewport.height, lines, figures });
    onProgress?.(n, pdf.numPages);
  }

  const { pages, textLength } = buildPages(analyzed);
  const meta = await pdf.getMetadata().catch(() => null);
  const info = (meta?.info ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

  return {
    title: str(info.Title) || fileName.replace(/\.pdf$/i, ''),
    author: str(info.Author),
    language: str(info.Language) || 'en',
    numPages: pdf.numPages,
    pages,
    textLength,
  };
}
