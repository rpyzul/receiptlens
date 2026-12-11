import { NextResponse } from 'next/server';
import {
  analyzeReceiptDemo,
  analyzeReceiptWithGemini,
  GeminiApiError,
} from '@/lib/gemini';
import { checkRateLimit } from '@/lib/rate-limit';
import { AnalyzeRequestSchema } from '@/lib/receipt-schema';

function getClientKey(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim() || 'local';
  }
  return 'local';
}

export async function POST(request: Request): Promise<NextResponse> {
  const limit = checkRateLimit(getClientKey(request));
  if (!limit.allowed) {
    return NextResponse.json(
      {
        error: 'Too many scan requests. Please wait a moment and try again.',
        code: 'RATE_LIMITED',
      },
      {
        status: 429,
        headers: { 'Retry-After': String(limit.retryAfterSeconds) },
      },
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

  const parsed = AnalyzeRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: 'Provide receipt text or a valid image to analyze.',
        code: 'VALIDATION_ERROR',
        details: parsed.error.flatten(),
      },
      { status: 400 },
    );
  }

  if (parsed.data.useDemo) {
    const data = analyzeReceiptDemo(parsed.data);
    return NextResponse.json({ source: 'demo', data }, { status: 200 });
  }

  try {
    const data = await analyzeReceiptWithGemini(parsed.data);
    return NextResponse.json({ source: 'ai', data }, { status: 200 });
  } catch (error) {
    if (error instanceof GeminiApiError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status },
      );
    }

    return NextResponse.json(
      { error: 'Unexpected error while analyzing receipt.', code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
