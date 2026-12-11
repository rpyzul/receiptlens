import fs from 'node:fs';
import path from 'node:path';
import {
  analyzeReceiptWithGemini,
  GeminiApiError,
  getGeminiKeyMode,
  getGeminiModelName,
} from '../src/lib/gemini';
import { SAMPLE_RECEIPT_TEXT } from '../src/lib/receipt-schema';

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
  const keyMode = getGeminiKeyMode();
  const model = getGeminiModelName();

  console.log(`Mode: ${keyMode} | Model: ${model}`);
  const start = Date.now();

  try {
    const result = await analyzeReceiptWithGemini({ text: SAMPLE_RECEIPT_TEXT });
    const elapsedMs = Date.now() - start;
    console.log(`SUCCESS in ${elapsedMs}ms`);
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    if (error instanceof GeminiApiError) {
      console.error(`FAILED [${error.status} ${error.code}]: ${error.message}`);
    } else {
      console.error('FAILED:', (error as Error).message);
    }
    process.exitCode = 1;
  }
}

void main();
