# ReceiptLens: Product & Architecture Decision Note

**Live URL:** https://receiptlens-seven.vercel.app  
**Owner Role:** AI Product Builder & Product Manager  
**Scope:** Production expense capture tool turning paper receipts and pasted invoices into structured PostgreSQL records.

---

## 1. Context & Target User

Independent contractors, freelancers, and small business owners lose time manually transcribing merchant names, dates, currency codes, categories, line items, and totals from paper receipts or PDF/text invoices into spreadsheets.

The goal of ReceiptLens is to let a first-time user scan a receipt and inspect validated expense data in under 30 seconds, while maintaining strict server-side secret isolation, multi-user data ownership, predictable AI unit cost, and factual runtime observability.

---

## 2. Five Key Product & Architecture Decisions

### Decision 1: Hybrid Try-First UX with Deferred Auth Gate & PostgreSQL RLS
- **Choice:** Allow unauthenticated visitors to test receipt scanning, Demo Mode, and structured review immediately (`POST /api/analyze`), then prompt for Supabase email sign-in only when saving to or reading from their private cloud ledger (`/api/expenses`), keeping any in-progress draft intact in client state.
- **Rationale:** Requiring signup before showing value drops first-visit conversion (Time-to-Value). Deferring authentication until the save step preserves immediate product proof for evaluators while protecting user data via Supabase SSR cookie verification and PostgreSQL Row Level Security (`supabase/002_auth_rls.sql`).
- **Trade-off / Rejected Alternative:** Putting a hard login wall on `/` hides the core workflow behind an empty registration screen; leaving `/api/expenses` completely public violates multi-tenant privacy once deployed publicly.
- **Verification Evidence:** `npm run test:rls` passed 5/5 cross-user isolation checks (confirmed User A and User B cannot read or mutate each other's rows, and public anon queries return 0 rows), plus Vitest 401 guard check on `/api/expenses`.

### Decision 2: Auto Model Routing, One-Retry Fallback & Local Demo Mode
- **Choice:** Route short text receipts (`<= 2500` characters) to `gemini-3.5-flash-lite` (`fast` tier) and image uploads or long documents to `gemini-3.5-flash` (`accurate` tier), with explicit user overrides (`auto`, `fast`, `accurate`), automatic one-time retry fallback from `accurate` to `fast` on retryable errors (`404`, `429`, `503`), and a zero-API Local Demo parser.
- **Rationale:** Paying frontier-tier cost and latency for short, clean text receipts hurts both response speed and unit economics. Separating model tiers keeps simple scans fast and inexpensive while reserving multimodal reasoning for photos and dense receipts.
- **Trade-off / Rejected Alternative:** Sending every request to `gemini-3.5-flash` simplifies routing logic at the cost of roughly 3x higher per-receipt token pricing and 4x to 7x slower response latency.
- **Verification Evidence:** Golden Prompt Eval Suite (`npm run eval:ai` across 5 diverse USD and IDR receipts) measured:
  - **Accuracy:** 5/5 cases passed (`25/25` expected fields matched, 100%).
  - **Latency:** `764-1287 ms` on `gemini-3.5-flash-lite` vs `6101 ms` on `gemini-3.5-flash` (`1980 ms` average across all 5 cases).
  - **Token & Cost Baseline:** `2568` total tokens (`$0.000633` estimated across all 5 test cases; `$0.000078-$0.000097` per `flash-lite` receipt).

### Decision 3: Repository Pattern for Cloud PostgreSQL with Local JSON Fallback
- **Choice:** Abstract ledger persistence behind a shared store interface (`SupabaseExpenseStore` vs `JsonFileExpenseStore`) resolved per request in `src/lib/request-expense-store.ts`.
- **Rationale:** Enables zero-config local development and unit testing without live database credentials while deploying the exact same API contracts against authenticated Supabase PostgreSQL in production.
- **Trade-off / Rejected Alternative:** Calling Supabase directly inside every API route handler couples business logic and tests to external network calls.
- **Verification Evidence:** Unit tests validate local JSON CRUD, category aggregation (`summarizeByCategory`), and row mapping (`mapRowToExpenseRecord`), while `npm run test:db` verifies cloud PostgreSQL round-trips.

### Decision 4: Tiered Rate Limiting & Privacy-First Observability
- **Choice:**
  1. Enforce tiered sliding-window limits on `/api/analyze`: `10 req/min` per guest IP (`ip:<ip>`) vs `25 req/min` per signed-in user (`user:<id>`), returning `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and `429 Retry-After`.
  2. Emit single-line structured JSON logs from API routes paired with `POST /api/telemetry` (`60 req/min` IP cap), automatic key/PII scrubbing (`sanitizeLogProps` strips `email`, `password`, `apiKey`, `secret`, `token`, `cookie`, `receiptText`, `imageBase64`), Next.js React Error Boundaries (`src/app/error.tsx`, `src/app/global-error.tsx`), global window error listeners (`ErrorMonitor`), session error cap (max 5 error reports), and Vercel Web Analytics enabled only when `VERCEL=1`.
- **Rationale:** Public AI endpoints without per-identity rate bounds risk API quota abuse, while naive analytics scripts either break locally or accidentally capture sensitive receipt contents and user emails in logs.
- **Trade-off / Rejected Alternative:** Third-party full-session replay SDKs add bundle weight, cookie complexity, and PII exposure risk relative to focused funnel events (`sample_loaded`, `scan_completed`, `scan_failed`, `auth_gate_triggered`, `expense_saved`, `expense_deleted`, `client_error`).
- **Verification Evidence:** Vitest verifies telemetry Zod validation, HTTP `202` acceptance, forbidden-key scrubbing in logs, and `analyze_completed` log formatting without leaking receipt body text.

### Decision 5: Self-Hosted Typography (`@fontsource`) Instead of Runtime Google Font Fetches
- **Choice:** Bundle `Newsreader`, `IBM Plex Sans`, and `IBM Plex Mono` locally via `@fontsource` imports in `src/app/layout.tsx` rather than `next/font/google`.
- **Rationale:** Diagnosed a production Vercel build failure (`loader.js:122` TypeError when reading `next/font/google` metadata in this environment). Self-hosting fonts inside `node_modules` removes build-time external font network dependencies while preserving identical Warm Paper Ledger typography.
- **Trade-off / Rejected Alternative:** Falling back to system default fonts avoids bundling `.woff2` assets but weakens typographic hierarchy across OSes.
- **Verification Evidence:** Subsequent `next build` and live Vercel deployments succeeded cleanly.

---

## 3. Success Metrics & Guardrails

| Dimension | Metric | Guardrail / Target |
| :--- | :--- | :--- |
| Activation / TTV | First scan completion without signup | Under 30s via Try Sample Receipt or upload |
| Output Reliability | Schema-valid AI extractions | 100% Zod validation on server before DB or UI |
| Prompt Quality | Golden eval suite pass rate | >= 80% gate (`5/5` / `25/25` fields observed) |
| Cost & Abuse Control | Rate limits & per-scan cost | `10 req/min` guest, `25 req/min` user; fast text routing |
| Client Resilience | Console/runtime crash handling | Route + Global Error Boundaries + telemetry cap (5/session) |

---

## 4. Out of Scope / Next Milestones

- Multi-currency live FX conversion and accountant CSV/PDF tax export bundles.
- Automated team expense approvals (receipt sharing across organizations).
- Persistent analytics warehouse queries (beyond Vercel Analytics and structured runtime log streams).
