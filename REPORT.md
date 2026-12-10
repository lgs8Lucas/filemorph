# Implementation report

Decisions taken while building the first version (2026-12-10).

## Decisions

- **Name: FileMorph.** The name deliberately does not mention PDF, since more input types are planned.
- **Pluggable inputs.** `src/inputs` holds a registry of input types behind a generic `InputFormat`/`Source` contract. PDF is the first; the UI has no PDF-specific code paths besides option groups declared by each output.
- **100% client-side** (pdf.js, JSZip, docx). Privacy, no server costs, and static hosting. Trade-off: very large PDFs depend on the user's device memory.
- **Stack:** Vite + React 19 + TypeScript, i18next (en, pt-BR, es; browser-language detection, choice persisted in localStorage).
- **Converters are lazy-loaded** per output format to keep the initial bundle smaller.
- **EPUB 3** with a nav document plus `toc.ncx` for older readers; fixed-layout metadata in page-image mode.

## Testing

- End-to-end with Playwright (Chromium) on a generated 3-chapter PDF: every format downloaded; Markdown/EPUB content checked (heading detection, chapter split, hyphenation rejoin, XML escaping); every EPUB XHTML/OPF/NCX file parses as valid XML; unsupported file types show the localized error.
- **Not done:** validation with the official `epubcheck` (downloading it was blocked in this session). Recommended: `java -jar epubcheck.jar file.epub`.

## Limitations / next steps

- No OCR: scanned PDFs only produce good results with image-based outputs (could add tesseract.js).
- Complex layouts (multi-column, tables, footnotes) are flattened; images inside the PDF aren't extracted into text formats.
- Password-protected PDFs are not supported (could prompt for a password via pdf.js `onPassword`).
- Possible new inputs: DOCX, EPUB, images (→ PDF), Markdown/HTML (→ PDF/EPUB).
- Deploy (GitHub Pages/Vercel) not configured yet.
