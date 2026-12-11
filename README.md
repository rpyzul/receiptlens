# ReceiptLens

Turn receipt photos or raw receipt text into structured, categorized expense records.

**Live Demo:** Pending Vercel deployment (link will be added once live).

---

## Problem and Product Decisions

Freelancers and small business owners spend unnecessary time copying merchant names, dates, line items, and totals from paper receipts into spreadsheets.

To optimize **Time-to-Value** for first-time visitors and reviewers:
- **Zero sign-up friction in MVP:** Visitors can test live extraction in under 30 seconds using a receipt photo, pasted text, or the one-click **Try Sample Receipt** button (user accounts are intentionally scheduled for Stage 3).
- **Output guardrail:** Gemini responses use `responseSchema` on the server and pass strict Zod validation before reaching the UI or database.
- **Resilient fallback:** When API quota is unavailable or offline testing is preferred, users can switch to Local Demo Mode.

---

## Key Features

- **Multimodal receipt extraction:** Supports JPG, PNG, and WebP photos (up to 4 MB) or pasted receipt text via server-side Gemini (`gemini-3.5-flash-lite`).
- **Structured review slip:** Edit extracted merchant, date, currency, category, line items, and grand total, or inspect the validated JSON payload before saving.
- **Cloud expense ledger (CRUD):** Create, read, update, filter by category, and delete expense records in Supabase PostgreSQL (`GET`, `POST`, `PATCH`, `DELETE` `/api/expenses`), with automatic local JSON fallback (`data/expenses.json`) via the Repository Pattern.
- **Security and cost guardrails:** API keys stay server-side only, Postgres Row Level Security (RLS) blocks direct public table access, and `/api/analyze` enforces sliding-window rate limiting (`429 Retry-After`).
- **Warm Paper Ledger UI:** Light and dark modes, keyboard navigation, explicit empty/loading/error states, and responsive mobile, tablet, and desktop layouts.

---

## Architecture

```text
Browser (Next.js / React)
   │  POST /api/analyze (image or text JSON)
   │  GET, POST, PATCH, DELETE /api/expenses
   ▼
Next.js API Routes (Backend)
   ├── Reads GEMINI_API_KEY, SUPABASE_URL, SUPABASE_SECRET_KEY from server env
   ├── Enforces Zod input/output validation + per-client rate limiting
   ├── Calls Gemini API (responseSchema -> Structured JSON)
   └── Persists records via ExpenseRepository (Supabase PostgreSQL / local JSON)
```

---

## Tech Stack

- **Framework:** Next.js 15 (App Router), React 19, TypeScript
- **Styling:** Tailwind CSS v4 (Warm Paper Ledger design tokens in `DESIGN.md`)
- **AI & Validation:** `@google/genai`, Zod
- **Database:** Supabase (PostgreSQL) via `@supabase/supabase-js`
- **Testing:** Vitest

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
   Required variables for full cloud mode:
   - `GEMINI_API_KEY` (from Google AI Studio)
   - `SUPABASE_URL` (your Supabase Project URL)
   - `SUPABASE_SECRET_KEY` (your Supabase Secret / `service_role` key)
3. Run the SQL schema in [`supabase/schema.sql`](./supabase/schema.sql) inside the Supabase SQL Editor.
4. Start the local development server:
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000`.

---

## Verification Commands

- `npm run typecheck` - Run strict TypeScript checks (`tsc --noEmit`)
- `npm test` - Run Vitest unit and API route tests
- `npm run test:ai` - Run a live Gemini API extraction check
- `npm run test:db` - Run a live Supabase PostgreSQL CRUD round-trip check

---

## Project Docs

- [`MINI-SPEC.md`](./MINI-SPEC.md) - Product scope, user flow, and success metrics
- [`DESIGN.md`](./DESIGN.md) - Color contrast ratios, typography, and layout rationale
- [`supabase/schema.sql`](./supabase/schema.sql) - PostgreSQL table and RLS setup
