import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DropZone } from './components/DropZone';
import { LANGUAGES } from './i18n';
import { findInput, INPUTS, type ConvertOptions, type ConvertResult, type Progress, type Source } from './inputs';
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
  ocrLang: 'eng',
};

/** Languages offered for OCR (Tesseract codes). */
const OCR_LANGS = [
  { code: 'por', label: 'Português' },
  { code: 'eng', label: 'English' },
  { code: 'spa', label: 'Español' },
  { code: 'fra', label: 'Français' },
  { code: 'deu', label: 'Deutsch' },
  { code: 'ita', label: 'Italiano' },
];

/** Default OCR language from the UI language. */
const ocrLangFor = (uiLang: string | undefined) =>
  uiLang?.startsWith('pt') ? 'por' : uiLang?.startsWith('es') ? 'spa' : 'eng';

export default function App() {
  const { t, i18n } = useTranslation();
  const [source, setSource] = useState<Source | null>(null);
  const [imageOnly, setImageOnly] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [outputId, setOutputId] = useState<string | null>(null);
  const [options, setOptions] = useState<ConvertOptions>(DEFAULT_OPTIONS);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });

  useEffect(() => () => source?.dispose(), [source]);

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
        setOptions((o) => ({ ...o, ...opened.metadata, ocr: false, ocrLang: ocrLangFor(i18n.resolvedLanguage) }));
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
    [t, i18n],
  );

  const output = source?.outputs.find((o) => o.id === outputId) ?? null;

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

  return (
    <div className="app">
      <header className="header">
        <div className="brand">
          <span className="logo" aria-hidden>
            ⇄
          </span>
          <h1>{t('app.name')}</h1>
        </div>
        <label className="lang">
          <span className="sr-only">{t('language')}</span>
          <select value={i18n.resolvedLanguage} onChange={(e) => i18n.changeLanguage(e.target.value)}>
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
      </header>

      <main>
        <p className="tagline">{t('app.tagline')}</p>
        <p className="privacy">🔒 {t('app.privacy')}</p>

        {!source ? (
          <DropZone onFile={onFile} />
        ) : (
          <div className="file-card">
            <div className="file-icon">{source.file.name.split('.').pop()?.toUpperCase().slice(0, 4)}</div>
            <div className="file-meta">
              <strong title={source.file.name}>{source.file.name}</strong>
              <span>
                {source.pageCount != null && `${t('file.pages', { count: source.pageCount })} · `}
                {formatBytes(source.file.size)}
              </span>
            </div>
            <button className="link" disabled={busy} onClick={() => setSource(null)}>
              {t('file.change')}
            </button>
          </div>
        )}
        {loadError && <p className="error">{loadError}</p>}

        {source && (
          <>
            {imageOnly && <p className="warning">{t('file.imageOnly')}</p>}

            <section>
              <h2>{t('formats.heading')}</h2>
              <div className="formats" role="radiogroup">
                {source.outputs.map((f) => (
                  <button
                    key={f.id}
                    role="radio"
                    aria-checked={outputId === f.id}
                    className={`format ${outputId === f.id ? 'selected' : ''} ${imageOnly && !options.ocr && f.needsText && !f.options.includes('epubLayout') ? 'dim' : ''}`}
                    disabled={busy}
                    onClick={() => {
                      setOutputId(f.id);
                      setStatus({ kind: 'idle' });
                    }}
                  >
                    <span className="ext">{f.ext}</span>
                    <span className="desc">{t(`formats.${f.id}`)}</span>
                  </button>
                ))}
              </div>
            </section>

            {output && output.options.length > 0 && (
              <section className="options">
                <h2>{t('options.heading')}</h2>
                {has('metadata') && (
                  <div className="row">
                    <label>
                      {t('options.title')}
                      <input value={options.title} disabled={busy} onChange={(e) => set('title', e.target.value)} />
                    </label>
                    <label>
                      {t('options.author')}
                      <input value={options.author} disabled={busy} onChange={(e) => set('author', e.target.value)} />
                    </label>
                  </div>
                )}
                {has('epubLayout') && (
                  <fieldset disabled={busy}>
                    <legend>{t('options.epubMode')}</legend>
                    {(['text', 'images'] as const).map((m) => (
                      <label key={m} className="choice">
                        <input type="radio" name="epubMode" checked={options.epubMode === m} onChange={() => set('epubMode', m)} />
                        <span>
                          <strong>{t(m === 'text' ? 'options.epubText' : 'options.epubImages')}</strong>
                          <small>{t(m === 'text' ? 'options.epubTextHint' : 'options.epubImagesHint')}</small>
                        </span>
                      </label>
                    ))}
                    {options.epubMode === 'text' && (
                      <label className="check">
                        <input type="checkbox" checked={options.epubCover} onChange={(e) => set('epubCover', e.target.checked)} />
                        {t('options.cover')}
                      </label>
                    )}
                  </fieldset>
                )}
                {showOcr && (
                  <fieldset disabled={busy}>
                    <legend>{t('options.ocrHeading')}</legend>
                    <label className="check">
                      <input type="checkbox" checked={options.ocr} onChange={(e) => set('ocr', e.target.checked)} />
                      <span>
                        {t('options.ocr')}
                        <small className="hint">{t('options.ocrHint')}</small>
                      </span>
                    </label>
                    {options.ocr && (
                      <label className="narrow">
                        {t('options.ocrLang')}
                        <select value={options.ocrLang} onChange={(e) => set('ocrLang', e.target.value)}>
                          {OCR_LANGS.map((l) => (
                            <option key={l.code} value={l.code}>
                              {l.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </fieldset>
                )}
                {showImageWidth && (
                  <label className="narrow">
                    {t('options.imageWidth')}
                    <select value={options.imageWidth} disabled={busy} onChange={(e) => set('imageWidth', Number(e.target.value))}>
                      {[800, 1200, 1600, 2400, 3200].map((w) => (
                        <option key={w} value={w}>
                          {w}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </section>
            )}

            {output && (
              <div className="actions">
                <button className="primary" disabled={busy} onClick={run}>
                  {t('convert.button', { format: output.ext })}
                </button>
                {status.kind === 'busy' && (
                  <div className="progress" aria-live="polite">
                    <progress value={status.progress?.total ? status.progress.done : undefined} max={status.progress?.total || undefined} />
                    <span>
                      {status.progress
                        ? t(`convert.${status.progress.stage}`, { done: status.progress.done, total: status.progress.total })
                        : t('convert.starting')}
                    </span>
                  </div>
                )}
                {status.kind === 'done' && (
                  <p className="success" aria-live="polite">
                    {t('convert.done', { file: status.result.fileName, size: formatBytes(status.result.blob.size) })}{' '}
                    <button className="link" onClick={() => downloadBlob(status.result.blob, status.result.fileName)}>
                      {t('convert.downloadAgain')}
                    </button>
                  </p>
                )}
                {status.kind === 'error' && <p className="error">{t('convert.error', { message: status.message })}</p>}
              </div>
            )}
          </>
        )}
      </main>

      <footer>{t('footer.note')}</footer>
    </div>
  );
}
