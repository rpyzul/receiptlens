import fs from 'node:fs';
import path from 'node:path';
import {
  isSupabaseConfigured,
  SupabaseExpenseStore,
} from '../src/lib/supabase-expenses-store';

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

  if (!isSupabaseConfigured()) {
    console.error(
      'FAILED: SUPABASE_URL and SUPABASE_SECRET_KEY are not set in .env.local yet.',
    );
    process.exitCode = 1;
    return;
  }

  const store = new SupabaseExpenseStore();
  const start = Date.now();
  let createdId: string | null = null;

  try {
    const created = await store.create({
      merchant: 'Supabase Smoke Test Cafe',
      date: '2026-12-11',
      currency: 'USD',
      category: 'Meals & Client Meetings',
      items: [{ name: 'Test Espresso', qty: 1, price: 4.5 }],
      total: 4.5,
      confidence: 'high',
      source: 'demo',
    });
    createdId = created.id;

    const list = await store.list();
    const found = list.some((item) => item.id === created.id);
    if (!found) {
      throw new Error('Created record was not returned by store.list().');
    }

    const updated = await store.update(created.id, { total: 5.0 });
    if (!updated || updated.total !== 5.0) {
      throw new Error('store.update() did not persist the updated total.');
    }

    const removed = await store.remove(created.id);
    if (!removed) {
      throw new Error('store.remove() did not delete the test record.');
    }
    createdId = null;

    const elapsedMs = Date.now() - start;
    console.log(`SUCCESS in ${elapsedMs}ms: Supabase CRUD round-trip passed.`);
  } catch (error) {
    console.error('FAILED:', (error as Error).message);
    if (createdId) {
      try {
        await store.remove(createdId);
      } catch {
        // Best-effort cleanup
      }
    }
    process.exitCode = 1;
  }
}

void main();
