'use client';

import { useCallback, useEffect, useState } from 'react';
import { LedgerPanel } from '@/components/LedgerPanel';
import { ScannerPanel, type ReceiptDraft } from '@/components/ScannerPanel';
import type {
  CategorySummaryItem,
  ExpenseRecord,
} from '@/lib/receipt-constants';

interface HealthInfo {
  status: string;
  geminiConfigured: boolean;
  keyMode: string;
  storage: string;
}

export function ReceiptWorkspace() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [healthText, setHealthText] = useState('Checking server...');
  const [storageMode, setStorageMode] = useState<'supabase' | 'local-json'>(
    'local-json',
  );
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [summary, setSummary] = useState<CategorySummaryItem[]>([]);
  const [grandTotal, setGrandTotal] = useState(0);
  const [isLoadingLedger, setIsLoadingLedger] = useState(true);
  const [ledgerError, setLedgerError] = useState<string | null>(null);

  const [draft, setDraft] = useState<ReceiptDraft | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    const current = document.documentElement.dataset.theme;
    if (current === 'dark' || current === 'light') {
      setTheme(current);
    }
  }, []);

  const loadHealth = useCallback(async () => {
    try {
      const res = await fetch('/api/health');
      if (!res.ok) {
        setHealthText('Server check failed');
        return;
      }
      const data = (await res.json()) as HealthInfo;
      setHealthText(
        data.geminiConfigured ? 'Live AI ready' : 'Demo Mode ready',
      );
      setStorageMode(data.storage === 'supabase' ? 'supabase' : 'local-json');
    } catch {
      setHealthText('Server unavailable');
    }
  }, []);

  const loadExpenses = useCallback(async () => {
    setIsLoadingLedger(true);
    setLedgerError(null);
    try {
      const res = await fetch('/api/expenses');
      const data = (await res.json()) as {
        expenses?: ExpenseRecord[];
        summary?: CategorySummaryItem[];
        grandTotal?: number;
        error?: string;
      };

      if (!res.ok) {
        setLedgerError(
          `${data.error ?? 'Could not load expenses.'} (HTTP ${res.status})`,
        );
        return;
      }

      setExpenses(data.expenses ?? []);
      setSummary(data.summary ?? []);
      setGrandTotal(data.grandTotal ?? 0);
    } catch {
      setLedgerError('Network error while loading /api/expenses.');
    } finally {
      setIsLoadingLedger(false);
    }
  }, []);

  useEffect(() => {
    void loadHealth();
    void loadExpenses();
  }, [loadHealth, loadExpenses]);

  function toggleTheme() {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem('receiptlens-theme', next);
    } catch {
      // Ignore storage errors in restricted environments
    }
  }

  async function handleSaveDraft(submitted: ReceiptDraft) {
    setIsSaving(true);
    setSaveError(null);
    setStatusMessage(null);

    try {
      const isEdit = Boolean(submitted.id);
      const url = isEdit ? `/api/expenses/${submitted.id}` : '/api/expenses';
      const method = isEdit ? 'PATCH' : 'POST';

      const payload = {
        merchant: submitted.merchant,
        date: submitted.date,
        currency: submitted.currency,
        category: submitted.category,
        items: submitted.items,
        total: submitted.total,
        confidence: submitted.confidence,
        ...(isEdit ? {} : { source: submitted.source }),
      };

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const body = (await res.json()) as { error?: string };

      if (!res.ok) {
        setSaveError(
          `${body.error ?? 'Could not save expense.'} (HTTP ${res.status})`,
        );
        return;
      }

      setDraft(null);
      setStatusMessage(
        isEdit ? 'Expense updated in ledger.' : 'Expense saved to ledger.',
      );
      await loadExpenses();
    } catch {
      setSaveError('Network error while saving expense.');
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDeleteExpense(id: string) {
    setDeletingId(id);
    setStatusMessage(null);
    try {
      const res = await fetch(`/api/expenses/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        setLedgerError(`Failed to delete expense (HTTP ${res.status}).`);
        return;
      }

      if (draft?.id === id) {
        setDraft(null);
      }

      setStatusMessage('Expense deleted from ledger.');
      await loadExpenses();
    } catch {
      setLedgerError('Network error while deleting expense.');
    } finally {
      setDeletingId(null);
    }
  }

  function handleEditExpense(expense: ExpenseRecord) {
    setSaveError(null);
    setStatusMessage(null);
    setDraft({
      id: expense.id,
      merchant: expense.merchant,
      date: expense.date,
      currency: expense.currency,
      category: expense.category,
      items: expense.items.map((item) => ({ ...item })),
      total: expense.total,
      confidence: expense.confidence,
      source: expense.source,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <div className="min-h-screen flex flex-col">
      <a href="#main-content" className="skip-link">
        Skip to main workspace
      </a>

      <header className="ledger-rule bg-[var(--surface)]">
        <div className="mx-auto flex w-full max-w-[740px] lg:max-w-[1200px] flex-wrap items-center justify-between gap-3 px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex flex-wrap items-baseline gap-3">
            <a
              href="#main-content"
              className="font-display text-2xl sm:text-[1.65rem] font-semibold tracking-tight text-[var(--ink)] no-underline"
            >
              ReceiptLens
            </a>
            <span className="text-xs sm:text-sm text-[var(--ink-muted)]">
              {healthText}
            </span>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            aria-pressed={theme === 'dark'}
            className="min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface-muted)] px-3.5 py-2 text-xs sm:text-sm font-medium text-[var(--ink)] hover:bg-[var(--border)] transition-colors duration-150"
          >
            {theme === 'dark' ? 'Switch to Light mode' : 'Switch to Dark mode'}
          </button>
        </div>
      </header>

      <main
        id="main-content"
        className="flex-1 mx-auto w-full max-w-[740px] lg:max-w-[1200px] px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6"
      >
        {statusMessage && (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[var(--accent)] bg-[var(--accent-soft)] px-4 py-2.5 text-sm font-medium text-[var(--accent-soft-ink)]"
          >
            <span>{statusMessage}</span>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              className="min-h-[44px] rounded-[6px] px-2.5 text-xs underline"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] gap-6 lg:gap-8 items-start">
          <ScannerPanel
            draft={draft}
            isSaving={isSaving}
            saveError={saveError}
            onDraftReady={(next) => {
              setSaveError(null);
              setStatusMessage(null);
              setDraft(next);
            }}
            onDraftChange={setDraft}
            onSaveDraft={handleSaveDraft}
            onCancelDraft={() => {
              setSaveError(null);
              setDraft(null);
            }}
          />

          <LedgerPanel
            expenses={expenses}
            summary={summary}
            grandTotal={grandTotal}
            isLoading={isLoadingLedger}
            loadError={ledgerError}
            deletingId={deletingId}
            onRetryLoad={() => void loadExpenses()}
            onEditExpense={handleEditExpense}
            onDeleteExpense={handleDeleteExpense}
          />
        </div>
      </main>

      <footer className="border-t border-[var(--border)] bg-[var(--surface)]">
        <div className="mx-auto w-full max-w-[740px] lg:max-w-[1200px] px-4 sm:px-6 lg:px-8 py-4 text-xs sm:text-sm text-[var(--ink-muted)]">
          {storageMode === 'supabase'
            ? 'ReceiptLens stores ledger records in Supabase PostgreSQL and keeps API keys on the server.'
            : 'ReceiptLens stores ledger records locally in data/expenses.json and keeps API keys on the server.'}
        </div>
      </footer>
    </div>
  );
}
