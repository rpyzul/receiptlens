import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST as analyzePost } from '@/app/api/analyze/route';
import { GET as expensesGet } from '@/app/api/expenses/route';
import { POST as telemetryPost } from '@/app/api/telemetry/route';
import { analyzeReceiptDemo } from '@/lib/gemini';
import {
  formatStructuredLog,
  sanitizeLogProps,
} from '@/lib/logger';
import {
  calculateItemsSubtotal,
  calculateLineTotal,
  recalculateTotalOnItemsChange,
} from '@/lib/receipt-math';
import { TelemetryPayloadSchema } from '@/lib/telemetry-schema';
import {
  estimateGeminiCostUsd,
  evaluateReceiptPrediction,
  selectModelForRequest,
} from '@/lib/ai-pricing';
import {
  getStorageMode,
  JsonFileExpenseStore,
  summarizeByCategory,
} from '@/lib/expenses-store';
import {
  mapRowToExpenseRecord,
  normalizeSupabaseUrl,
} from '@/lib/supabase-expenses-store';
import { checkRateLimit, resetRateLimiter } from '@/lib/rate-limit';
import {
  ExtractedReceiptSchema,
  SAMPLE_RECEIPT_TEXT,
} from '@/lib/receipt-schema';

const tempDirs: string[] = [];

afterEach(async () => {
  resetRateLimiter();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
});

describe('ExtractedReceiptSchema', () => {
  it('accepts valid structured receipt JSON', () => {
    const result = ExtractedReceiptSchema.safeParse({
      merchant: 'Blue Bottle Coffee',
      date: '2026-12-10',
      currency: 'usd',
      category: 'Meals & Client Meetings',
      items: [{ name: 'Iced Latte', qty: 1, price: 6.5 }],
      total: 6.5,
      confidence: 'high',
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.currency).toBe('USD');
    }
  });

  it('rejects negative totals and unknown categories', () => {
    const result = ExtractedReceiptSchema.safeParse({
      merchant: 'Test Store',
      date: '2026-12-10',
      currency: 'USD',
      category: 'Invalid Category',
      items: [],
      total: -5,
      confidence: 'high',
    });

    expect(result.success).toBe(false);
  });
});

describe('checkRateLimit', () => {
  it('blocks requests once the per-window limit is exceeded', () => {
    const first = checkRateLimit('user-1', 2, 60_000);
    const second = checkRateLimit('user-1', 2, 60_000);
    const third = checkRateLimit('user-1', 2, 60_000);

    expect(first.allowed).toBe(true);
    expect(second.allowed).toBe(true);
    expect(third.allowed).toBe(false);
    expect(third.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });
});

describe('JsonFileExpenseStore', () => {
  it('supports create, list, update, delete, and missing id handling', async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'receiptlens-test-'));
    tempDirs.push(tempDir);

    const store = new JsonFileExpenseStore(path.join(tempDir, 'expenses.json'));

    const created = await store.create({
      merchant: 'Figma',
      date: '2026-12-10',
      currency: 'USD',
      category: 'Software & Subscriptions',
      items: [{ name: 'Pro Seat', qty: 1, price: 15 }],
      total: 15,
      confidence: 'high',
      source: 'ai',
    });

    expect(created.id).toBeTruthy();

    const list = await store.list();
    expect(list).toHaveLength(1);
    expect(summarizeByCategory(list).grandTotal).toBe(15);

    const updated = await store.update(created.id, { total: 18 });
    expect(updated?.total).toBe(18);

    const missingUpdate = await store.update('non-existent', { total: 20 });
    expect(missingUpdate).toBeNull();

    const removed = await store.remove(created.id);
    expect(removed).toBe(true);
    expect(await store.remove('non-existent')).toBe(false);
    expect(await store.list()).toHaveLength(0);
  });
});

describe('POST /api/analyze', () => {
  it('returns 400 when request body is empty', async () => {
    const req = new Request('http://localhost/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });

    const res = await analyzePost(req);
    expect(res.status).toBe(400);
    const json = (await res.json()) as { code: string };
    expect(json.code).toBe('VALIDATION_ERROR');
  });

  it('returns 200 with validated structured data in demo mode', async () => {
    const req = new Request('http://localhost/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: SAMPLE_RECEIPT_TEXT, useDemo: true }),
    });

    const res = await analyzePost(req);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { source: string; data: unknown };
    expect(json.source).toBe('demo');
    expect(ExtractedReceiptSchema.safeParse(json.data).success).toBe(true);
  });
});

describe('Supabase storage helpers', () => {
  it('maps a PostgreSQL snake_case row into a validated ExpenseRecord', () => {
    const record = mapRowToExpenseRecord({
      id: '11111111-1111-4111-8111-111111111111',
      merchant: 'Blue Bottle Coffee',
      date: '2026-12-11',
      currency: 'usd ',
      category: 'Meals & Client Meetings',
      items: [{ name: 'Iced Latte', qty: 1, price: 6.5 }],
      total: '17.95',
      confidence: 'high',
      source: 'ai',
      created_at: '2026-12-11T08:00:00.000Z',
      updated_at: '2026-12-11T08:00:00.000Z',
    });

    expect(record.currency).toBe('USD');
    expect(record.total).toBe(17.95);
    expect(record.createdAt).toBe('2026-12-11T08:00:00.000Z');
  });

  it('defaults storage mode to local-json when Supabase env vars are unset', () => {
    const prevUrl = process.env.SUPABASE_URL;
    const prevKey = process.env.SUPABASE_SECRET_KEY;
    const prevLegacy = process.env.SUPABASE_SERVICE_ROLE_KEY;

    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SECRET_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    expect(getStorageMode()).toBe('local-json');

    if (prevUrl !== undefined) process.env.SUPABASE_URL = prevUrl;
    if (prevKey !== undefined) process.env.SUPABASE_SECRET_KEY = prevKey;
    if (prevLegacy !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevLegacy;
  });

  it('normalizes Supabase URLs copied with /rest/v1/ suffix', () => {
    expect(normalizeSupabaseUrl('https://demo.supabase.co/rest/v1/')).toBe(
      'https://demo.supabase.co',
    );
    expect(normalizeSupabaseUrl('https://demo.supabase.co')).toBe(
      'https://demo.supabase.co',
    );
  });
});

describe('Auth guard on /api/expenses', () => {
  it('returns 401 AUTH_REQUIRED when auth is enabled without a session cookie', async () => {
    const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const prevPub = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://demo.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';

    vi.mock('@/lib/supabase/server', () => ({
      createServerSupabaseClient: async () => ({
        auth: {
          getUser: async () => ({ data: { user: null }, error: null }),
        },
      }),
    }));

    try {
      const res = await expensesGet();
      expect(res.status).toBe(401);
      const body = (await res.json()) as { code: string };
      expect(body.code).toBe('AUTH_REQUIRED');
    } finally {
      vi.restoreAllMocks();
      if (prevUrl === undefined) {
        delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      } else {
        process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
      }
      if (prevPub === undefined) {
        delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
      } else {
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = prevPub;
      }
    }
  });
});

describe('AI cost routing and eval helpers', () => {
  it('routes short text to fast model and image or accurate mode to accurate model with fallback', () => {
    const autoText = selectModelForRequest({
      qualityMode: 'auto',
      hasImage: false,
      textLength: 120,
    });
    expect(autoText.primaryTier).toBe('fast');
    expect(autoText.primaryModel).toContain('flash-lite');
    expect(autoText.fallbackModel).toBeNull();

    const autoPhoto = selectModelForRequest({
      qualityMode: 'auto',
      hasImage: true,
    });
    expect(autoPhoto.primaryTier).toBe('accurate');
    expect(autoPhoto.primaryModel).toContain('flash');
    expect(autoPhoto.fallbackModel).toContain('flash-lite');

    const forcedFast = selectModelForRequest({
      qualityMode: 'fast',
      hasImage: true,
    });
    expect(forcedFast.primaryTier).toBe('fast');
    expect(forcedFast.fallbackModel).toBeNull();
  });

  it('estimates USD cost per model tier and returns 0 when tokens are 0', () => {
    expect(estimateGeminiCostUsd('gemini-3.5-flash-lite', 0, 0)).toBe(0);
    const liteCost = estimateGeminiCostUsd('gemini-3.5-flash-lite', 1000, 500);
    const flashCost = estimateGeminiCostUsd('gemini-3.5-flash', 1000, 500);
    expect(liteCost).toBe(0.0003);
    expect(flashCost).toBe(0.00155);
    expect(flashCost).toBeGreaterThan(liteCost);
  });

  it('evaluates predicted receipts against golden expected fields', () => {
    const passResult = evaluateReceiptPrediction(
      {
        merchantIncludes: 'Blue Bottle',
        date: '2026-12-10',
        currency: 'USD',
        category: 'Meals & Client Meetings',
        total: 17.95,
      },
      {
        merchant: 'Blue Bottle Coffee',
        date: '2026-12-10',
        currency: 'usd',
        category: 'Meals & Client Meetings',
        items: [{ name: 'Latte', qty: 1, price: 17.95 }],
        total: 17.95,
        confidence: 'high',
      },
    );
    expect(passResult.passed).toBe(true);
    expect(passResult.matchedFields).toBe(5);

    const failResult = evaluateReceiptPrediction(
      {
        merchantIncludes: 'Vercel',
        date: '2026-11-28',
        currency: 'USD',
        category: 'Software & Subscriptions',
        total: 24.5,
      },
      {
        merchant: 'Unknown Merchant',
        date: '2026-11-28',
        currency: 'USD',
        category: 'Other',
        items: [{ name: 'Plan', qty: 1, price: 20 }],
        total: 20,
        confidence: 'low',
      },
    );
    expect(failResult.passed).toBe(false);
    expect(failResult.failures.length).toBe(3);
  });

  it('returns telemetry meta and rate limit headers from /api/analyze Demo Mode', async () => {
    const req = new Request('http://localhost/api/analyze', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '203.0.113.77',
      },
      body: JSON.stringify({
        text: SAMPLE_RECEIPT_TEXT,
        useDemo: true,
        qualityMode: 'fast',
      }),
    });

    const res = await analyzePost(req);
    expect(res.status).toBe(200);
    expect(res.headers.get('X-RateLimit-Limit')).toBe('10');
    expect(res.headers.get('X-RateLimit-Remaining')).toBe('9');

    const body = (await res.json()) as {
      source: string;
      meta: {
        tier: string;
        qualityMode: string;
        estimatedCostUsd: number;
      };
    };
    expect(body.source).toBe('demo');
    expect(body.meta.tier).toBe('demo');
    expect(body.meta.qualityMode).toBe('fast');
    expect(body.meta.estimatedCostUsd).toBe(0);
  });
});

describe('Observability telemetry and structured logging', () => {
  it('validates allowed telemetry events and rejects unknown events or oversized props', () => {
    const valid = TelemetryPayloadSchema.safeParse({
      event: 'scan_completed',
      path: '/',
      props: { source: 'ai', tier: 'fast', latencyMs: 850, fallbackUsed: false },
    });
    expect(valid.success).toBe(true);

    const unknownEvent = TelemetryPayloadSchema.safeParse({
      event: 'not_a_real_event',
    });
    expect(unknownEvent.success).toBe(false);

    const tooManyProps: Record<string, string> = {};
    for (let i = 0; i < 13; i += 1) {
      tooManyProps[`k${i}`] = 'v';
    }
    const oversized = TelemetryPayloadSchema.safeParse({
      event: 'sample_loaded',
      props: tooManyProps,
    });
    expect(oversized.success).toBe(false);
  });

  it('returns 202 for valid POST /api/telemetry and 400 for invalid payload', async () => {
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    try {
      const okReq = new Request('http://localhost/api/telemetry', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-forwarded-for': '203.0.113.88',
        },
        body: JSON.stringify({
          event: 'sample_loaded',
          path: '/',
        }),
      });

      const okRes = await telemetryPost(okReq);
      expect(okRes.status).toBe(202);
      expect(okRes.headers.get('X-RateLimit-Limit')).toBe('60');
      expect(okRes.headers.get('X-RateLimit-Remaining')).toBe('59');
      const okBody = (await okRes.json()) as { accepted: boolean };
      expect(okBody.accepted).toBe(true);
      expect(infoSpy).toHaveBeenCalledTimes(1);

      const badReq = new Request('http://localhost/api/telemetry', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-forwarded-for': '203.0.113.88',
        },
        body: JSON.stringify({
          event: 'bad_event_name',
        }),
      });
      const badRes = await telemetryPost(badReq);
      expect(badRes.status).toBe(400);
    } finally {
      infoSpy.mockRestore();
    }
  });

  it('formats single-line structured JSON logs and strips forbidden secret/PII keys', () => {
    const sanitized = sanitizeLogProps({
      email: 'user@example.com',
      apiKey: 'secret-123',
      receiptText: 'BLUE BOTTLE COFFEE',
      imageBase64: 'data:image/png;base64,AAA',
      totalTokens: 414,
      source: 'ai',
    });

    expect(sanitized.email).toBeUndefined();
    expect(sanitized.apiKey).toBeUndefined();
    expect(sanitized.receiptText).toBeUndefined();
    expect(sanitized.imageBase64).toBeUndefined();
    expect(sanitized.totalTokens).toBe(414);
    expect(sanitized.source).toBe('ai');

    const logLine = formatStructuredLog('info', 'scan_completed', {
      route: '/api/telemetry',
      props: { email: 'hidden@example.com', model: 'gemini-3.5-flash-lite' },
    });
    const parsed = JSON.parse(logLine) as {
      level: string;
      event: string;
      props: Record<string, unknown>;
    };
    expect(parsed.level).toBe('info');
    expect(parsed.event).toBe('scan_completed');
    expect(parsed.props.email).toBeUndefined();
    expect(parsed.props.model).toBe('gemini-3.5-flash-lite');
  });

  it('emits structured analyze_completed log without leaking receipt text contents', async () => {
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    try {
      const req = new Request('http://localhost/api/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-forwarded-for': '203.0.113.99',
        },
        body: JSON.stringify({
          text: SAMPLE_RECEIPT_TEXT,
          useDemo: true,
        }),
      });

      const res = await analyzePost(req);
      expect(res.status).toBe(200);
      expect(infoSpy).toHaveBeenCalledTimes(1);

      const loggedLine = String(infoSpy.mock.calls[0]?.[0] ?? '');
      const parsed = JSON.parse(loggedLine) as {
        event: string;
        status: number;
        props: { source: string; model: string; totalTokens: number };
      };
      expect(parsed.event).toBe('analyze_completed');
      expect(parsed.status).toBe(200);
      expect(parsed.props.source).toBe('demo');
      expect(parsed.props.model).toBe('local-demo-parser');
      expect(loggedLine).not.toContain('BLUE BOTTLE COFFEE');
    } finally {
      infoSpy.mockRestore();
    }
  });
});

describe('Receipt line-item math and Demo unit-price parsing', () => {
  it('multiplies qty * price accurately with 2-decimal rounding', () => {
    expect(calculateLineTotal({ qty: 3, price: 6.5 })).toBe(19.5);
    expect(
      calculateItemsSubtotal([
        { qty: 2, price: 6.5 },
        { qty: 1, price: 5.25 },
        { qty: 1, price: 4.75 },
      ]),
    ).toBe(23);
  });

  it('recalculates grand total when qty, price, or removed items change while preserving tax adjustment', () => {
    const prevItems = [
      { qty: 1, price: 6.5 },
      { qty: 1, price: 5.25 },
      { qty: 1, price: 4.75 },
    ];
    const increasedQtyItems = [
      { qty: 2, price: 6.5 },
      { qty: 1, price: 5.25 },
      { qty: 1, price: 4.75 },
    ];

    expect(
      recalculateTotalOnItemsChange({
        prevItems,
        nextItems: increasedQtyItems,
        prevTotal: 17.95,
      }),
    ).toBe(24.45);

    expect(
      recalculateTotalOnItemsChange({
        prevItems: increasedQtyItems,
        nextItems: increasedQtyItems.slice(1),
        prevTotal: 24.45,
      }),
    ).toBe(11.45);

    expect(
      recalculateTotalOnItemsChange({
        prevItems,
        nextItems: [],
        prevTotal: 17.95,
      }),
    ).toBe(0);
  });

  it('parses multi-quantity Demo lines into unit prices so qty * price matches line subtotal', () => {
    const result = analyzeReceiptDemo({
      text: `STAPLES OFFICE SUPPLY
2026-12-05
2x A4 Copy Paper Ream    $15.00
1x Mouse Pad             $12.00`,
    });

    expect(result.data.items[0]).toEqual({
      name: 'A4 Copy Paper Ream',
      qty: 2,
      price: 7.5,
    });
    expect(calculateItemsSubtotal(result.data.items)).toBe(27);
    expect(result.data.total).toBe(27);
  });
});
