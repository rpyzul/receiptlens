import { NextResponse } from 'next/server';
import { getStorageMode } from '@/lib/expenses-store';
import { getGeminiKeyMode, isGeminiConfigured } from '@/lib/gemini';

export async function GET(): Promise<NextResponse> {
  return NextResponse.json(
    {
      status: 'ok',
      geminiConfigured: isGeminiConfigured(),
      keyMode: getGeminiKeyMode(),
      storage: getStorageMode(),
    },
    { status: 200 },
  );
}
