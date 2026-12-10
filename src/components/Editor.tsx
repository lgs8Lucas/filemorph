import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Block, ExtractedDocument, Figure, Source } from '../inputs';
import { countEditedPages, sameBlocks } from '../inputs/document';

interface EditorProps {
  source: Source;
  /** Content as recognized, to restore pages. */
  original: ExtractedDocument;
  doc: ExtractedDocument;
  onChange: (doc: ExtractedDocument) => void;
  onClose: () => void;
  /** The convert button and its status, rendered by the app. */
  actions: ReactNode;
}

type BlockType = 'p' | 'h1' | 'h2' | 'h3';

const typeOf = (b: Block): BlockType | null =>
  b.kind === 'paragraph' ? 'p' : b.kind === 'heading' ? (`h${b.level}` as BlockType) : null;

function withType(b: Block, type: BlockType): Block {
  if (b.kind === 'figure') return b;
  return type === 'p' ? { kind: 'paragraph', text: b.text } : { kind: 'heading', level: Number(type[1]) as 1 | 2 | 3, text: b.text };
}

const PAGE_WIDTH = 1000;

/**
 * Side-by-side review: the original page on the left, its recognized content
 * on the right, editable block by block.
 */
export function Editor({ source, original, doc, onChange, onClose, actions }: EditorProps) {
  const { t } = useTranslation();
  const [index, setIndex] = useState(0);
  const [loaded, setLoaded] = useState<{ n: number; url: string } | null>(null);
  const pageUrls = useRef(new Map<number, Promise<string>>());
  // Object URLs for figure images, created on first display and freed on close.
  const [figureUrls] = useState(() => new Map<Blob, string>());

  const page = doc.pages[index];
  const total = doc.pages.length;
  const modifiedPages = countEditedPages(original, doc);
  const pageModified = !sameBlocks(page.blocks, original.pages[index].blocks);
  const pageUrl = loaded?.n === page.number ? loaded.url : null;

  // Render original pages on demand (and the next one ahead of time).
  useEffect(() => {
    const load = (n: number) => {
      let url = pageUrls.current.get(n);
      if (!url && source.editor) {
        url = source.editor.renderPage(n, PAGE_WIDTH).then((blob) => URL.createObjectURL(blob));
        pageUrls.current.set(n, url);
      }
      return url;
    };
    let alive = true;
    load(page.number)?.then((url) => alive && setLoaded({ n: page.number, url }));
    if (index + 1 < total) void load(doc.pages[index + 1].number);
    return () => {
      alive = false;
    };
  }, [index, page.number, total, doc.pages, source]);

  // Free object URLs when the editor closes.
  useEffect(() => {
    const pages = pageUrls.current;
    return () => {
      pages.forEach((p) => p.then((u) => URL.revokeObjectURL(u)));
      figureUrls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [figureUrls]);

  // Keyboard: Alt+← / Alt+→ to change page.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      if (e.key === 'ArrowLeft') setIndex((i) => Math.max(0, i - 1));
      if (e.key === 'ArrowRight') setIndex((i) => Math.min(total - 1, i + 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [total]);

  const figureUrl = (f: Figure) => {
    let u = figureUrls.get(f.image);
    if (!u) {
      u = URL.createObjectURL(f.image);
      figureUrls.set(f.image, u);
    }
    return u;
  };

  const setBlocks = (fn: (blocks: Block[]) => Block[]) =>
    onChange({ ...doc, pages: doc.pages.map((p, i) => (i === index ? { ...p, blocks: fn(p.blocks) } : p)) });
  const update = (k: number, b: Block) => setBlocks((bs) => bs.map((x, i) => (i === k ? b : x)));
  const remove = (k: number) => setBlocks((bs) => bs.filter((_, i) => i !== k));
  const insertAfter = (k: number) => setBlocks((bs) => [...bs.slice(0, k + 1), { kind: 'paragraph', text: '' }, ...bs.slice(k + 1)]);
  const mergeNext = (k: number) =>
    setBlocks((bs) => {
      const a = bs[k];
      const b = bs[k + 1];
      if (!a || !b || a.kind === 'figure' || b.kind === 'figure') return bs;
      const text = /\p{L}-$/u.test(a.text) && /^\p{Ll}/u.test(b.text) ? a.text.slice(0, -1) + b.text : `${a.text} ${b.text}`;
      return [...bs.slice(0, k), { ...a, text }, ...bs.slice(k + 2)];
    });
  const move = (k: number, d: -1 | 1) =>
    setBlocks((bs) => {
      const j = k + d;
      if (j < 0 || j >= bs.length) return bs;
      const copy = [...bs];
      [copy[k], copy[j]] = [copy[j], copy[k]];
      return copy;
    });
  const restorePage = () => setBlocks(() => original.pages[index].blocks.map((b) => ({ ...b })));

  return (
    <div className="editor">
      <div className="editor-bar card">
        <button className="ghost" onClick={onClose}>
          ← {t('editor.back')}
        </button>
        <div className="pager" role="group" aria-label={t('editor.pages')}>
          <button className="icon-btn" disabled={index === 0} onClick={() => setIndex(index - 1)} aria-label={t('editor.prev')} title={t('editor.prev')}>
            ‹
          </button>
          <label className="pager-input">
            <span className="sr-only">{t('editor.goTo')}</span>
            <input
              type="number"
              min={1}
              max={total}
              value={index + 1}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (n >= 1 && n <= total) setIndex(n - 1);
              }}
            />
            <span className="muted">/ {total}</span>
          </label>
          <button className="icon-btn" disabled={index === total - 1} onClick={() => setIndex(index + 1)} aria-label={t('editor.next')} title={t('editor.next')}>
            ›
          </button>
        </div>
        <span className="muted editor-count">{t('editor.modified', { count: modifiedPages })}</span>
        <div className="editor-actions">{actions}</div>
      </div>

      <div className="editor-panes">
        <section className="pane card">
          <header className="pane-head">
            <h2>{t('editor.original')}</h2>
            <span className="muted">{t('editor.pageN', { n: page.number })}</span>
          </header>
          <div className="pane-body original">
            {pageUrl ? <img src={pageUrl} alt={t('editor.pageN', { n: page.number })} /> : <div className="page-skeleton" />}
          </div>
        </section>

        <section className="pane card">
          <header className="pane-head">
            <h2>
              {t('editor.edited')}
              {pageModified && <span className="dot-badge">{t('editor.changed')}</span>}
            </h2>
            <button className="link" disabled={!pageModified} onClick={restorePage}>
              {t('editor.restorePage')}
            </button>
          </header>
          <div className="pane-body blocks">
            {page.blocks.length === 0 && <p className="muted empty">{t('editor.emptyPage')}</p>}
            {page.blocks.map((b, k) => (
              <BlockRow
                key={`${index}-${k}`}
                block={b}
                first={k === 0}
                last={k === page.blocks.length - 1}
                canMerge={b.kind !== 'figure' && page.blocks[k + 1] !== undefined && page.blocks[k + 1].kind !== 'figure'}
                figureUrl={b.kind === 'figure' ? figureUrl(b) : undefined}
                onChange={(nb) => update(k, nb)}
                onRemove={() => remove(k)}
                onInsert={() => insertAfter(k)}
                onMerge={() => mergeNext(k)}
                onMove={(d) => move(k, d)}
              />
            ))}
            <button className="add-block" onClick={() => insertAfter(page.blocks.length - 1)}>
              + {t('editor.addParagraph')}
            </button>
          </div>
        </section>
      </div>
      <p className="muted editor-hint">{t('editor.hint')}</p>
    </div>
  );
}

interface BlockRowProps {
  block: Block;
  first: boolean;
  last: boolean;
  canMerge: boolean;
  figureUrl?: string;
  onChange: (b: Block) => void;
  onRemove: () => void;
  onInsert: () => void;
  onMerge: () => void;
  onMove: (d: -1 | 1) => void;
}

function BlockRow({ block, first, last, canMerge, figureUrl, onChange, onRemove, onInsert, onMerge, onMove }: BlockRowProps) {
  const { t } = useTranslation();
  const type = typeOf(block);

  return (
    <div className={`block-row kind-${type ?? 'figure'}`}>
      <div className="block-tools">
        {type ? (
          <select value={type} onChange={(e) => onChange(withType(block, e.target.value as BlockType))} aria-label={t('editor.type')}>
            <option value="p">{t('editor.types.p')}</option>
            <option value="h1">{t('editor.types.h1')}</option>
            <option value="h2">{t('editor.types.h2')}</option>
            <option value="h3">{t('editor.types.h3')}</option>
          </select>
        ) : (
          <span className="block-kind">{t('editor.figure')}</span>
        )}
        <span className="spacer" />
        <IconButton label={t('editor.moveUp')} disabled={first} onClick={() => onMove(-1)} d="M12 19V5M6 11l6-6 6 6" />
        <IconButton label={t('editor.moveDown')} disabled={last} onClick={() => onMove(1)} d="M12 5v14M6 13l6 6 6-6" />
        <IconButton label={t('editor.mergeNext')} disabled={!canMerge} onClick={onMerge} d="M8 4v6a4 4 0 0 0 8 0V4M12 14v6" />
        <IconButton label={t('editor.insertBelow')} onClick={onInsert} d="M12 5v14M5 12h14" />
        <IconButton label={t('editor.delete')} onClick={onRemove} d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" danger />
      </div>
      {block.kind === 'figure' ? (
        <div className="block-figure">
          <img src={figureUrl} alt={block.caption ?? ''} />
          <input
            placeholder={t('editor.caption')}
            aria-label={t('editor.caption')}
            value={block.caption ?? ''}
            onChange={(e) => onChange({ ...block, caption: e.target.value || undefined })}
          />
        </div>
      ) : (
        <AutoTextarea value={block.text} onChange={(text) => onChange({ ...block, text })} label={t(`editor.types.${type}`)} />
      )}
    </div>
  );
}

function IconButton({ label, d, onClick, disabled, danger }: { label: string; d: string; onClick: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <button className={`icon-btn small ${danger ? 'danger' : ''}`} title={label} aria-label={label} disabled={disabled} onClick={onClick}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={d} />
      </svg>
    </button>
  );
}

/** A textarea that grows with its content. */
function AutoTextarea({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return <textarea ref={ref} rows={1} value={value} aria-label={label} spellCheck onChange={(e) => onChange(e.target.value)} />;
}
