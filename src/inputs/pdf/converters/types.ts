import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { ConvertLabels, ConvertOptions, ConvertResult } from '../../types';
import type { ExtractedDocument } from '../pdf';

export type { ConvertOptions, ConvertResult };

export type FormatId = 'epub' | 'docx' | 'html' | 'md' | 'txt' | 'png' | 'jpg';

export interface ConvertContext {
  pdf: PDFDocumentProxy;
  /** Extracts text on first use and caches it. */
  getText: () => Promise<ExtractedDocument>;
  fileBase: string;
  options: ConvertOptions;
  labels: ConvertLabels;
  onProgress: (done: number, total: number) => void;
}
