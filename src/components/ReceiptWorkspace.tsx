'use client';

import { useCallback, useEffect, useState } from 'react';
import { AuthCard } from '@/components/AuthCard';
import { LedgerPanel } from '@/components/LedgerPanel';
import { ScannerPanel, type ReceiptDraft } from '@/components/ScannerPanel';
import type {
  CategorySummaryItem,
  ExpenseRecord,
} from '@/lib/receipt-constants';
import { createBrowserSupabaseClient } from '@/lib/supabase/browser';
import { trackProductEvent } from '@/lib/telemetry-client';

interface HealthInfo {
  status: string;
  geminiConfigured: boolean;
  keyMode: string;
  storage: string;
  authEnabled?: boolean;
}

export function ReceiptWorkspace() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [healthText, setHealthText] = useState('Checking server...');
  const [storageMode, setStorageMode] = useState<'supabase' | 'local-json'>(
    'local-json',
  );
  const [authEnabled, setAuthEnabled] = useState(false);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [userEmail, setUserEmail] = useState<string | null>(null);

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

  const loadExpenses = useCallback(async () => {
    setIsLoadingLedger(true);
    setLedgerError(null);
    try {
      const res = await fetch('/api/expenses');
      if (res.status === 401) {
        setUserEmail(null);
        setExpenses([]);
        setSummary([]);
        setGrandTotal(0);
        return;
      }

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
    let active = true;
    let unsubscribe: (() => void) | undefined;

    async function initWorkspace() {
      let serverAuthEnabled = false;

      try {
        const res = await fetch('/api/health');
        if (res.ok && active) {
          const data = (await res.json()) as HealthInfo;
          setHealthText(
            data.geminiConfigured ? 'Live AI ready' : 'Demo Mode ready',
          );
          setStorageMode(
            data.storage === 'supabase' ? 'supabase' : 'local-json',
          );
          serverAuthEnabled = Boolean(data.authEnabled);
          setAuthEnabled(serverAuthEnabled);
        } else if (active) {
          setHealthText('Server check failed');
        }
      } catch {
        if (active) {
          setHealthText('Server unavailable');
        }
      }

      if (!active) return;

      if (!serverAuthEnabled) {
        setIsCheckingAuth(false);
        await loadExpenses();
        return;
      }

      try {
        const supabase = createBrowserSupabaseClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();

        if (!active) return;

        if (user?.email) {
          setUserEmail(user.email);
          setIsCheckingAuth(false);
          await loadExpenses();
        } else {
          setUserEmail(null);
          setIsCheckingAuth(false);
          setIsLoadingLedger(false);
        }

        const {
          data: { subscription },
        } = supabase.auth.onAuthStateChange((_event, session) => {
          if (!active) return;
          const nextEmail = session?.user?.email ?? null;
          setUserEmail(nextEmail);
          if (nextEmail) {
            void loadExpenses();
          } else {
            setExpenses([]);
            setSummary([]);
            setGrandTotal(0);
            setIsLoadingLedger(false);
            setDraft((prev) => (prev?.id ? null : prev));
          }
        });
        unsubscribe = () => subscription.unsubscribe();
      } catch {
        if (active) {
          setIsCheckingAuth(false);
          setIsLoadingLedger(false);
        }
      }
    }

    void initWorkspace();

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [loadExpenses]);

  function toggleTheme() {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem('receiptlens-theme', next);
    } catch {
      // Storage may be blocked in restricted contexts
    }
  }

  function focusSignInInput() {
    const emailInput = document.getElementById('auth-email');
    if (emailInput instanceof HTMLElement) {
      emailInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
      emailInput.focus();
    }
  }

  async function handleSignOut() {
    setStatusMessage(null);
    try {
      const supabase = createBrowserSupabaseClient();
      await supabase.auth.signOut();
      setUserEmail(null);
      setExpenses([]);
      setSummary([]);
      setGrandTotal(0);
      setDraft((prev) => (prev?.id ? null : prev));
      setStatusMessage('Signed out.');
    } catch {
      setLedgerError('Could not sign out cleanly.');
    }
  }

  async function handleSaveDraft(submitted: ReceiptDraft) {
    if (authEnabled && !userEmail) {
      trackProductEvent('auth_gate_triggered', { action: 'save_draft' });
      setSaveError(
        'Sign in on the right to save this receipt to your private ledger. Your extracted draft is preserved.',
      );
      focusSignInInput();
      return;
    }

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

      if (res.status === 401) {
        setUserEmail(null);
        trackProductEvent('auth_gate_triggered', { action: 'save_draft' });
        setSaveError(
          'Sign in on the right to save this receipt to your private ledger. Your extracted draft is preserved.',
        );
        focusSignInInput();
        return;
      }

      if (!res.ok) {
        setSaveError(
          `${body.error ?? 'Could not save expense.'} (HTTP ${res.status})`,
        );
        return;
      }

      trackProductEvent('expense_saved', {
        mode: isEdit ? 'update' : 'create',
        source: submitted.source,
        category: submitted.category,
      });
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
      if (res.status === 401) {
        setUserEmail(null);
        setStatusMessage('Session expired. Sign in again to manage your ledger.');
        return;
      }

      if (!res.ok) {
        setLedgerError(`Failed to delete expense (HTTP ${res.status}).`);
        return;
      }

      if (draft?.id === id) {
        setDraft(null);
      }

      trackProductEvent('expense_deleted');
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

  const showAuthGate = authEnabled && !isCheckingAuth && !userEmail;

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

          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            {authEnabled && !isCheckingAuth && userEmail && (
              <>
                <span className="text-xs sm:text-sm text-[var(--ink-muted)] break-all">
                  {userEmail}
                </span>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] px-3.5 py-2 text-xs sm:text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors duration-150"
                >
                  Sign out
                </button>
              </>
            )}

            {showAuthGate && (
              <button
                type="button"
                onClick={focusSignInInput}
                className="min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] px-3.5 py-2 text-xs sm:text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors duration-150"
              >
                Sign in
              </button>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-pressed={theme === 'dark'}
              className="min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface-muted)] px-3.5 py-2 text-xs sm:text-sm font-medium text-[var(--ink)] hover:bg-[var(--border)] transition-colors duration-150"
            >
              {theme === 'dark' ? 'Switch to Light mode' : 'Switch to Dark mode'}
            </button>
          </div>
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

          {showAuthGate ? (
            <AuthCard
              onAuthenticated={(email) => {
                setUserEmail(email);
                setSaveError(null);
                setStatusMessage(`Signed in as ${email}.`);
                void loadExpenses();
              }}
            />
          ) : (
            <LedgerPanel
              expenses={expenses}
              summary={summary}
              grandTotal={grandTotal}
              isLoading={isCheckingAuth || isLoadingLedger}
              loadError={ledgerError}
              deletingId={deletingId}
              onRetryLoad={() => void loadExpenses()}
              onEditExpense={handleEditExpense}
              onDeleteExpense={handleDeleteExpense}
            />
          )}
        </div>
      </main>

      <footer className="border-t border-[var(--border)] bg-[var(--surface)]">
        <div className="mx-auto w-full max-w-[740px] lg:max-w-[1200px] px-4 sm:px-6 lg:px-8 py-4 text-xs sm:text-sm text-[var(--ink-muted)]">
          {authEnabled
            ? 'ReceiptLens stores private per-user ledgers in Supabase PostgreSQL with Row Level Security and keeps server secrets off the browser.'
            : storageMode === 'supabase'
              ? 'ReceiptLens stores ledger records in Supabase PostgreSQL and keeps API keys on the server.'
              : 'ReceiptLens stores ledger records locally in data/expenses.json and keeps API keys on the server.'}
        </div>
      </footer>
    </div>
  );
}
