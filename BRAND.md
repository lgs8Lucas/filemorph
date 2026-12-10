# FileMorph — brand identity

## Idea

**FileMorph gives files a new shape.** The brand is about transformation that is
simple, fast and private: the file changes form, but never leaves your device.

- **Name:** FileMorph (always written with a capital F and M, one word).
- **Tagline:** "Give your files a new shape." · pt-BR: "Dê outra forma aos seus arquivos." · es: "Dale otra forma a tus archivos."
- **Voice:** direct, friendly, no jargon. Talk about what the person gets ("an e-book for your Kindle"), not about the technology. Always mention privacy when relevant.

## Mark

`public/mark.svg` — a page with a folded corner whose right side becomes a curve,
and whose lines of text dissolve into particles: the file is turning into something else.

| Asset | Use |
| --- | --- |
| `public/mark.svg` | Main mark (48px grid, rounded tile) |
| `public/favicon.svg` | Simplified mark for ≤ 32px (two lines, two particles) |
| `public/apple-touch-icon.png`, `public/icon-512.png` | Full-bleed PNG icons (OS applies its own mask) |
| `src/components/Logo.tsx` | `<Mark />` and `<Logo />` (mark + wordmark) for the app |

Rules: keep clear space of at least ¼ of the mark's width around it; don't rotate
(except the playful hover tilt), recolor, stretch, or put it on busy backgrounds;
use the favicon version below 32px.

## Wordmark

"File" in ink + "Morph" in the brand gradient, Bricolage Grotesque Bold, tight tracking (−0.035em).

## Color

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| Violet | `#5B3DF5` | `#8F7BFF` (accent) | Primary, links, focus |
| Magenta | `#A13CE0` | — | Gradient middle |
| Ember | `#FF6A3D` | — | Gradient end, energy |
| Paper | `#FBF8F4` | `#0F0C15` | Page background (warm, not pure white) |
| Surface | `#FFFFFF` | `#1A1622` | Cards |
| Ink | `#17131F` | `#F3EFF8` | Text |
| Muted | `#6B6478` | `#A39CB2` | Secondary text |
| Line | `#E9E3DA` | `#2E2839` | Borders |

**Brand gradient:** `linear-gradient(135deg, #5B3DF5 0%, #A13CE0 55%, #FF6A3D 100%)`.
Use it for the mark, the primary action, selection states and one highlighted
phrase per screen, not for large backgrounds or body text.

Each output format has its own accent hue for its icon (EPUB violet, DOCX blue,
HTML orange, PNG teal, JPG pink, MD/TXT neutral) — defined in `src/index.css`.

## Typography

- **Display:** Bricolage Grotesque (variable), weights 650–750, tight tracking. Headlines, wordmark, step titles, format names.
- **Body / UI:** Inter (variable), 400–650.
- Both are self-hosted via `@fontsource-variable/*`, so the site makes no third-party font requests.

## UI principles

- Warm paper background with two soft gradient glows at the top.
- Rounded shapes (cards 18px, buttons 13px, pills fully rounded), soft shadows.
- A clear 1-2-3 flow: choose the file → pick the format → adjust options, with a sticky action bar.
- Respect `prefers-color-scheme` and `prefers-reduced-motion`.
