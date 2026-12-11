import { NextResponse } from 'next/server';
import { expenseStore, summarizeByCategory } from '@/lib/expenses-store';
import { CreateExpenseSchema } from '@/lib/receipt-schema';

export async function GET(): Promise<NextResponse> {
  try {
    const expenses = await expenseStore.list();
    const { summary, grandTotal } = summarizeByCategory(expenses);
    return NextResponse.json({ expenses, summary, grandTotal }, { status: 200 });
  } catch {
    return NextResponse.json(
      { error: 'Failed to load expenses.', code: 'STORE_READ_ERROR' },
      { status: 500 },
    );
  }
}

export async function POST(request: Request): Promise<NextResponse> {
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
    const expense = await expenseStore.create(parsed.data);
    return NextResponse.json({ expense }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: 'Failed to save expense.', code: 'STORE_WRITE_ERROR' },
      { status: 500 },
    );
  }
}
