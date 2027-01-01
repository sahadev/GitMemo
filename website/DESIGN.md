---
version: 2.0
name: GitMemo 2.0 Website Design System
description: |
  The GitMemo 2.0 website is a calm, commercial product site for a local-first
  memory library. It shares the approved desktop visual language — Forest /
  Cream / Coral, warm paper surfaces, rounded cards, tracked uppercase eyebrow
  labels, restrained linework, and one unified sans-serif voice. Real 2.0
  desktop screenshots are the product proof. Sections are open full-width
  bands; cards are reserved for repeated items, stats, and screenshots.
---

# GitMemo 2.0 Website DESIGN.md

## 1. Visual Theme & Atmosphere

GitMemo 2.0 is **calmer** than 1.0. The website drops the old monospace /
terminal / blue-dark developer look and inherits the approved GitMemo 2.0
desktop visual language: a deep Forest canvas, warm Cream paper, Coral
accents, sage and gold support tones, and soft warm shadows.

The site should feel like a considered editorial product page:

- **Calm, not sterile** — cream and paper surfaces, warm ink, hairline borders.
- **Title-first** — strong headings, tracked uppercase eyebrows, short ledes.
- **Product proof over illustration** — real GitMemo 2.0 desktop screenshots
  in rounded app-window frames; no blobs, orbs, or abstract hero art.
- **Open bands, contained repeats** — full-width sections with generous
  whitespace; rounded cards for repeated feature/stat/screenshot items.
- **One sans-serif voice** — no JetBrains Mono, no serif brand voice. A system
  monospace stack is used only inside code, commands, paths, and keycaps.

Primary references: `design-proposals/gitmemo-2.0-desktop/index.html`,
`desktop-2.0/src/styles/tokens.css`, `desktop-2.0/src/styles/theme-dark.css`.

## 2. Core Design Principles

1. **Real product over illustration**
   Use real 2.0 screenshots (`website/public/screenshots/2.0-*.png`) inside
   polished rounded app frames. Never fake a UI with abstract shapes when a
   real screenshot exists.

2. **Sections are bands, not cards**
   Page sections are full-width color bands (forest, cream, paper). Do not
   wrap an entire feature row, scenario row, or section in a decorative card.

3. **Cards are for repeated items**
   Rounded cards are appropriate for object cards, stats bands, compact
   feature tiles, comparison tables, download cards, and framed screenshots.
   Do not nest cards inside cards.

4. **Unified sans-serif typography**
   One sans stack everywhere. Hierarchy comes from size, weight, spacing, and
   color. Monospace is functional only (commands, paths, inline code).

5. **Forest / Cream / Coral, with restraint**
   Forest is the anchor surface; cream/paper carry reading; coral marks
   emphasis, CTAs, and active accents. Sage, gold, and soft blue/violet chips
   are semantic support tones only.

6. **Honest product claims**
   Label 2.0 status accurately: desktop 2.0 code complete, packaging/signing in
   progress; CLI/MCP on 1.x; Android 2.0 is a prototype view layer. Never
   present unimplemented features or invented download URLs as shipped.

## 3. Color Palette & Roles

### Light theme (default — Cream)

| Token | Value | Role |
| --- | --- | --- |
| `--forest` | `#123C3A` | Deep brand surface, dark section base |
| `--forest-deep` | `#0E3230` | Hero/footer gradient start |
| `--forest-2` | `#1D4E4B` | Hover / secondary forest |
| `--ink` | `#17221F` | Primary text on light surfaces |
| `--muted` | `#52635D` | Body copy on cream/paper (AA) |
| `--faint` | `#5F6E68` | Metadata, paths (kept ≥ 4.5:1) |
| `--cream` | `#F6F1E7` | Default page background |
| `--paper` | `#FFFDF8` | Cards, panels, paper sections |
| `--sand` | `#EFE8DA` | Inline code, subtle fills |
| `--coral` | `#E76F51` | Decorative accent, dots, markers |
| `--coral-deep` | `#C9553B` | Accent hover |
| `--coral-ink` | `#B34A33` | Eyebrows and accented text on light (AA) |
| `--coral-tint` | `#F8E5DE` | Coral chip backgrounds |
| `--cta-bg` / `--cta-ink` | `#BF5038` / `#FFFDF8` | Primary CTA (AA 4.67:1) |
| `--sage` / `--sage-deep` | `#DCE5D8` / `#BFD1BC` | Sage chips, quiet highlights |
| `--gold` / `--gold-tint` | `#C9973F` / `#F1E7CF` | Plans, favorites, stars |
| `--green` / `--green-tint` | `#2F7A58` / `#E2EFE5` | Success states |
| `--line` / `--line-strong` | `#E4DDD0` / `#D2C7B4` | Hairline borders, dividers |
| `--on-forest` | `#F6F1E7` | Text on forest (AA 10.76:1) |
| `--on-forest-muted` | `#B9C9C2` | Body copy on forest (AA 7.04:1) |
| `--on-forest-faint` | `#9FBAB1` | Meta on forest (AA 5.85:1) |
| `--on-forest-accent` | `#E9B5A6` | Hero headline accent on forest |

Tone chips: clip `#E7EEF2/#2F5E73`, conversation `#E9E4F2/#5A4B7C`,
import `#F0E5D8/#7A5235`, config `#E4E9E7/#405B56`, plan ink `#7E5B1C`.

### Dark theme

Dark uses the desktop `theme-dark.css` palette, applied by `[data-theme="dark"]`:

- Backgrounds: `--cream: #101917`, `--paper: #172320`, `--sand: #21312E`,
  forest `#0E2A28` / `#0E3230`.
- Text: `--ink: #F1ECE1`, `--muted: #A8B8B0`, `--faint: #91A39B`.
- Coral: `--coral: #E9856B`, `--coral-ink: #F09B82`,
  `--cta-bg: #E9856B` with `--cta-ink: #101917` (AA 6.84:1).
- Support tones use the dark overrides from `desktop-2.0/src/styles/theme-dark.css`.
- Screenshot window chrome stays warm paper in both themes; the framed app
  reads like a lit window on dark paper.

Default is **cream** in both SSR and first paint. Theme preference is stored in
`localStorage` (`gitmemo-theme`) through `useSyncExternalStore` so hydration
never mismatches the prerendered HTML.

## 4. Typography Rules

### Font Family

```css
--sans: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text",
  "Inter", "Helvetica Neue", "PingFang SC", "Segoe UI", Arial, sans-serif;
--mono: ui-monospace, "SF Mono", "SFMono-Regular", Menlo, Consolas, monospace;
```

No JetBrains Mono. No serif display face. No Google Fonts request is required.

### Type Scale

| Role | Size | Weight | Line Height | Usage |
| --- | --- | --- | --- | --- |
| Hero H1 | 62px desktop / 52 tablet / 44 / 38 mobile | 650 | 1.04 | Hero headline only, tight tracking `-0.038em` |
| Section H2 | 44px / 34 / 30 mobile | 650 | 1.08 | Section headings |
| Tour/Scenario H3 | 30px / 25 mobile | 650 | 1.16 | Editorial row titles |
| Card title | 13.5–24px | 650–700 | 1.25–1.35 | Object, download, and feature cards |
| Body | 14.5–16.5px | 400–550 | 1.68–1.78 | Marketing copy |
| Eyebrow | 11px | 800 | 1.4 | Uppercase, tracking `2.2px` |
| Caption / meta | 10.5–12px | 600–700 | 1.4–1.6 | Screenshot captions, paths, labels |
| Inline code | 0.86em | 400–600 | inherit | Backtick code chips, commands, paths |

### Typography Rules

- Headlines use negative tracking (`-0.02em` to `-0.038em`) and weight 650.
- Eyebrows are always uppercase, tracked, and coral-ink on light (or
  `--on-forest-accent` on forest).
- Do not use hero-scale type inside cards.
- Chinese paragraphs keep generous line-height (1.7–1.8).
- Only code, commands, paths, keycaps, and inline identifiers use `--mono`.

## 5. Layout Principles

### Page Structure (homepage)

1. Sticky nav — brand, section anchors, language + theme, primary CTA
2. Hero (forest band) — eyebrow, headline, lede, CTAs, trust chips, real
   2.0 Overview screenshot in app frame
3. What it remembers (cream) — 6 object cards + real-library stat band
4. Product tour (paper) — alternating editorial screenshot bands + 2-up
   onboarding gallery + "More in the box" tile grid
5. **2.0 vs 1.0** (cream) — dedicated comparison board, "what stays the same"
   chips, honest release-status panel
6. Architecture (forest) — shared `gitmemo_core` card, connector, three
   consumers (Desktop / CLI / MCP), data loop + on-disk paths
7. A day with GitMemo (cream) — 3 editorial time-stamped rows with thumbs
8. Downloads (paper) — Desktop 2.0 / CLI 1.x / Source cards, official CLI
   install command, docs/llms links, 1.x note
9. Footer (forest) — brand, product/resources links, WeChat QR, legal meta

Anchor IDs: `#whats-new`, `#features`, `#compare`, `#architecture`, `#day`,
`#downloads`.

### Section Rhythm

- `.wrap` max-width `1220px`, side padding `28px` (`20px` mobile).
- Section padding `96px 0` desktop, `72px` tablet, `60px` mobile.
- Alternate `--cream`, `--paper`, and forest bands; use `1px --line`
  borders between adjacent paper sections instead of shadows.
- `.section-head` max-width `760px`; centered modifier for comparison,
  downloads, and section intros that should balance.
- Do not put an outer card around a whole section or feature row.

### Comparison Section Guidance (2.0 vs 1.0)

The comparison is a required, high-visibility section — not fine print:

- Use one rounded board (`.compare-board`) with a 3-column grid:
  **Area | 1.0 desktop | 2.0 desktop**.
- The 2.0 column gets a subtle sage-tinted background
  (`--compare-new-bg`) and a left divider; 1.0 stays muted.
- Keep each cell to 1–3 sentences, with inline code chips for concrete
  identifiers (`gitmemo_core`, `ChangeEvent`, `~/.gitmemo`, `files-changed`).
- Cover: architecture/data flow, interface, onboarding & auth, desktop
  capabilities, data compatibility, mobile. Avoid overclaiming: 1.0 already
  had Quick Paste/tray/shortcuts/proxy and OAuth setup — 2.0 rebuilds them on
  the shared-core shell and adds the new design system, real init steps,
  SSH scan/generate + reachability test, single-instance, and the change-event
  data loop.
- Below the board add "What stays the same" chips and a forest release-status
  panel stating honestly: desktop 2.0 code-complete (packaging/signing in
  progress), CLI/MCP on 1.x, Android 2.0 a view-layer prototype, existing
  libraries compatible.
- On ≤860px, the board collapses into stacked row cards with visible
  `1.0` / `2.0` tags.

### Screenshot Frames

- Use `AppFrame` (`.app-frame`): warm paper chrome, 34px bar with three dots,
  title + meta, 18px radius, soft warm shadow.
- Hero frame uses the deep shadow on forest; section frames use `--shadow-md`.
- Screenshots: `2.0-overview`, `2.0-notes`, `2.0-clips`, `2.0-search`,
  `2.0-onboarding`, `2.0-settings`, `2.0-editor-integrations`.
- The Notes and Settings captures contain toast overlays at the bottom; crop
  them via `.crop--notes` / `.crop--settings` (aspect-ratio clip, never
  distort).
- Always provide localized alt text; set intrinsic `width`/`height`.

## 6. Component Styling

### Buttons

- Primary CTA: `--cta-bg` background, `--cta-ink` text, 12px radius,
  `13px 20px` padding, 13.5px/700 weight, soft coral shadow.
- On forest: primary coral button + outline-light button
  (`rgba(246,241,231,.26)` border).
- Soft secondary: paper background, `--line-strong` border, ink text.
- Small variant `.btn--sm`: 9px 14px padding, 10px radius.
- Use lucide icons (plus the local `GitHubIcon`). Buttons must not resize on
  hover; active nudges 1px.

### Cards

- Radius: 20–24px for panels/cards, 16–18px for compact tiles, 12–14px for
  chips/buttons/inputs, 99px for pills.
- Card surface: `--paper` on `--cream` (or `--cream` on `--paper`) with a
  `1px --line` border and `--shadow-sm`. Hover lifts 2px and warms the border.
- No nested cards. No heavy shadows around large layout blocks.

### Chips, Pills, Metadata

- Hero trust chips: translucent cream border/fill on forest, 11.5px/600,
  coral dot prefix.
- Tone chips use the semantic palette above, 99px radius, 10.5px/700.
- Paths/metadata use `--mono` at 10–11px and `--faint`.

### Navigation

- Sticky 68px bar (62px mobile), translucent cream/paper with backdrop blur
  and a 1px line border.
- Links: 13px/600 muted; hover paper pill + ink.
- Right cluster: theme toggle, EN/中文 segmented control, primary "Download
  2.0" button. Below 1080px the links collapse into a menu button and paper
  dropdown panel.

### Code & Install Command

- Install command sits in a forest `#0E3230` code block with cream text,
  system mono, 14px radius; wraps on mobile instead of overflowing.
- Inline code chips: sand background, line border, 6px radius.

## 7. Content & Copy Rules

- Lead with concrete nouns: `clips/`, `notes/manual/`, `~/.gitmemo`, MCP,
  Device Flow, ChangeEvent.
- Keep sentences short and outcome-oriented; avoid generic SaaS superlatives.
- Every claim must be true today or clearly labeled as in progress/prototype.
- English and Chinese dictionaries live in `src/i18n/index.tsx`; both must
  carry the same keys (nav, hero, objects, tour, compare, architecture, day,
  downloads, footer, readme).
- Never invent download URLs. Desktop 2.0 points to GitHub Releases; CLI
  install uses the official shell installer; 1.x links remain via docs.

## 8. Accessibility & Motion

- Minimum AA contrast for text: cream on forest, ink on cream, `--cta-ink`
  on `--cta-bg`, `--coral-ink` on cream/paper.
- Focus-visible: 2px coral-ink outline with 3px offset.
- Touch targets ≥ 40px on mobile (nav buttons 36px + spacing; menu links 44px).
- Motion: only a subtle 0.55s hero rise, hover transitions, and smooth scroll.
  All animation/transition is disabled under `prefers-reduced-motion`.
- Do not hide content behind scroll-triggered reveal states.

## 9. Responsive Behavior

- Breakpoints: 1080px (nav collapse, hero stacks, objects 2-col), 860px
  (tour rows stack, comparison rows become cards, architecture consumers
  stack, downloads stack), 640px (single column, 20px gutters, type scale
  steps down).
- No horizontal overflow at 1440, 1024, or 390 widths. Wide code/tables scroll
  inside their own containers.
- Order: on mobile, copy precedes its screenshot unless context requires
  otherwise; comparison cells stack 2.0 above 1.0 labels.

## 10. Agent Prompt Guide

1. Work inside `website/**`; keep the 2.0 Forest/Cream/Coral tokens.
2. Use the unified sans stack; never reintroduce JetBrains Mono or a serif
   brand voice.
3. Use real `2.0-*` screenshots in `AppFrame`; crop Notes/Settings toasts.
4. Sections are bands; cards are for repeated items/stats/screenshots.
5. Preserve the dedicated **2.0 vs 1.0** section and its honest release status.
6. Keep SSR safe: no `window`/`localStorage` during render; use the external
   store pattern in `theme.tsx` / `i18n/index.tsx`.
7. Keep EN/ZH key parity and `/readme/` prerender working.
8. Never fabricate download URLs; link Releases/source/docs.
9. Validate with `npm run build` and `npm run lint` in `website/`, then check
   1440×900 and 390×844 screenshots in both themes and languages.
