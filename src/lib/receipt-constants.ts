export const EXPENSE_CATEGORIES = [
  'Meals & Client Meetings',
  'Software & Subscriptions',
  'Office & Supplies',
  'Travel & Transport',
  'Utilities & Internet',
  'Other',
] as const;

export const QUALITY_MODES = ['auto', 'fast', 'accurate'] as const;

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];
export type ExpenseSource = 'ai' | 'demo' | 'manual';
export type ConfidenceLevel = 'high' | 'medium' | 'low';
export type QualityMode = (typeof QUALITY_MODES)[number];
export type ModelTier = 'fast' | 'accurate' | 'demo';

export interface ExtractionTelemetry {
  model: string;
  tier: ModelTier;
  qualityMode: QualityMode;
  fallbackUsed: boolean;
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  latencyMs: number;
}

export interface ReceiptItem {
  name: string;
  qty: number;
  price: number;
}

export interface ExtractedReceipt {
  merchant: string;
  date: string;
  currency: string;
  category: ExpenseCategory;
  items: ReceiptItem[];
  total: number;
  confidence: ConfidenceLevel;
}

export interface ExpenseRecord extends ExtractedReceipt {
  id: string;
  source: ExpenseSource;
  createdAt: string;
  updatedAt: string;
}

export interface CategorySummaryItem {
  category: ExpenseCategory;
  total: number;
  count: number;
}

export const SAMPLE_RECEIPT_TEXT = `BLUE BOTTLE COFFEE
300 Webster St, Oakland CA
Date: 2026-12-10  09:42 AM
--------------------------------
1x Iced Latte             $6.50
1x Almond Croissant       $5.25
1x Drip Coffee (Client)   $4.75
--------------------------------
Subtotal                 $16.50
Tax                       $1.45
TOTAL                    $17.95
Paid via Visa *4821`;
