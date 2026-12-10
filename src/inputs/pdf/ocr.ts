import type { PDFDocumentProxy } from 'pdfjs-dist';
import { createWorker } from 'tesseract.js';
import { appendLine, median, renderPage, type Block, type ExtractedDocument } from './pdf';

/** Rendering width for OCR: large enough for small print, small enough to stay fast. */
const OCR_WIDTH = 2000;

const ISO_639_1: Record<string, string> = { por: 'pt', eng: 'en', spa: 'es', fra: 'fr', deu: 'de', ita: 'it' };

export interface OcrProgress {
  stage: 'ocrLoading' | 'ocr';
  done: number;
  total: number;
}

interface OcrParagraph {
  text: string;
  lineHeight: number;
  lineCount: number;
}

/**
 * Recognize the text of every page with Tesseract and shape it into the same
 * structure the text-layer extractor produces (headings by relative line height).
 * The PDF never leaves the browser; only the OCR engine and language data are
 * downloaded (and then cached by the browser).
 */
export async function ocrDocument(
  pdf: PDFDocumentProxy,
  title: string,
  lang: string,
  onProgress: (p: OcrProgress) => void,
): Promise<ExtractedDocument> {
  onProgress({ stage: 'ocrLoading', done: 0, total: 0 });
  const worker = await createWorker(lang);
  try {
    const pages: { number: number; paragraphs: OcrParagraph[] }[] = [];
    const heights: number[] = [];

    for (let n = 1; n <= pdf.numPages; n++) {
      onProgress({ stage: 'ocr', done: n - 1, total: pdf.numPages });
      const { blob } = await renderPage(pdf, n, { maxWidth: OCR_WIDTH, type: 'image/png' });
      const { data } = await worker.recognize(blob, {}, { blocks: true });
      const paragraphs: OcrParagraph[] = [];
      for (const block of data.blocks ?? []) {
        for (const para of block.paragraphs) {
          // Tesseract often merges headings and paragraphs, so also split on
          // vertical gaps and on changes in line height.
          let group: { text: string; heights: number[]; lastBottom: number } | null = null;
          const flush = () => {
            if (!group) return;
            const lineHeight = median(group.heights);
            for (let k = 0; k < group.text.length; k++) heights.push(lineHeight);
            paragraphs.push({ text: group.text, lineHeight, lineCount: group.heights.length });
            group = null;
          };
          for (const line of para.lines) {
            const text = line.text.replace(/\s+/g, ' ').trim();
            if (!text || line.confidence < 30) continue;
            const h = line.bbox.y1 - line.bbox.y0;
            const g = group as { text: string; heights: number[]; lastBottom: number } | null;
            if (g) {
              const prevH = median(g.heights);
              const gap = line.bbox.y0 - g.lastBottom;
              if (gap > Math.min(prevH, h) * 0.8 || Math.max(h, prevH) / Math.min(h, prevH) > 1.35) flush();
            }
            if (!group) group = { text: '', heights: [], lastBottom: 0 };
            const cur = group as { text: string; heights: number[]; lastBottom: number };
            cur.text = appendLine(cur.text, text);
            cur.heights.push(h);
            cur.lastBottom = line.bbox.y1;
          }
          flush();
        }
      }
      pages.push({ number: n, paragraphs });
    }
    onProgress({ stage: 'ocr', done: pdf.numPages, total: pdf.numPages });

    const body = median(heights) || 1;
    let textLength = 0;
    const result = pages.map(({ number, paragraphs }) => ({
      number,
      blocks: paragraphs.map((p): Block => {
        textLength += p.text.length;
        const ratio = p.lineHeight / body;
        if (ratio >= 1.3 && p.lineCount <= 3 && p.text.length < 200) {
          return { kind: 'heading', level: ratio >= 1.8 ? 1 : ratio >= 1.5 ? 2 : 3, text: p.text };
        }
        return { kind: 'paragraph', text: p.text };
      }),
    }));

    return { title, author: '', language: ISO_639_1[lang.split('+')[0]] ?? 'en', numPages: pdf.numPages, pages: result, textLength };
  } finally {
    await worker.terminate();
  }
}
