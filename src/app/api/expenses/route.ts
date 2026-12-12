import { NextResponse } from 'next/server';
import { summarizeByCategory } from '@/lib/expenses-store';
import { logServerEvent } from '@/lib/logger';
import { CreateExpenseSchema } from '@/lib/receipt-schema';
import { resolveExpenseStoreForRequest } from '@/lib/request-expense-store';

export async function GET(): Promise<NextResponse> {
  try {
    const resolved = await resolveExpenseStoreForRequest();
    if (resolved.unauthorized) {
      return NextResponse.json(
        { error: 'Sign in to access your private ledger.', code: 'AUTH_REQUIRED' },
        { status: 401 },
      );
    }

    const expenses = await resolved.store.list();
    const { summary, grandTotal } = summarizeByCategory(expenses);
    return NextResponse.json({ expenses, summary, grandTotal }, { status: 200 });
  } catch {
    logServerEvent('error', 'expenses_api_error', {
      route: '/api/expenses',
      status: 500,
      code: 'STORE_READ_ERROR',
    });
    return NextResponse.json(
      { error: 'Failed to load expenses.', code: 'STORE_READ_ERROR' },
      { status: 500 },
    );
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  let resolved;
  try {
    resolved = await resolveExpenseStoreForRequest();
    if (resolved.unauthorized) {
      return NextResponse.json(
        { error: 'Sign in to save expenses to your private ledger.', code: 'AUTH_REQUIRED' },
        { status: 401 },
      );
    }
  } catch {
    logServerEvent('error', 'expenses_api_error', {
      route: '/api/expenses',
      status: 500,
      code: 'AUTH_CHECK_ERROR',
    });
    return NextResponse.json(
      { error: 'Failed to verify session.', code: 'AUTH_CHECK_ERROR' },
      { status: 500 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.', code: 'INVALID_JSON' },
      { status: 400 },
    );
  }

  const parsed = CreateExpenseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: 'Validation failed for expense payload.',
        code: 'VALIDATION_ERROR',
        details: parsed.error.flatten(),
      },
      { status: 400 },
    );
  }

  try {
    const expense = await resolved.store.create(parsed.data);
    return NextResponse.json({ expense }, { status: 201 });
  } catch {
    logServerEvent('error', 'expenses_api_error', {
      route: '/api/expenses',
      status: 500,
      code: 'STORE_WRITE_ERROR',
    });
    return NextResponse.json(
      { error: 'Failed to save expense.', code: 'STORE_WRITE_ERROR' },
      { status: 500 },
    );
  }
}
