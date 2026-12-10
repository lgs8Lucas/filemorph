/**
 * Contracts shared by every input type. Supporting a new kind of file
 * (e.g. DOCX, images, EPUB) means implementing `InputFormat` and adding it
 * to the registry in `./index.ts`; the UI picks it up automatically.
 */

export interface OutputFormat {
  /** Stable id, also used as the i18n key `formats.<id>`. */
  id: string;
  /** Short label shown on the format card, e.g. "EPUB". */
  ext: string;
  /** Option groups the UI should show for this output. */
  options: OptionGroup[];
  /** Output depends on extracted text, so it is poor for image-only sources. */
  needsText?: boolean;
}

export type OptionGroup = 'metadata' | 'epubLayout' | 'imageWidth' | 'ocr';

export interface ConvertOptions {
  title: string;
  author: string;
  /** EPUB: 'text' reflows extracted text; 'images' embeds each page as a picture. */
  epubMode: 'text' | 'images';
  /** EPUB (text mode): use the first page as the cover. */
  epubCover: boolean;
  /** Width in pixels of rendered page images. */
  imageWidth: number;
  /** Recognize text from page images (OCR) instead of reading the text layer. */
  ocr: boolean;
  /** Tesseract language code(s), e.g. 'por' or 'por+eng'. */
  ocrLang: string;
}

export interface ConvertLabels {
  pageRange: (from: number, to: number) => string;
  page: (n: number) => string;
  contents: string;
}

export interface Progress {
  stage: 'extracting' | 'working' | 'ocrLoading' | 'ocr';
  done: number;
  total: number;
}

export interface ConvertResult {
  blob: Blob;
  fileName: string;
}

import type { ExtractedDocument } from './document';

export type { Block, ExtractedDocument, Figure, PageContent } from './document';

/** Lets people review and correct the recognized content before converting. */
export interface SourceEditor {
  /** Extract (or recognize) the content the text outputs would use. */
  load(options: ConvertOptions, onProgress: (p: Progress) => void): Promise<ExtractedDocument>;
  /** Render a page of the original file, for side-by-side comparison. */
  renderPage(pageNumber: number, width: number): Promise<Blob>;
}

/** A file that was opened successfully and can be converted. */
export interface Source {
  file: File;
  /** Page count, when the input has pages. */
  pageCount?: number;
  /** Metadata found in the file, used to prefill options. */
  metadata: { title: string; author: string };
  outputs: OutputFormat[];
  /** Resolves to true when the file has little or no extractable text. */
  isImageOnly(): Promise<boolean>;
  /** Present when the content can be reviewed and edited. */
  editor?: SourceEditor;
  /** `edited`: use this content instead of extracting it again. */
  convert(
    outputId: string,
    options: ConvertOptions,
    labels: ConvertLabels,
    onProgress: (p: Progress) => void,
    edited?: ExtractedDocument,
  ): Promise<ConvertResult>;
  dispose(): void;
}

export interface InputFormat {
  id: string;
  /** Label shown in the list of accepted types, e.g. "PDF". */
  label: string;
  /** Values for the file input's `accept` attribute. */
  accept: string[];
  matches(file: File): boolean;
  /** Throws when the file cannot be opened. */
  open(file: File): Promise<Source>;
}
