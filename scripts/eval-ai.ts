import fs from 'node:fs';
import path from 'node:path';
import {
  evaluateReceiptPrediction,
  type GoldenReceiptExpected,
  type QualityMode,
} from '../src/lib/ai-pricing';
import { analyzeReceiptWithGemini, getGeminiKeyMode } from '../src/lib/gemini';
import { SAMPLE_RECEIPT_TEXT } from '../src/lib/receipt-constants';

function loadEnvLocal(): void {
  const envPath = path.join(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return;

  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim();
    if (key && !process.env[key]) {
      process.env[key] = val;
    }
  }
}

interface GoldenEvalCase {
  id: string;
  label: string;
  qualityMode: QualityMode;
  text: string;
  expected: GoldenReceiptExpected;
}

const GOLDEN_CASES: GoldenEvalCase[] = [
  {
    id: 'coffee-usd',
    label: 'Cafe receipt (USD)',
    qualityMode: 'fast',
    text: SAMPLE_RECEIPT_TEXT,
    expected: {
      merchantIncludes: 'Blue Bottle',
      date: '2026-12-10',
      currency: 'USD',
      category: 'Meals & Client Meetings',
      total: 17.95,
    },
  },
  {
    id: 'saas-usd',
    label: 'Cloud SaaS invoice (USD)',
    qualityMode: 'fast',
    text: `VERCEL INC.
Invoice #VRC-2026-8812
Date: 2026-11-28
Pro Plan Subscription (1 seat)      $20.00
Bandwidth Overage                   $4.50
Total Paid (USD)                    $24.50`,
    expected: {
      merchantIncludes: 'Vercel',
      date: '2026-11-28',
      currency: 'USD',
      category: 'Software & Subscriptions',
      total: 24.5,
    },
  },
  {
    id: 'transport-idr',
    label: 'Airport ride receipt (IDR)',
    qualityMode: 'fast',
    text: `GrabCar Receipt
Trip Date: 2026-12-02
Pickup: Soekarno-Hatta Terminal 3
Dropoff: Sudirman Central
Fare                 Rp 185000
Toll & Airport Fee   Rp 25000
Total Paid           Rp 210000`,
    expected: {
      merchantIncludes: 'Grab',
      date: '2026-12-02',
      currency: 'IDR',
      category: 'Travel & Transport',
      total: 210000,
    },
  },
  {
    id: 'supplies-usd',
    label: 'Office supplies slip (USD)',
    qualityMode: 'fast',
    text: `STAPLES OFFICE SUPPLY #412
2026-12-05
2x A4 Copy Paper Ream    $15.00
1x Logitech Mouse Pad    $12.00
Tax                       $2.16
TOTAL                    $29.16`,
    expected: {
      merchantIncludes: 'Staples',
      date: '2026-12-05',
      currency: 'USD',
      category: 'Office & Supplies',
      total: 29.16,
    },
  },
  {
    id: 'internet-idr-accurate',
    label: 'Fiber internet bill (IDR, accurate tier)',
    qualityMode: 'accurate',
    text: `BIZNET HOME FIBER
Tagihan Internet Bulanan
Tanggal Bayar: 2026-12-08
Paket Biznet Home Internet 100 Mbps  Rp 375000
PPN 11%                              Rp 41250
TOTAL TAGIHAN                        Rp 416250`,
    expected: {
      merchantIncludes: 'Biznet',
      date: '2026-12-08',
      currency: 'IDR',
      category: 'Utilities & Internet',
      total: 416250,
    },
  },
];

async function main(): Promise<void> {
  loadEnvLocal();
  const keyMode = getGeminiKeyMode();
  if (keyMode === 'none') {
    console.error('FAILED: GEMINI_API_KEY is missing in .env.local.');
    process.exitCode = 1;
    return;
  }

  console.log(`Running Prompt Eval Suite (${GOLDEN_CASES.length} cases, key mode: ${keyMode})\n`);

  let passedCount = 0;
  let totalLatencyMs = 0;
  let totalTokens = 0;
  let totalCostUsd = 0;
  let fieldCorrect = 0;
  let fieldTotal = 0;

  for (const testCase of GOLDEN_CASES) {
    try {
      const result = await analyzeReceiptWithGemini({
        text: testCase.text,
        qualityMode: testCase.qualityMode,
      });

      const evalResult = evaluateReceiptPrediction(testCase.expected, result.data);
      totalLatencyMs += result.meta.latencyMs;
      totalTokens += result.meta.totalTokens;
      totalCostUsd += result.meta.estimatedCostUsd;
      fieldCorrect += evalResult.matchedFields;
      fieldTotal += evalResult.totalFields;

      if (evalResult.passed) {
        passedCount += 1;
      }

      const statusTag = evalResult.passed ? 'PASS' : 'FAIL';
      console.log(
        `[${statusTag}] ${testCase.id} (${testCase.label}) | model=${result.meta.model}` +
          `${result.meta.fallbackUsed ? ' (fallback)' : ''} | ` +
          `${result.meta.latencyMs}ms | tokens=${result.meta.totalTokens} | ` +
          `cost=$${result.meta.estimatedCostUsd.toFixed(6)} | fields=${evalResult.matchedFields}/${evalResult.totalFields}`,
      );

      if (evalResult.failures.length > 0) {
        console.log(`       Mismatches: ${evalResult.failures.join('; ')}`);
      }
    } catch (error) {
      fieldTotal += 5;
      console.error(
        `[ERROR] ${testCase.id}: ${(error as Error).message}`,
      );
      process.exitCode = 1;
    }
  }

  const casePassPct = Math.round((passedCount / GOLDEN_CASES.length) * 100);
  const fieldPct = fieldTotal > 0 ? Math.round((fieldCorrect / fieldTotal) * 100) : 0;
  const avgLatency = Math.round(totalLatencyMs / GOLDEN_CASES.length);

  console.log('\n--- Prompt Eval Scorecard ---');
  console.log(`Cases passed : ${passedCount}/${GOLDEN_CASES.length} (${casePassPct}%)`);
  console.log(`Field accuracy: ${fieldCorrect}/${fieldTotal} (${fieldPct}%)`);
  console.log(`Avg latency  : ${avgLatency} ms`);
  console.log(`Total tokens : ${totalTokens}`);
  console.log(`Total cost   : $${totalCostUsd.toFixed(6)}`);

  if (casePassPct < 80) {
    process.exitCode = 1;
  }
}

void main();
