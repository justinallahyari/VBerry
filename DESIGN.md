---
name: VBerry
description: Flat, Vivaldi-native vertical tab tree, Quick Search sheet, and preferences architecture for Chromium and Vivaldi browsers.
colors:
  primary: "#dc3232"
  primary-hover: "#be2626"
  primary-ink: "#ffffff"
  primary-dark: "#7aa0ff"
  primary-dark-hover: "#94b3ff"
  primary-dark-ink: "#14161d"
  danger-light: "#c42b2b"
  danger-dark: "#f57c7c"
  success-light: "#168058"
  success-dark: "#45ca98"
  amber-light: "#b86a0f"
  amber-dark: "#f0b357"
  canvas-light: "#f5f5f5"
  surface-light: "#ffffff"
  rail-light: "#ebebee"
  hover-light: "#e4e6eb"
  active-light: "#f7e4e4"
  selected-light: "#f2dada"
  border-light: "#d9dbe0"
  border-strong-light: "#bfc3cc"
  ink-light: "#18191d"
  ink-muted-light: "#525660"
  canvas-dark: "#2e2f37"
  surface-dark: "#383942"
  rail-dark: "#23242a"
  hover-dark: "#3d3f4a"
  active-dark: "#3e4559"
  selected-dark: "#414c66"
  border-dark: "#434552"
  border-strong-dark: "#585b6b"
  ink-dark: "#f1f3f8"
  ink-muted-dark: "#a6aebc"
typography:
  display:
    fontFamily: "'SF Pro Display', 'Segoe UI Variable Display', 'Inter', -apple-system, BlinkMacSystemFont, system-ui, sans-serif"
    fontSize: "clamp(22px, 3vw, 28px)"
    fontWeight: 750
    lineHeight: 1.15
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "'SF Pro Display', 'Segoe UI Variable Display', 'Inter', -apple-system, BlinkMacSystemFont, system-ui, sans-serif"
    fontSize: "19px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  title:
    fontFamily: "'SF Pro Display', 'Segoe UI Variable Display', 'Inter', -apple-system, BlinkMacSystemFont, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.01em"
  body:
    fontFamily: "'SF Pro Text', 'Segoe UI Variable Text', 'Inter', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
    letterSpacing: "0em"
  label:
    fontFamily: "'SF Pro Text', 'Segoe UI Variable Text', 'Inter', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 500
    lineHeight: 1.2
    letterSpacing: "0em"
    fontFeature: '"tnum"'
  mono:
    fontFamily: "'SF Mono', 'JetBrains Mono', 'Cascadia Code', ui-monospace, Menlo, Consolas, monospace"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "0em"
    fontFeature: '"tnum"'
rounded:
  xs: "3px"
  sm: "4px"
  md: "6px"
  lg: "8px"
  pill: "999px"
spacing:
  row-gap: "2px"
  bar-pad: "4px"
  shell-pad: "6px"
  row-pad: "8px"
  tree-indent: "14px"
  tab-height-compact: "24px"
  tab-height: "30px"
  groups-bar: "40px"
  search-bar: "40px"
  panel-bar: "34px"
  section-gap: "36px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-ink}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "6.5px 13px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
    textColor: "{colors.primary-ink}"
  button-secondary:
    backgroundColor: "{colors.surface-light}"
    textColor: "{colors.ink-light}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "6.5px 13px"
  button-secondary-hover:
    backgroundColor: "{colors.hover-light}"
    textColor: "{colors.ink-light}"
  button-danger-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.danger-light}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "5px 10px"
  tab-row:
    backgroundColor: "transparent"
    textColor: "{colors.ink-light}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    height: "{spacing.tab-height}"
    padding: "0 6px 0 8px"
  tab-row-hover:
    backgroundColor: "{colors.hover-light}"
    textColor: "{colors.ink-light}"
  tab-row-active:
    backgroundColor: "{colors.active-light}"
    textColor: "{colors.ink-light}"
  tab-row-selected:
    backgroundColor: "{colors.selected-light}"
    textColor: "{colors.ink-light}"
  search-row-focus:
    backgroundColor: "{colors.active-light}"
    textColor: "{colors.ink-light}"
    rounded: "{rounded.sm}"
    height: "{spacing.tab-height}"
    padding: "0 8px"
  workspace-tab:
    backgroundColor: "transparent"
    textColor: "{colors.ink-muted-light}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "0 8px 0 6px"
  workspace-tab-active:
    backgroundColor: "{colors.surface-light}"
    textColor: "{colors.ink-light}"
  search-input:
    backgroundColor: "{colors.rail-light}"
    textColor: "{colors.ink-light}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "0 30px 0 29px"
  search-input-focus:
    backgroundColor: "{colors.surface-light}"
    textColor: "{colors.ink-light}"
  dock-button:
    backgroundColor: "transparent"
    textColor: "{colors.ink-muted-light}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "2px 4px"
  dock-button-active:
    backgroundColor: "{colors.surface-light}"
    textColor: "{colors.primary}"
  nav-item:
    backgroundColor: "transparent"
    textColor: "{colors.ink-muted-light}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "7px 10px"
  nav-item-active:
    backgroundColor: "{colors.active-light}"
    textColor: "{colors.ink-light}"
  segmented-control-item-active:
    backgroundColor: "{colors.surface-light}"
    textColor: "{colors.ink-light}"
    typography: "{typography.body}"
    rounded: "{rounded.xs}"
    padding: "4px 11px"
  keycap:
    backgroundColor: "{colors.rail-light}"
    textColor: "{colors.ink-light}"
    typography: "{typography.mono}"
    rounded: "{rounded.sm}"
    padding: "3px 9px"
---

# Design System: VBerry

## Overview

**Creative North Star: "The Calibrated Window Panel"**

VBerry is designed as an extension of the host browser rather than a web app stapled onto a sidebar. Across its four surfaces—the Side Panel, Quick Search popup, Preferences console, and Setup Guide—the interface borrows the flat tonal planes, 1px hairline seams, compact corner geometry, and keyboard-first discipline of Vivaldi's native Window Panel, Quick Commands sheet, and Settings window. Every pixel is budgeted for scanning dozens of nested tabs at narrow widths (`220px`–`340px`) without visual noise.

Restraint is functional. Resting tab rows stay dead calm: no card borders, no drop shadows, no dashed unloaded boxes, and no competing inline badges. Depth is communicated by stepping between calibrated neutral planes (`rail` → `canvas` → `surface`), while state is signaled through flat accent-mixed fills, semibold text promotion, and crisp 1px borders. Secondary row actions (close buttons and drag grips) appear only on hover, active, or keyboard-focused rows so titles read cleanly end-to-end.

The system is theme-native by construction. Its default Light and Dark palettes calibrate directly to Vivaldi Light and Vivaldi Dark, while a runtime palette engine (`src/shared/themes.ts`) drives 12 built-in presets plus user-defined 7-token custom themes and per-preset overrides without sacrificing WCAG AA legibility or semantic status contrast.

**Key Characteristics:**
- Flat, shadowless browser chrome structured by calibrated neutral layers and 1px hairline seams.
- High-legibility tab scanning where full upright titles stack cleanly above quiet hostnames in Comfortable mode (`44px`) and tighten to single-line rows in Compact mode (`28px`).
- Native OS sans typography paired with tabular monospace numerals for counts, shortcuts, and numeric settings, with zero remote asset or font fetches.
- Fast, deterministic micro-transitions (`75ms`–`170ms`) that snap into state without spring bounce or decorative motion.
- Adaptive container queries that scale cleanly from `220px` docked sidebars and `44px` icon-only vertical group rails up to full-tab Preferences and Setup Guide views.

## Colors

VBerry uses a dual-mode neutral architecture anchored to Vivaldi Light and Vivaldi Dark defaults, with a single primary accent derived dynamically per theme alongside fixed semantic status hues and nine harmonized tab-group index swatches.

### Primary
- **Vivaldi Crimson (`#dc3232`)**: Default Light mode primary accent (`--accent`) for primary CTA buttons, checked toggle switches, slider thumbs, active dock icons, keyboard focus rings, and drag-drop insertion lines. Hover deepens to **Deep Crimson (`#be2626`)** with pure **Crisp White (`#ffffff`)** ink.
- **Vivaldi Periwinkle (`#7aa0ff`)**: Default Dark mode primary accent (`--accent`) providing high-contrast focus and selection highlights on dark charcoal planes. Hover lifts to **Bright Periwinkle (`#94b3ff`)** paired with **Obsidian Ink (`#14161d`)** for WCAG AA button legibility.

### Semantic
- **Signal Danger (Light `#c42b2b` / Dark `#f57c7c`)**: Destructive context-menu actions, close-button hover states, inline configuration warnings, and danger-ghost buttons; paired with soft translucent washes (`rgba(196, 43, 43, 0.11)` light / `rgba(245, 124, 124, 0.15)` dark).
- **Confirm Emerald (Light `#168058` / Dark `#45ca98`)**: Completed onboarding checklist states and live save-confirmation pills; paired with soft washes (`rgba(22, 128, 88, 0.12)` light / `rgba(69, 202, 152, 0.15)` dark).
- **Guide Amber (Light `#b86a0f` / Dark `#f0b357`)**: Non-destructive guidance accents and soft highlight washes (`rgba(184, 106, 15, 0.12)` light / `rgba(240, 179, 87, 0.16)` dark).

### Neutral

#### Light Mode Defaults (Vivaldi Light)
- **Light Canvas (`#f5f5f5`)**: Primary workspace canvas (`--bg`) behind the tab tree, pinned tray, search bar container, and page backgrounds.
- **Pure Surface (`#ffffff`)**: Elevated interactive surfaces (`--surface`) including active workspace tabs, focused inputs, secondary buttons, settings cards, context menus, and modal dialogs.
- **Recessed Rail (`#ebebee`)**: Structural chrome plane (`--bg-subtle`) used for the workspace group bar, bottom panel dock, resting search inputs, Preferences navigation rail, Setup Guide sticky header, and empty-state wells.
- **Interactive Hover (`#e4e6eb`)**: Subtle neutral fill (`--bg-hover`) on hovered tab rows, toolbar buttons, menu items, and secondary controls.
- **Active Tint (`#f7e4e4`) & Selected Tint (`#f2dada`)**: Flat accent-mixed row fills (`--bg-active` at 12% accent mix, `--bg-selected` at 17% accent mix) distinguishing the active browser tab, keyboard-focused search row, and multi-selected tabs.
- **Hairline Seam (`#d9dbe0`) & Strong Seam (`#bfc3cc`)**: 1px structural dividers (`--border`) between toolbars and settings rows, and crisp control outlines (`--border-strong`) on inputs, buttons, keycaps, and hairline tree guides.
- **Primary Ink (`#1c1d21`) & Muted Ink (`#555963`)**: High-contrast primary labels and tab titles (`--text`), paired with subordinate hostnames, hints, icons, and unloaded tab titles (`--text-muted`).

#### Dark Mode Defaults (Vivaldi Dark)
- **Charcoal Canvas (`#2e2f37`)**: Primary dark workspace canvas (`--bg`).
- **Elevated Slate (`#383942`)**: Active workspace pills, secondary buttons, focused fields, and floating overlays (`--surface`).
- **Deep Rail (`#23242a`)**: Recessed workspace bar, bottom dock, Preferences rail, and resting input wells (`--bg-subtle`).
- **Slate Hover (`#3d3f4a`)**: Resting hover step (`--bg-hover`).
- **Active Slate (`#3e4559`) & Selected Slate (`#414c66`)**: Accent-mixed row fills (`--bg-active` at 22% accent mix, `--bg-selected` at 28% accent mix).
- **Dark Seam (`#434552`) & Dark Strong Seam (`#585b6b`)**: Structural dividers (`--border`) and control borders/tree guides (`--border-strong`).
- **Frost Ink (`#eaedf3`) & Cool Muted Ink (`#a4acb9`)**: Primary dark text (`--text`) and secondary metadata/unloaded titles (`--text-muted`).

#### Tab Group Index Swatches & Multi-Theme Engine
Nine harmonized Chrome tab-group swatches (`grey`, `blue`, `red`, `yellow`, `green`, `pink`, `purple`, `cyan`, `orange`) shift between deeper ink-calibrated values in Light mode and brighter luminous tones in Dark mode, appearing strictly as `3px × 11px` workspace bars, `6px` search-chip dots, and modal swatches. Twelve built-in presets (Vivaldi Light/Dark, Chrome Light/Dark, Ceramic Lab, Warm Paper, Coastal Mist, Anodized Slate, Nordic Frost, Evergreen Studio, Midnight Indigo, Espresso & Brass) plus custom 7-token themes dynamically compute `--accent-hover` (±14% mix), `--accent-soft` (11% light / 16% dark alpha), WCAG-optimal `--accent-text` (`#14161d` vs `#ffffff`), `--bg-active`, and `--bg-selected` at runtime.

### Named Rules
**The Automatic Contrast Ink Rule.** Accent-filled controls never hardcode white or black text; `--accent-text` is computed by comparing relative luminance against `#14161d` and `#ffffff` so every preset and custom 7-token theme holds WCAG AA contrast.

**The Quiet Unloaded Rule.** Discarded/unloaded tabs step down to `--text-muted` upright text and `0.48` favicon opacity—never italics, strikethroughs, or dashed borders that clutter long tab trees.

**The Swatch-Not-Flood Rule.** Tab-group colors identify workspaces through compact `3px` vertical swatch bars or `6px` dots and subtle `14%` chip tints; they never flood full tab rows or toolbar backgrounds.

## Typography

**Display Font:** `'SF Pro Display', 'Segoe UI Variable Display', 'Inter'` (with `-apple-system, BlinkMacSystemFont, system-ui, sans-serif`)
**Body Font:** `'SF Pro Text', 'Segoe UI Variable Text', 'Inter'` (with `-apple-system, BlinkMacSystemFont, 'Helvetica Neue', system-ui, sans-serif`)
**Label/Mono Font:** `'SF Mono', 'JetBrains Mono', 'Cascadia Code'` (with `ui-monospace, Menlo, Consolas, monospace`)

**Character:** Zero-dependency native OS sans stacks mirror Vivaldi and Chromium desktop chrome directly, honoring the extension's strict local, zero-remote-asset privacy guarantee while delivering crisp legibility at `11px`–`13px` sidebar sizes. Tabular figures (`font-variant-numeric: tabular-nums`) keep tab counts, shortcut readouts, and timestamps aligned vertically.

### Hierarchy
- **Display** (`750`, `clamp(22px, 3vw, 28px)`, `1.15` line-height, `-0.025em` tracking): Setup Guide hero heading (`h1`) with balanced wrapping (`text-wrap: balance`).
- **Headline** (`700`, `19px` in Preferences / `20px` in Setup Guide, `1.2` line-height, `-0.02em` tracking): Major section headings (`h2`) separated by `36px`–`40px` vertical rhythm.
- **Title** (`600`–`650`, `14px`–`15px`, `1.25` line-height, `-0.01em` tracking): Modal titles (`14px`), Setup Guide card headings (`15px`), and empty-state titles (`13.5px`).
- **Body** (`400` default / `600` active, `13px` base via `--font-size`, `1.45` line-height; `12.5px` in compact inputs and menus): Tab titles (single-line ellipsis, `1.32` line-height), setting labels (`13.5px` semibold), and descriptions (capped at `58ch`–`64ch` measure).
- **Label** (`500`–`600`, `11px` default / `10px` micro-labels, `1.2` line-height / `1.4` on stacked hostnames, tabular numerals): Subordinate tab hostnames (`11px`), folded branch badges (`+N`), workspace tab counts, search section headers (`11.5px`), and dock micro-labels (`10px`).
- **Mono** (`600`, `12px` standard / `10px` inline hints, `1.2` line-height, tabular numerals): Keyboard shortcut keycaps, range slider readouts (`11.5px`), numeric inputs, and inline code snippets.

### Named Rules
**The Two-Line Scan Rule.** In Comfortable density (`44px`), tab rows stack the full single-line title (`13px`, `1.32` line-height) directly above a quiet hostname (`11px`, `1.4` line-height, `--text-muted`) inside a vertical flex column so long titles never collide with trailing domains in narrow sidebars. In Compact density (`28px`), hostnames hide cleanly to maximize vertical tab count.

**The Tabular Count Rule.** Every numeric counter—workspace tab counts, filter match pills, folded branch badges, history timestamps, and range readouts—uses `font-variant-numeric: tabular-nums` so live updates never jitter sibling text.

## Layout

VBerry adapts one shared token system across four distinct surface architectures:

1. **Side Panel (`sidepanel.html`)**: Uses an orthogonal 6-column by 10-row CSS Grid (`auto auto minmax(0, 1fr) auto auto auto` columns × 10 rows with row 7 as `minmax(0, 1fr)`). This allows the workspace group bar (`--groups-bar-size: 38px`), panel switch dock (`--panel-bar-size: 42px`), and search bar (`--search-bar-size: 40px`) to dock independently at Top, Bottom, Left, or Right—or combine into one bar—without overlapping the pinned tray, transient selection/onboarding banners, or scrolling tab tree.
2. **Quick Search Popup (`popup/index.html`)**: Switches the same shell into a fixed `2-column × 6-row` Vivaldi `F2` sheet: full-width `36px` search bar at top, workspace pills alongside compact icon dock below, scrolling unified results (`Tabs`, `Bookmarks`, `History`) in the center, and an anchored keycap legend footer (`↑↓`, `Enter`, `⌫`, `Esc`).
3. **Preferences Console (`options.html`)**: Two-pane Vivaldi Settings layout with a `236px` sticky left category rail (`--bg-subtle`, `1px` right seam) and a `max-width: 860px` flat scrolling column (`32px 44px 84px` padding, `36px` section gaps). Settings panels use transparent backgrounds with `1px` top dividers (`13px` vertical row padding) instead of nested boxes.
4. **Setup Guide (`welcome.html`)**: Sticky top step bar (`--bg-subtle`, `max-width: 980px`) over a `max-width: 1000px` single-column flow (`28px 24px 72px` padding, `40px` section gaps) featuring a flat borderless hero, a 3-column live theme grid, and responsive `auto-fit` (`minmax(280px, 1fr)` / `minmax(300px, 1fr)`) preference and Vivaldi extras grids.

### Responsive & Container Breakpoints
- **Container queries (`vberry-shell`, `tab-tree`, `group-rail`)**:
  - `<= 239px` (`vberry-shell` / `tab-tree`): tightens `--tree-indent` from `15px` to `12px`, trims row horizontal margin to `4px`, and caps workspace labels at `68px`.
  - `>= 310px` (`vberry-shell`): reveals `10px` micro-labels below icons on horizontal uncombined docks (when dock height `>= 42px`).
  - `>= 380px` (`vberry-shell`): expands workspace label max-width from `102px` to `132px`.
  - `>= 420px` (`tab-tree`): widens `--tree-indent` from `15px` to `17px`.
  - `<= 64px` / `<= 44px` (`group-rail` vertical bar): collapses labels to swatch+count at `64px` and to centered `10px × 10px` color squares at `44px`.
- **Viewport breakpoints (Preferences & Setup Guide)**:
  - `<= 860px` (Preferences): collapses the `236px` rail into a sticky horizontal scrolling top bar; content padding tightens to `20px 16px 64px`.
  - `<= 760px` (Setup Guide): hides the center step pill bar and shifts the theme grid from 3 columns to 2 columns.
  - `<= 540px` (Preferences): stacks non-toggle setting rows vertically while keeping toggle rows horizontal.
  - `<= 440px` (Setup Guide): collapses the theme grid to 1 column.

## Elevation & Depth

VBerry is **flat by default**. Every persistent control—toolbar buttons, workspace pills, tab rows, segmented controls, switches, keycaps, and settings cards—renders with zero drop shadow and zero beveled highlight (`--raise-shadow: none`, `--press-shadow: none`, `--well-shadow: none`, `--kbd-shadow: none`). Visual hierarchy relies exclusively on calibrated neutral plane stepping (`--bg-subtle` rails → `--bg` workspace canvas → `--surface` active tabs and inputs) separated by crisp `1px` `--border` seams.

True box shadows appear only on transient floating overlays that break out of the document plane (context menus and modal dialogs) and on focus rings (`--well-focus`).

### Shadow Vocabulary
- **Focus Ring** (`box-shadow: 0 0 0 2px var(--accent-soft)`): Applied to focused text, search, and select inputs alongside a `1px solid var(--accent)` border (`--well-focus`).
- **Subtle Lift** (`box-shadow: 0 1px 2px rgba(16, 20, 28, 0.06)` light / `0 1px 2px rgba(0, 0, 0, 0.28)` dark): Minimal separation token (`--shadow-sm`).
- **Medium Float** (`box-shadow: 0 4px 12px rgba(16, 20, 28, 0.09)` light / `0 6px 16px rgba(0, 0, 0, 0.36)` dark): Mid-level floating popovers (`--shadow-md`).
- **Overlay Elevation** (`box-shadow: 0 8px 24px rgba(16, 20, 28, 0.14), 0 1px 3px rgba(16, 20, 28, 0.08)` light / `0 12px 28px rgba(0, 0, 0, 0.48), 0 2px 6px rgba(0, 0, 0, 0.3)` dark): Floating context menus (`.ctx-menu`, `z-index: 50`) and modal dialogs (`.modal`, `z-index: 40` over `rgba(12, 15, 22, 0.5)` with `backdrop-filter: blur(3px)`).

### Named Rules
**The Flat-By-Default Rule.** Persistent chrome, tab rows, cards, buttons, and keycaps never carry drop shadows or beveled highlights; elevation is communicated by stepping surface fill (`--bg-subtle` → `--bg` → `--surface`) and `1px` `--border` seams.

**The Overlay-Only Shadow Rule.** Ambient elevation (`--shadow`) is reserved strictly for transient overlays—right-click context menus and modal dialogs—that float above the workspace.

## Shapes

VBerry uses tight, utility-calibrated corner geometry derived from native desktop toolbars:
- **Micro (`3px`, `--r-xs`)**: Favicons, inline match pills, keycap hints (`↵`, `Esc`), segmented-control buttons, group chips, and checkbox wells.
- **Control (`4px`, `--r-sm`)**: The default radius across the entire interface—tab rows, workspace pills, dock buttons, search/text/select inputs, primary/secondary buttons, pinned tiles, nav items, and Preferences keycaps.
- **Container (`6px`, `--r-md`)**: Cards, empty-state wells, tip banners, context menus, onboarding card, theme preview cards, and brand logo frame.
- **Dialog (`8px`, `--r-lg`)**: Modal dialog containers.
- **Full Pill (`999px`, `--r-pill`)**: Toggle switch tracks, range tracks, progress bars, scrollbar thumbs, status toast pills, and drag-nest pill badges.

Icons are monochrome inline SVGs (`16px` UI icons via `--ui-icon-size`, `12px` tab controls via `--tab-ctrl-icon-size`) drawn with clean `1.5px`–`1.8px` round-cap strokes. Nested tab hierarchy is drawn with `1px` hairline vertical guides and `3px` bottom-left rounded corners (`--border-strong` at 78% mix).

## Components

Every component is flat, crisp, and immediate: surface-step hover transitions complete in `75ms` (`--dur-instant`) to `120ms` (`--dur-fast`) using `--ease-snap` (`cubic-bezier(0.2, 0.9, 0.3, 1)`), with `2px solid var(--accent)` `:focus-visible` outlines throughout. Under `prefers-reduced-motion: reduce`, animations disable and transitions compress to `80ms` color/opacity fades only.

### Buttons
Flat, compact controls with `4px` corners and zero shadow noise.
- **Shape:** Compact utility rectangle (`4px` radius / `--r-sm`).
- **Primary:** Solid accent fill (`--accent`), contrast-computed ink (`--accent-text`), `1px solid transparent` border, `6.5px 13px` padding (`6px 12px` in sidebar empty states, `7px 14px` in Welcome hero), `12.5px` semibold (`600`).
- **Hover / Focus:** Instant (`75ms`) shift to `--accent-hover`; keyboard focus displays `2px solid var(--accent)` outline with `2px` offset. Disabled primary buttons drop to `0.55` opacity.
- **Secondary / Danger Ghost:** Secondary buttons use `--surface` fill, `1px solid var(--border-strong)`, and `--text`, stepping to `--bg-hover` on hover. Danger-ghost buttons remain transparent with `--danger` text and step into `--danger-soft` with a `40%` danger border on hover.

### Chips & Workspace Tabs
Flat folder-tab keys and compact count/group signifiers.
- **Workspace Group Tab:** `4px` radius, transparent at rest with `--text-muted` label and a leading `3px × 11px` color swatch bar (`--pill-color`). Hover steps to `--bg-hover` and `--text`; active state steps to `--surface` with `1px solid var(--border)`, `600` weight, and a `13px` swatch bar. Drag-over applies a `1.5px` swatch-colored outline and `16%` tint.
- **Folded Branch Badge (`+N`) & Filter Match Pill:** `4px` / `3px` radius, `--accent-soft` background with `--accent` tabular numerals (`11px` / `10.5px`, `600`). When a folded branch contains the active tab, the badge promotes to solid `--accent` fill with `--accent-text`.
- **Search Group Chip:** `19px` height, `3px` radius, `14%` group-color mix over `--bg-subtle`, leading `6px` dot, capped at `110px` width.
- **Toggle Chip (Preferences):** `4px` radius, `1px solid var(--border)`, transparent when off; promotes to `--surface` fill, `45%` accent-mixed border, and `600` weight when checked.

### Cards / Containers
Restrained tonal containers without nested card clutter.
- **Corner Style:** `6px` (`--r-md`) for discrete cards (Setup Guide info/theme/pref cards, Side Panel onboarding card, empty-state wells); `0px` with `1px solid var(--border)` top dividers for Preferences setting groups.
- **Background:** `--surface` on `--bg` for Setup Guide cards and onboarding card; `--bg-subtle` for recessed tip lines and empty-state wells; `transparent` for Preferences sections.
- **Shadow Strategy:** None (see Elevation & Depth); context menus (`6px`) and modals (`8px`) use `--shadow`.
- **Border:** `1px solid var(--border)` at rest (`2px solid var(--accent)` on selected theme cards; `1px solid var(--border-strong)` on floating overlays).
- **Internal Padding:** `16px 18px` for Setup Guide info cards, `13px 15px` for preference cards, `7px 9px` for the compact sidebar onboarding drawer, and `13px 0` per row in Preferences.

### Inputs / Fields
Flat recessed fields that brighten to `--surface` on focus.
- **Style:** `4px` radius (`--r-sm`), `1px solid var(--border)` (search bar) or `1px solid var(--border-strong)` (Preferences/modal inputs), `--bg-subtle` fill at rest (`--surface` inside the Quick Search popup header where the bar itself is `--bg-subtle`). Selects include a custom inline SVG chevron (`12px`, `1.8px` stroke) and `28px` right padding.
- **Focus:** Border shifts to `--accent`, background lifts to `--surface`, and `--well-focus` (`0 0 0 2px var(--accent-soft)`) frames the field; leading search icon shifts to `--accent`.
- **Toggle Switch & Range Slider:** Custom `36px × 20px` pill switch (`1px solid var(--border-strong)`, `--bg-subtle` track, `14px` `--text-muted` knob translating `16px` into `--accent` track with `--accent-text` knob when checked). Range sliders use a `4px` `--border-strong` track with a `14px` `--accent` thumb bordered by `2px solid var(--surface)` alongside a `44px` tabular monospace readout box.

### Navigation
- **Bottom / Side Panel Switch Dock (Side Panel):** Anchored `--bg-subtle` bar with `1px solid var(--border)` seam. Buttons (`4px` radius) stay transparent with `--text-muted` `16px` stroke icons, step to `--bg-hover` on hover, and promote to `--surface` with `1px solid var(--border)` and `--accent` icon/label when active. Utilities (`Settings`) sit behind a `1px` divider.
- **Preferences Category Rail:** Sticky `236px` `--bg-subtle` left column with `7px 10px` `4px`-radius buttons; active section uses `--bg-active` fill, `32%` accent border, and `600` weight. Collapses to a horizontal scrollable top strip below `860px`.
- **Setup Guide Step Bar:** Sticky `--bg-subtle` top bar housing a bordered `--bg` pill group (`6px` radius) with numbered `17px` circular indicators that fill with `--accent` on the active step.

### Vertical Tab Tree Row & Quick Search Row
The signature operational units of VBerry, engineered for rapid visual scanning and keyboard speed.
- **Tab Tree Row (`TabTreeView.vue`):** `44px` height in Comfortable (`28px` in Compact), `4px` radius, `1px 6px` margin, left padding computed as `8px + level × --tree-indent`. Structure from left to right: hairline tree guides (`1px`), hover-only 6-dot drag grip (`opacity: 0.55`), `14px` fold-chevron gutter (rotating `-90deg` when folded), `16px` favicon (`3px` radius), stacked title (`13px`, `1.32` line-height) + hostname (`11px`, `1.4` line-height), optional `+N` folded badge, keyboard-focus `↵` keycap, audio/mute toggle, and progressive-disclosure close button (hidden at rest; shown on hover, active, or search-focus, turning `--danger` on `--danger-soft` on hover). Active row takes `--bg-active`, `36%` accent border, and `600` title; multi-selected rows take `--bg-selected` and `42%` accent border; drag targets render `2.5px` inset accent lines (`before`/`after`) or a `1.5px` accent frame with a `Nest` pill (`into`).
- **Quick Search Row (`UnifiedSearchView.vue`):** Single-line `44px` (or `28px` compact) row grouped under hairline-ruled section headers (`Open tabs`, `Bookmarks`, `History`). The currently open browser tab stays subtle (`60%` `--surface` mix) so it never competes with the unmistakable keyboard-cursor row (`.search-focus`: `1px solid var(--accent)`, `--bg-active` fill, `600` title, trailing `Switch ↵` or `Open ↵` keycap).

## Do's and Don'ts

### Do:
- **Do** step surfaces across `--bg-subtle` (rails/bars), `--bg` (canvas), and `--surface` (active tabs, inputs, floating overlays) separated by `1px solid var(--border)` seams.
- **Do** keep persistent buttons, tab rows, cards, and keycaps completely flat (`box-shadow: none`), reserving `--shadow` strictly for context menus and modal dialogs.
- **Do** use `4px` (`--r-sm`) for interactive controls and rows, `6px` (`--r-md`) for containers and cards, and `3px` (`--r-xs`) for micro-badges and favicons.
- **Do** rely on the runtime contrast tokens (`--accent`, `--accent-hover`, `--accent-soft`, `--accent-text`, `--bg-active`, `--bg-selected`) so every component works across all 12 built-in and custom 7-token themes.
- **Do** hide secondary row controls (drag grips, close buttons) at rest and reveal them progressively on hover, active, or keyboard focus.
- **Do** apply `font-variant-numeric: tabular-nums` to all live counts, shortcut indicators, timestamps, and numeric readouts.
- **Do** design every sidebar layout to remain legible and unclipped down to `220px` wide using container queries (`@container`).

### Don't:
- **Don't** add drop shadows, glossy top bevels, or raised 3D button/keycap borders to resting sidebar chrome or settings controls.
- **Don't** style unloaded/discarded tabs with dashed outlines, italics, or strike lines; use upright `--text-muted` titles and `0.48` favicon opacity.
- **Don't** load remote fonts, remote icon packs, or external stylesheets; keep all typography on local OS stacks and all iconography as inline SVGs.
- **Don't** place trailing domain hostnames inline beside tab titles in narrow vertical tab trees; stack hostnames quietly beneath titles in Comfortable mode and hide them in Compact mode.
- **Don't** wrap Preferences setting groups inside shadowed or nested cards; separate sections with `36px` vertical whitespace and `1px` horizontal rules.
- **Don't** let the active browser tab fill in Quick Search visually overpower the single keyboard-selected `.search-focus` row.
