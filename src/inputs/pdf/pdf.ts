import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy, TextItem } from 'pdfjs-dist/types/src/display/api';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export type Block =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'paragraph'; text: string };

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

interface Line {
  text: string;
  size: number;
  y: number;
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

/** Group pdf.js text items into visual lines, in reading order. */
function toLines(items: TextItem[]): Line[] {
  const lines: Line[] = [];
  let current: Line | null = null;
  let lastEndX = 0;
  let breakNext = false;

  for (const item of items) {
    const size = itemSize(item);
    const x = item.transform[4];
    const y = item.transform[5];
    if (!item.str && !item.hasEOL) continue;

    const sameLine =
      current !== null && !breakNext && Math.abs(current.y - y) < Math.max(current.size, size) * 0.5;

    if (!sameLine) {
      if (current && current.text.trim()) lines.push(current);
      current = { text: item.str, size, y };
    } else if (current) {
      current.text = joinFragment(current.text, item.str, x - lastEndX, size);
      if (item.str.trim()) current.size = Math.max(current.size, size);
    }
    lastEndX = x + item.width;
    breakNext = item.hasEOL;
  }
  if (current && current.text.trim()) lines.push(current);
  for (const l of lines) l.text = l.text.replace(/\s+/g, ' ').trim();
  return lines;
}

export function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

export function appendLine(paragraph: string, line: string): string {
  if (!paragraph) return line;
  // Re-join words hyphenated across a line break ("conver-" + "sion").
  if (/[\p{L}]-$/u.test(paragraph) && /^\p{Ll}/u.test(line)) return paragraph.slice(0, -1) + line;
  return `${paragraph} ${line}`;
}

/** Turn lines into headings and paragraphs using font size and spacing heuristics. */
function toBlocks(lines: Line[], bodySize: number): Block[] {
  const blocks: Block[] = [];
  let para: { text: string; size: number; lastY: number } | null = null;

  const flush = () => {
    if (para && para.text) blocks.push({ kind: 'paragraph', text: para.text });
    para = null;
  };

  for (const line of lines) {
    const ratio = bodySize ? line.size / bodySize : 1;
    const isHeading = ratio >= 1.2 && line.text.length < 200;

    if (isHeading) {
      flush();
      const level: 1 | 2 | 3 = ratio >= 1.7 ? 1 : ratio >= 1.4 ? 2 : 3;
      const prev = blocks[blocks.length - 1];
      // Merge multi-line headings of the same level.
      if (prev && prev.kind === 'heading' && prev.level === level) prev.text += ` ${line.text}`;
      else blocks.push({ kind: 'heading', level, text: line.text });
      continue;
    }

    const p = para as { text: string; size: number; lastY: number } | null;
    const gap = p ? Math.abs(p.lastY - line.y) : 0;
    const startsNew = !p || gap > line.size * 1.9 || Math.abs(p.size - line.size) > 1.5;
    if (startsNew) {
      flush();
      para = { text: line.text, size: line.size, lastY: line.y };
    } else if (p) {
      p.text = appendLine(p.text, line.text);
      p.lastY = line.y;
    }
  }
  flush();
  return blocks;
}

export async function extractDocument(
  pdf: PDFDocumentProxy,
  fileName: string,
  onProgress?: ProgressFn,
): Promise<ExtractedDocument> {
  const rawPages: { number: number; lines: Line[] }[] = [];
  const sizes: number[] = [];

  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const content = await page.getTextContent();
    const items = content.items.filter((i): i is TextItem => 'str' in i);
    const lines = toLines(items);
    for (const l of lines) for (let k = 0; k < l.text.length; k++) sizes.push(Math.round(l.size * 2) / 2);
    rawPages.push({ number: n, lines });
    page.cleanup();
    onProgress?.(n, pdf.numPages);
  }

  // Character-weighted median: the dominant body font size.
  const bodySize = median(sizes);
  const pages = rawPages.map((p) => ({ number: p.number, blocks: toBlocks(p.lines, bodySize) }));

  const meta = await pdf.getMetadata().catch(() => null);
  const info = (meta?.info ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

  return {
    title: str(info.Title) || fileName.replace(/\.pdf$/i, ''),
    author: str(info.Author),
    language: str(info.Language) || 'en',
    numPages: pdf.numPages,
    pages,
    textLength: sizes.length,
  };
}

export async function renderPage(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  opts: { maxWidth: number; type: 'image/png' | 'image/jpeg'; quality?: number },
): Promise<{ blob: Blob; width: number; height: number }> {
  const page = await pdf.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(4, opts.maxWidth / base.width);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  // JPEG has no alpha: paint a white background first.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, viewport }).promise;
  page.cleanup();
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Image encoding failed'))), opts.type, opts.quality),
  );
  const result = { blob, width: canvas.width, height: canvas.height };
  canvas.width = canvas.height = 0;
  return result;
}
