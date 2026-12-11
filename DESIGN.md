# ReceiptLens Design System (Warm Paper Ledger)

**Design Read:** Utility web app (receipt scanner and expense ledger) for global freelancers and small business owners, in a Warm Paper Ledger style.
**Dial:** `ENERGY 2 / RHYTHM 2 / MOTION 1`

---

## 1. Visual Identity & Motif
- **Identity:** Editorial accounting slip on warm paper, pairing clear typographic hierarchy with structured ledger numbers.
- **Logotype:** Plain typographic wordmark (`ReceiptLens`) set in `Newsreader` serif with tight tracking, avoiding generic sparkle or robot badges.
- **Identity Motif:** Double-rule accounting border (`3px double`) beneath the workspace header and above the extracted grand total, paired with tabular figures (`tabular-nums`).

---

## 2. Verified WCAG AA Color Tokens

### Light Mode (Default)
- `--bg: #FAF8F4` (warm archival paper canvas)
- `--surface: #FFFFFF` (active paper slip and cards)
- `--surface-muted: #F1ECE2` (ledger summary bars and subtle wells)
- `--ink: #18181B` (16.70:1 on bg, 17.72:1 on surface)
- `--ink-muted: #52525B` (7.29:1 on bg, 6.57:1 on muted)
- `--border: #D6CFC2` (subtle paper hairlines)
- `--border-control: #7A7367` (4.69:1 on surface, 4.42:1 on bg for interactive boundaries)
- `--accent: #166534` (forest green, used only on the primary scan CTA, active category fill, and focus markers)
- `--accent-hover: #14532D` (9.11:1 with white ink)
- `--accent-ink: #FFFFFF` (7.13:1 on accent)
- `--accent-soft: #E6F2EA` (active tab/source tint)
- `--accent-soft-ink: #14532D` (7.92:1 on accent-soft)
- `--danger-bg: #FEF2F2`
- `--danger-ink: #991B1B` (7.60:1 on danger-bg)
- `--danger-border: #B91C1C`
- `--focus-ring: #166534`

### Dark Mode (`[data-theme="dark"]`)
- `--bg: #141311` (warm charcoal ledger)
- `--surface: #1E1C19` (elevated dark paper card)
- `--surface-muted: #282521` (dark summary wells)
- `--ink: #F5F2EB` (16.61:1 on bg, 15.20:1 on surface)
- `--ink-muted: #B8B1A5` (7.99:1 on surface, 7.17:1 on muted)
- `--border: #38342E`
- `--border-control: #857E73` (4.23:1 on surface, 4.62:1 on bg)
- `--accent: #67B887` (sage ledger accent)
- `--accent-hover: #7CC99A` (8.75:1 with dark ink)
- `--accent-ink: #0B1F14` (7.20:1 on accent)
- `--accent-soft: #16291E`
- `--accent-soft-ink: #86D1A2` (8.51:1 on accent-soft)
- `--danger-bg: #331616`
- `--danger-ink: #FCA5A5` (8.73:1 on danger-bg)
- `--danger-border: #EF4444`
- `--focus-ring: #67B887`

---

## 3. Typography, Radii, Elevation & Motion Reasons (R-06, R-11, R-12, R-19, R-31)
- **Typography:**
  - `Newsreader` for the logotype and primary `<h1>` / `<h2>` headings: gives an editorial accounting-ledger character instead of generic sans-serif defaults.
  - `IBM Plex Sans` for UI labels, form fields, buttons, and descriptions: high legibility at small sizes across forms and tables.
  - `IBM Plex Mono` strictly for currency totals, dates, and the collapsible raw JSON inspector (`tabular-nums` alignment), never for display headings.
- **Border Radius:** Crisp paper geometry (`6px` for inputs and buttons, `10px` for receipt cards and summary panels), avoiding uniform pill shapes across controls.
- **Elevation:** Flat surfaces across the page, with a single subtle paper shadow reserved exclusively for the active extracted receipt draft card to distinguish the reviewable form from the background ledger.
- **Motion (`MOTION 1`):** Subtle `150ms` border and background color transitions on interactive hover/focus states only; zero looping animations, zero bounce/float entrance stacks, and all transitions disabled under `prefers-reduced-motion: reduce`.
