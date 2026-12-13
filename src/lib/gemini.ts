import { GoogleGenAI } from '@google/genai';
import {
  estimateGeminiCostUsd,
  getFastModelName,
  selectModelForRequest,
  type ExtractionTelemetry,
  type ModelTier,
  type QualityMode,
} from '@/lib/ai-pricing';
import {
  calculateItemsSubtotal,
  roundCurrency,
} from '@/lib/receipt-math';
import {
  EXPENSE_CATEGORIES,
  ExtractedReceiptSchema,
  GEMINI_RECEIPT_RESPONSE_SCHEMA,
  type ExtractedReceipt,
} from '@/lib/receipt-schema';

export class GeminiApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number, message: string) {
    super(message);
    this.name = 'GeminiApiError';
    this.code = code;
    this.status = status;
  }
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export function getGeminiKeyMode(): 'vertex-express' | 'ai-studio' | 'none' {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return 'none';
  if (process.env.GEMINI_USE_VERTEXAI === 'true') {
    return 'vertex-express';
  }
  return 'ai-studio';
}

export function getGeminiModelName(): string {
  return getFastModelName();
}

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new GeminiApiError(
      'MISSING_KEY',
      401,
      'Gemini API key is not configured on the server.',
    );
  }

  if (getGeminiKeyMode() === 'vertex-express') {
    return new GoogleGenAI({ vertexai: true, apiKey });
  }

  return new GoogleGenAI({ apiKey });
}

function stripDataUrlPrefix(base64: string): string {
  const commaIdx = base64.indexOf(',');
  if (base64.startsWith('data:') && commaIdx !== -1) {
    return base64.slice(commaIdx + 1);
  }
  return base64;
}

function mapSdkError(error: unknown): GeminiApiError {
  if (error instanceof GeminiApiError) {
    return error;
  }

  const errObj = error as { status?: number; code?: number | string; message?: string };
  const rawStatus = typeof errObj?.status === 'number' ? errObj.status : undefined;
  const rawMessage = typeof errObj?.message === 'string' ? errObj.message : '';
  const lower = rawMessage.toLowerCase();

  if (
    rawStatus === 401 ||
    rawStatus === 403 ||
    lower.includes('api key') ||
    lower.includes('unauthorized') ||
    lower.includes('permission denied')
  ) {
    return new GeminiApiError(
      'AUTH_FAILED',
      401,
      'Gemini API authentication failed. Check GEMINI_API_KEY in .env.local.',
    );
  }

  if (rawStatus === 404) {
    return new GeminiApiError(
      'MODEL_NOT_FOUND',
      502,
      'Configured Gemini model is unavailable. Check GEMINI_MODEL.',
    );
  }

  if (rawStatus === 429 || lower.includes('quota') || lower.includes('rate limit')) {
    return new GeminiApiError(
      'RATE_LIMITED',
      429,
      'Gemini API quota or rate limit exceeded. Please try again shortly.',
    );
  }

  if (lower.includes('timeout') || lower.includes('aborted')) {
    return new GeminiApiError(
      'AI_TIMEOUT',
      504,
      'AI analysis timed out. Please retry or use Demo Mode.',
    );
  }

  return new GeminiApiError(
    'AI_ERROR',
    500,
    'Failed to analyze receipt with Gemini AI.',
  );
}

export interface AnalyzeReceiptInput {
  text?: string;
  imageBase64?: string;
  mimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
  qualityMode?: QualityMode;
}

export interface AnalyzeReceiptOutput {
  data: ExtractedReceipt;
  meta: ExtractionTelemetry;
}

function isRetryableModelError(error: unknown): boolean {
  const errObj = error as { status?: number; code?: string | number; message?: string };
  const status = typeof errObj?.status === 'number' ? errObj.status : undefined;
  if (status === 404 || status === 429 || status === 503) {
    return true;
  }

  const text = `${String(errObj?.code ?? '')} ${errObj?.message ?? ''}`.toLowerCase();
  return (
    text.includes('404') ||
    text.includes('429') ||
    text.includes('503') ||
    text.includes('model_not_found') ||
    text.includes('rate_limited') ||
    text.includes('quota') ||
    text.includes('overloaded') ||
    text.includes('unavailable')
  );
}

type PromptPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

async function runModelExtraction(
  ai: GoogleGenAI,
  model: string,
  parts: PromptPart[],
): Promise<{
  data: ExtractedReceipt;
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
}> {
  const response = await ai.models.generateContent({
    model,
    contents: [{ role: 'user', parts }],
    config: {
      responseMimeType: 'application/json',
      responseSchema: GEMINI_RECEIPT_RESPONSE_SCHEMA,
      temperature: 0.1,
    },
  });

  const rawText = response.text?.trim();
  if (!rawText) {
    throw new GeminiApiError(
      'EMPTY_AI_RESPONSE',
      502,
      'AI returned an empty response. Please try again.',
    );
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    throw new GeminiApiError(
      'INVALID_AI_OUTPUT',
      502,
      'AI response was not valid JSON. Please try again.',
    );
  }

  const validated = ExtractedReceiptSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new GeminiApiError(
      'INVALID_AI_SCHEMA',
      502,
      'AI response did not match the expected receipt schema.',
    );
  }

  const usage = response.usageMetadata;
  const promptTokens = usage?.promptTokenCount ?? 0;
  const outputTokens = usage?.candidatesTokenCount ?? 0;
  const totalTokens = usage?.totalTokenCount ?? promptTokens + outputTokens;

  return {
    data: validated.data,
    promptTokens,
    outputTokens,
    totalTokens,
  };
}

export async function analyzeReceiptWithGemini(
  input: AnalyzeReceiptInput,
): Promise<AnalyzeReceiptOutput> {
  const ai = createGeminiClient();
  const qualityMode: QualityMode = input.qualityMode ?? 'auto';
  const hasImage = Boolean(input.imageBase64 && input.mimeType);
  const selection = selectModelForRequest({
    qualityMode,
    hasImage,
    textLength: input.text?.trim().length ?? 0,
  });
  const today = new Date().toISOString().slice(0, 10);

  const instruction = [
    'Extract structured expense data from the provided receipt.',
    `Use one of these exact categories: ${EXPENSE_CATEGORIES.join(', ')}.`,
    `Format date strictly as YYYY-MM-DD (if missing or unclear, use ${today}).`,
    'Use a 3-letter uppercase ISO currency code (e.g. USD, IDR, EUR).',
    'For each item, price must be the unit price for 1 item so that qty * price equals the line subtotal.',
    'Set confidence to high, medium, or low based on legibility.',
  ].join(' ');

  const parts: PromptPart[] = [{ text: instruction }];

  if (input.imageBase64 && input.mimeType) {
    parts.push({
      inlineData: {
        mimeType: input.mimeType,
        data: stripDataUrlPrefix(input.imageBase64),
      },
    });
  }

  if (input.text?.trim()) {
    parts.push({ text: `Receipt text:\n${input.text.trim()}` });
  }

  const startedAt = Date.now();
  let usedModel = selection.primaryModel;
  let usedTier: ModelTier = selection.primaryTier;
  let fallbackUsed = false;

  try {
    let extraction: Awaited<ReturnType<typeof runModelExtraction>>;
    try {
      extraction = await runModelExtraction(ai, selection.primaryModel, parts);
    } catch (primaryError) {
      if (selection.fallbackModel && isRetryableModelError(primaryError)) {
        usedModel = selection.fallbackModel;
        usedTier = 'fast';
        fallbackUsed = true;
        extraction = await runModelExtraction(ai, selection.fallbackModel, parts);
      } else {
        throw primaryError;
      }
    }

    const latencyMs = Math.max(1, Date.now() - startedAt);
    return {
      data: extraction.data,
      meta: {
        model: usedModel,
        tier: usedTier,
        qualityMode,
        fallbackUsed,
        promptTokens: extraction.promptTokens,
        outputTokens: extraction.outputTokens,
        totalTokens: extraction.totalTokens,
        estimatedCostUsd: estimateGeminiCostUsd(
          usedModel,
          extraction.promptTokens,
          extraction.outputTokens,
        ),
        latencyMs,
      },
    };
  } catch (error) {
    throw mapSdkError(error);
  }
}

export function analyzeReceiptDemo(
  input: AnalyzeReceiptInput,
): AnalyzeReceiptOutput {
  const startedAt = Date.now();
  const raw = input.text?.trim() ?? '';
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const merchant =
    lines.find((line) => !/^[-=*]+$/.test(line) && !/^\d{4}-\d{2}-\d{2}/.test(line)) ??
    'Sample Coffee Roasters';

  const dateMatch = raw.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  const date = dateMatch ? dateMatch[1] : new Date().toISOString().slice(0, 10);

  const items: Array<{ name: string; qty: number; price: number }> = [];
  for (const line of lines) {
    if (/^(subtotal|tax|total|paid|date)/i.test(line)) continue;
    const itemMatch = line.match(/^(?:(\d+)\s*x\s+)?(.+?)\s+\$?(\d+(?:\.\d{1,2})?)$/i);
    if (itemMatch) {
      const qty = itemMatch[1] ? Number(itemMatch[1]) : 1;
      const rawAmount = Number(itemMatch[3]);
      const unitPrice = qty > 1 ? roundCurrency(rawAmount / qty) : rawAmount;
      items.push({
        qty,
        name: itemMatch[2].trim(),
        price: unitPrice,
      });
    }
  }

  const totalLine = lines.find((line) => /\btotal\b/i.test(line) && !/\bsubtotal\b/i.test(line));
  const totalMatch = totalLine?.match(/(\d+(?:\.\d{1,2})?)/);
  const summedItems = calculateItemsSubtotal(items);
  const total = totalMatch
    ? Number(totalMatch[1])
    : summedItems > 0
      ? summedItems
      : 12.5;

  const lower = raw.toLowerCase();
  const category = lower.includes('coffee') || lower.includes('latte')
    ? 'Meals & Client Meetings'
    : lower.includes('uber') || lower.includes('flight')
      ? 'Travel & Transport'
      : lower.includes('software') || lower.includes('cloud')
        ? 'Software & Subscriptions'
        : 'Office & Supplies';

  const data: ExtractedReceipt = {
    merchant: merchant.slice(0, 80),
    date,
    currency: raw.includes('Rp') || lower.includes('idr') ? 'IDR' : 'USD',
    category,
    items:
      items.length > 0
        ? items
        : [{ name: 'Demo Receipt Item', qty: 1, price: total }],
    total,
    confidence: raw.length > 0 ? 'medium' : 'high',
  };

  return {
    data,
    meta: {
      model: 'local-demo-parser',
      tier: 'demo',
      qualityMode: input.qualityMode ?? 'auto',
      fallbackUsed: false,
      promptTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
      latencyMs: Math.max(1, Date.now() - startedAt),
    },
  };
}
