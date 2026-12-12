import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST as analyzePost } from '@/app/api/analyze/route';
import { GET as expensesGet } from '@/app/api/expenses/route';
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
