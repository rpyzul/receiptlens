import { NextResponse } from 'next/server';
import { getStorageMode } from '@/lib/expenses-store';
import { getGeminiKeyMode, isGeminiConfigured } from '@/lib/gemini';
import { isSupabaseAuthConfigured } from '@/lib/supabase/config';

export async function GET(): Promise<NextResponse> {
  return NextResponse.json(
    {
      status: 'ok',
      geminiConfigured: isGeminiConfigured(),
      keyMode: getGeminiKeyMode(),
      storage: getStorageMode(),
      authEnabled: isSupabaseAuthConfigured(),
    },
    { status: 200 },
  );
}
