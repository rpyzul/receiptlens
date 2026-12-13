import { Type, type Schema } from '@google/genai';
import { z } from 'zod';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  EXPENSE_CATEGORIES,
  SAMPLE_RECEIPT_TEXT,
  type ExpenseCategory,
  type ExpenseRecord,
  type ExtractedReceipt,
  type ReceiptItem,
} from '@/lib/receipt-constants';

export {
  ALLOWED_IMAGE_MIME_TYPES,
  EXPENSE_CATEGORIES,
  SAMPLE_RECEIPT_TEXT,
  type ExpenseCategory,
  type ExpenseRecord,
  type ExtractedReceipt,
  type ReceiptItem,
};

export const ReceiptItemSchema = z.object({
  name: z.string().trim().min(1),
  qty: z.number().positive().default(1),
  price: z.number().nonnegative(),
});

export const ExtractedReceiptSchema = z.object({
  merchant: z.string().trim().min(1),
  date: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must use YYYY-MM-DD format'),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/)
    .default('USD'),
  category: z.enum(EXPENSE_CATEGORIES),
  items: z.array(ReceiptItemSchema).default([]),
  total: z.number().nonnegative(),
  confidence: z.enum(['high', 'medium', 'low']),
});

export const AnalyzeRequestSchema = z
  .object({
    text: z.string().trim().max(15_000).optional(),
    imageBase64: z.string().trim().max(7_000_000).optional(),
    mimeType: z.enum(ALLOWED_IMAGE_MIME_TYPES).optional(),
    useDemo: z.boolean().optional(),
    qualityMode: z.enum(['auto', 'fast', 'accurate']).default('auto'),
  })
  .superRefine((val, ctx) => {
    const hasText = Boolean(val.text && val.text.length > 0);
    const hasImage = Boolean(val.imageBase64 && val.imageBase64.length > 0);

    if (!hasText && !hasImage) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Provide receipt text or an image to analyze.',
      });
    }

    if (hasImage && !val.mimeType) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['mimeType'],
        message: 'mimeType is required when imageBase64 is provided.',
      });
    }
  });

export const ExpenseSourceSchema = z.enum(['ai', 'demo', 'manual']);

export const CreateExpenseSchema = ExtractedReceiptSchema.extend({
  source: ExpenseSourceSchema.default('ai'),
});

export const UpdateExpenseSchema = ExtractedReceiptSchema.partial().refine(
  (obj) => Object.keys(obj).length > 0,
  'At least one field must be provided to update.',
);

export const ExpenseRecordSchema = CreateExpenseSchema.extend({
  id: z.string().min(1),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

export type AnalyzeRequest = z.infer<typeof AnalyzeRequestSchema>;
export type CreateExpenseInput = z.infer<typeof CreateExpenseSchema>;
export type UpdateExpenseInput = z.infer<typeof UpdateExpenseSchema>;

export const GEMINI_RECEIPT_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    merchant: {
      type: Type.STRING,
      description: 'Store or vendor name shown on the receipt.',
    },
    date: {
      type: Type.STRING,
      description: 'Receipt date formatted strictly as YYYY-MM-DD.',
    },
    currency: {
      type: Type.STRING,
      description: 'Three-letter ISO currency code such as USD, IDR, EUR, or GBP.',
    },
    category: {
      type: Type.STRING,
      enum: [...EXPENSE_CATEGORIES],
      description: 'Best matching expense category from the allowed list.',
    },
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          qty: {
            type: Type.NUMBER,
            description:
              'Quantity purchased for this line item (positive number, default 1).',
          },
          price: {
            type: Type.NUMBER,
            description:
              'Unit price for a single item (if the receipt prints a line total for qty > 1, divide by qty so qty * price equals the line total).',
          },
        },
        required: ['name', 'qty', 'price'],
      },
    },
    total: {
      type: Type.NUMBER,
      description: 'Final grand total amount paid.',
    },
    confidence: {
      type: Type.STRING,
      enum: ['high', 'medium', 'low'],
      description: 'Extraction confidence based on legibility and completeness.',
    },
  },
  required: [
    'merchant',
    'date',
    'currency',
    'category',
    'items',
    'total',
    'confidence',
  ],
};
