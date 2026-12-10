/**
 * The structured content of a document, shared by every input type: what
 * converters write out and what the editor lets people review and change.
 */

export interface Figure {
  kind: 'figure';
  image: Blob;
  /** Pixel size of the image. */
  width: number;
  height: number;
  /** Width relative to the page width (0–1), to keep the original proportions. */
  widthRatio: number;
  /** Share of the page area the figure covers (0–1). */
  coverage: number;
  caption?: string;
}

export type Block =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'paragraph'; text: string }
  | Figure;

export interface PageContent {
  number: number;
  blocks: Block[];
}

export interface ExtractedDocument {
  title: string;
  author: string;
  language: string;
  numPages: number;
  pages: PageContent[];
  /** Total characters of extracted text; ~0 usually means a scanned PDF. */
  textLength: number;
}

/** A copy that can be edited without touching the original (images are shared). */
export function cloneDocument(doc: ExtractedDocument): ExtractedDocument {
  return { ...doc, pages: doc.pages.map((p) => ({ ...p, blocks: p.blocks.map((b) => ({ ...b })) })) };
}

/** True when two lists of blocks have the same content (images compared by identity). */
export function sameBlocks(a: Block[], b: Block[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((x, i) => {
    const y = b[i];
    if (x.kind === 'figure' || y.kind === 'figure') {
      return x.kind === 'figure' && y.kind === 'figure' && x.image === y.image && x.caption === y.caption;
    }
    if (x.kind !== y.kind || x.text !== y.text) return false;
    return x.kind !== 'heading' || (y.kind === 'heading' && x.level === y.level);
  });
}

export function countEditedPages(original: ExtractedDocument, edited: ExtractedDocument): number {
  return edited.pages.filter((p, i) => !sameBlocks(p.blocks, original.pages[i]?.blocks ?? [])).length;
}

/** Join a continuation onto a paragraph, re-joining a word hyphenated at the break. */
function joinText(a: string, b: string): string {
  if (/\p{L}-$/u.test(a) && /^\p{Ll}/u.test(b)) return a.slice(0, -1) + b;
  return `${a} ${b}`;
}

/**
 * Paragraphs often run on from one page to the next. When the last paragraph
 * of a page has no closing punctuation and the next page's first paragraph
 * starts in lower case (or the word was hyphenated), join them so the output
 * reads as one paragraph. Pictures in between stay where they are.
 * Returns a new document; the input is not modified.
 */
export function joinPageBreaks(doc: ExtractedDocument): ExtractedDocument {
  const pages = doc.pages.map((p) => ({ ...p, blocks: [...p.blocks] }));
  for (let i = 0; i + 1 < pages.length; i++) {
    const cur = pages[i].blocks;
    const next = pages[i + 1].blocks;
    const lastIdx = cur.findLastIndex((b) => b.kind !== 'figure');
    const firstIdx = next.findIndex((b) => b.kind !== 'figure');
    if (lastIdx < 0 || firstIdx < 0) continue;
    const last = cur[lastIdx];
    const first = next[firstIdx];
    if (last.kind !== 'paragraph' || first.kind !== 'paragraph') continue;
    const open = !/[.!?:…’”"')\]]$/.test(last.text) || /\p{L}-$/u.test(last.text);
    const continues = /^\p{Ll}/u.test(first.text) || /\p{L}-$/u.test(last.text);
    if (!open || !continues) continue;
    cur[lastIdx] = { kind: 'paragraph', text: joinText(last.text, first.text) };
    next.splice(firstIdx, 1);
  }
  return { ...doc, pages };
}
