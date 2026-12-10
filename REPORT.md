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

## Testing

- End-to-end with Playwright (Chromium) on a generated 3-chapter PDF: every format downloaded; Markdown/EPUB content checked (heading detection, chapter split, hyphenation rejoin, XML escaping); every EPUB XHTML/OPF/NCX file parses as valid XML; unsupported file types show the localized error.
- **Not done:** validation with the official `epubcheck` (downloading it was blocked in this session). Recommended: `java -jar epubcheck.jar file.epub`.

## Limitations / next steps

- OCR (tesseract.js) engine and language data load from the jsDelivr CDN on first use; could be self-hosted for offline use. OCR quality depends on scan quality; heading detection uses relative line height and may misfire.
- Complex layouts (multi-column, tables, footnotes) are flattened; images inside the PDF aren't extracted into text formats.
- Password-protected PDFs are not supported (could prompt for a password via pdf.js `onPassword`).
- Possible new inputs: DOCX, EPUB, images (→ PDF), Markdown/HTML (→ PDF/EPUB).
- Deploy (GitHub Pages/Vercel) not configured yet.
