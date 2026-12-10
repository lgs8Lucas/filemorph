# FileMorph

<img src="public/mark.svg" width="56" alt="FileMorph logo" />

Convert files to other formats entirely in the browser — nothing is uploaded to a server. Brand guidelines: [BRAND.md](BRAND.md).

**Supported today:** PDF → EPUB, DOCX, HTML, Markdown, TXT, PNG, JPG.

UI available in English, Português (Brasil) and Español.

## Development

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # static site in dist/
npm run lint
```

The build output in `dist/` is a static site and can be hosted anywhere (GitHub Pages, Netlify, Vercel, Cloudflare Pages…).

## Architecture

```
src/
  inputs/
    types.ts          # InputFormat / Source / OutputFormat contracts
    index.ts          # registry of supported input types
    pdf/
      index.ts        # PDF input: opens the file, lists its outputs
      pdf.ts          # pdf.js text extraction (headings/paragraphs) and page rendering
      chapters.ts     # chapter splitting for EPUB
      converters/     # one module per output format (loaded on demand)
  i18n/               # i18next setup and locale files
  components/
  App.tsx             # generic UI driven by the registry
```

### Adding a new input type

1. Create `src/inputs/<type>/index.ts` exporting an `InputFormat` (`accept`, `matches`, `open`).
2. `open()` returns a `Source` listing its `outputs` and implementing `convert()`.
3. Register it in `src/inputs/index.ts` and add `formats.<outputId>` descriptions to the locale files.

The drop zone, accepted file types and format picker update automatically.

## How PDF conversion works

- **Text formats** (EPUB, DOCX, HTML, MD, TXT) use the PDF's text layer. Lines are rebuilt from text positions; headings are detected by font size relative to the body text; paragraphs by line spacing; words hyphenated across lines are rejoined.
- **EPUB** has two modes: *reflowable text* (split into chapters by detected headings, or every 10 pages when there are none; optional cover from page 1) and *page images* (fixed-layout EPUB, keeps the exact look — best for scanned PDFs).
- **Review and edit**: for text outputs, an editor shows each original page next to its recognized content (edit text, change paragraph/heading, merge, reorder, insert or delete blocks, edit image captions, restore a page). The edited content is what gets converted. Paragraphs running across pages are joined automatically in the output.
- **PNG/JPG** render each page; multi-page documents are downloaded as a ZIP.
- Scanned (image-only) PDFs are detected and **OCR** (tesseract.js) is enabled to recognize their text. The OCR engine and language data are downloaded on first use; the file itself never leaves the browser.
