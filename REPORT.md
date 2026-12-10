# Implementation report

Decisions taken while building the first version (2026-12-10).

## Decisions

- **Name: FileMorph.** The name deliberately does not mention PDF, since more input types are planned.
- **Pluggable inputs.** `src/inputs` holds a registry of input types behind a generic `InputFormat`/`Source` contract. PDF is the first; the UI has no PDF-specific code paths besides option groups declared by each output.
- **100% client-side** (pdf.js, JSZip, docx). Privacy, no server costs, and static hosting. Trade-off: very large PDFs depend on the user's device memory.
- **Stack:** Vite + React 19 + TypeScript, i18next (en, pt-BR, es; browser-language detection, choice persisted in localStorage).
- **Converters are lazy-loaded** per output format to keep the initial bundle smaller.
- **EPUB 3** with a nav document plus `toc.ncx` for older readers; fixed-layout metadata in page-image mode.

## OCR (added 2026-12-10)

- Image-only PDFs are detected and OCR is switched on by default for text outputs; the OCR language defaults to the UI language (pt/en/es; fr/de/it also offered).
- Pages are rendered at 2000px and recognized with tesseract.js; the result is cached per language for the loaded file.
- Tesseract tends to merge headings and paragraphs, so lines are regrouped by vertical gaps and line-height changes.
- Tested end-to-end on a generated scanned PDF (Portuguese, accents): headings, paragraphs and EPUB chapters came out correctly.

## Faithful OCR (2026-12-10)

Driven by a real scanned book (63 pages, ~120 dpi, illustrated). Changes:

- **Illustrations are kept as images.** `layout.findFigures` finds inked regions not covered by confident text, crops them and places them where they were, with the short centred line below as caption (`<figure>`/`<figcaption>` in EPUB/HTML, images in DOCX, a ZIP with `images/` for Markdown). Also applied to text-layer PDFs (pages are rendered when the output keeps images).
- **Text swallowed into a picture** (line-sized strips at a figure's edge, separated by a blank gap) is re-read as text.
- **Language auto-detection** from function words (default "Detect automatically"); the first pages are re-read if the guess changes. The wrong model (Portuguese on an English book) roughly doubled the errors.
- **Page segmentation mode AUTO** (instead of Tesseract's single-block default): keeps pictures, ornaments and headings out of the running text.
- **"I" misreadings** (`|`, `[`, `]`, `l`, `T`, `TI`, `1`) fixed with English-only rules applied to whole paragraphs (the disambiguating word is often on the next line). Numbers are preserved ("page 1 of", "1 Read the…").
- **Drop caps**: detected (glued to a line, split off as a line, or dropped entirely and visible only as a deep two-line indent), read alone from a tight crop with a white margin, and put back; the lines beside are re-read without it.
- **Chapters from drop caps**: in scanned books the centred short lines above a drop-cap paragraph become the chapter heading; EPUB splits on the first heading level that occurs ≥3 times, titles include section names ("Mina's Story — Lucy in danger").
- **Running headers / page numbers** removed (repeated or numbered short body-size lines at the page edges); larger repeated titles are kept.
- **Paragraphs** split on first-line indents, measured against the column edge of long lines (dialogue-heavy pages).
- Quotes normalized to the style the book uses.

Result on the test book: table of contents identical to the book's six chapters, all 21 illustrations + cover extracted with 17 captions, no remaining "I" errors in a scan of the text. Remaining OCR word errors that need a dictionary ("eves"/"eyes", "bis"/"his") are left as is.

Unit tests: `npm test` (Vitest) for text fixes, layout analysis and chapter splitting.

## Editor (2026-12-10)

- `Source.editor` (optional capability): `load()` returns the same content the text outputs use (cached, so OCR runs once), `renderPage()` renders the original page; `convert(..., edited)` uses the edited copy.
- The editor works page by page on a copy (`cloneDocument`); pages are compared with `sameBlocks` to show what changed and to restore a page. Edits are dropped when the file or the OCR settings change.
- Not done: undo/redo, saving edits between visits, editing in EPUB page-image mode (it has no text).

## Testing

- End-to-end with Playwright (Chromium) on a generated 3-chapter PDF: every format downloaded; Markdown/EPUB content checked (heading detection, chapter split, hyphenation rejoin, XML escaping); every EPUB XHTML/OPF/NCX file parses as valid XML; unsupported file types show the localized error.
- **Not done:** validation with the official `epubcheck` (downloading it was blocked in this session). Recommended: `java -jar epubcheck.jar file.epub`.

## Limitations / next steps

- OCR (tesseract.js) engine and language data load from the jsDelivr CDN on first use; could be self-hosted for offline use. OCR quality depends on scan quality; heading detection uses relative line height and may misfire.
- Complex layouts (multi-column, tables, footnotes) are flattened; images inside the PDF aren't extracted into text formats.
- Password-protected PDFs are not supported (could prompt for a password via pdf.js `onPassword`).
- Possible new inputs: DOCX, EPUB, images (→ PDF), Markdown/HTML (→ PDF/EPUB).
- Deploy (GitHub Pages/Vercel) not configured yet.
