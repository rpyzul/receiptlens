'use client';

import { useRef, useState } from 'react';
import { createBrowserSupabaseClient } from '@/lib/supabase/browser';

interface AuthCardProps {
  onAuthenticated: (email: string) => void;
}

export function AuthCard({ onAuthenticated }: AuthCardProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const signInTabRef = useRef<HTMLButtonElement>(null);
  const signUpTabRef = useRef<HTMLButtonElement>(null);

  function handleTabKeyDown(
    e: React.KeyboardEvent<HTMLButtonElement>,
    current: 'signin' | 'signup',
  ) {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const next = current === 'signin' ? 'signup' : 'signin';
      setMode(next);
      setErrorMessage(null);
      setInfoMessage(null);
      if (next === 'signin') {
        signInTabRef.current?.focus();
      } else {
        signUpTabRef.current?.focus();
      }
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMessage(null);
    setInfoMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMessage('Enter your email address.');
      return;
    }

    if (password.length < 6) {
      setErrorMessage('Password must be at least 6 characters.');
      return;
    }

    setIsSubmitting(true);
    try {
      const supabase = createBrowserSupabaseClient();

      if (mode === 'signin') {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });

        if (error) {
          setErrorMessage(error.message);
          return;
        }

        if (data.user?.email) {
          onAuthenticated(data.user.email);
        }
        return;
      }

      const { data, error } = await supabase.auth.signUp({
        email: trimmedEmail,
        password,
      });

      if (error) {
        setErrorMessage(error.message);
        return;
      }

      if (data.session && data.user?.email) {
        onAuthenticated(data.user.email);
        return;
      }

      setInfoMessage(
        'Account created. Check your inbox to confirm your email before signing in.',
      );
    } catch {
      setErrorMessage('Could not reach authentication service.');
    } finally {
      setIsSubmitting(false);
    }
  }

  const inputBaseClass =
    'w-full min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] transition-colors duration-150';

  return (
    <section aria-labelledby="auth-heading" className="min-w-0 space-y-5">
      <div className="space-y-1.5">
        <h2
          id="auth-heading"
          className="font-display font-semibold tracking-tight text-[var(--ink)]"
          style={{ fontSize: 'clamp(1.35rem, 2.2vw, 1.65rem)', lineHeight: 1.2 }}
        >
          Sign in to save your ledger
        </h2>
        <p className="text-sm text-[var(--ink-muted)]">
          You can scan receipts on the left without an account. Sign in or
          create an account to save expenses privately with PostgreSQL Row
          Level Security.
        </p>
      </div>

      <div className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 space-y-4">
        <div
          role="tablist"
          aria-label="Authentication mode"
          className="flex flex-wrap gap-2 border-b border-[var(--border)] pb-3"
        >
          <button
            ref={signInTabRef}
            id="tab-auth-signin"
            type="button"
            role="tab"
            aria-selected={mode === 'signin'}
            aria-controls="panel-auth-form"
            tabIndex={mode === 'signin' ? 0 : -1}
            onKeyDown={(e) => handleTabKeyDown(e, 'signin')}
            onClick={() => {
              setMode('signin');
              setErrorMessage(null);
              setInfoMessage(null);
            }}
            className={`min-h-[44px] rounded-[6px] px-4 py-2 text-sm font-medium transition-colors duration-150 ${
              mode === 'signin'
                ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-ink)] border border-[var(--accent)]'
                : 'bg-[var(--surface-muted)] text-[var(--ink)] border border-[var(--border)] hover:border-[var(--border-control)]'
            }`}
          >
            Sign in
          </button>

          <button
            ref={signUpTabRef}
            id="tab-auth-signup"
            type="button"
            role="tab"
            aria-selected={mode === 'signup'}
            aria-controls="panel-auth-form"
            tabIndex={mode === 'signup' ? 0 : -1}
            onKeyDown={(e) => handleTabKeyDown(e, 'signup')}
            onClick={() => {
              setMode('signup');
              setErrorMessage(null);
              setInfoMessage(null);
            }}
            className={`min-h-[44px] rounded-[6px] px-4 py-2 text-sm font-medium transition-colors duration-150 ${
              mode === 'signup'
                ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-ink)] border border-[var(--accent)]'
                : 'bg-[var(--surface-muted)] text-[var(--ink)] border border-[var(--border)] hover:border-[var(--border-control)]'
            }`}
          >
            Create account
          </button>
        </div>

        <form
          id="panel-auth-form"
          role="tabpanel"
          aria-labelledby={mode === 'signin' ? 'tab-auth-signin' : 'tab-auth-signup'}
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-4"
        >
          <div className="space-y-1.5">
            <label
              htmlFor="auth-email"
              className="block text-sm font-medium text-[var(--ink)]"
            >
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className={inputBaseClass}
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="auth-password"
              className="block text-sm font-medium text-[var(--ink)]"
            >
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              autoComplete={
                mode === 'signin' ? 'current-password' : 'new-password'
              }
              minLength={6}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
              className={inputBaseClass}
            />
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="rounded-[6px] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3.5 py-2.5 text-sm font-medium text-[var(--danger-ink)]"
            >
              Error: {errorMessage}
            </div>
          )}

          {infoMessage && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-[6px] border border-[var(--accent)] bg-[var(--accent-soft)] px-3.5 py-2.5 text-sm font-medium text-[var(--accent-soft-ink)]"
            >
              {infoMessage}
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full min-h-[44px] rounded-[6px] bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-60 transition-colors duration-150"
          >
            {isSubmitting
              ? mode === 'signin'
                ? 'Signing in...'
                : 'Creating account...'
              : mode === 'signin'
                ? 'Sign in to Ledger'
                : 'Create Account'}
          </button>
        </form>
      </div>
    </section>
  );
}
