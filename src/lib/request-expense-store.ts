import type { User } from '@supabase/supabase-js';
import { expenseStore, type ExpenseRepository } from '@/lib/expenses-store';
import { SupabaseExpenseStore } from '@/lib/supabase-expenses-store';
import { isSupabaseAuthConfigured } from '@/lib/supabase/config';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export type ResolvedExpenseStore =
  | { unauthorized: true }
  | { unauthorized: false; store: ExpenseRepository; user: User | null };

export async function resolveExpenseStoreForRequest(): Promise<ResolvedExpenseStore> {
  if (!isSupabaseAuthConfigured()) {
    return { unauthorized: false, store: expenseStore, user: null };
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return { unauthorized: true };
  }

  return {
    unauthorized: false,
    store: new SupabaseExpenseStore({ client: supabase, userId: user.id }),
    user,
  };
}
