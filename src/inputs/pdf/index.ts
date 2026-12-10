import type { ConvertResult, InputFormat, OutputFormat, Source } from '../types';
import { convert } from './converters';
import { extractDocument, openPdf, type ExtractedDocument } from './pdf';
import { baseName } from '../../lib/util';

const OUTPUTS: OutputFormat[] = [
  { id: 'epub', ext: 'EPUB', options: ['metadata', 'epubLayout'], needsText: true },
  { id: 'docx', ext: 'DOCX', options: ['metadata'], needsText: true },
  { id: 'html', ext: 'HTML', options: ['metadata'], needsText: true },
  { id: 'md', ext: 'MD', options: ['metadata'], needsText: true },
  { id: 'txt', ext: 'TXT', options: [], needsText: true },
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

    let text: Promise<ExtractedDocument> | null = null;
    let reportExtraction: ((done: number, total: number) => void) | null = null;
    const getText = () =>
      (text ??= extractDocument(pdf, file.name, (done, total) => reportExtraction?.(done, total)));

    return {
      file,
      pageCount: pdf.numPages,
      metadata: { title: str(info.Title) || baseName(file.name), author: str(info.Author) },
      outputs: OUTPUTS,
      isImageOnly: async () => (await getText()).textLength < pdf.numPages * MIN_CHARS_PER_PAGE,
      async convert(outputId, options, labels, onProgress): Promise<ConvertResult> {
        reportExtraction = (done, total) => onProgress({ stage: 'extracting', done, total });
        try {
          return await convert(outputId as never, {
            pdf,
            getText,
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
