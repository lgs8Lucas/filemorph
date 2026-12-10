import type { ConvertOptions, ConvertResult, InputFormat, OutputFormat, Progress, Source } from '../types';
import { convert } from './converters';
import { extractDocument, openPdf, renderPage, type ExtractedDocument } from './pdf';
import { baseName } from '../../lib/util';
import { joinPageBreaks } from '../document';

const OUTPUTS: OutputFormat[] = [
  { id: 'epub', ext: 'EPUB', options: ['metadata', 'epubLayout', 'ocr'], needsText: true },
  { id: 'docx', ext: 'DOCX', options: ['metadata', 'ocr'], needsText: true },
  { id: 'html', ext: 'HTML', options: ['metadata', 'ocr'], needsText: true },
  { id: 'md', ext: 'MD', options: ['metadata', 'ocr'], needsText: true },
  { id: 'txt', ext: 'TXT', options: ['ocr'], needsText: true },
  { id: 'png', ext: 'PNG', options: ['imageWidth'] },
  { id: 'jpg', ext: 'JPG', options: ['imageWidth'] },
];

/** Fewer extracted characters per page than this suggests a scanned document. */
const MIN_CHARS_PER_PAGE = 20;

export const pdfInput: InputFormat = {
  id: 'pdf',
  label: 'PDF',
  accept: ['application/pdf', '.pdf'],
  matches: (file) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name),

  async open(file): Promise<Source> {
    const pdf = await openPdf(await file.arrayBuffer());
    const meta = await pdf.getMetadata().catch(() => null);
    const info = (meta?.info ?? {}) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

    // Extraction results are cached per mode; a failed run is dropped so it can be retried.
    const cache = new Map<string, Promise<ExtractedDocument>>();
    const cached = (key: string, run: () => Promise<ExtractedDocument>) => {
      let job = cache.get(key);
      if (!job) {
        job = run();
        job.catch(() => cache.delete(key));
        cache.set(key, job);
      }
      return job;
    };
    let reportExtraction: ((done: number, total: number) => void) | null = null;
    const getText = (figures = false) =>
      cached(`text:${figures}`, () =>
        extractDocument(pdf, file.name, (done, total) => reportExtraction?.(done, total), { figures }),
      );

    const contentFor = (options: ConvertOptions, figures: boolean, onProgress: (p: Progress) => void) =>
      options.ocr
        ? cached(`ocr:${options.ocrLang}`, () =>
            import('./ocr').then((m) => m.ocrDocument(pdf, options.title, options.ocrLang, onProgress)),
          )
        : getText(figures);

    return {
      file,
      pageCount: pdf.numPages,
      metadata: { title: str(info.Title) || baseName(file.name), author: str(info.Author) },
      outputs: OUTPUTS,
      isImageOnly: async () => (await getText()).textLength < pdf.numPages * MIN_CHARS_PER_PAGE,
      editor: {
        async load(options, onProgress) {
          reportExtraction = (done, total) => onProgress({ stage: 'extracting', done, total });
          try {
            return await contentFor(options, true, onProgress);
          } finally {
            reportExtraction = null;
          }
        },
        renderPage: async (n, width) => (await renderPage(pdf, n, { maxWidth: width, type: 'image/jpeg', quality: 0.85 })).blob,
      },
      async convert(outputId, options, labels, onProgress, edited): Promise<ConvertResult> {
        reportExtraction = (done, total) => onProgress({ stage: 'extracting', done, total });
        // Plain text has no use for pictures; every other output keeps them.
        // Paragraphs that run across pages are joined in the output (not in the editor, which works page by page).
        const textFor = () =>
          (edited ? Promise.resolve(edited) : contentFor(options, outputId !== 'txt', onProgress)).then(joinPageBreaks);
        try {
          return await convert(outputId as never, {
            pdf,
            getText: textFor,
            fileBase: baseName(file.name),
            options,
            labels,
            onProgress: (done, total) => onProgress({ stage: 'working', done, total }),
          });
        } finally {
          reportExtraction = null;
        }
      },
      dispose: () => void pdf.loadingTask.destroy(),
    };
  },
};
