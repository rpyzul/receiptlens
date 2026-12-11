import { NextResponse } from 'next/server';
import { expenseStore } from '@/lib/expenses-store';
import { UpdateExpenseSchema } from '@/lib/receipt-schema';

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function PATCH(
  request: Request,
  context: RouteContext,
): Promise<NextResponse> {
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
    const expense = await expenseStore.update(id, parsed.data);
    if (!expense) {
      return NextResponse.json(
        { error: 'Expense record not found.', code: 'NOT_FOUND' },
        { status: 404 },
      );
    }

    return NextResponse.json({ expense }, { status: 200 });
  } catch {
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
  const { id } = await context.params;

  try {
    const deleted = await expenseStore.remove(id);
    if (!deleted) {
      return NextResponse.json(
        { error: 'Expense record not found.', code: 'NOT_FOUND' },
        { status: 404 },
      );
    }

    return NextResponse.json({ deleted: true, id }, { status: 200 });
  } catch {
    return NextResponse.json(
      { error: 'Failed to delete expense.', code: 'STORE_WRITE_ERROR' },
      { status: 500 },
    );
  }
}
