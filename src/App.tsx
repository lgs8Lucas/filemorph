import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DropZone } from './components/DropZone';
import { Editor } from './components/Editor';
import { FormatIcon } from './components/FormatIcon';
import { Logo, Mark } from './components/Logo';
import { LANGUAGES } from './i18n';
import { findInput, INPUTS, type ConvertOptions, type ConvertResult, type ExtractedDocument, type Progress, type Source } from './inputs';
import { cloneDocument, countEditedPages } from './inputs/document';
import { downloadBlob, formatBytes } from './lib/util';

type Status =
  | { kind: 'idle' }
  | { kind: 'busy'; progress: Progress | null }
  | { kind: 'done'; result: ConvertResult }
  | { kind: 'error'; message: string };

const DEFAULT_OPTIONS: ConvertOptions = {
  title: '',
  author: '',
  epubMode: 'text',
  epubCover: true,
  imageWidth: 1600,
  ocr: false,
  ocrLang: 'auto',
};

/** Languages offered for OCR (Tesseract codes). */
const OCR_LANGS = [
  { code: 'auto', label: '' },
  { code: 'por', label: 'Português' },
  { code: 'eng', label: 'English' },
  { code: 'spa', label: 'Español' },
  { code: 'fra', label: 'Français' },
  { code: 'deu', label: 'Deutsch' },
  { code: 'ita', label: 'Italiano' },
];


export default function App() {
  const { t, i18n } = useTranslation();
  const [source, setSource] = useState<Source | null>(null);
  const [imageOnly, setImageOnly] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [outputId, setOutputId] = useState<string | null>(null);
  const [options, setOptions] = useState<ConvertOptions>(DEFAULT_OPTIONS);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  /** Recognized content and the user's edited copy, once the editor was opened. */
  const [stored, setContent] = useState<{ key: string; source: Source; original: ExtractedDocument; edited: ExtractedDocument } | null>(null);
  const [editing, setEditing] = useState(false);

  useEffect(() => () => source?.dispose(), [source]);
  // Edits belong to one file and one way of reading it: changing either drops them.
  const contentKey = `${options.ocr}:${options.ocrLang}`;
  const content = stored && stored.source === source && stored.key === contentKey ? stored : null;

  const onFile = useCallback(
    async (file: File) => {
      setLoadError(null);
      setStatus({ kind: 'idle' });
      const input = findInput(file);
      if (!input) {
        setLoadError(t('drop.unsupported', { types: INPUTS.map((i) => i.label).join(', ') }));
        return;
      }
      try {
        const opened = await input.open(file);
        setOptions((o) => ({ ...o, ...opened.metadata, ocr: false, ocrLang: 'auto' }));
        setOutputId(opened.outputs[0]?.id ?? null);
        setImageOnly(false);
        setSource(opened);
        // Analyse the content in the background to warn about image-only files.
        // Image-only files get OCR switched on by default.
        opened.isImageOnly().then((v) => {
          setImageOnly(v);
          if (v) setOptions((o) => ({ ...o, ocr: true }));
        }, () => {});
      } catch (e) {
        console.error(e);
        setLoadError(t('drop.loadError'));
      }
    },
    [t],
  );

  const output = source?.outputs.find((o) => o.id === outputId) ?? null;

  const openEditor = async () => {
    if (!source?.editor) return;
    if (content) {
      setEditing(true);
      return;
    }
    setStatus({ kind: 'busy', progress: null });
    try {
      const doc = await source.editor.load(options, (progress) => setStatus({ kind: 'busy', progress }));
      setContent({ key: contentKey, source, original: doc, edited: cloneDocument(doc) });
      setEditing(true);
      setStatus({ kind: 'idle' });
    } catch (e) {
      console.error(e);
      setStatus({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  };

  const run = async () => {
    if (!source || !output) return;
    setStatus({ kind: 'busy', progress: null });
    try {
      const result = await source.convert(
        output.id,
        options,
        {
          pageRange: (from, to) => t('labels.pageRange', { from, to }),
          page: (n) => t('labels.page', { n }),
          contents: t('labels.contents'),
        },
        (progress) => setStatus({ kind: 'busy', progress }),
        content?.edited,
      );
      downloadBlob(result.blob, result.fileName);
      setStatus({ kind: 'done', result });
    } catch (e) {
      console.error(e);
      setStatus({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  };

  const busy = status.kind === 'busy';
  const has = (group: string) => output?.options.includes(group as never) ?? false;
  const showOcr = has('ocr') && !(has('epubLayout') && options.epubMode === 'images');
  const showImageWidth = has('imageWidth') || (has('epubLayout') && options.epubMode === 'images');
  const set = <K extends keyof ConvertOptions>(k: K, v: ConvertOptions[K]) => setOptions((o) => ({ ...o, [k]: v }));

  const pct = status.kind === 'busy' && status.progress?.total ? (status.progress.done / status.progress.total) * 100 : null;
  const canEdit = !!source?.editor && !!output?.needsText && !(has('epubLayout') && options.epubMode === 'images');
  const editedPages = content ? countEditedPages(content.original, content.edited) : 0;

  const convertButton = output && (
    <button className="primary" disabled={busy} onClick={run}>
      {busy ? <span className="spinner" aria-hidden="true" /> : <FormatIcon id={output.id} />}
      {t('convert.button', { format: output.ext })}
    </button>
  );
  const statusView = (
    <div className="action-status" aria-live="polite">
      {status.kind === 'busy' && (
        <>
          <div className={`bar ${pct == null ? 'indeterminate' : ''}`}>
            <div className="bar-fill" style={pct != null ? { width: `${pct}%` } : undefined} />
          </div>
          <span className="muted">
            {status.progress
              ? t(`convert.${status.progress.stage}`, { done: status.progress.done, total: status.progress.total })
              : t('convert.starting')}
          </span>
        </>
      )}
      {status.kind === 'done' && (
        <p className="success">
          <span className="check-dot" aria-hidden="true">✓</span>
          <span>
            {t('convert.done', { file: status.result.fileName, size: formatBytes(status.result.blob.size) })}{' '}
            <button className="link" onClick={() => downloadBlob(status.result.blob, status.result.fileName)}>
              {t('convert.downloadAgain')}
            </button>
          </span>
        </p>
      )}
      {status.kind === 'error' && <p className="error">{t('convert.error', { message: status.message })}</p>}
      {status.kind === 'idle' && <span className="muted">{t('convert.ready')}</span>}
    </div>
  );

  const header = (
    <header className="header">
      <Logo />
      <label className="lang">
        <span className="sr-only">{t('language')}</span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z" />
        </svg>
        <select value={i18n.resolvedLanguage} onChange={(e) => i18n.changeLanguage(e.target.value)}>
          {LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>
              {l.label}
            </option>
          ))}
        </select>
      </label>
    </header>
  );

  if (editing && content && source) {
    return (
      <div className="app app-wide">
        <div className="backdrop" aria-hidden="true" />
        {header}
        <Editor
          source={source}
          original={content.original}
          doc={content.edited}
          onChange={(edited) => setContent({ ...content, edited })}
          onClose={() => setEditing(false)}
          actions={
            <>
              {convertButton}
              {statusView}
            </>
          }
        />
      </div>
    );
  }

  return (
    <div className="app">
      <div className="backdrop" aria-hidden="true" />
      {header}

      <main>
        <section className="hero">
          <h1>
            {t('hero.titleStart')} <span className="gradient-text">{t('hero.titleAccent')}</span>
          </h1>
          <p className="hero-sub">{t('app.tagline')}</p>
          <p className="badge">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <rect x="5" y="11" width="14" height="10" rx="2" />
              <path d="M8 11V8a4 4 0 0 1 8 0v3" />
            </svg>
            {t('app.privacy')}
          </p>
        </section>

        <section className="step">
          <StepTitle n={1} label={t('steps.file')} done={!!source} />
          {!source ? (
            <DropZone onFile={onFile} />
          ) : (
            <div className="card file-card">
              <div className="file-icon">{source.file.name.split('.').pop()?.toUpperCase().slice(0, 4)}</div>
              <div className="file-meta">
                <strong title={source.file.name}>{source.file.name}</strong>
                <span>
                  {source.pageCount != null && `${t('file.pages', { count: source.pageCount })} · `}
                  {formatBytes(source.file.size)}
                </span>
              </div>
              <button className="ghost" disabled={busy} onClick={() => setSource(null)}>
                {t('file.change')}
              </button>
            </div>
          )}
          {loadError && <p className="notice error">{loadError}</p>}
          {source && imageOnly && <p className="notice warning">{t('file.imageOnly')}</p>}
        </section>

        {source && (
          <>
            <section className="step">
              <StepTitle n={2} label={t('formats.heading')} done={!!output} />
              <div className="formats" role="radiogroup" aria-label={t('formats.heading')}>
                {source.outputs.map((f) => (
                  <button
                    key={f.id}
                    role="radio"
                    aria-checked={outputId === f.id}
                    className={`format fmt-${f.id} ${outputId === f.id ? 'selected' : ''} ${imageOnly && !options.ocr && f.needsText && !f.options.includes('epubLayout') ? 'dim' : ''}`}
                    disabled={busy}
                    onClick={() => {
                      setOutputId(f.id);
                      setStatus({ kind: 'idle' });
                    }}
                  >
                    <span className="format-icon">
                      <FormatIcon id={f.id} />
                    </span>
                    <span className="ext">{f.ext}</span>
                    <span className="desc">{t(`formats.${f.id}`)}</span>
                  </button>
                ))}
              </div>
            </section>

            {output && output.options.length > 0 && (
              <section className="step">
                <StepTitle n={3} label={t('options.heading')} />
                <div className="card options">
                  {has('metadata') && (
                    <div className="row">
                      <label className="field">
                        <span>{t('options.title')}</span>
                        <input value={options.title} disabled={busy} onChange={(e) => set('title', e.target.value)} />
                      </label>
                      <label className="field">
                        <span>{t('options.author')}</span>
                        <input value={options.author} disabled={busy} onChange={(e) => set('author', e.target.value)} />
                      </label>
                    </div>
                  )}
                  {has('epubLayout') && (
                    <fieldset disabled={busy}>
                      <legend>{t('options.epubMode')}</legend>
                      <div className="segmented">
                        {(['text', 'images'] as const).map((m) => (
                          <label key={m} className={`segment ${options.epubMode === m ? 'on' : ''}`}>
                            <input type="radio" name="epubMode" checked={options.epubMode === m} onChange={() => set('epubMode', m)} />
                            <strong>{t(m === 'text' ? 'options.epubText' : 'options.epubImages')}</strong>
                            <small>{t(m === 'text' ? 'options.epubTextHint' : 'options.epubImagesHint')}</small>
                          </label>
                        ))}
                      </div>
                      {options.epubMode === 'text' && (
                        <label className="toggle">
                          <input type="checkbox" checked={options.epubCover} onChange={(e) => set('epubCover', e.target.checked)} />
                          <span>{t('options.cover')}</span>
                        </label>
                      )}
                    </fieldset>
                  )}
                  {showOcr && (
                    <fieldset disabled={busy}>
                      <legend>{t('options.ocrHeading')}</legend>
                      <label className="toggle">
                        <input type="checkbox" checked={options.ocr} onChange={(e) => set('ocr', e.target.checked)} />
                        <span>
                          {t('options.ocr')}
                          <small>{t('options.ocrHint')}</small>
                        </span>
                      </label>
                      {options.ocr && (
                        <label className="field narrow">
                          <span>{t('options.ocrLang')}</span>
                          <select value={options.ocrLang} onChange={(e) => set('ocrLang', e.target.value)}>
                            {OCR_LANGS.map((l) => (
                              <option key={l.code} value={l.code}>
                                {l.code === 'auto' ? t('options.ocrAuto') : l.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </fieldset>
                  )}
                  {showImageWidth && (
                    <label className="field narrow">
                      <span>{t('options.imageWidth')}</span>
                      <select value={options.imageWidth} disabled={busy} onChange={(e) => set('imageWidth', Number(e.target.value))}>
                        {[800, 1200, 1600, 2400, 3200].map((w) => (
                          <option key={w} value={w}>
                            {w}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              </section>
            )}

            {output && (
              <section className="card action-bar">
                {convertButton}
                {canEdit && (
                  <button className="secondary" disabled={busy} onClick={openEditor}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
                    </svg>
                    {t(content ? 'editor.continue' : 'editor.open')}
                  </button>
                )}
                {statusView}
                {content && editedPages > 0 && (
                  <p className="edit-note">
                    {t('editor.usingEdits', { count: editedPages })}{' '}
                    <button className="link" disabled={busy} onClick={() => setContent({ ...content, edited: cloneDocument(content.original) })}>
                      {t('editor.discard')}
                    </button>
                  </p>
                )}
              </section>
            )}
          </>
        )}
      </main>

      <footer className="footer">
        <div className="footer-brand">
          <Mark size={22} />
          <span>{t('footer.brand')}</span>
        </div>
        <p>{t('footer.note')}</p>
      </footer>
    </div>
  );
}

function StepTitle({ n, label, done = false }: { n: number; label: string; done?: boolean }) {
  return (
    <h2 className="step-title">
      <span className={`step-num ${done ? 'done' : ''}`}>{done ? '✓' : n}</span>
      {label}
    </h2>
  );
}
