---
version: 1
slug: "sidepanel-html"
primary_target: "sidepanel.html"
related_targets: ["options.html","welcome.html","src/shared/theme.css"]
---

# VBerry UI Readability Redesign

- **Scope**: All four surfaces — Side Panel (`sidepanel.html`), Quick Search (`popup/index.html`), Preferences (`options.html`), and Setup Guide (`welcome.html`) — sharing one unified token and component system (`src/shared/theme.css`, `src/shared/themes.ts`).
- **Visitor mode**: `operate` (productivity browser workspace).
- **Audience & job**: Heavy tab users on Vivaldi and Google Chrome who scan 20–100+ nested tabs, switch via `Ctrl+Space` Quick Search, and adjust preferences without eye fatigue.
- **Constraints**: Preserve all existing functionality, customizable bar positions, 12 built-in + custom 7-token theme studio, Vivaldi Web Panel + narrow 220px sidebar scaling, WCAG AA contrast, keyboard navigation, and 100% local zero-remote-asset execution.

## Direction contract

- **THESIS**: Mirror Vivaldi's native Window Panel, Quick Commands (F2), and flat Settings architecture so every tab title, tree branch, and state reads in one glance—refusing heavy beveled pills, dashed unloaded boxes, and truncated title-vs-domain collisions.
- **OWN-WORLD**: Flat calibrated Vivaldi neutral layers (Dark `#2e2f37` canvas / `#23242a` rail / `#3e4559` active tint / `#434552` 1px seams; Light `#f5f5f5` canvas / `#ebebee` rail / `#ffffff` surface / `#dc3232` crimson accent, seamlessly supporting all 12 built-in and custom themes), compact `4px`–`6px` corner radii, crisp 1.5px stroke monochrome icons, clean UI sans with tabular numerals, and zero drop-shadow/bevel noise.
- **STORY**: The user opens the sidebar or presses `Ctrl+Space`, immediately reads full unclipped tab titles, distinguishes active vs. selected vs. unloaded vs. nested branch depth without pausing, and switches or configures settings in familiar Vivaldi-native controls.
- **FIRST VIEWPORT**: At `280–340px` sidebar width, a flush recessed workspace group bar sits at the top, followed by a clean flat filter input, a compact pinned-tabs strip, a high-contrast vertical tab tree where full tab titles lead cleanly above or ahead of quiet hostnames with hairline tree guides and a flat active-row surface fill, and an anchored bottom panel dock (`Search`, `Saved`, `History`, `Snaps`, `Settings`). Quick Search mirrors Vivaldi's `F2` sheet with unmistakable single-row focus (`Enter` to switch); Preferences uses Vivaldi's flat left-category rail and crisp 1px-ruled settings list; Setup Guide presents clean flat onboarding steps without heavy shadow cards. Signature interaction: instant hover/focus surface-step transitions (`110ms`–`150ms`), keyboard-first focus lock, and progressive disclosure of secondary row actions on hover/focus so resting rows stay dead calm.
- **FORM**: Vivaldi Window Panel (candidate #1 on the Vivaldi-steered round-1 grounded list, IMPECCABLE'S PICK), seed:4f95f113849f9b86.
- **FINISH**: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
