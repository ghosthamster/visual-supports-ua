# Design Tokens & Theming Guide

This document describes the CSS custom properties defined in `src/styles/_tokens.scss` and `src/styles/_themes.scss` (imported globally by `src/styles.scss`).

All feature components — especially board renderers and editors under `src/app/features/boards/` — should consume these tokens instead of hard-coding hex colours, font sizes, or spacing values. That ensures automatic support for all themes, WCAG contrast compliance, classroom-scale legibility, touch-first sizing, reduced motion, and clean black-and-white A4 printing.

---

## Themes

Themes are activated by setting `data-theme` on `<html>` (managed by the inline no-flash script in `src/index.html` before first paint, then kept in sync by `ThemeService` in `src/app/core/theme.service.ts`) or on any scoped preview container (as used in `/themes`).

`data-theme` always holds a **concrete resolved theme** (`day`, `night`, `calm`, or `contrast`). The user's selected preference (including `auto`) is stored separately in `data-theme-preference` and persisted in `localStorage` under `'vs-ua-theme'` (synced across browser tabs via the `storage` event).

| `data-theme` | Ukrainian label | Purpose | Contrast standard |
|---|---|---|---|
| `day` | День | Warm, calm light palette for standard classroom lighting (default) | WCAG AA (≥ 4.5:1 text, ≥ 3:1 UI/cards) |
| `night` | Ніч | Low-glare dark slate palette (not pure black) for dim classrooms / projectors | WCAG AA (≥ 4.5:1 text, ≥ 3:1 UI/cards) |
| `calm` | Спокійна | Soft muted pastels with low sensory load for autistic learners | WCAG AA (≥ 4.5:1 text, ≥ 3:1 UI/cards) |
| `contrast` | Контраст | CVI / low-vision palette: `#000000` background, `#ffea00` yellow & `#ffffff` white, thick 3–4px outlines | WCAG AAA (≥ 7:1 text, ≥ 17:1 UI) |

Preference `auto` (**Авто**) resolves to `day` or `night` via `prefers-color-scheme`.

### Using `ThemeService`

```ts
import { inject } from '@angular/core';
import { ThemeService } from '../../core/theme.service';

const themeService = inject(ThemeService);
themeService.theme();         // Signal<'auto' | 'day' | 'night' | 'calm' | 'contrast'>
themeService.resolvedTheme(); // Signal<'day' | 'night' | 'calm' | 'contrast'>
themeService.setTheme('calm');
```

`ThemeService` also updates `<meta name="theme-color">` to match the resolved theme.

---

## Colour Tokens (`src/styles/_themes.scss`)

### Surfaces & Text

| Token | Usage |
|---|---|
| `--color-bg` | Page background canvas |
| `--color-surface` | Primary elevated containers: header, panels, inputs, sheets, popovers |
| `--color-surface-raised` | Secondary interactive tracks: icon buttons, badges, subtle hover fills |
| `--color-text` | Primary body copy, headings, labels |
| `--color-text-muted` | Secondary descriptions and helper text |

### Brand & Semantic Actions

| Token | Usage |
|---|---|
| `--color-primary` | Primary action buttons, active navigation pills, links |
| `--color-primary-hover` | Hover state for primary interactive elements |
| `--color-on-primary` | Text/icons placed on `--color-primary` |
| `--color-accent` | Secondary highlight actions (e.g., Print A4, callouts) |
| `--color-on-accent` | Text/icons placed on `--color-accent` |
| `--color-success` | Completion states ("Готово"), positive confirmations |
| `--color-on-success` | Text/icons placed on `--color-success` |
| `--color-danger` | Destructive actions (delete), validation errors |
| `--color-on-danger` | Text/icons placed on `--color-danger` |

### Borders: Decorative vs. Interactive (WCAG 1.4.11 Non-Text Contrast)

Always choose the right border token based on whether the boundary is purely decorative or defines an interactive control / card edge:

| Token | Role | Contrast guarantee | When to use |
|---|---|---|---|
| `--color-border` | **Decorative / structural** | Subtle (< 3:1 in day/night/calm) | Non-interactive section hairlines, internal rules, decorative framing around pictograms. **Never** use as the sole visible boundary of a button, input, menu, or clickable card. |
| `--color-border-strong` | **Interactive boundary** | **≥ 3.7:1** against `--color-bg`, `--color-surface`, `--color-surface-raised`, and `--color-card-bg` in `day`, `night`, and `calm` (21:1 in `contrast`) | Form inputs (`.vs-control`), secondary buttons (`.vs-btn--secondary`), icon buttons, popovers, bottom tab bar / header dividers, active focus containers. |
| `--color-card-border` | **Card boundary** | **≥ 3.3:1** against `--color-bg` and `--color-card-bg` in `day`, `night`, and `calm` (17:1 in `contrast`) | Default outline for symbol cards, board panels, and clickable tile boundaries. |
| `--color-focus-ring` | **Keyboard focus** | High-contrast focus indicator | `:focus-visible` outlines (`--focus-ring-width` / `--focus-ring-offset`). |
| `--color-card-bg` | Card surface | — | Background of symbol cards and board containers |
| `--color-pictogram-bg` | Pictogram backdrop | Always light | Backdrop behind ARASAAC/symbol PNGs so black line-art pictograms remain crisp even in `night` and `contrast` themes |

### Step Colours (1–4)

Use step tokens for multi-step boards (e.g., *First → Then*, 3- or 4-step schedules, choice boards):

| Step | Solid fill / badge | Text on solid | Soft banner background | Banner text | Step border colour | Print border style |
|---|---|---|---|---|---|---|
| Step 1 (e.g. Спочатку) | `--color-step-1` | `--color-on-step-1` | `--color-step-1-bg` | `--color-step-1-text` | `--color-step-1-border` | `--step-1-border-style` (`solid`) |
| Step 2 (e.g. Потім) | `--color-step-2` | `--color-on-step-2` | `--color-step-2-bg` | `--color-step-2-text` | `--color-step-2-border` | `--step-2-border-style` (`dashed`) |
| Step 3 (e.g. Далі) | `--color-step-3` | `--color-on-step-3` | `--color-step-3-bg` | `--color-step-3-text` | `--color-step-3-border` | `--step-3-border-style` (`double`) |
| Step 4 (e.g. Нагорода) | `--color-step-4` | `--color-on-step-4` | `--color-step-4-bg` | `--color-step-4-text` | `--color-step-4-border` | `--step-4-border-style` (`dotted`) |

---

## `--step-*` Mapping for Board Components

Board renderers (First → Then, Visual Schedule, Choice Board, Token Board) should bind their local component properties directly to the global design tokens rather than defining standalone palettes or per-board contrast classes.

### Recommended Mapping

| Board concern | Global token(s) |
|---|---|
| Step accent fill (header bar, number pill, active badge) | `--color-step-1` .. `--color-step-4` |
| Text / icon on a filled step bar or badge | `--color-on-step-1` .. `--color-on-step-4` |
| Soft tinted step header (optional alternative to solid fill) | `--color-step-N-bg` + `--color-step-N-text` |
| Step card / slot border | `--border-width-card` + `--step-N-border-style` + `--color-step-N-border` |
| Default card surface & border | `--color-card-bg`, `--color-card-border` |
| Pictogram frame background | `--color-pictogram-bg` |
| Board typography | `--font-board`, `--text-board-label`, `--text-board-heading` |

```scss
/* Example: mapping local --step-* properties in a board component */
:host {
  --step-1: var(--color-step-1);
  --step-1-fg: var(--color-on-step-1);
  --step-1-border: var(--color-step-1-border);

  --step-2: var(--color-step-2);
  --step-2-fg: var(--color-on-step-2);
  --step-2-border: var(--color-step-2-border);

  --step-3: var(--color-step-3);
  --step-3-fg: var(--color-on-step-3);
  --step-3-border: var(--color-step-3-border);

  --step-4: var(--color-step-4);
  --step-4-fg: var(--color-on-step-4);
  --step-4-border: var(--color-step-4-border);
}

.board-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  background-color: var(--color-card-bg);
  color: var(--color-text);
  border: var(--border-width-card) var(--step-border-style, solid) var(--step-border, var(--color-card-border));
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-card);
}

.board-card.step-1 {
  --step-border: var(--color-step-1-border);
  --step-border-style: var(--step-1-border-style);
}

.board-card__header {
  background-color: var(--color-step-1);
  color: var(--color-on-step-1);
  border: var(--border-width) var(--step-1-border-style) var(--color-step-1-border);
  font-family: var(--font-board);
  font-size: var(--text-board-heading);
  font-weight: var(--weight-extrabold);
}

.board-card__image {
  background-color: var(--color-pictogram-bg);
  border-radius: var(--radius-md);
}

.board-card__label {
  font-family: var(--font-board);
  font-size: var(--text-board-label);
  font-weight: var(--weight-extrabold);
}
```

### `[data-theme='contrast']` Replaces Board `.is-hc` Mode

> **Important:** Global `[data-theme='contrast']` (selected via the header theme menu or `ThemeService.setTheme('contrast')`) **replaces** any board-specific `.is-hc` high-contrast class or per-board HC toggle.

Board components must **not** duplicate `.is-hc` colour overrides:

- Switching to `contrast` automatically switches `--color-bg`, `--color-card-bg`, `--color-card-border`, `--color-step-1..4`, `--color-on-step-1..4`, `--border-width` (`3px`), `--border-width-card` (`4px`), and `--shadow-*` (`none`) to WCAG AAA black/yellow/white styling across the entire application.
- Keeping high contrast in one global theme avoids broken mixed states (e.g., a board stuck in HC while the shell is in day/night) and preserves a single source of truth for CVI / low-vision learners.

---

## Typography Tokens (`src/styles/_tokens.scss`)

Fonts are **self-hosted** via `@fontsource/nunito` (weights 400, 600, 700, 800; Cyrillic + Latin subsets) and `@fontsource/andika` (weights 400, 700; Cyrillic + Latin subsets), declared with `unicode-range` in `src/styles/_fonts.scss` (the @fontsource subset stylesheets omit it, which made browsers fetch every subset) — there is no external `fonts.googleapis.com` / `fonts.gstatic.com` network dependency.

Sized for classroom tablets and interactive whiteboards: base UI copy is **18px** (`1.125rem`) and board labels scale larger for reading from across a room.

| Token | Value | Usage |
|---|---|---|
| `--font-ui` | `'Nunito', 'Andika', system-ui, -apple-system, sans-serif` | App shell, buttons, forms |
| `--font-board` | `'Nunito', 'Andika', system-ui, sans-serif` | Board headings and symbol card labels |
| `--font-mono` | `ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace` | Technical / token labels |
| `--text-sm` | `1rem` (16px) | Secondary captions and attribution footers only |
| `--text-base` | `1.125rem` (18px) | Default body text, buttons, form controls |
| `--text-lg` | `1.25rem` (20px) | Subheadings, card step headings |
| `--text-xl` | `1.5rem` (24px) | Section titles, brand title |
| `--text-2xl` | `2rem` (32px) | Page headings |
| `--text-board-label` | `clamp(1.5rem, 2.4vw, 2.25rem)` (24px–36px) | Symbol card text shown to children |
| `--text-board-heading` | `clamp(1.875rem, 3.2vw, 2.875rem)` (30px–46px) | Large board headers ("СПОЧАТКУ / ПОТІМ") |
| `--leading-tight` | `1.2` | Headings and symbol labels |
| `--leading-normal` | `1.45` | UI body text |
| `--leading-relaxed` | `1.6` | Multi-line descriptions |
| `--weight-regular` | `400` | Body copy |
| `--weight-semibold` | `600` | Navigation and controls |
| `--weight-bold` | `700` | Buttons, labels, badges |
| `--weight-extrabold` | `800` | Board headings and symbol labels |

---

## Spacing, Sizing, Radii & Borders

### Spacing Scale

`--space-1` (4px), `--space-2` (8px), `--space-3` (12px), `--space-4` (16px), `--space-5` (20px), `--space-6` (24px), `--space-8` (32px), `--space-10` (40px), `--space-12` (48px), `--space-14` (56px).

### Layout & Touch Ergonomics

| Token | Value | Usage |
|---|---|---|
| `--touch-target-min` | `3.5rem` (56px) | Minimum height/width for all interactive buttons, links, inputs, and cards |
| `--container-max` | `84rem` | Max content width in standard editing screens |

### Radii

| Token | Value | Usage |
|---|---|---|
| `--radius-sm` | `0.5rem` (8px) | Compact inputs, chips, badges |
| `--radius-md` | `0.875rem` (14px) | Buttons, controls, nav pills |
| `--radius-lg` | `1.25rem` (20px) | Symbol cards, popovers |
| `--radius-xl` | `1.75rem` (28px) | Board panels |
| `--radius-pill` | `9999px` | Pill badges & nav links |

### Borders, Focus & Elevation

| Token | Default | `contrast` theme | Usage |
|---|---|---|---|
| `--border-width` | `1.5px` | `3px` | Inputs, buttons, dividers |
| `--border-width-card` | `2px` | `4px` | Symbol cards & board panels |
| `--focus-ring-width` | `3px` | `4px` | `:focus-visible` outline thickness |
| `--focus-ring-offset` | `2px` | `3px` | `:focus-visible` offset |
| `--shadow-sm` / `--shadow-md` / `--shadow-lg` / `--shadow-card` | Theme-adapted | `none` | Elevation shadows |

---

## Motion & Reduced Motion

| Token | Default | `@media (prefers-reduced-motion: reduce)` |
|---|---|---|
| `--duration-fast` | `120ms` | `0.01ms` |
| `--duration-normal` | `200ms` | `0.01ms` |
| `--duration-slow` | `320ms` | `0.01ms` |
| `--ease-standard` | `cubic-bezier(0.2, 0, 0, 1)` | — |
| `--ease-out` | `cubic-bezier(0, 0, 0.2, 1)` | — |

In addition to collapsing `--duration-*` tokens, `src/styles/_tokens.scss` includes a global `*, *::before, *::after` safety net under `@media (prefers-reduced-motion: reduce)` that clamps all animation and transition durations to `0.01ms !important` and disables smooth scrolling.

---

## Print Behaviour (`@media print`)

Regardless of which screen theme is active (including `night` or `contrast`), `@media print` in `src/styles/_themes.scss` and `src/styles.scss` enforces ink-saving black-and-white output:

- **Filled tokens → white background with black text and black borders**: `--color-primary`, `--color-accent`, `--color-success`, `--color-danger`, and `--color-step-1..4` reset to `#ffffff`, while their `--color-on-*` foreground tokens and `--color-*-border` / `--color-card-border` tokens reset to `#000000`.
- **Step identity via border styles (not colour)**: `--step-1-border-style: solid`, `--step-2-border-style: dashed`, `--step-3-border-style: double`, `--step-4-border-style: dotted` (also enforced on `.step-1`..`.step-4` and `[data-step='1'..'4']`), with `--border-width-card: 3px` so double borders print distinctly.
- **Interactive UI hidden**: `.no-print`, `.vs-btn`, `.vs-control`, `input`, `select`, `textarea`, and `[popover]` are automatically hidden in print.
- **Full-width layout**: `.app-main` resets `max-width: none`, `margin: 0`, and `padding: 0` so A4 board print layouts own the full page width.
