import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { ExpenseRepository } from '@/lib/expenses-store';
import {
  ExpenseRecordSchema,
  type CreateExpenseInput,
  type ExpenseRecord,
  type UpdateExpenseInput,
} from '@/lib/receipt-schema';
import { normalizeSupabaseUrl } from '@/lib/supabase/config';

export { normalizeSupabaseUrl };

export interface SupabaseExpenseRow {
  id: string;
  merchant: string;
  date: string;
  currency: string;
  category: string;
  items: unknown;
  total: number | string;
  confidence: string;
  source: string;
  created_at: string;
  updated_at: string;
}

function getSupabaseCredentials(): { url: string; secretKey: string } | null {
  const url = normalizeSupabaseUrl(process.env.SUPABASE_URL ?? '');
  const secretKey =
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!url || !secretKey) {
    return null;
  }

  return { url, secretKey };
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseCredentials() !== null;
}

export function mapRowToExpenseRecord(row: SupabaseExpenseRow): ExpenseRecord {
  const normalizedItems = Array.isArray(row.items) ? row.items : [];
  return ExpenseRecordSchema.parse({
    id: row.id,
    merchant: row.merchant,
    date: row.date,
    currency: String(row.currency || 'USD').trim().toUpperCase(),
    category: row.category,
    items: normalizedItems,
    total: Number(row.total),
    confidence: row.confidence,
    source: row.source,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

export class SupabaseExpenseStore implements ExpenseRepository {
  private client: SupabaseClient | null = null;
  private readonly userId?: string;

  constructor(options?: { client?: SupabaseClient; userId?: string }) {
    this.client = options?.client ?? null;
    this.userId = options?.userId;
  }

  private getClient(): SupabaseClient {
    if (this.client) {
      return this.client;
    }

    const creds = getSupabaseCredentials();
    if (!creds) {
      throw new Error('Supabase credentials are not configured on the server.');
    }

    this.client = createClient(creds.url, creds.secretKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    return this.client;
  }

  async list(): Promise<ExpenseRecord[]> {
    const { data, error } = await this.getClient()
      .from('expenses')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error(`Supabase list error: ${error.message}`);
    }

    return (data as SupabaseExpenseRow[]).map(mapRowToExpenseRecord);
  }

  async getById(id: string): Promise<ExpenseRecord | null> {
    const { data, error } = await this.getClient()
      .from('expenses')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) {
      throw new Error(`Supabase getById error: ${error.message}`);
    }

    return data ? mapRowToExpenseRecord(data as SupabaseExpenseRow) : null;
  }

  async create(input: CreateExpenseInput): Promise<ExpenseRecord> {
    const { data, error } = await this.getClient()
      .from('expenses')
      .insert({
        merchant: input.merchant,
        date: input.date,
        currency: input.currency,
        category: input.category,
        items: input.items,
        total: input.total,
        confidence: input.confidence,
        source: input.source,
        ...(this.userId ? { user_id: this.userId } : {}),
      })
      .select('*')
      .single();

    if (error) {
      throw new Error(`Supabase create error: ${error.message}`);
    }

    return mapRowToExpenseRecord(data as SupabaseExpenseRow);
  }

  async update(
    id: string,
    patch: UpdateExpenseInput,
  ): Promise<ExpenseRecord | null> {
    const payload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (patch.merchant !== undefined) payload.merchant = patch.merchant;
    if (patch.date !== undefined) payload.date = patch.date;
    if (patch.currency !== undefined) payload.currency = patch.currency;
    if (patch.category !== undefined) payload.category = patch.category;
    if (patch.items !== undefined) payload.items = patch.items;
    if (patch.total !== undefined) payload.total = patch.total;
    if (patch.confidence !== undefined) payload.confidence = patch.confidence;

    const { data, error } = await this.getClient()
      .from('expenses')
      .update(payload)
      .eq('id', id)
      .select('*')
      .maybeSingle();

    if (error) {
      throw new Error(`Supabase update error: ${error.message}`);
    }

    return data ? mapRowToExpenseRecord(data as SupabaseExpenseRow) : null;
  }

  async remove(id: string): Promise<boolean> {
    const { data, error } = await this.getClient()
      .from('expenses')
      .delete()
      .eq('id', id)
      .select('id');

    if (error) {
      throw new Error(`Supabase remove error: ${error.message}`);
    }

    return Array.isArray(data) && data.length > 0;
  }
}
