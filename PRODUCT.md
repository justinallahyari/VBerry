# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary users are heavy tab users on Vivaldi and Google Chrome — including people migrating from Firefox Sidebery — who manage dozens of open tabs across projects and windows and rely on nested tab trees and fast keyboard switching.

## Product Purpose

VBerry turns Chrome and Vivaldi into a structured, vertical-tab workspace. It replaces flat horizontal tab strips with automatic parent-child tab trees, color-coded tab groups, instant keyboard-first Quick Search across tabs/bookmarks/history, built-in bookmark and history views, and tree-preserving snapshots. Success means staying oriented across large research or work sessions, finding or switching to any tab in keystrokes, and recovering full nested sessions without losing structure.

## Positioning

A Chrome- and Vivaldi-native Manifest V3 extension that brings Sidebery-style vertical tab trees, Sidebery migration (groups, colors, URL rules, snapshots, settings, custom CSS), Vivaldi Web Panel integration, and Quick Search together in a 100% local, zero-telemetry tool that syncs only through the browser's built-in account sync.

## Operating Context

- Runs inside Vivaldi (installed via `.crx` release package and docked in Vivaldi's Web Panel sidebar or side panel) and Google Chrome (Manifest V3 side panel, action popup, options tab, and welcome onboarding tab).
- Four UI surfaces: Side Panel (`sidepanel.html`), Quick Search Popup (`popup/index.html`, triggered via `Ctrl+Space` or toolbar icon), Preferences (`options.html`), and Setup Guide (`welcome.html`), plus Chrome address-bar omnibox search (`=` keyword) and browser context menus.
- Operates alongside real browser windows, pinned tabs, audio-playing tabs, unloaded/discarded tabs, and narrow docked sidebars scaling down to `220px` wide as well as wide panels and full-tab settings pages.
- Distribution and source repo live on GitHub (`justinallahyari/VBerry`), MIT licensed, built with Vue 3, TypeScript, and Vite.

## Capabilities and Constraints

- **Confirmed capabilities**: automatic parent-child tab nesting; drag-and-drop reorder, fold/unfold, and cross-window subtree moves; multi-select batch actions; color-coded tab groups, Saved Groups, and URL auto-sorting rules; background tab unloading that preserves tree structure; configurable side panel bar docking (Top/Bottom/Left/Right) and row density; Quick Search across open tabs, bookmarks, and history; built-in bookmark manager, browsing history, and recently closed views; manual and scheduled tree-preserving snapshots with JSON backup and Markdown export; Sidebery JSON import; 12 built-in themes plus a 7-token custom theme studio and custom CSS; optional browser-native `chrome.storage.sync`.
- **Hard privacy & technical constraints**: 100% local execution with zero backend servers, zero analytics/telemetry, zero trackers, and no remote code or remote asset loading (`PRIVACY.md`); must comply with Chrome Web Store Limited Use policy and Manifest V3 extension APIs (`chrome.sidePanel`, `chrome.tabs`, `chrome.tabGroups`, `chrome.bookmarks`, `chrome.history`, `chrome.sessions`, `chrome.storage`); must stay compatible with both Vivaldi (including Web Panel) and Google Chrome; sidebar must scale cleanly down to `220px` wide.
- **Terminology**: Side Panel, Quick Search, Tab Groups, Saved Groups, Snapshots, Setup Guide, Preferences, Row density (`Comfortable` / `Compact`), Sidebery import.
- **Open / undecided**: None recorded during setup.

## Brand Commitments

- **Name**: VBerry.
- **Assets**: Extension icons in `public/icons/` (`icon-16.png`, `icon-32.png`, `icon-48.png`, `icon-128.png`) and matching Vivaldi browser themes in `vivaldi themes/` plus optional Vivaldi CSS tweaks in `vivaldi css hacks/`.

## Evidence on Hand

- Product documentation and feature inventory: `README.md`, `PRIVACY.md`, `public/manifest.json`.
- Real product screenshots: `docs/screenshots/sidepanel-tabs.png`, `docs/screenshots/quick-search.png`, `docs/screenshots/bookmarks.png`, `docs/screenshots/layout.png`, `docs/screenshots/settings.png`, `docs/screenshots/sync.png`, `docs/screenshots/welcome.png`.
- **Absences (do not fabricate)**: No user testimonials, press quotes, customer logos, usage/install counts, performance benchmarks, or paid pricing tiers exist in the repository.

## Product Principles

1. **Preserve tree and session context**: Tab actions, unloading, sync, and snapshots should never silently flatten or lose the user's nested tab structure.
2. **Keyboard-first speed**: Common navigation, search, switching, and tab actions should stay immediately reachable from the keyboard without extra chrome or friction.
3. **100% local and user-owned**: Every feature works offline inside the browser with zero external services, and user data stays portable via JSON/Markdown export and Sidebery import.
4. **Adapt to the user's browser workspace**: Layouts, density, docked bars, and themes should accommodate narrow sidebars (`220px`), wide panels, and both Vivaldi and Chrome conventions cleanly.

## Accessibility & Inclusion

- Maintain WCAG AA contrast across built-in and custom 7-token themes.
- Preserve full keyboard navigation and keyboard-accessible context menus across Quick Search, Side Panel, Preferences, and Setup Guide.
