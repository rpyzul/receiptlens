'use client';

import { useState } from 'react';
import {
  EXPENSE_CATEGORIES,
  type CategorySummaryItem,
  type ExpenseRecord,
  type ExpenseSource,
} from '@/lib/receipt-constants';

interface LedgerPanelProps {
  expenses: ExpenseRecord[];
  summary: CategorySummaryItem[];
  grandTotal: number;
  isLoading: boolean;
  loadError: string | null;
  deletingId: string | null;
  onRetryLoad: () => void;
  onEditExpense: (expense: ExpenseRecord) => void;
  onDeleteExpense: (id: string) => Promise<void>;
}

function formatSourceTag(source: ExpenseSource): string {
  if (source === 'ai') return 'Gemini AI';
  if (source === 'demo') return 'Demo';
  return 'Manual';
}

function formatCurrencyTotals(expenses: ExpenseRecord[]): string {
  if (expenses.length === 0) return '0.00';
  const totalsByCurrency = new Map<string, number>();
  for (const exp of expenses) {
    const cur = exp.currency || 'USD';
    totalsByCurrency.set(cur, (totalsByCurrency.get(cur) ?? 0) + exp.total);
  }
  return Array.from(totalsByCurrency.entries())
    .map(([cur, amount]) => `${cur} ${amount.toFixed(2)}`)
    .join(' / ');
}

export function LedgerPanel({
  expenses,
  summary,
  grandTotal,
  isLoading,
  loadError,
  deletingId,
  onRetryLoad,
  onEditExpense,
  onDeleteExpense,
}: LedgerPanelProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(
    null,
  );

  const filteredExpenses =
    selectedCategory === 'ALL'
      ? expenses
      : expenses.filter((item) => item.category === selectedCategory);

  const maxCategoryTotal = summary.reduce(
    (max, item) => (item.total > max ? item.total : max),
    0,
  );

  return (
    <section aria-labelledby="ledger-heading" className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="ledger-heading"
          className="font-display font-semibold tracking-tight text-[var(--ink)]"
          style={{ fontSize: 'clamp(1.35rem, 2.2vw, 1.65rem)', lineHeight: 1.2 }}
        >
          Expense ledger
        </h2>
        <span className="num-tabular text-xs sm:text-sm text-[var(--ink-muted)]">
          {expenses.length} {expenses.length === 1 ? 'receipt' : 'receipts'} saved
        </span>
      </div>

      <div className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-b border-[var(--border)] pb-4">
          <div className="rounded-[6px] bg-[var(--surface-muted)] px-3.5 py-3">
            <p className="text-xs font-medium text-[var(--ink-muted)]">
              Total spend recorded
            </p>
            <p className="num-tabular mt-1 text-lg sm:text-xl font-semibold text-[var(--ink)] break-words">
              {expenses.length === 0
                ? 'No spend recorded'
                : formatCurrencyTotals(expenses)}
            </p>
          </div>

          <div className="rounded-[6px] bg-[var(--surface-muted)] px-3.5 py-3">
            <p className="text-xs font-medium text-[var(--ink-muted)]">
              Saved receipts
            </p>
            <p className="num-tabular mt-1 text-lg sm:text-xl font-semibold text-[var(--ink)]">
              {expenses.length}
            </p>
          </div>
        </div>

        {summary.length > 0 && (
          <div className="space-y-2.5 border-b border-[var(--border)] pb-4">
            <h3 className="text-sm font-semibold text-[var(--ink)]">
              Spend by category
            </h3>
            <ul className="space-y-2.5">
              {summary.map((item) => {
                const barPercent =
                  maxCategoryTotal > 0
                    ? Math.max(6, Math.round((item.total / maxCategoryTotal) * 100))
                    : 0;
                const sharePercent =
                  grandTotal > 0
                    ? Math.round((item.total / grandTotal) * 100)
                    : 0;

                return (
                  <li key={item.category} className="space-y-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs sm:text-sm">
                      <span className="font-medium text-[var(--ink)]">
                        {item.category} ({item.count})
                      </span>
                      <span className="num-tabular text-[var(--ink-muted)]">
                        {item.total.toFixed(2)} ({sharePercent}%)
                      </span>
                    </div>
                    <div
                      aria-hidden="true"
                      className="h-2 w-full rounded-[4px] bg-[var(--surface-muted)] overflow-hidden"
                    >
                      <div
                        className="h-full rounded-[4px] bg-[var(--accent)]"
                        style={{ width: `${barPercent}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <div className="space-y-1.5">
          <label
            htmlFor="category-filter"
            className="block text-sm font-medium text-[var(--ink)]"
          >
            Filter by category
          </label>
          <select
            id="category-filter"
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="w-full min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)]"
          >
            <option value="ALL">All categories</option>
            {EXPENSE_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        {isLoading ? (
          <div
            role="status"
            aria-live="polite"
            className="rounded-[6px] bg-[var(--surface-muted)] px-4 py-5 text-sm text-[var(--ink-muted)]"
          >
            Loading saved expenses from ledger...
          </div>
        ) : loadError ? (
          <div
            role="alert"
            className="rounded-[6px] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-4 space-y-3 text-sm text-[var(--danger-ink)]"
          >
            <p className="font-medium">Error: {loadError}</p>
            <button
              type="button"
              onClick={onRetryLoad}
              className="min-h-[44px] rounded-[6px] border border-[var(--danger-border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors duration-150"
            >
              Retry loading
            </button>
          </div>
        ) : expenses.length === 0 ? (
          <div className="rounded-[6px] border border-dashed border-[var(--border-control)] bg-[var(--surface-muted)] px-4 py-6 text-sm text-[var(--ink-muted)]">
            No saved receipts yet. Click Try Sample Receipt on the left and scan
            it to populate your ledger.
          </div>
        ) : filteredExpenses.length === 0 ? (
          <div className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-muted)] px-4 py-5 space-y-3 text-sm text-[var(--ink-muted)]">
            <p>
              No expenses saved under {selectedCategory}. Choose All categories
              to see every record.
            </p>
            <button
              type="button"
              onClick={() => setSelectedCategory('ALL')}
              className="min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] px-4 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--border)] transition-colors duration-150"
            >
              Show All categories
            </button>
          </div>
        ) : (
          <ul className="space-y-3">
            {filteredExpenses.map((expense) => {
              const isConfirming = confirmingDeleteId === expense.id;
              const isDeleting = deletingId === expense.id;

              return (
                <li
                  key={expense.id}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && isConfirming) {
                      setConfirmingDeleteId(null);
                    }
                  }}
                  className="rounded-[8px] border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 sm:p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <p className="font-semibold text-[var(--ink)] break-words">
                        {expense.merchant}
                      </p>
                      <p className="text-xs sm:text-sm text-[var(--ink-muted)]">
                        <span className="num-tabular">{expense.date}</span>
                        <span> | </span>
                        <span>{expense.category}</span>
                      </p>
                    </div>

                    <div className="text-right">
                      <p className="num-tabular text-base sm:text-lg font-semibold text-[var(--ink)]">
                        {expense.currency} {expense.total.toFixed(2)}
                      </p>
                      <p className="text-xs text-[var(--ink-muted)]">
                        {formatSourceTag(expense.source)} | {expense.items.length}{' '}
                        {expense.items.length === 1 ? 'item' : 'items'}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => onEditExpense(expense)}
                      className="min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] px-3.5 py-2 text-xs sm:text-sm font-medium text-[var(--ink)] hover:bg-[var(--border)] disabled:opacity-60 transition-colors duration-150"
                    >
                      Edit
                    </button>

                    {!isConfirming ? (
                      <button
                        type="button"
                        disabled={isDeleting}
                        onClick={() => setConfirmingDeleteId(expense.id)}
                        className="min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] px-3.5 py-2 text-xs sm:text-sm font-medium text-[var(--ink)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-ink)] disabled:opacity-60 transition-colors duration-150"
                      >
                        Delete
                      </button>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={async () => {
                            await onDeleteExpense(expense.id);
                            setConfirmingDeleteId(null);
                          }}
                          className="min-h-[44px] rounded-[6px] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3.5 py-2 text-xs sm:text-sm font-semibold text-[var(--danger-ink)] disabled:opacity-60 transition-colors duration-150"
                        >
                          {isDeleting ? 'Deleting...' : 'Confirm delete'}
                        </button>
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => setConfirmingDeleteId(null)}
                          className="min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] px-3.5 py-2 text-xs sm:text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] disabled:opacity-60 transition-colors duration-150"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
