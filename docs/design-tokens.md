# Design Tokens & Theming Guide

This document describes the CSS custom properties defined in `src/styles/_tokens.scss` and `src/styles/_themes.scss` (imported globally by `src/styles.scss`).

All feature components — especially board renderers and editors under `src/app/features/boards/` — should consume these tokens instead of hard-coding hex colours, font sizes, or spacing values. That ensures automatic support for all themes, WCAG contrast compliance, classroom-scale legibility, touch-first sizing, reduced motion, and clean black-and-white A4 printing.

---

## Themes

Themes are activated by setting `data-theme` on `<html>` (managed by `ThemeService` in `src/app/core/theme.service.ts`) or on any scoped preview container (as used in `/themes`).

| `data-theme` | Ukrainian label | Purpose | Contrast standard |
|---|---|---|---|
| `day` | День | Warm, calm light palette for standard classroom lighting (default) | WCAG AA (≥ 4.5:1) |
| `night` | Ніч | Low-glare dark slate palette (not pure black) for dim classrooms / projectors | WCAG AA (≥ 4.5:1) |
| `calm` | Спокійна | Soft muted pastels with low sensory load for autistic learners | WCAG AA (≥ 4.5:1) |
| `contrast` | Контраст | CVI / low-vision palette: `#000000` background, `#ffea00` yellow & `#ffffff` white, thick 3–4px outlines | WCAG AAA (≥ 7:1) |
| `auto` | Авто | Follows `prefers-color-scheme` (`day` for light, `night` for dark) | WCAG AA (≥ 4.5:1) |

### Using `ThemeService`

```ts
import { inject } from '@angular/core';
import { ThemeService } from '../../core/theme.service';

const themeService = inject(ThemeService);
themeService.theme();         // Signal<'auto' | 'day' | 'night' | 'calm' | 'contrast'>
themeService.resolvedTheme(); // Signal<'day' | 'night' | 'calm' | 'contrast'>
themeService.setTheme('calm');
themeService.toggleDayNight();
```

---

## Colour Tokens (`src/styles/_themes.scss`)

### Surfaces & Text

| Token | Usage |
|---|---|
| `--color-bg` | Page background canvas |
| `--color-surface` | Primary elevated containers: header, panels, inputs, sheets |
| `--color-surface-raised` | Secondary interactive tracks: segmented controls, badges, subtle fills |
| `--color-text` | Primary body copy, headings, labels |
| `--color-text-muted` | Secondary descriptions, helper text, inactive navigation items |

### Brand & Semantic Actions

| Token | Usage |
|---|---|
| `--color-primary` | Primary action buttons, active toggles, links |
| `--color-primary-hover` | Hover state for primary interactive elements |
| `--color-on-primary` | Text/icons placed on `--color-primary` |
| `--color-accent` | Secondary highlight actions (e.g., Print A4, callouts) |
| `--color-on-accent` | Text/icons placed on `--color-accent` |
| `--color-success` | Completion states ("Готово"), positive confirmations |
| `--color-on-success` | Text/icons placed on `--color-success` |
| `--color-danger` | Destructive actions (delete), validation errors |
| `--color-on-danger` | Text/icons placed on `--color-danger` |

### Borders, Focus & Cards

| Token | Usage |
|---|---|
| `--color-border` | Subtle structural dividers and container borders |
| `--color-border-strong` | Interactive form control borders and secondary button outlines |
| `--color-focus-ring` | Keyboard `:focus-visible` outline colour |
| `--color-card-bg` | Background of symbol cards and board containers |
| `--color-card-border` | Default border colour of symbol cards |
| `--color-pictogram-bg` | Backdrop behind ARASAAC/symbol PNGs (stays light in dark/contrast themes so black line-art pictograms remain crisp) |

### Step Colours (1–4)

Use step tokens for multi-step boards (e.g., *First → Then*, 3- or 4-step schedules, choice boards):

| Step | Solid border / badge | Soft banner background | Banner text | Text on solid |
|---|---|---|---|---|
| Step 1 (e.g. Спочатку) | `--color-step-1` | `--color-step-1-bg` | `--color-step-1-text` | `--color-on-step-1` |
| Step 2 (e.g. Потім) | `--color-step-2` | `--color-step-2-bg` | `--color-step-2-text` | `--color-on-step-2` |
| Step 3 (e.g. Далі) | `--color-step-3` | `--color-step-3-bg` | `--color-step-3-text` | `--color-on-step-3` |
| Step 4 (e.g. Нагорода) | `--color-step-4` | `--color-step-4-bg` | `--color-step-4-text` | `--color-on-step-4` |

---

## Typography Tokens (`src/styles/_tokens.scss`)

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

| Token | Value |
|---|---|
| `--radius-sm` | `0.5rem` (8px) |
| `--radius-md` | `0.875rem` (14px) |
| `--radius-lg` | `1.25rem` (20px) |
| `--radius-xl` | `1.75rem` (28px) |
| `--radius-pill` | `9999px` |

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

Always reference `--duration-*` for CSS transitions so reduced-motion preferences are automatically respected.

---

## Print Behaviour (`@media print`)

Regardless of which screen theme is active (including `night` or `contrast`), `@media print` in `src/styles/_themes.scss` resets all colour tokens to plain `#ffffff` backgrounds, `#000000` ink/borders, and `none` shadows. Elements carrying the `.no-print` class (such as the app header) are hidden automatically.

---

## Board Renderer Adoption Example

```scss
.board-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  background-color: var(--color-card-bg);
  color: var(--color-text);
  border: var(--border-width-card) solid var(--color-step-1);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-card);
}

.board-card__header {
  background-color: var(--color-step-1-bg);
  color: var(--color-step-1-text);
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
