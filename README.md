# ReceiptLens

Turn receipt photos or raw receipt text into structured, categorized expense records.

**Live Demo:** https://receiptlens-seven.vercel.app

---

## Problem and Product Decisions

Freelancers and small business owners spend unnecessary time copying merchant names, dates, line items, and totals from paper receipts into spreadsheets.

To balance **Time-to-Value**, **AI unit economics**, and **multi-user data privacy**:
- **Hybrid Try-First UX:** First-time visitors can paste text, upload a receipt photo, or click **Try Sample Receipt** and run extraction immediately before signing in. Saving or viewing persisted records opens an email Auth gate backed by Supabase SSR sessions and PostgreSQL Row Level Security (RLS), preserving the active draft across login.
- **Auto Model Routing + Fallback:** Text receipts route by default to `gemini-3.5-flash-lite` for fast low-cost parsing, while image receipts and long inputs route to `gemini-3.5-flash` with automatic one-retry fallback to `flash-lite` on transient failures (`404`, `429`, `503`), plus offline Local Demo Mode.
- **Strict JSON & Eval Guardrails:** Every Gemini response enforces `responseSchema` and passes strict Zod validation (`ExtractedReceiptSchema`), benchmarked via a Golden Prompt Eval Suite (`npm run eval:ai`).

See [`docs/PRODUCT_DECISION_NOTE.md`](./docs/PRODUCT_DECISION_NOTE.md) for trade-offs, measured benchmarks, and rationale.

---

## Key Features

- **Multimodal Receipt Extraction (`auto`, `fast`, `accurate`):** Supports JPG, PNG, and WebP photos (up to 4 MB) or pasted receipt text via server-side Gemini AI, displaying live telemetry (`Model`, `Tokens`, `Est. cost`, `Latency`) per extraction.
- **Structured Review Slip:** Edit merchant, date, currency, category, line items, and grand total before saving.
- **Authenticated Cloud Expense Ledger (CRUD):** Supabase Email Auth + per-user PostgreSQL RLS (`supabase/002_auth_rls.sql`) protects `/api/expenses` (`GET`, `POST`, `PATCH`, `DELETE`), with automatic local JSON fallback (`data/expenses.json`) via the Repository Pattern when cloud env vars are omitted.
- **Tiered Rate Limiting:** `/api/analyze` enforces sliding-window limits (`10 req/min` per guest IP vs `25 req/min` per authenticated user) with `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and `429 Retry-After` headers.
- **Privacy-First Telemetry & Error Boundaries:** `POST /api/telemetry`, structured server logs with automatic secret/PII scrubbing (`sanitizeLogProps`), client React Error Boundaries (`src/app/error.tsx`, `src/app/global-error.tsx`), global window error capture, and conditional Vercel Web Analytics (`VERCEL=1`).
- **Warm Paper Ledger UI:** Self-hosted `@fontsource` typography, Light and Dark modes, keyboard accessibility, and responsive mobile/desktop layouts.

---

## Architecture

```text
Browser (Next.js / React + Error Boundaries)
   │  POST /api/analyze (auto | fast | accurate | demo)
   │  GET, POST, PATCH, DELETE /api/expenses (authenticated via SSR cookie)
   │  POST /api/telemetry (sanitized funnel & client error events)
   ▼
Next.js API Routes (Backend)
   ├── Reads server env secrets (GEMINI_API_KEY, SUPABASE_URL, SUPABASE_SECRET_KEY)
   ├── Enforces tiered rate limits & Zod request/response schemas
   ├── Routes Gemini model tiers + extracts usageMetadata token/cost telemetry
   ├── Emits structured JSON logs with PII & secret key scrubbing
   └── Persists expenses via Repository Pattern (Supabase RLS / local JSON)
```

---

## Tech Stack

- **Framework:** Next.js 15 (App Router), React 19, TypeScript
- **Styling & Fonts:** Tailwind CSS v4 (Warm Paper Ledger design tokens in `DESIGN.md`), self-hosted `@fontsource`
- **AI & Validation:** `@google/genai`, Zod
- **Auth & Database:** Supabase Auth (`@supabase/ssr`) and PostgreSQL (`@supabase/supabase-js`)
- **Observability & Testing:** `@vercel/analytics`, structured JSON telemetry, Vitest

---

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` and fill in your server keys:
   ```bash
   cp .env.example .env.local
   ```
   Variables documented in `.env.example`:
   - `GEMINI_API_KEY` (Google AI Studio key)
   - `GEMINI_FAST_MODEL` / `GEMINI_ACCURATE_MODEL` (optional overrides; defaults to `gemini-3.5-flash-lite` and `gemini-3.5-flash`)
   - `SUPABASE_URL`, `SUPABASE_SECRET_KEY`
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
3. Run the SQL migrations in [`supabase/schema.sql`](./supabase/schema.sql) and [`supabase/002_auth_rls.sql`](./supabase/002_auth_rls.sql) inside the Supabase SQL Editor.
4. Start the local development server:
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000`.

---

## Verification Commands

- `npm run typecheck` - Run strict TypeScript checks (`tsc --noEmit`)
- `npm test` - Run Vitest unit, schema, logging, and API route tests
- `npm run test:ai` - Run a single live Gemini API extraction check
- `npm run eval:ai` - Run the 5-case Golden Prompt Eval Suite (accuracy, latency, tokens, cost)
- `npm run test:db` - Run a live Supabase PostgreSQL CRUD round-trip check
- `npm run test:rls` - Verify multi-user Supabase RLS isolation across 2 test accounts

---

## Project Docs

- [`docs/PRODUCT_DECISION_NOTE.md`](./docs/PRODUCT_DECISION_NOTE.md) - Architecture decisions, trade-offs, and eval metrics
- [`MINI-SPEC.md`](./MINI-SPEC.md) - Original MVP product scope, user flow, and success metrics
- [`DESIGN.md`](./DESIGN.md) - Color contrast ratios, typography, and layout rationale
- [`supabase/schema.sql`](./supabase/schema.sql) & [`supabase/002_auth_rls.sql`](./supabase/002_auth_rls.sql) - PostgreSQL table and RLS policies
