import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';
import {
  getPublicSupabaseConfig,
  normalizeSupabaseUrl,
} from '../src/lib/supabase/config';

function loadEnvLocal(): void {
  const envPath = path.join(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return;

  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim();
    if (key && !process.env[key]) {
      process.env[key] = val;
    }
  }
}

async function main(): Promise<void> {
  loadEnvLocal();

  const url = normalizeSupabaseUrl(
    process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
  );
  const secretKey =
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const publicConfig = getPublicSupabaseConfig();

  if (!url || !secretKey || !publicConfig) {
    console.error(
      'FAILED: SUPABASE_URL, SUPABASE_SECRET_KEY, and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY must be set in .env.local.',
    );
    process.exitCode = 1;
    return;
  }

  const admin = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const ts = Date.now();
  const emailA = `rls-a-${ts}@example.com`;
  const emailB = `rls-b-${ts}@example.com`;
  const password = `RlsTest!${ts}`;

  let userAId: string | null = null;
  let userBId: string | null = null;

  try {
    const resA = await admin.auth.admin.createUser({
      email: emailA,
      password,
      email_confirm: true,
    });
    if (resA.error || !resA.data.user) {
      throw new Error(`Failed creating temp user A: ${resA.error?.message}`);
    }
    userAId = resA.data.user.id;

    const resB = await admin.auth.admin.createUser({
      email: emailB,
      password,
      email_confirm: true,
    });
    if (resB.error || !resB.data.user) {
      throw new Error(`Failed creating temp user B: ${resB.error?.message}`);
    }
    userBId = resB.data.user.id;

    const clientA = createClient(publicConfig.url, publicConfig.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const clientB = createClient(publicConfig.url, publicConfig.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const anonClient = createClient(
      publicConfig.url,
      publicConfig.publishableKey,
      {
        auth: { persistSession: false, autoRefreshToken: false },
      },
    );

    const signInA = await clientA.auth.signInWithPassword({
      email: emailA,
      password,
    });
    if (signInA.error) {
      throw new Error(`User A sign-in failed: ${signInA.error.message}`);
    }

    const signInB = await clientB.auth.signInWithPassword({
      email: emailB,
      password,
    });
    if (signInB.error) {
      throw new Error(`User B sign-in failed: ${signInB.error.message}`);
    }

    const insertA = await clientA
      .from('expenses')
      .insert({
        user_id: userAId,
        merchant: 'RLS Isolation Coffee',
        date: '2026-12-12',
        currency: 'USD',
        category: 'Meals & Client Meetings',
        items: [{ name: 'Filter Coffee', qty: 1, price: 4.5 }],
        total: 4.5,
        confidence: 'high',
        source: 'ai',
      })
      .select('id')
      .single();

    if (insertA.error || !insertA.data?.id) {
      throw new Error(`Test 1 (User A insert) failed: ${insertA.error?.message}`);
    }
    const rowId = insertA.data.id as string;
    console.log('Test 1 PASS: User A inserted own expense.');

    const listB = await clientB.from('expenses').select('id');
    if (listB.error) {
      throw new Error(`Test 2 (User B select) errored: ${listB.error.message}`);
    }
    if ((listB.data ?? []).length !== 0) {
      throw new Error(
        `Test 2 FAIL: User B saw ${(listB.data ?? []).length} rows belonging to User A!`,
      );
    }
    console.log('Test 2 PASS: User B saw 0 rows (isolated from User A).');

    const updateB = await clientB
      .from('expenses')
      .update({ total: 999 })
      .eq('id', rowId)
      .select('id');
    const deleteB = await clientB
      .from('expenses')
      .delete()
      .eq('id', rowId)
      .select('id');

    if ((updateB.data ?? []).length !== 0 || (deleteB.data ?? []).length !== 0) {
      throw new Error('Test 3 FAIL: User B modified or deleted User A row!');
    }
    console.log('Test 3 PASS: User B update and delete affected 0 rows.');

    const anonList = await anonClient.from('expenses').select('id');
    if ((anonList.data ?? []).length !== 0) {
      throw new Error(
        `Test 4 FAIL: Unauthenticated anon client saw ${(anonList.data ?? []).length} rows!`,
      );
    }
    console.log('Test 4 PASS: Unauthenticated anon client saw 0 rows.');

    const listA = await clientA.from('expenses').select('id, total');
    if ((listA.data ?? []).length !== 1) {
      throw new Error(
        `Test 5 FAIL: User A expected 1 row, got ${(listA.data ?? []).length}.`,
      );
    }
    const delA = await clientA.from('expenses').delete().eq('id', rowId).select('id');
    if ((delA.data ?? []).length !== 1) {
      throw new Error('Test 5 FAIL: User A could not delete own row.');
    }
    console.log('Test 5 PASS: User A read and deleted own row cleanly.');
    console.log('SUCCESS: Per-user PostgreSQL RLS isolation verified across 5 checks.');
  } catch (error) {
    console.error('FAILED:', (error as Error).message);
    process.exitCode = 1;
  } finally {
    if (userAId) {
      await admin.auth.admin.deleteUser(userAId);
    }
    if (userBId) {
      await admin.auth.admin.deleteUser(userBId);
    }
  }
}

void main();
