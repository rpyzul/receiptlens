import {
  QUALITY_MODES,
  type ExpenseCategory,
  type ExtractedReceipt,
  type ExtractionTelemetry,
  type ModelTier,
  type QualityMode,
} from '@/lib/receipt-constants';

export {
  QUALITY_MODES,
  type ExtractionTelemetry,
  type ModelTier,
  type QualityMode,
};

export interface ModelSelection {
  primaryModel: string;
  primaryTier: Exclude<ModelTier, 'demo'>;
  fallbackModel: string | null;
}

const DEFAULT_FAST_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_ACCURATE_MODEL = 'gemini-3.5-flash';

// Reference USD per 1M tokens for Gemini Flash-Lite vs Flash tiers.
const MODEL_RATES_PER_1M: Array<{
  match: string;
  inputUsd: number;
  outputUsd: number;
}> = [
  { match: 'flash-lite', inputUsd: 0.1, outputUsd: 0.4 },
  { match: 'flash', inputUsd: 0.3, outputUsd: 2.5 },
];

export function getFastModelName(): string {
  return (
    process.env.GEMINI_FAST_MODEL?.trim() ||
    process.env.GEMINI_MODEL?.trim() ||
    DEFAULT_FAST_MODEL
  );
}

export function getAccurateModelName(): string {
  return process.env.GEMINI_ACCURATE_MODEL?.trim() || DEFAULT_ACCURATE_MODEL;
}

export function selectModelForRequest(params: {
  qualityMode?: QualityMode;
  hasImage: boolean;
  textLength?: number;
}): ModelSelection {
  const mode: QualityMode = params.qualityMode ?? 'auto';
  const fastModel = getFastModelName();
  const accurateModel = getAccurateModelName();

  if (mode === 'fast') {
    return {
      primaryModel: fastModel,
      primaryTier: 'fast',
      fallbackModel: null,
    };
  }

  const shouldUseAccurate =
    mode === 'accurate' ||
    params.hasImage ||
    (params.textLength ?? 0) > 2500;

  if (shouldUseAccurate) {
    return {
      primaryModel: accurateModel,
      primaryTier: 'accurate',
      fallbackModel: accurateModel !== fastModel ? fastModel : null,
    };
  }

  return {
    primaryModel: fastModel,
    primaryTier: 'fast',
    fallbackModel: null,
  };
}

export function estimateGeminiCostUsd(
  model: string,
  promptTokens: number,
  outputTokens: number,
): number {
  const safePrompt = Math.max(0, promptTokens);
  const safeOutput = Math.max(0, outputTokens);
  if (safePrompt === 0 && safeOutput === 0) {
    return 0;
  }

  const lower = model.toLowerCase();
  const rate =
    MODEL_RATES_PER_1M.find((entry) => lower.includes(entry.match)) ??
    MODEL_RATES_PER_1M[MODEL_RATES_PER_1M.length - 1];

  const usd =
    (safePrompt / 1_000_000) * rate.inputUsd +
    (safeOutput / 1_000_000) * rate.outputUsd;

  return Number(usd.toFixed(6));
}

export interface GoldenReceiptExpected {
  merchantIncludes: string;
  date: string;
  currency: string;
  category: ExpenseCategory;
  total: number;
}

export interface ReceiptEvalResult {
  passed: boolean;
  matchedFields: number;
  totalFields: number;
  score: number;
  failures: string[];
}

export function evaluateReceiptPrediction(
  expected: GoldenReceiptExpected,
  actual: ExtractedReceipt,
): ReceiptEvalResult {
  const failures: string[] = [];

  const merchantOk = actual.merchant
    .toLowerCase()
    .includes(expected.merchantIncludes.toLowerCase());
  if (!merchantOk) {
    failures.push(
      `merchant("${actual.merchant}") missing "${expected.merchantIncludes}"`,
    );
  }

  const dateOk = actual.date === expected.date;
  if (!dateOk) {
    failures.push(`date(${actual.date}) !== ${expected.date}`);
  }

  const currencyOk =
    actual.currency.toUpperCase() === expected.currency.toUpperCase();
  if (!currencyOk) {
    failures.push(`currency(${actual.currency}) !== ${expected.currency}`);
  }

  const categoryOk = actual.category === expected.category;
  if (!categoryOk) {
    failures.push(`category("${actual.category}") !== "${expected.category}"`);
  }

  const tolerance = Math.max(0.02, expected.total * 0.005);
  const totalOk = Math.abs(actual.total - expected.total) <= tolerance;
  if (!totalOk) {
    failures.push(`total(${actual.total}) !== ${expected.total}`);
  }

  const totalFields = 5;
  const matchedFields = totalFields - failures.length;
  return {
    passed: failures.length === 0,
    matchedFields,
    totalFields,
    score: Number((matchedFields / totalFields).toFixed(2)),
    failures,
  };
}
