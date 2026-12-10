import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ACCEPT, INPUTS } from '../inputs';
import { Mark } from './Logo';

export function DropZone({ onFile }: { onFile: (file: File) => void }) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  return (
    <div
      className={`dropzone ${over ? 'over' : ''}`}
      role="button"
      tabIndex={0}
      onClick={() => input.current?.click()}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files[0];
        if (f) onFile(f);
      }}
    >
      <Mark size={64} animated />
      <p className="drop-title">{t('drop.title')}</p>
      <p className="drop-sub">
        {t('drop.or')} <span className="drop-browse">{t('drop.browse')}</span>
      </p>
      <div className="chips">
        {INPUTS.map((i) => (
          <span key={i.id} className="chip">
            {i.label}
          </span>
        ))}
      </div>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = '';
        }}
      />
    </div>
  );
}
