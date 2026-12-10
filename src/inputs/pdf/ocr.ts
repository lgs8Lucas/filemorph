import type { PDFDocumentProxy } from 'pdfjs-dist';
import { createWorker, PSM, type Line, type Worker } from 'tesseract.js';
import { edgeStrips, findFigures, median, textColumn, type Box, type InkMap, type TextLine } from './layout';
import { buildPages, canvasToBlob, cropFigure, inkMapOf, renderPageCanvas, type AnalyzedPage, type ExtractedDocument } from './pdf';
import { detectLanguage, fixOcrLine, ISO_639_1, normalizeQuotes, type OcrLanguage } from './textfix';

/** Rendering width for OCR: large enough for small print, small enough to stay fast. */
const OCR_WIDTH = 2000;

/**
 * Automatic page segmentation: unlike Tesseract's single-block default it
 * separates headings, drop caps and pictures from the running text.
 */
const PAGE_MODE = PSM.AUTO;

/** Below this confidence a line is treated as noise (usually a picture being "read"). */
const MIN_LINE_CONFIDENCE = 55;

export interface OcrProgress {
  stage: 'ocrLoading' | 'ocr';
  done: number;
  total: number;
}

/** True when a recognized line looks like real text rather than picture noise. */
function isText(line: Line): boolean {
  const text = line.text.trim();
  if (!text || line.confidence < MIN_LINE_CONFIDENCE) return false;
  const letters = (text.match(/\p{L}/gu) ?? []).length;
  const visible = text.replace(/\s/g, '').length;
  // Mostly symbols ("— RT", "| ~ =") is noise; a lone page number is fine.
  return /^\d{1,4}$/.test(text) || (letters >= 2 && letters / visible >= 0.6);
}

const toBox = (l: { bbox: { x0: number; y0: number; x1: number; y1: number } }) => ({
  x0: l.bbox.x0,
  y0: l.bbox.y0,
  x1: l.bbox.x1,
  y1: l.bbox.y1,
});

/**
 * Drop caps (a big first letter spanning several lines) confuse Tesseract:
 * the letter gets glued to the wrong line and swallows the word next to it.
 * Find such a letter, re-read the lines beside it without it, and put the
 * letter back at the start of the paragraph.
 */
async function fixDropCaps(worker: Worker, image: Blob, canvas: HTMLCanvasElement, ink: InkMap, lines: Line[], lineHeight: number, standalone: Line[]): Promise<TextLine[]> {
  const out: TextLine[] = lines.map((l) => ({ ...toBox(l), text: l.text.replace(/\s+/g, ' ').trim() }));

  // Candidates: a big first "word" glued to a line of normal-size words…
  type Cap = { box: { x0: number; y0: number; x1: number; y1: number }; letter: string; word?: Line['words'][number] };
  const caps: Cap[] = [];
  for (const line of lines) {
    const [first, ...rest] = line.words;
    if (!first || !rest.length) continue;
    const h = first.bbox.y1 - first.bbox.y0;
    const restHeight = median(rest.map((w) => w.bbox.y1 - w.bbox.y0));
    if (h < lineHeight * 1.7 || restHeight > lineHeight * 1.3 || first.text.length > 5) continue;
    // Decorative initials are often misread ("\X/o°" for "W"): when the word
    // doesn't start with a capital, read the letter on its own.
    if (/^\p{Lu}/u.test(first.text)) {
      // Use the letter's own box: Tesseract often glues the next letter to it ("M:" for "My").
      caps.push({ box: first.symbols?.[0]?.bbox ?? first.bbox, word: first, letter: first.text[0] });
    } else {
      // The garbled word may also cover the rest of the real word ("When"):
      // keep only the letter's box so the re-read starts right after it.
      const read = await readChar(worker, canvas, ink, first.bbox);
      caps.push({ box: read?.box ?? first.bbox, word: first, letter: read?.letter ?? '' });
    }
  }
  // …or a big letter that OCR returned as a line of its own.
  for (const l of standalone) caps.push({ box: l.bbox, letter: l.text.trim() });

  for (const cap of caps) {
    const capBox = cap.box;
    // Lines beside the letter, top to bottom.
    const beside = out
      .map((l, k) => ({ l, k }))
      .filter(({ l }) => l.y1 > capBox.y0 && l.y0 < capBox.y1 && l.x1 > capBox.x1 && l.x0 >= capBox.x0 - lineHeight)
      .sort((a, b) => a.l.y0 - b.l.y0);
    if (!beside.length) continue;

    for (const { k } of beside) {
      // The line holding the letter is as tall as the letter, so take the
      // text row from its other words, not from the line box.
      const words = lines[k].words.filter((w) => w !== cap.word && w.bbox.x0 >= capBox.x1 - 2);
      if (!words.length) continue;
      const y0 = Math.min(...words.map((w) => w.bbox.y0));
      const y1 = Math.max(...words.map((w) => w.bbox.y1));
      const x1 = Math.max(...words.map((w) => w.bbox.x1));
      // Only re-read when the letter was glued to the line (it may have swallowed a word).
      const text = cap.word ? await readLine(worker, image, { x0: capBox.x1 + 2, y0, x1, y1 }) : null;
      // Lines beside the letter belong to the paragraph's left edge, not an indent.
      out[k] = { ...out[k], x0: capBox.x0, y0, y1, text: text ?? out[k].text };
    }

    const top = beside[0].k;
    out[top] = { ...out[top], text: cap.letter + out[top].text, dropCap: true };
  }
  return out;
}

/**
 * Sometimes OCR drops a decorative initial altogether. It leaves a trace: the
 * first two lines of the paragraph start at the same deep indent, with ink in
 * the gap to their left. Read that gap as a letter and put it back.
 */
async function findHiddenDropCaps(worker: Worker, canvas: HTMLCanvasElement, ink: InkMap, lines: TextLine[], lineHeight: number) {
  const column = textColumn(lines);
  if (!column) return;
  for (let i = 0; i + 1 < lines.length; i++) {
    const a = lines[i];
    const b = lines[i + 1];
    if (a.dropCap || b.dropCap) continue;
    const indent = a.x0 - column.left;
    const deep = indent > lineHeight * 1.5 && indent < lineHeight * 5;
    const aligned = Math.abs(a.x0 - b.x0) < lineHeight * 0.3 && b.y0 - a.y1 < lineHeight;
    const prev = lines[i - 1];
    const startsBlock = !prev || Math.abs(prev.x0 - a.x0) > lineHeight * 0.3;
    if (!deep || !aligned || !startsBlock) continue;

    const box = { x0: column.left, y0: a.y0, x1: a.x0 - 4, y1: b.y1 };
    if (inkShare(ink, box) < 0.04) continue;
    const read = await readChar(worker, canvas, ink, box);
    if (!read) continue;
    lines[i] = { ...a, x0: column.left, text: read.letter + a.text, dropCap: true };
    lines[i + 1] = { ...b, x0: column.left };
  }
}

function inkShare(ink: InkMap, box: { x0: number; y0: number; x1: number; y1: number }): number {
  let n = 0;
  let total = 0;
  for (let y = Math.max(0, Math.round(box.y0)); y < Math.min(ink.height, box.y1); y += 2) {
    for (let x = Math.max(0, Math.round(box.x0)); x < Math.min(ink.width, box.x1); x += 2) {
      n += ink.data[y * ink.width + x];
      total++;
    }
  }
  return total ? n / total : 0;
}

/**
 * Read a single big letter (a drop cap); null unless it is one capital letter.
 * The letter is cut out tightly (dropping fragments of the neighbouring text)
 * and given a white margin: Tesseract misreads letters touching the edges.
 */
async function readChar(worker: Worker, canvas: HTMLCanvasElement, ink: InkMap, box: Box): Promise<{ letter: string; box: Box } | null> {
  const bx0 = Math.max(0, Math.round(box.x0));
  const by0 = Math.max(0, Math.round(box.y0));
  const bx1 = Math.min(ink.width, Math.round(box.x1));
  const by1 = Math.min(ink.height, Math.round(box.y1));
  // Keep the first run of inked columns from the left: the letter itself.
  let end = bx1;
  let started = false;
  for (let x = bx0; x < bx1; x++) {
    let n = 0;
    for (let y = by0; y < by1; y++) n += ink.data[y * ink.width + x];
    if (n) started = true;
    else if (started) {
      end = x;
      break;
    }
  }
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -1;
  let y1 = -1;
  for (let y = by0; y < by1; y++) {
    for (let x = bx0; x < end; x++) {
      if (ink.data[y * ink.width + x]) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
    }
  }
  if (x1 < 0) return null;
  // A capital is rarely much wider than tall: if the run is wider, the letter
  // touches the rest of the word ("When"); keep a letter-sized part.
  // (W and M are the widest capitals, about 1.4 times their height.)
  if (x1 - x0 > (y1 - y0) * 1.6) {
    x1 = x0 + Math.round((y1 - y0) * 1.45);
    for (let y = by0, top = Infinity, bottom = -1; y < by1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (ink.data[y * ink.width + x]) {
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
      }
      y0 = top;
      y1 = bottom;
    }
  }

  const pad = 12;
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const crop = document.createElement('canvas');
  crop.width = w + pad * 2;
  crop.height = h + pad * 2;
  const ctx = crop.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, crop.width, crop.height);
  ctx.drawImage(canvas, x0, y0, w, h, pad, pad, w, h);
  const blob = await canvasToBlob(crop, 'image/png');

  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_CHAR });
  try {
    const { data } = await worker.recognize(blob);
    const t = data.text.trim();
    return /^\p{Lu}$/u.test(t) && data.confidence >= 60 ? { letter: t, box: { x0, y0, x1: x1 + 1, y1: y1 + 1 } } : null;
  } finally {
    await worker.setParameters({ tessedit_pageseg_mode: PAGE_MODE });
  }
}

/** Re-read one line of text inside a box; null when it isn't confident text. */
async function readLine(worker: Worker, image: Blob, box: { x0: number; y0: number; x1: number; y1: number }): Promise<string | null> {
  const pad = 3;
  const rect = { left: Math.round(box.x0), top: Math.round(box.y0 - pad), width: Math.round(box.x1 - box.x0), height: Math.round(box.y1 - box.y0 + pad * 2) };
  if (rect.width <= 0 || rect.height <= 0) return null;
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
  try {
    const { data } = await worker.recognize(image, { rectangle: rect });
    const text = data.text.replace(/\s+/g, ' ').trim();
    const letters = (text.match(/\p{L}/gu) ?? []).length;
    return data.confidence >= 70 && letters >= 4 && letters / text.replace(/\s/g, '').length >= 0.7 ? text : null;
  } finally {
    await worker.setParameters({ tessedit_pageseg_mode: PAGE_MODE });
  }
}

interface PageResult {
  page: AnalyzedPage;
  text: string;
}

async function ocrPage(worker: Worker, pdf: PDFDocumentProxy, n: number): Promise<PageResult> {
  const { canvas } = await renderPageCanvas(pdf, n, OCR_WIDTH);
  const image = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Image encoding failed'))), 'image/png'),
  );
  const { data } = await worker.recognize(image, {}, { blocks: true });
  const all = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines));
  const good = all.filter(isText);
  const lineHeight = median(good.map((l) => l.bbox.y1 - l.bbox.y0)) || canvas.height / 50;

  // A lone capital two or more lines tall is a drop cap that OCR split off.
  const standalone = all.filter((l) => /^\p{Lu}$/u.test(l.text.trim()) && l.bbox.y1 - l.bbox.y0 >= lineHeight * 1.7);
  const ink = inkMapOf(canvas);
  const lines = await fixDropCaps(worker, image, canvas, ink, good, lineHeight, standalone);
  await findHiddenDropCaps(worker, canvas, ink, lines, lineHeight);
  const figures = [];
  for (const found of findFigures(ink, lines, { lineHeight })) {
    // Give back text lines that OCR swallowed into the picture.
    const { box: inner, strips } = edgeStrips(ink, found, lineHeight);
    let box = inner;
    for (const strip of strips) {
      const text = await readLine(worker, image, strip);
      if (text) {
        // Insert before the first line below it, keeping Tesseract's reading order.
        const at = lines.findIndex((l) => l.y0 > strip.y0);
        lines.splice(at === -1 ? lines.length : at, 0, { ...strip, text });
      }
      else box = { x0: Math.min(box.x0, strip.x0), y0: Math.min(box.y0, strip.y0), x1: Math.max(box.x1, strip.x1), y1: Math.max(box.y1, strip.y1) };
    }
    figures.push({ box, figure: await cropFigure(canvas, box) });
  }

  const page: AnalyzedPage = { number: n, width: canvas.width, height: canvas.height, lines, figures };
  canvas.width = canvas.height = 0;
  return { page, text: lines.map((l) => l.text).join(' ') };
}

/**
 * Recognize the text of every page with Tesseract and rebuild the document:
 * paragraphs, headings, and the pictures cropped from the page images.
 * With lang 'auto', the language is detected from the first pages.
 * The PDF never leaves the browser; only the OCR engine and language data are
 * downloaded (and then cached by the browser).
 */
export async function ocrDocument(
  pdf: PDFDocumentProxy,
  title: string,
  requested: string,
  onProgress: (p: OcrProgress) => void,
): Promise<ExtractedDocument> {
  onProgress({ stage: 'ocrLoading', done: 0, total: 0 });
  let lang: string = requested === 'auto' ? 'eng' : requested;
  let decided = requested !== 'auto';
  const worker = await createWorker(lang);
  await worker.setParameters({ tessedit_pageseg_mode: PAGE_MODE });
  try {
    let results: PageResult[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      onProgress({ stage: 'ocr', done: n - 1, total: pdf.numPages });
      results.push(await ocrPage(worker, pdf, n));

      if (!decided) {
        const detected = detectLanguage(results.map((r) => r.text).join(' '));
        if (detected || n === pdf.numPages || n >= 8) {
          decided = true;
          if (detected && detected !== lang) {
            // Re-read what we have with the right language model.
            lang = detected;
            onProgress({ stage: 'ocrLoading', done: 0, total: 0 });
            await worker.reinitialize(lang);
            await worker.setParameters({ tessedit_pageseg_mode: PAGE_MODE });
            const redo: PageResult[] = [];
            for (const r of results) redo.push(await ocrPage(worker, pdf, r.page.number));
            results = redo;
          }
        }
      }
    }
    onProgress({ stage: 'ocr', done: pdf.numPages, total: pdf.numPages });

    const quotes = normalizeQuotes(results.flatMap((r) => r.page.lines.map((l) => l.text)));
    const { pages, textLength } = buildPages(
      results.map((r) => r.page),
      (s) => quotes(fixOcrLine(s, lang)),
    );
    return {
      title,
      author: '',
      language: ISO_639_1[lang as OcrLanguage] ?? 'en',
      numPages: pdf.numPages,
      pages,
      textLength,
    };
  } finally {
    await worker.terminate();
  }
}
