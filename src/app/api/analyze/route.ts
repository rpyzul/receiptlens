import { NextResponse } from 'next/server';
import {
  analyzeReceiptDemo,
  analyzeReceiptWithGemini,
  GeminiApiError,
} from '@/lib/gemini';
import { logServerEvent } from '@/lib/logger';
import { checkRateLimit } from '@/lib/rate-limit';
import { AnalyzeRequestSchema } from '@/lib/receipt-schema';
import { isSupabaseAuthConfigured } from '@/lib/supabase/config';
import { createServerSupabaseClient } from '@/lib/supabase/server';

const AUTH_RATE_LIMIT = 25;
const GUEST_RATE_LIMIT = 10;

function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim() || 'local';
  }
  return 'local';
}

async function resolveRateLimitIdentity(request: Request): Promise<{
  key: string;
  maxRequests: number;
}> {
  if (isSupabaseAuthConfigured()) {
    try {
      const supabase = await createServerSupabaseClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (user?.id) {
        return {
          key: `user:${user.id}`,
          maxRequests: AUTH_RATE_LIMIT,
        };
      }
    } catch {
      // Falls back to IP-based limit when cookies() is unavailable (e.g. unit tests).
    }
  }

  return {
    key: `ip:${getClientIp(request)}`,
    maxRequests: GUEST_RATE_LIMIT,
  };
}

export async function POST(request: Request): Promise<NextResponse> {
  const identity = await resolveRateLimitIdentity(request);
  const limit = checkRateLimit(identity.key, identity.maxRequests);
  const rateLimitHeaders = {
    'X-RateLimit-Limit': String(identity.maxRequests),
    'X-RateLimit-Remaining': String(limit.remaining),
  };

  if (!limit.allowed) {
    logServerEvent('warn', 'rate_limit_exceeded', {
      route: '/api/analyze',
      status: 429,
      props: {
        identityType: identity.key.startsWith('user:') ? 'user' : 'guest',
        limit: identity.maxRequests,
      },
    });
    return NextResponse.json(
      {
        error: 'Too many scan requests. Please wait a moment and try again.',
        code: 'RATE_LIMITED',
      },
      {
        status: 429,
        headers: {
          ...rateLimitHeaders,
          'Retry-After': String(limit.retryAfterSeconds),
        },
      },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.', code: 'INVALID_JSON' },
      { status: 400, headers: rateLimitHeaders },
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
      { status: 400, headers: rateLimitHeaders },
    );
  }

  if (parsed.data.useDemo) {
    const result = analyzeReceiptDemo(parsed.data);
    logServerEvent('info', 'analyze_completed', {
      route: '/api/analyze',
      status: 200,
      props: {
        source: 'demo',
        model: result.meta.model,
        tier: result.meta.tier,
        qualityMode: result.meta.qualityMode,
        fallbackUsed: result.meta.fallbackUsed,
        totalTokens: result.meta.totalTokens,
        latencyMs: result.meta.latencyMs,
      },
    });
    return NextResponse.json(
      { source: 'demo', data: result.data, meta: result.meta },
      { status: 200, headers: rateLimitHeaders },
    );
  }

  try {
    const result = await analyzeReceiptWithGemini(parsed.data);
    logServerEvent('info', 'analyze_completed', {
      route: '/api/analyze',
      status: 200,
      props: {
        source: 'ai',
        model: result.meta.model,
        tier: result.meta.tier,
        qualityMode: result.meta.qualityMode,
        fallbackUsed: result.meta.fallbackUsed,
        totalTokens: result.meta.totalTokens,
        latencyMs: result.meta.latencyMs,
      },
    });
    return NextResponse.json(
      { source: 'ai', data: result.data, meta: result.meta },
      { status: 200, headers: rateLimitHeaders },
    );
  } catch (error) {
    if (error instanceof GeminiApiError) {
      logServerEvent('error', 'analyze_failed', {
        route: '/api/analyze',
        status: error.status,
        code: error.code,
      });
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status, headers: rateLimitHeaders },
      );
    }

    logServerEvent('error', 'analyze_failed', {
      route: '/api/analyze',
      status: 500,
      code: 'INTERNAL_ERROR',
    });
    return NextResponse.json(
      { error: 'Unexpected error while analyzing receipt.', code: 'INTERNAL_ERROR' },
      { status: 500, headers: rateLimitHeaders },
    );
  }
}
