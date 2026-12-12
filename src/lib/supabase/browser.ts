import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getPublicSupabaseConfig } from '@/lib/supabase/config';

let browserClient: SupabaseClient | null = null;

export function createBrowserSupabaseClient(): SupabaseClient {
  if (browserClient) {
    return browserClient;
  }

  const config = getPublicSupabaseConfig();
  if (!config) {
    throw new Error('Public Supabase auth configuration is missing.');
  }

  browserClient = createBrowserClient(config.url, config.publishableKey);
  return browserClient;
}
