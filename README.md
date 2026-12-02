<p align="center">
  <img src="./public/icons/icon-128.png" alt="VBerry" width="84" />
</p>

<h1 align="center">VBerry</h1>

<p align="center">
  Vertical tab trees, color-coded tab groups, configurable side panel layouts, instant Quick Search, and a built-in bookmark &amp; snapshot manager for <strong>Chrome</strong> and <strong>Vivaldi</strong>.
</p>

<p align="center">
  <img src="./docs/screenshots/sidepanel-tabs.png" alt="VBerry Vertical Tab Tree Sidebar" width="260" />
  &nbsp;&nbsp;
  <img src="./docs/screenshots/quick-search.png" alt="VBerry Quick Search Popup" width="350" />
  &nbsp;&nbsp;
  <img src="./docs/screenshots/bookmarks.png" alt="VBerry Bookmark Manager" width="260" />
</p>

---

## Features

### Vertical Tab Trees & Workspaces
- **Automatic Tab Nesting**: Links opened from any page automatically nest underneath their parent tab so related research stays grouped together.
- **Drag, Drop, Cross-Window & Fold**: Reorder tabs, nest or unnest branches, collapse subtrees with folded child counters, and drag tabs or entire subtrees **across windows**. Right-click to move tabs to another open window or open selected tabs in a private/incognito window.
- **Multi-Select & Batch Actions**: Select multiple tabs (`Shift` / `Cmd` / `Ctrl`) and use the 1-click **Actions** toolbar (or right-click) to group, move, pin, unload, or close them together.
- **Color-Coded Tab Groups & Saved Workspaces**: Switch workspaces with color-indexed group pills alongside a dedicated pinned-tabs tray. Pin favorite **Saved Groups** in Preferences so they stay ready even when empty, and add URL auto-sorting rules to automatically file matching links into the right group.
- **Adaptive Sidebar & Memory-Saving Unload**: Container-responsive layout scales cleanly from narrow `220px` sidebars up to wide panels with inline domain hostnames, one-click audio mute controls, and background tab unloading that preserves your tree structure.

### Configurable Side Panel Layout
- **Dock Every Bar Where You Work Best**: Independently place **Panel Buttons** (`Top`, `Bottom`, `Left`, `Right`), **Tab Groups** (`Top`, `Bottom`, `Left`, `Right`), and the **Search bar** (`Top`, `Bottom`) — or combine Panel Buttons and Tab Groups into a single bar.
- **Fine-Tuned Sizing & Density**: Independently adjust bar heights/widths, **Row density** (`Comfortable` or `Compact`), font size, favicon size, and control proportions, or hide the Unified Search button from the side panel while keeping Quick Search available.

### Instant Quick Search
- **One Search for Everything**: Press `Ctrl+Space` (`Control+Space` on macOS) or click the toolbar icon to search **Open Tabs**, **Bookmarks**, and **History** in a single ranked list with a live match count pill and color-coded group chips.
- **Built for the Keyboard**: Start typing immediately, navigate with `↑` / `↓`, press `Enter` to switch or open, press `Backspace` to close the highlighted open tab, `Tab` to move through controls, and `Esc` to clear or dismiss.
- **Ready Before You Type & Customizable Scope**: Optionally show recent open tabs, bookmarks, or history on open; toggle search sources, adjust history lookback (`24 hours` to `All time`), and choose active-group vs. all-groups scope.

### Bookmarks, History & Tree-Preserving Snapshots
- **Built-in Bookmark Manager**: Browse, search, add, save the active tab, edit, sort A–Z, and drag-and-drop bookmarks and folders directly in the sidebar. Right-click any folder to open all links or launch them straight into a new Tab Group.
- **History & Recently Closed**: Filter recent browsing history or restore recently closed tabs and windows without leaving the sidebar.
- **Tree-Preserving Snapshots**: Capture manual or scheduled snapshots of your open windows, pinned tabs, groups, and nested tab trees. Restore a full window or single group, export any snapshot to Markdown, and delete safely with inline two-click confirmation.

### Themes, Guided Setup, Native Sync & Import
- **12 Built-in Themes & Live 7-Token Theme Studio**: Choose **System** (auto *Ceramic Lab* / *Anodized Slate*), **Vivaldi Default** (light/dark), **Chrome Default** (light/dark), or any of 8 curated studio palettes (*Ceramic Lab*, *Warm Paper*, *Coastal Mist*, *Anodized Slate*, *Nordic Frost*, *Evergreen Studio*, *Midnight Indigo*, *Espresso & Brass*) — or customize all 7 colors live with automatic WCAG AA contrast and save unlimited synced custom themes. Matching Vivaldi browser themes are included in [`vivaldi themes/`](./vivaldi%20themes).
- **Streamlined Setup Guide & Quick Start**: First-run Setup Guide lets you verify shortcuts (auto-refreshing when you return), pick your theme and row density live, and import from Sidebery, paired with a dismissible in-sidebar Quick Start checklist.
- **Native Account Sync (Chrome & Vivaldi)**: Sync preferences, custom themes, saved groups & URL rules, and compressed non-destructive tab snapshots across devices using your **Google Account** (`Chrome Settings → Sync`) or **Vivaldi Account** (`Vivaldi Settings → Sync` with **Extensions** checked), with a live sync quota meter.
- **Backup, Sidebery Import & Custom CSS**: Export and restore VBerry JSON backups anytime — or migrate existing groups, colors, auto-sorting rules, snapshots, settings, and custom CSS directly from [Sidebery](https://github.com/mbnuqw/sidebery).

<p align="center">
  <img src="./docs/screenshots/layout.png" alt="VBerry Configurable Layout Preferences" width="420" />
  &nbsp;&nbsp;
  <img src="./docs/screenshots/welcome.png" alt="VBerry Setup Guide" width="420" />
</p>

<p align="center">
  <img src="./docs/screenshots/settings.png" alt="VBerry Theme Gallery & Live Color Studio" width="405" />
  &nbsp;&nbsp;
  <img src="./docs/screenshots/sync.png" alt="VBerry Native Account Sync (Chrome & Vivaldi)" width="445" />
</p>

---

## Install & Use

### Vivaldi (Recommended: `.crx` package)
1. Download the latest `vberry-*.crx` file from the [Releases](https://github.com/justinallahyari/VBerry/releases) page.
2. Open `vivaldi://extensions` and turn on **Developer mode** (top-right corner).
3. Drag and drop the `.crx` file onto `vivaldi://extensions` and click **Add extension**.
4. The **Setup Guide** opens automatically — use it to check shortcuts, pick a theme and density, add the Vivaldi Web Panel, and enable Vivaldi Account Sync.

### Google Chrome (Unpacked)
Chrome disables off-store `.crx` packages on macOS/Windows, so build from source below and load the `addon/` folder via `chrome://extensions` → **Developer mode** → **Load unpacked**.

### Everyday Controls

- **Quick Search**: Left-click the VBerry toolbar icon, or press `Ctrl+Space` (`Control+Space` on macOS).
- **Vertical Sidebar**: Right-click the VBerry toolbar icon and choose **Open VBerry Side Panel**, or press `Ctrl+E` (`Control+E` on macOS).
  - *Vivaldi users*: Click **+** in Vivaldi's sidebar and paste the Web Panel link from VBerry's Setup Guide (`chrome-extension://<extension-id>/sidepanel.html`) to dock VBerry in your sidebar.
- **Address Bar Search (Chrome)**: Type `=` followed by `Space` in Chrome's address bar to search open tabs and bookmarks directly.
- **Right-Click Menus**: Right-click any webpage or link and choose **Send to VBerry Group** to file it away, or right-click tabs, groups, bookmarks, and snapshots inside VBerry for keyboard-accessible context actions.

### Recommended Shortcuts

Open **VBerry Preferences → Shortcuts** (or visit `chrome://extensions/shortcuts` / `vivaldi://extensions/shortcuts`):

| Action | Suggested / Default |
| --- | --- |
| **Open Quick Search** | `Ctrl+Space` (`Control+Space` on macOS) |
| **Toggle VBerry Side Panel** | `Ctrl+E` (`Control+E` on macOS) |
| **Open new tab in active group** | Optional |
| **Create tab snapshot** | Optional |
| **Unload inactive tabs in current window** | Optional |

---

## Build from Source

Requires [Node.js](https://nodejs.org/) (v20+ recommended).

```bash
git clone https://github.com/justinallahyari/VBerry.git
cd VBerry
npm install
npm run build
```

This builds the unpacked extension into `addon/`, which you can load via **Load unpacked** in `chrome://extensions` or `vivaldi://extensions`.

Other useful scripts:

```bash
npm run package     # Build and create a release zip in dist/
npm run typecheck   # Run TypeScript checks
npm test            # Run the Vitest unit test suite
```

---

## Vivaldi Themes & Optional CSS Hacks

### Matching Vivaldi Themes ([`vivaldi themes/`](./vivaldi%20themes))
VBerry ships with 12 ready-to-import native Vivaldi `.zip` themes paired with every extension preset (**Vivaldi Light / Dark**, **Chrome Light / Dark**, *Ceramic Lab* (`vberry-mineral-slate.zip`), *Warm Paper*, *Coastal Mist*, *Anodized Slate* (`vberry-graphite-plum.zip`), *Nordic Frost*, *Evergreen Studio*, *Midnight Indigo*, and *Espresso & Brass*). Each archive tunes Vivaldi's canvas, recessed window rail, ink foreground, highlight accent, and `8px` corner rounding so Vivaldi's chrome blends cleanly into VBerry's Side Panel.

To install in Vivaldi:
1. Open **Vivaldi Settings → Themes** (`vivaldi://settings/themes/`) and click **Open Theme…**.
2. Select any `.zip` file from [`vivaldi themes/`](./vivaldi%20themes).
3. Select the matching theme in **VBerry Preferences → Appearance & tabs** (or customize your colors live and copy the hex codes into Vivaldi's Theme Editor).

### Optional Vivaldi CSS Hacks ([`vivaldi css hacks/`](./vivaldi%20css%20hacks))
If you want a clean, edge-to-edge sidebar in Vivaldi without duplicate toolbars or thick outer borders, load the optional Custom UI CSS mods in [`vivaldi css hacks/`](./vivaldi%20css%20hacks):

| File | What it does |
| --- | --- |
| [`hide-panel-switch.css`](./vivaldi%20css%20hacks/hide-panel-switch.css) | Hides Vivaldi's vertical panel icon strip (`#switch`), lets the open VBerry panel expand to full width, and collapses the panel container to `0px` when closed. |
| [`hide-webpanel-header.css`](./vivaldi%20css%20hacks/hide-webpanel-header.css) | Hides the Web Panel header bar (URL title, Back/Forward/Reload/Home, Close buttons) so VBerry fills the full vertical height of the sidebar. |
| [`hide-window-borders.css`](./vivaldi%20css%20hacks/hide-window-borders.css) | Removes Vivaldi's right and bottom outer window borders/padding on the page viewport and panel container, narrows the gap between sidebar and page to `3px`, and keeps fullscreen flush edge-to-edge. |

To enable them in Vivaldi:
1. Open `vivaldi://experiments` and enable **Allow for using CSS modifications**.
2. Open **Settings → Appearance → Custom UI Modifications**, click **Select Folder…**, and pick the [`vivaldi css hacks`](./vivaldi%20css%20hacks) folder (keep only the `.css` files you want).
3. Restart Vivaldi. Use `Ctrl+E` (or Vivaldi's Panel toggle button / `F4`) to open and close the sidebar when `hide-panel-switch.css` is active.

---

## Privacy & License

VBerry runs **100% locally** in your browser with zero analytics, zero telemetry, and no third-party servers. Optional sync uses only your browser's native Account Sync storage (`chrome.storage.sync`). Read the full [Privacy Policy](./PRIVACY.md).

Licensed under the [MIT License](./LICENSE).
