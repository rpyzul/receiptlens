import { createServerClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { getPublicSupabaseConfig } from '@/lib/supabase/config';

export async function createServerSupabaseClient(): Promise<SupabaseClient> {
  const config = getPublicSupabaseConfig();
  if (!config) {
    throw new Error('Public Supabase auth configuration is missing.');
  }

  const cookieStore = await cookies();

  return createServerClient(config.url, config.publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Server Components cannot mutate response cookies directly; middleware handles refresh.
        }
      },
    },
  });
}
