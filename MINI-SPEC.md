# ReceiptLens - Product Mini-Spec

**One-liner:** Turn receipt photos or raw receipt text into clean, categorized expense records in seconds.

---

## 1. Problem Statement
Freelancers and small business owners waste hours manually typing receipt details (merchant names, items, dates, and totals) into spreadsheets or expense trackers.

## 2. Target Users
- Global freelancers and independent contractors
- Solopreneurs and small shop owners who need fast, lightweight expense tracking

## 3. Core User Flow (Under 30 Seconds)
1. **Input:** The user uploads a receipt photo, pastes raw receipt text, or clicks **"Try Sample Receipt"** (zero-friction path for first-time visitors and recruiters).
2. **Secure AI Extraction:** The Frontend sends the input to our Backend API (`/api/analyze`). The Backend reads `GEMINI_API_KEY` from server-side `.env`, calls the Gemini API, and validates the response into **Structured JSON**.
3. **Review & Save:** The user reviews or edits the extracted fields and saves the record to our online cloud Database (`/api/expenses`).
4. **Instant Summary:** The expense history list and spending summary by category update immediately.

---

## 4. Scope Separation

### MVP Scope (Build Now)
- **Receipt Input:** Image upload, raw text paste, and 1-click **"Try Sample Receipt"** button.
- **Secure Backend Endpoint (`/api/analyze`):** Calls Gemini API securely from the server, with an optional local Demo/Mock fallback mode when no API key is configured yet.
- **Strict JSON Validation & Resilience:** Validates extracted fields before returning them to the UI, with clear loading, empty, and error/fallback states.
- **Online Database CRUD (`/api/expenses`):** Create, read, update, and delete saved expense records, paired with a clean history list and category spending summary.
- **Production-Ready Web Basics:** Responsive layout (mobile & desktop), deployed to a public URL, plus a concise English `README.md`.

### Out of Scope / Later (Not Now)
- **User Login / Accounts:** Intentionally deferred to Stage 3 so first-time visitors and recruiters experience value immediately without sign-up friction (*Time-to-Value* optimization).
- Live multi-currency exchange rate conversion.
- Monthly PDF/CSV tax report exports.
- Native mobile app wrapper.

---

## 5. Target Structured JSON Schema

```json
{
  "merchant": "Blue Bottle Coffee",
  "date": "2026-12-10",
  "currency": "USD",
  "category": "Meals & Client Meetings",
  "items": [
    { "name": "Iced Latte", "qty": 1, "price": 6.5 },
    { "name": "Almond Croissant", "qty": 1, "price": 5.25 }
  ],
  "total": 11.75,
  "confidence": "high"
}
```

---

## 6. Success Metrics
1. **Speed to Value:** A recruiter or first-time visitor can complete a live AI receipt scan in **under 30 seconds** without creating an account.
2. **Reliability:** **100%** of AI responses are validated into the expected JSON shape, or gracefully handled with a clear user-facing fallback message if the AI fails or times out.

---

## 7. Security & Cost Guardrails
- `GEMINI_API_KEY` lives strictly in server-side `.env` (never exposed in Frontend code and never committed to Git).
- Enforce input size validation and basic request limits on `/api/analyze` to prevent accidental API quota drain.
