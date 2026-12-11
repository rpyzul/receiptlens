import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  EXPENSE_CATEGORIES,
  ExpenseRecordSchema,
  type CreateExpenseInput,
  type ExpenseCategory,
  type ExpenseRecord,
  type UpdateExpenseInput,
} from '@/lib/receipt-schema';
import {
  isSupabaseConfigured,
  SupabaseExpenseStore,
} from '@/lib/supabase-expenses-store';

export interface ExpenseRepository {
  list(): Promise<ExpenseRecord[]>;
  getById(id: string): Promise<ExpenseRecord | null>;
  create(input: CreateExpenseInput): Promise<ExpenseRecord>;
  update(id: string, patch: UpdateExpenseInput): Promise<ExpenseRecord | null>;
  remove(id: string): Promise<boolean>;
}

export interface CategorySummaryItem {
  category: ExpenseCategory;
  total: number;
  count: number;
}

export function summarizeByCategory(expenses: ExpenseRecord[]): {
  summary: CategorySummaryItem[];
  grandTotal: number;
} {
  const buckets = new Map<ExpenseCategory, { total: number; count: number }>();

  for (const category of EXPENSE_CATEGORIES) {
    buckets.set(category, { total: 0, count: 0 });
  }

  let grandTotal = 0;

  for (const expense of expenses) {
    const current = buckets.get(expense.category) ?? { total: 0, count: 0 };
    current.total = Number((current.total + expense.total).toFixed(2));
    current.count += 1;
    buckets.set(expense.category, current);
    grandTotal = Number((grandTotal + expense.total).toFixed(2));
  }

  const summary: CategorySummaryItem[] = [];
  for (const [category, stats] of buckets.entries()) {
    if (stats.count > 0) {
      summary.push({ category, total: stats.total, count: stats.count });
    }
  }

  summary.sort((a, b) => b.total - a.total);
  return { summary, grandTotal };
}

export class JsonFileExpenseStore implements ExpenseRepository {
  private readonly filePath: string;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(
    filePath = path.join(process.cwd(), 'data', 'expenses.json'),
  ) {
    this.filePath = filePath;
  }

  private async readAll(): Promise<ExpenseRecord[]> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];

      const valid: ExpenseRecord[] = [];
      for (const entry of parsed) {
        const result = ExpenseRecordSchema.safeParse(entry);
        if (result.success) {
          valid.push(result.data);
        }
      }
      return valid;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw error;
    }
  }

  private async writeAll(records: ExpenseRecord[]): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    await fs.writeFile(
      this.filePath,
      JSON.stringify(records, null, 2),
      'utf8',
    );
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.writeQueue.then(fn, fn);
    this.writeQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async list(): Promise<ExpenseRecord[]> {
    const records = await this.readAll();
    return [...records].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
  }

  async getById(id: string): Promise<ExpenseRecord | null> {
    const records = await this.readAll();
    return records.find((item) => item.id === id) ?? null;
  }

  async create(input: CreateExpenseInput): Promise<ExpenseRecord> {
    return this.enqueue(async () => {
      const records = await this.readAll();
      const now = new Date().toISOString();
      const record: ExpenseRecord = {
        ...input,
        id: crypto.randomUUID(),
        createdAt: now,
        updatedAt: now,
      };
      records.push(record);
      await this.writeAll(records);
      return record;
    });
  }

  async update(
    id: string,
    patch: UpdateExpenseInput,
  ): Promise<ExpenseRecord | null> {
    return this.enqueue(async () => {
      const records = await this.readAll();
      const index = records.findIndex((item) => item.id === id);
      if (index === -1) return null;

      const updated: ExpenseRecord = {
        ...records[index],
        ...patch,
        id: records[index].id,
        createdAt: records[index].createdAt,
        updatedAt: new Date().toISOString(),
      };
      records[index] = updated;
      await this.writeAll(records);
      return updated;
    });
  }

  async remove(id: string): Promise<boolean> {
    return this.enqueue(async () => {
      const records = await this.readAll();
      const next = records.filter((item) => item.id !== id);
      if (next.length === records.length) return false;

      await this.writeAll(next);
      return true;
    });
  }
}

const localExpenseStore = new JsonFileExpenseStore();
const supabaseExpenseStore = new SupabaseExpenseStore();

export function getStorageMode(): 'supabase' | 'local-json' {
  return isSupabaseConfigured() ? 'supabase' : 'local-json';
}

export function getExpenseStore(): ExpenseRepository {
  return isSupabaseConfigured() ? supabaseExpenseStore : localExpenseStore;
}

export const expenseStore: ExpenseRepository = {
  list: () => getExpenseStore().list(),
  getById: (id) => getExpenseStore().getById(id),
  create: (input) => getExpenseStore().create(input),
  update: (id, patch) => getExpenseStore().update(id, patch),
  remove: (id) => getExpenseStore().remove(id),
};
