---
name: FinSight Design System
description: Editorial financial intelligence interface balancing institutional rigor with consumer clarity across Light and Dark modes.
colors:
  light-canvas: "#fafaf9"
  light-surface: "#ffffff"
  light-subtle: "#f4f5f7"
  light-border: "#e2e8f0"
  light-ink-primary: "#0f172a"
  light-ink-secondary: "#334155"
  light-ink-muted: "#475569"
  dark-canvas: "#090b10"
  dark-surface: "#10141d"
  dark-subtle: "#161c28"
  dark-border: "#232c3d"
  dark-ink-primary: "#f8fafc"
  dark-ink-secondary: "#cbd5e1"
  dark-ink-muted: "#94a3b8"
  brand-cobalt: "#1d4ed8"
  brand-cobalt-dark: "#2563eb"
  brand-cobalt-ink-dark: "#60a5fa"
  positive-emerald: "#059669"
  positive-emerald-dark: "#10b981"
  warning-amber: "#d97706"
  warning-amber-dark: "#f59e0b"
  danger-crimson: "#dc2626"
  danger-crimson-dark: "#ef4444"
typography:
  display:
    fontFamily: "'IBM Plex Sans', system-ui, -apple-system, sans-serif"
    fontSize: "2.25rem"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "'IBM Plex Sans', system-ui, -apple-system, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.02em"
  title:
    fontFamily: "'IBM Plex Sans', system-ui, -apple-system, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.4
  body:
    fontFamily: "'IBM Plex Sans', system-ui, -apple-system, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "'IBM Plex Sans', system-ui, -apple-system, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: "0.02em"
  mono:
    fontFamily: "'IBM Plex Mono', ui-monospace, SFMono-Regular, monospace"
    fontSize: "0.8125rem"
    fontWeight: 500
    lineHeight: 1.4
rounded:
  sm: "6px"
  md: "8px"
  lg: "12px"
  xl: "16px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.brand-cobalt}"
    textColor: "#ffffff"
    rounded: "{rounded.md}"
    padding: "10px 16px"
  surface-panel:
    backgroundColor: "{colors.dark-surface}"
    textColor: "{colors.dark-ink-primary}"
    rounded: "{rounded.lg}"
    padding: "20px"
  data-badge:
    backgroundColor: "{colors.dark-subtle}"
    textColor: "{colors.dark-ink-secondary}"
    rounded: "{rounded.sm}"
    padding: "4px 8px"
---

# Design System: FinSight

## Overview

**Creative North Star: "The Editorial Ledger"**

FinSight bridges the analytical discipline of an institutional research desk (Morningstar, Bloomberg) with the calm clarity and precision of modern product software (Linear, Stripe). Surfaces organize financial truths—valuations, evidence trails, risk boundaries, and scenario assumptions—without flashy dashboard theatre, purple/indigo neon clichés, or stacked nested boxes.

Every screen honors **Operate** or **Read** discipline (and **Persuade** only on the public entry): persistent single-tier navigation, clean hairline dividers, tabular financial numbers, and explicit confidence/freshness states in both Light Mode (Warm Alabaster `#fafaf9` paper) and Dark Mode (Graphite Obsidian `#090b10` workspace).

**Key Characteristics:**
- Neutral tonal layering separated by hairline borders (`#e2e8f0` light / `#232c3d` dark)
- Single committed brand accent (**Brand Cobalt** `#2563eb` / `#3b82f6`), reserving green/amber/crimson strictly for financial deltas, verification trust, warnings, and errors
- Monospaced tabular numerals (`tabular-nums`) for every dollar figure, share count, weight, and ratio
- Minimum `12px` legible floor across all UI labels, table headers, badges, and metadata

## Colors

FinSight relies on semantic CSS custom properties (`--bg-canvas`, `--bg-surface`, `--bg-subtle`, `--text-primary`, `--text-secondary`, `--text-muted`, `--border-subtle`) so every component switches cleanly between **Light** and **Dark** themes while preserving WCAG 2.2 AA contrast (`>= 4.5:1`).

### Primary
- **Brand Cobalt** (`#2563eb` light / `#3b82f6` dark): Primary CTAs, active navigation indicators, interactive chart lines, and focus outlines.

### Semantic State Palette
- **Positive Emerald** (`#059669` light / `#10b981` dark): Positive financial gains, live quote freshness, aligned risk posture, corroborated Tier-1 evidence.
- **Warning Amber** (`#d97706` light / `#f59e0b` dark): Stale quotes, `Completed Partial` notices, financial consistency trade-offs, risk review prompts.
- **Danger Crimson** (`#dc2626` light / `#ef4444` dark): Negative returns, failed runs, validation errors, oversell/risk mismatch warnings.

### Neutral (Light Mode / Dark Mode)
- **Canvas** (`#fafaf9` / `#090b10`): Main viewport backdrop.
- **Elevated Surface** (`#ffffff` / `#10141d`): Primary workspace panels, tables, and form containers.
- **Subtle Inset** (`#f4f5f7` / `#161c28`): Input wells, table header bands, secondary summary strips (without nested border clutter).
- **Hairline Border** (`#e2e8f0` / `#232c3d`): 1px structural dividers separating distinct functional groups.
- **Primary Ink** (`#0f172a` / `#f8fafc`): Headings, numerical values, primary body text.
- **Secondary Ink** (`#334155` / `#cbd5e1`): Explanatory copy, form labels, secondary summaries.
- **Muted Ink** (`#475569` / `#94a3b8`): Captions, timestamps, table metadata (calibrated >= 4.5:1 against both light and dark canvases; `slate-500` on `#090b10` is banned).

### Named Rules
**The Earned Color Rule.** Decorative indigo/purple gradients, zero-offset dark colored glow shadows, and rainbow dashboard card borders are forbidden. Color appears only to signal interactive priority or semantic financial state.

## Typography

**Display & UI Font:** `IBM Plex Sans`, `system-ui`, `-apple-system`, `sans-serif`
**Financial Data / Mono Font:** `IBM Plex Mono`, `ui-monospace`, `monospace`

**Character:** Crisp geometric humanist sans-serif for approachable financial guidance paired with disciplined monospaced tabular figures (`font-variant-numeric: tabular-nums`) so numbers never jitter when prices or scenarios update.

### Hierarchy
- **Display** (`700`, `2rem–2.25rem`, `1.15` line-height, `-0.025em`): Public hero headings and greeting headers, always `text-wrap: balance`.
- **Headline** (`700`, `1.25rem–1.5rem`, `1.25` line-height, `-0.02em`): Workspace page titles (`PageHeader`).
- **Title** (`600`, `1rem`, `1.4` line-height): Panel headers and section groupings.
- **Body** (`400`, `0.875rem–1rem`, `1.6` line-height): Analytical prose capped at `65ch–72ch` width (`text-wrap: pretty`).
- **Label** (`600`, `0.75rem` / `12px` minimum, `1.35` line-height): Table headers, badges, form hints, and metadata. Nothing interactive or content-bearing may render below `12px` (or `11px` at most in dense code slots).

### Named Rules
**The 12px Legibility Floor.** Avoid `text-[10px]` and `text-[11px]` UI micro-labels; use crisp `text-xs` (`12px`) with high-contrast muted tokens (`#475569` light / `#94a3b8` dark).

## Layout

- Persistent **AppShell** across all `/app/*` routes: sticky single-row header (`56px` height, `max-w-7xl` container) with primary route links (`Overview`, `Research`, `Portfolio`, `Watchlists`, `Simulations`, `Learning`, `Profile`), responsive mobile menu drawer below `lg`, Theme Switcher (`Light` / `Dark`), and User menu.
- Standard horizontal page padding `px-4 sm:px-6 lg:px-8` and section gap rhythm (`24px`–`32px` vertical spacing).
- Dense workspaces (`Research`, `Portfolio`) prioritize horizontal split layouts on desktop (`lg:grid-cols-12`) that stack cleanly with tabs or collapsible drawers on tablets/mobile (`< 1024px`).

## Elevation & Depth

Surfaces establish hierarchy primarily through **tonal stepping (`canvas` -> `surface` -> `subtle`) and crisp 1px borders**, keeping dark mode calm and glare-free. Light mode uses whisper-soft neutral shadows (`0 1px 2px rgba(15, 23, 42, 0.05)`); dark mode avoids colored box-shadow glows (`shadow-blue-500/20` etc.) and uses neutral ambient shadows (`0 8px 24px -4px rgba(0, 0, 0, 0.35)`) solely for elevated popovers, modals, and drawers.

## Shapes

- **Panels & Primary Containers:** `12px` (`rounded-xl`) — structured and editorial, avoiding oversized `32px` pill bubbles.
- **Inputs, Buttons & Table Rows:** `8px` (`rounded-lg`) — tactile, compact, easy to scan and tap (`>= 40px` touch targets).
- **Badges & Status Pills:** `6px` (`rounded-md`) — crisp rectangular tags with hairline borders.
- **Flattened Hierarchy Rule:** Never stack bordered cards inside bordered cards. Use internal `divide-y` rules or flat `subtle` tonal bands within a single bordered panel.

## Components

- **`AppShell`**: Persistent top navigation bar, skip-to-content link, responsive mobile menu, Light/Dark theme switcher, and session sign-out control.
- **`PageHeader`**: Standardized title, plain-English subtitle, status summary slot, and primary action buttons without repetitive kicker/eyebrow clutter.
- **`MetricCard` / Strip**: Flat tonal or crisp bordered stat strip featuring tabular numbers, plain-English label, and neutral delta pill — never 40x40 floating icon-tile-above-heading templates.
- **Tables**: Left-aligned text columns, right-aligned `tabular-nums` numerical columns, horizontal scroll wrapper (`overflow-x-auto`) on mobile, subtle row hover highlight.
- **Forms & Validation**: Associated `<label htmlFor>` elements, descriptive helper examples, accessible inline error alerts (`role="alert"`), and clear loading/disabled submit states.

## Do's and Don'ts

- **Do:** Keep icons inline (`gap-2`) beside headings or controls; omit purely decorative icons.
- **Do:** Style selection highlight (`bg-blue-600 text-white`), focus-visible rings (`ring-2 ring-blue-500`), scrollbars, and reduced-motion fallbacks explicitly.
- **Do:** Use plain language paired with expandable `?` explanations for financial ratios (HHI, XIRR, TWR, DTI).
- **Don't:** Place bordered boxes inside bordered boxes (`nested-cards`), draw left accent stripe borders (`border-l-2` on rounded cards), pulse static status dots, bounce buttons, or ship purple/indigo gradients.
