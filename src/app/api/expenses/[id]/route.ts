import { NextResponse } from 'next/server';
import { logServerEvent } from '@/lib/logger';
import { UpdateExpenseSchema } from '@/lib/receipt-schema';
import { resolveExpenseStoreForRequest } from '@/lib/request-expense-store';

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function PATCH(
  request: Request,
  context: RouteContext,
): Promise<NextResponse> {
  let resolved;
  try {
    resolved = await resolveExpenseStoreForRequest();
    if (resolved.unauthorized) {
      return NextResponse.json(
        { error: 'Sign in to update your expenses.', code: 'AUTH_REQUIRED' },
        { status: 401 },
      );
    }
  } catch {
    logServerEvent('error', 'expenses_api_error', {
      route: '/api/expenses/[id]',
      status: 500,
      code: 'AUTH_CHECK_ERROR',
    });
    return NextResponse.json(
      { error: 'Failed to verify session.', code: 'AUTH_CHECK_ERROR' },
      { status: 500 },
    );
  }

  const { id } = await context.params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.', code: 'INVALID_JSON' },
      { status: 400 },
    );
  }

  const parsed = UpdateExpenseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: 'Validation failed for expense update.',
        code: 'VALIDATION_ERROR',
        details: parsed.error.flatten(),
      },
      { status: 400 },
    );
  }

  try {
    const expense = await resolved.store.update(id, parsed.data);
    if (!expense) {
      return NextResponse.json(
        { error: 'Expense record not found.', code: 'NOT_FOUND' },
        { status: 404 },
      );
    }

    return NextResponse.json({ expense }, { status: 200 });
  } catch {
    logServerEvent('error', 'expenses_api_error', {
      route: '/api/expenses/[id]',
      status: 500,
      code: 'STORE_WRITE_ERROR',
    });
    return NextResponse.json(
      { error: 'Failed to update expense.', code: 'STORE_WRITE_ERROR' },
      { status: 500 },
    );
  }
}

export async function DELETE(
  _request: Request,
  context: RouteContext,
): Promise<NextResponse> {
  let resolved;
  try {
    resolved = await resolveExpenseStoreForRequest();
    if (resolved.unauthorized) {
      return NextResponse.json(
        { error: 'Sign in to delete your expenses.', code: 'AUTH_REQUIRED' },
        { status: 401 },
      );
    }
  } catch {
    logServerEvent('error', 'expenses_api_error', {
      route: '/api/expenses/[id]',
      status: 500,
      code: 'AUTH_CHECK_ERROR',
    });
    return NextResponse.json(
      { error: 'Failed to verify session.', code: 'AUTH_CHECK_ERROR' },
      { status: 500 },
    );
  }

  const { id } = await context.params;

  try {
    const deleted = await resolved.store.remove(id);
    if (!deleted) {
      return NextResponse.json(
        { error: 'Expense record not found.', code: 'NOT_FOUND' },
        { status: 404 },
      );
    }

    return NextResponse.json({ deleted: true, id }, { status: 200 });
  } catch {
    logServerEvent('error', 'expenses_api_error', {
      route: '/api/expenses/[id]',
      status: 500,
      code: 'STORE_WRITE_ERROR',
    });
    return NextResponse.json(
      { error: 'Failed to delete expense.', code: 'STORE_WRITE_ERROR' },
      { status: 500 },
    );
  }
}
