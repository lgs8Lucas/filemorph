import { useId } from 'react';

/**
 * FileMorph mark: a page whose lines of text dissolve into particles —
 * a file changing its shape. See BRAND.md for usage rules.
 */
export function Mark({ size = 40, animated = false, className = '' }: { size?: number; animated?: boolean; className?: string }) {
  const id = useId().replace(/:/g, '');
  const g = `fm-g-${id}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      className={`mark ${animated ? 'mark-animated' : ''} ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="48" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#5B3DF5" />
          <stop offset="0.55" stopColor="#A13CE0" />
          <stop offset="1" stopColor="#FF6A3D" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="13" fill={`url(#${g})`} />
      <path d="M18 11.5H25.5A12.5 12.5 0 0 1 25.5 36.5H11.5V18Z" fill="#fff" />
      <path d="M18 11.5V18H11.5Z" fill="#fff" opacity=".55" />
      <g stroke={`url(#${g})`} strokeLinecap="round" strokeWidth="2.6">
        <path d="M15.5 21.5H24" />
        <path d="M15.5 26H26.5" />
        <path d="M15.5 30.5H21.5" />
      </g>
      <g fill={`url(#${g})`} className="mark-dots">
        <circle cx="28.6" cy="21.5" r="1.45" />
        <circle cx="32.2" cy="21.5" r="1" />
        <circle cx="31" cy="26" r="1.45" />
        <circle cx="34.6" cy="26" r=".95" />
        <circle cx="26" cy="30.5" r="1.45" />
        <circle cx="29.6" cy="30.5" r="1" />
      </g>
    </svg>
  );
}

export function Logo({ size = 36 }: { size?: number }) {
  return (
    <span className="logo">
      <Mark size={size} />
      <span className="wordmark">
        File<span className="wordmark-accent">Morph</span>
      </span>
    </span>
  );
}
