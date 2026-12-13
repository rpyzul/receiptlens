'use client';

import { useRef, useState } from 'react';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  EXPENSE_CATEGORIES,
  SAMPLE_RECEIPT_TEXT,
  type AllowedImageMimeType,
  type ConfidenceLevel,
  type ExpenseCategory,
  type ExpenseSource,
  type ExtractedReceipt,
  type ExtractionTelemetry,
  type QualityMode,
} from '@/lib/receipt-constants';
import {
  calculateItemsSubtotal,
  calculateLineTotal,
  calculateTotalAdjustment,
  recalculateTotalOnItemsChange,
} from '@/lib/receipt-math';
import { trackProductEvent } from '@/lib/telemetry-client';

export interface ReceiptDraft extends ExtractedReceipt {
  id?: string;
  source: ExpenseSource;
  meta?: ExtractionTelemetry;
}

interface ScannerPanelProps {
  draft: ReceiptDraft | null;
  isSaving: boolean;
  saveError: string | null;
  onDraftReady: (draft: ReceiptDraft) => void;
  onDraftChange: (draft: ReceiptDraft | null) => void;
  onSaveDraft: (draft: ReceiptDraft) => Promise<void>;
  onCancelDraft: () => void;
}

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

function createEmptyDraft(): ReceiptDraft {
  return {
    merchant: '',
    date: new Date().toISOString().slice(0, 10),
    currency: 'USD',
    category: 'Office & Supplies',
    items: [{ name: '', qty: 1, price: 0 }],
    total: 0,
    confidence: 'high',
    source: 'manual',
  };
}

function sourceLabel(source: ExpenseSource): string {
  if (source === 'ai') return 'Source: Gemini AI';
  if (source === 'demo') return 'Source: Local Demo';
  return 'Source: Manual Entry';
}

export function ScannerPanel({
  draft,
  isSaving,
  saveError,
  onDraftReady,
  onDraftChange,
  onSaveDraft,
  onCancelDraft,
}: ScannerPanelProps) {
  const [inputMode, setInputMode] = useState<'text' | 'photo'>('text');
  const [receiptText, setReceiptText] = useState('');
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [imageMimeType, setImageMimeType] = useState<AllowedImageMimeType | null>(
    null,
  );
  const [useDemo, setUseDemo] = useState(false);
  const [qualityMode, setQualityMode] = useState<QualityMode>('auto');
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<{
    message: string;
    canRetryDemo: boolean;
  } | null>(null);
  const [draftValidationError, setDraftValidationError] = useState<string | null>(
    null,
  );

  const textTabRef = useRef<HTMLButtonElement>(null);
  const photoTabRef = useRef<HTMLButtonElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  function handleTabKeyDown(
    e: React.KeyboardEvent<HTMLButtonElement>,
    current: 'text' | 'photo',
  ) {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const next = current === 'text' ? 'photo' : 'text';
      setInputMode(next);
      if (next === 'text') {
        textTabRef.current?.focus();
      } else {
        photoTabRef.current?.focus();
      }
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    setScanError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (
      !ALLOWED_IMAGE_MIME_TYPES.includes(file.type as AllowedImageMimeType)
    ) {
      setScanError({
        message: 'Unsupported image format. Please choose a JPG, PNG, or WebP file.',
        canRetryDemo: false,
      });
      e.target.value = '';
      return;
    }

    if (file.size > MAX_IMAGE_BYTES) {
      setScanError({
        message: 'Image exceeds the 4 MB size limit. Please choose a smaller photo.',
        canRetryDemo: false,
      });
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImagePreviewUrl(reader.result);
        setImageMimeType(file.type as AllowedImageMimeType);
      }
    };
    reader.onerror = () => {
      setScanError({
        message: 'Could not read the selected image file.',
        canRetryDemo: false,
      });
    };
    reader.readAsDataURL(file);
  }

  function handleRemovePhoto() {
    setImagePreviewUrl(null);
    setImageMimeType(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }

  function handleTrySample() {
    setInputMode('text');
    setReceiptText(SAMPLE_RECEIPT_TEXT);
    setScanError(null);
    trackProductEvent('sample_loaded');
  }

  function handleClearInputs() {
    setReceiptText('');
    handleRemovePhoto();
    setScanError(null);
  }

  async function runScan(forceDemo?: boolean) {
    const demoMode = forceDemo ?? useDemo;
    setScanError(null);
    setDraftValidationError(null);

    if (inputMode === 'text' && !receiptText.trim()) {
      setScanError({
        message:
          'Receipt text is empty (400). Paste a receipt or click Try Sample Receipt.',
        canRetryDemo: false,
      });
      return;
    }

    if (inputMode === 'photo' && (!imagePreviewUrl || !imageMimeType)) {
      setScanError({
        message: 'No receipt photo selected (400). Upload a JPG, PNG, or WebP image.',
        canRetryDemo: false,
      });
      return;
    }

    setIsScanning(true);

    try {
      const payload =
        inputMode === 'photo' && imagePreviewUrl && imageMimeType
          ? {
              imageBase64: imagePreviewUrl,
              mimeType: imageMimeType,
              text: receiptText.trim() || undefined,
              useDemo: demoMode,
              qualityMode,
            }
          : {
              text: receiptText.trim(),
              useDemo: demoMode,
              qualityMode,
            };

      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const body = (await res.json()) as {
        source?: 'ai' | 'demo';
        data?: ExtractedReceipt;
        meta?: ExtractionTelemetry;
        error?: string;
      };

      if (!res.ok || !body.data) {
        trackProductEvent('scan_failed', {
          status: res.status,
          demoMode,
          qualityMode,
        });
        setScanError({
          message: `${body.error ?? 'Failed to analyze receipt.'} (HTTP ${res.status})`,
          canRetryDemo: !demoMode,
        });
        return;
      }

      const resolvedSource = body.source ?? (demoMode ? 'demo' : 'ai');
      trackProductEvent('scan_completed', {
        source: resolvedSource,
        tier: body.meta?.tier ?? 'demo',
        qualityMode,
        fallbackUsed: Boolean(body.meta?.fallbackUsed),
        latencyMs: body.meta?.latencyMs ?? 0,
        totalTokens: body.meta?.totalTokens ?? 0,
      });

      onDraftReady({
        ...body.data,
        source: resolvedSource,
        meta: body.meta,
      });
    } catch {
      trackProductEvent('scan_failed', {
        status: 0,
        demoMode,
        qualityMode,
      });
      setScanError({
        message: 'Network error while reaching /api/analyze.',
        canRetryDemo: !demoMode,
      });
    } finally {
      setIsScanning(false);
    }
  }

  function updateDraftField<K extends keyof ReceiptDraft>(
    key: K,
    value: ReceiptDraft[K],
  ) {
    if (!draft) return;
    setDraftValidationError(null);
    onDraftChange({ ...draft, [key]: value });
  }

  function updateItem(
    index: number,
    field: 'name' | 'qty' | 'price',
    rawValue: string,
  ) {
    if (!draft) return;
    setDraftValidationError(null);
    const nextItems = draft.items.map((item, idx) => {
      if (idx !== index) return item;
      if (field === 'name') {
        return { ...item, name: rawValue };
      }
      const parsed = Number(rawValue);
      if (field === 'qty') {
        return {
          ...item,
          qty:
            rawValue.trim() === ''
              ? 0
              : Number.isFinite(parsed) && parsed >= 0
                ? parsed
                : 0,
        };
      }
      return {
        ...item,
        price:
          rawValue.trim() === ''
            ? 0
            : Number.isFinite(parsed) && parsed >= 0
              ? parsed
              : 0,
      };
    });

    if (field === 'name') {
      onDraftChange({ ...draft, items: nextItems });
      return;
    }

    const nextTotal = recalculateTotalOnItemsChange({
      prevItems: draft.items,
      nextItems,
      prevTotal: draft.total,
    });
    onDraftChange({ ...draft, items: nextItems, total: nextTotal });
  }

  function addItemRow() {
    if (!draft) return;
    onDraftChange({
      ...draft,
      items: [...draft.items, { name: '', qty: 1, price: 0 }],
    });
  }

  function removeItemRow(index: number) {
    if (!draft) return;
    setDraftValidationError(null);
    const nextItems = draft.items.filter((_, idx) => idx !== index);
    const nextTotal = recalculateTotalOnItemsChange({
      prevItems: draft.items,
      nextItems,
      prevTotal: draft.total,
    });
    onDraftChange({
      ...draft,
      items: nextItems,
      total: nextTotal,
    });
  }

  function sumItemsIntoTotal() {
    if (!draft) return;
    setDraftValidationError(null);
    const sum = calculateItemsSubtotal(draft.items);
    onDraftChange({ ...draft, total: sum });
  }

  async function handleDraftSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!draft) return;

    if (!draft.merchant.trim()) {
      setDraftValidationError('Merchant name is required.');
      return;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) {
      setDraftValidationError('Date must use YYYY-MM-DD format.');
      return;
    }

    if (!/^[A-Z]{3}$/.test(draft.currency.trim().toUpperCase())) {
      setDraftValidationError('Currency must be a 3-letter code (such as USD).');
      return;
    }

    if (!Number.isFinite(draft.total) || draft.total < 0) {
      setDraftValidationError('Total must be 0 or greater.');
      return;
    }

    if (draft.items.some((item) => item.name.trim().length > 0 && item.qty <= 0)) {
      setDraftValidationError('Each item quantity must be at least 1.');
      return;
    }

    const cleanedItems = draft.items
      .filter((item) => item.name.trim().length > 0)
      .map((item) => ({
        name: item.name.trim(),
        qty: item.qty > 0 ? item.qty : 1,
        price: item.price >= 0 ? item.price : 0,
      }));

    await onSaveDraft({
      ...draft,
      merchant: draft.merchant.trim(),
      currency: draft.currency.trim().toUpperCase(),
      items: cleanedItems,
    });
  }

  const itemsSubtotal = draft ? calculateItemsSubtotal(draft.items) : 0;
  const totalAdjustment = draft
    ? calculateTotalAdjustment(draft.total, draft.items)
    : 0;

  const inputBaseClass =
    'w-full min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)] transition-colors duration-150';

  return (
    <section
      aria-labelledby="scanner-heading"
      className="min-w-0 space-y-6"
    >
      <div className="space-y-2">
        <h1
          id="scanner-heading"
          className="font-display font-semibold tracking-tight text-[var(--ink)]"
          style={{ fontSize: 'clamp(1.75rem, 3vw, 2.25rem)', lineHeight: 1.15 }}
        >
          Scan a receipt into your ledger
        </h1>
        <p className="text-sm sm:text-base text-[var(--ink-muted)]">
          Paste receipt text, upload a photo, or load the sample receipt to
          extract structured expense data.
        </p>
      </div>

      <div className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 space-y-4">
        <div
          role="tablist"
          aria-label="Receipt input method"
          className="flex flex-wrap gap-2 border-b border-[var(--border)] pb-3"
        >
          <button
            ref={textTabRef}
            id="tab-paste-text"
            type="button"
            role="tab"
            aria-selected={inputMode === 'text'}
            aria-controls="panel-paste-text"
            tabIndex={inputMode === 'text' ? 0 : -1}
            onKeyDown={(e) => handleTabKeyDown(e, 'text')}
            onClick={() => {
              setInputMode('text');
              setScanError(null);
            }}
            className={`min-h-[44px] rounded-[6px] px-4 py-2 text-sm font-medium transition-colors duration-150 ${
              inputMode === 'text'
                ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-ink)] border border-[var(--accent)]'
                : 'bg-[var(--surface-muted)] text-[var(--ink)] border border-[var(--border)] hover:border-[var(--border-control)]'
            }`}
          >
            Paste text
          </button>

          <button
            ref={photoTabRef}
            id="tab-upload-photo"
            type="button"
            role="tab"
            aria-selected={inputMode === 'photo'}
            aria-controls="panel-upload-photo"
            tabIndex={inputMode === 'photo' ? 0 : -1}
            onKeyDown={(e) => handleTabKeyDown(e, 'photo')}
            onClick={() => {
              setInputMode('photo');
              setScanError(null);
            }}
            className={`min-h-[44px] rounded-[6px] px-4 py-2 text-sm font-medium transition-colors duration-150 ${
              inputMode === 'photo'
                ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-ink)] border border-[var(--accent)]'
                : 'bg-[var(--surface-muted)] text-[var(--ink)] border border-[var(--border)] hover:border-[var(--border-control)]'
            }`}
          >
            Upload photo
          </button>
        </div>

        {inputMode === 'text' ? (
          <div
            id="panel-paste-text"
            role="tabpanel"
            aria-labelledby="tab-paste-text"
            className="space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="receipt-text"
                className="text-sm font-medium text-[var(--ink)]"
              >
                Receipt text
              </label>
              <button
                type="button"
                onClick={handleTrySample}
                className="min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface-muted)] px-3 py-2 text-xs sm:text-sm font-medium text-[var(--ink)] hover:bg-[var(--border)] transition-colors duration-150"
              >
                Try Sample Receipt
              </button>
            </div>

            <textarea
              id="receipt-text"
              rows={7}
              value={receiptText}
              onChange={(e) => {
                setReceiptText(e.target.value);
                setScanError(null);
              }}
              placeholder="Paste merchant name, items, date, and total here..."
              className="num-tabular w-full rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] p-3 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] transition-colors duration-150"
            />
          </div>
        ) : (
          <div
            id="panel-upload-photo"
            role="tabpanel"
            aria-labelledby="tab-upload-photo"
            className="space-y-3"
          >
            <label
              htmlFor="receipt-photo"
              className="block text-sm font-medium text-[var(--ink)]"
            >
              Receipt photo (JPG, PNG, or WebP, up to 4 MB)
            </label>

            <input
              ref={fileInputRef}
              id="receipt-photo"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              className="block w-full min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface-muted)] px-3 py-2 text-sm text-[var(--ink)] file:mr-3 file:rounded-[4px] file:border-0 file:bg-[var(--surface)] file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-[var(--ink)]"
            />

            {imagePreviewUrl ? (
              <div className="space-y-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface-muted)] p-3">
                <img
                  src={imagePreviewUrl}
                  alt="Uploaded receipt preview"
                  width={320}
                  height={240}
                  className="aspect-[4/3] w-full max-w-[320px] rounded-[6px] border border-[var(--border)] bg-[var(--surface)] object-contain"
                />
                <button
                  type="button"
                  onClick={handleRemovePhoto}
                  className="min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] px-3 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors duration-150"
                >
                  Remove photo
                </button>
              </div>
            ) : (
              <p className="text-sm text-[var(--ink-muted)]">
                No photo selected yet. Choose a clear photo of a printed receipt
                to extract its line items.
              </p>
            )}
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pt-1">
          <div className="space-y-1.5">
            <label
              htmlFor="quality-mode"
              className="block text-sm font-medium text-[var(--ink)]"
            >
              Extraction model
            </label>
            <select
              id="quality-mode"
              value={qualityMode}
              disabled={useDemo || isScanning}
              onChange={(e) => setQualityMode(e.target.value as QualityMode)}
              className="min-h-[44px] w-full sm:w-auto rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)] disabled:opacity-60 transition-colors duration-150"
            >
              <option value="auto">Auto (Fast text, Accurate photo)</option>
              <option value="fast">Fast (Low cost)</option>
              <option value="accurate">Accurate (Higher detail)</option>
            </select>
          </div>

          <label
            htmlFor="demo-mode-toggle"
            className="inline-flex min-h-[44px] items-center gap-2.5 text-sm text-[var(--ink)]"
          >
            <input
              id="demo-mode-toggle"
              type="checkbox"
              checked={useDemo}
              onChange={(e) => setUseDemo(e.target.checked)}
              className="h-4 w-4 accent-[var(--accent)]"
            />
            <span>Use local Demo Mode (skip Gemini API call)</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            disabled={isScanning}
            onClick={() => void runScan()}
            className="min-h-[44px] rounded-[6px] bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-60 transition-colors duration-150"
          >
            {isScanning ? 'Scanning Receipt...' : 'Scan Receipt'}
          </button>

          <button
            type="button"
            disabled={isScanning}
            onClick={() => {
              setScanError(null);
              setDraftValidationError(null);
              onDraftReady(createEmptyDraft());
            }}
            className="min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] px-4 py-2.5 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] disabled:opacity-60 transition-colors duration-150"
          >
            Manual Entry
          </button>

          <button
            type="button"
            disabled={isScanning}
            onClick={handleClearInputs}
            className="min-h-[44px] rounded-[6px] border border-[var(--border)] bg-transparent px-4 py-2.5 text-sm font-medium text-[var(--ink-muted)] hover:border-[var(--border-control)] hover:text-[var(--ink)] disabled:opacity-60 transition-colors duration-150"
          >
            Clear
          </button>
        </div>

        {isScanning && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-muted)] px-4 py-3 text-sm text-[var(--ink)]"
          >
            Reading receipt details and validating structured JSON...
          </div>
        )}

        {scanError && (
          <div
            role="alert"
            className="rounded-[6px] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 space-y-2 text-sm text-[var(--danger-ink)]"
          >
            <p className="font-medium">Error: {scanError.message}</p>
            {scanError.canRetryDemo && (
              <button
                type="button"
                onClick={() => void runScan(true)}
                className="min-h-[44px] rounded-[6px] border border-[var(--danger-border)] bg-[var(--surface)] px-3 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors duration-150"
              >
                Retry with Demo Mode
              </button>
            )}
          </div>
        )}
      </div>

      {draft ? (
        <form
          onSubmit={(e) => void handleDraftSubmit(e)}
          className="paper-slip rounded-[10px] border border-[var(--border-control)] bg-[var(--surface)] p-4 sm:p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
            <h2 className="font-display text-xl font-semibold text-[var(--ink)]">
              {draft.id ? 'Edit saved expense' : 'Review extracted details'}
            </h2>
            <span className="rounded-[6px] bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-medium text-[var(--accent-soft-ink)]">
              {sourceLabel(draft.source)}
            </span>
          </div>

          {draft.meta && (
            <dl
              aria-label="Extraction telemetry"
              className="num-tabular grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-[6px] border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2.5 text-xs"
            >
              <div className="min-w-0">
                <dt className="text-[var(--ink-muted)]">Model</dt>
                <dd className="break-words font-mono font-medium text-[var(--ink)]">
                  {draft.meta.model}
                  {draft.meta.fallbackUsed ? ' (fallback)' : ''}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--ink-muted)]">Tokens</dt>
                <dd className="font-mono font-medium text-[var(--ink)]">
                  {draft.meta.totalTokens} ({draft.meta.promptTokens} in /{' '}
                  {draft.meta.outputTokens} out)
                </dd>
              </div>
              <div>
                <dt className="text-[var(--ink-muted)]">Est. cost</dt>
                <dd className="font-mono font-medium text-[var(--ink)]">
                  {draft.meta.estimatedCostUsd === 0
                    ? '$0.0000'
                    : `$${draft.meta.estimatedCostUsd.toFixed(6)}`}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--ink-muted)]">Latency</dt>
                <dd className="font-mono font-medium text-[var(--ink)]">
                  {draft.meta.latencyMs} ms
                </dd>
              </div>
            </dl>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2 space-y-1.5">
              <label
                htmlFor="draft-merchant"
                className="block text-sm font-medium text-[var(--ink)]"
              >
                Merchant
              </label>
              <input
                id="draft-merchant"
                type="text"
                value={draft.merchant}
                onChange={(e) => updateDraftField('merchant', e.target.value)}
                placeholder="Merchant or store name"
                className={inputBaseClass}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="draft-date"
                className="block text-sm font-medium text-[var(--ink)]"
              >
                Date
              </label>
              <input
                id="draft-date"
                type="date"
                value={draft.date}
                onChange={(e) => updateDraftField('date', e.target.value)}
                className={`${inputBaseClass} num-tabular`}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="draft-currency"
                className="block text-sm font-medium text-[var(--ink)]"
              >
                Currency (3-letter ISO)
              </label>
              <input
                id="draft-currency"
                type="text"
                maxLength={3}
                value={draft.currency}
                onChange={(e) =>
                  updateDraftField('currency', e.target.value.toUpperCase())
                }
                placeholder="USD"
                className={`${inputBaseClass} num-tabular uppercase`}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="draft-category"
                className="block text-sm font-medium text-[var(--ink)]"
              >
                Category
              </label>
              <select
                id="draft-category"
                value={draft.category}
                onChange={(e) =>
                  updateDraftField('category', e.target.value as ExpenseCategory)
                }
                className={inputBaseClass}
              >
                {EXPENSE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="draft-confidence"
                className="block text-sm font-medium text-[var(--ink)]"
              >
                Extraction confidence
              </label>
              <select
                id="draft-confidence"
                value={draft.confidence}
                onChange={(e) =>
                  updateDraftField(
                    'confidence',
                    e.target.value as ConfidenceLevel,
                  )
                }
                className={inputBaseClass}
              >
                <option value="high">high</option>
                <option value="medium">medium</option>
                <option value="low">low</option>
              </select>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[var(--ink)]">
                Line items ({draft.items.length})
              </h3>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={addItemRow}
                  className="min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface-muted)] px-3 py-2 text-xs sm:text-sm font-medium text-[var(--ink)] hover:bg-[var(--border)] transition-colors duration-150"
                >
                  Add item
                </button>
                <button
                  type="button"
                  onClick={sumItemsIntoTotal}
                  className="min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] px-3 py-2 text-xs sm:text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors duration-150"
                >
                  Match items subtotal
                </button>
              </div>
            </div>

            {draft.items.length === 0 ? (
              <p className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2.5 text-sm text-[var(--ink-muted)]">
                No line items listed. Click Add item to break down this receipt.
              </p>
            ) : (
              <div className="space-y-2.5">
                {draft.items.map((item, idx) => (
                  <div
                    key={`item-${idx}`}
                    className="grid grid-cols-2 sm:grid-cols-[minmax(0,1fr)_72px_105px_96px_auto] gap-2 items-end rounded-[6px] border border-[var(--border)] bg-[var(--surface-muted)] p-2.5"
                  >
                    <div className="col-span-2 sm:col-span-1 space-y-1">
                      <label
                        htmlFor={`item-name-${idx}`}
                        className="block text-xs font-medium text-[var(--ink-muted)]"
                      >
                        Item name
                      </label>
                      <input
                        id={`item-name-${idx}`}
                        type="text"
                        value={item.name}
                        onChange={(e) => updateItem(idx, 'name', e.target.value)}
                        placeholder="Item description"
                        className={inputBaseClass}
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor={`item-qty-${idx}`}
                        className="block text-xs font-medium text-[var(--ink-muted)]"
                      >
                        Qty
                      </label>
                      <input
                        id={`item-qty-${idx}`}
                        type="number"
                        min={1}
                        step={1}
                        value={item.qty === 0 ? '' : item.qty}
                        onChange={(e) => updateItem(idx, 'qty', e.target.value)}
                        className={`${inputBaseClass} num-tabular`}
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor={`item-price-${idx}`}
                        className="block text-xs font-medium text-[var(--ink-muted)]"
                      >
                        Unit price
                      </label>
                      <input
                        id={`item-price-${idx}`}
                        type="number"
                        min={0}
                        step="0.01"
                        value={item.price}
                        onChange={(e) =>
                          updateItem(idx, 'price', e.target.value)
                        }
                        className={`${inputBaseClass} num-tabular`}
                      />
                    </div>

                    <div className="space-y-1">
                      <span className="block text-xs font-medium text-[var(--ink-muted)]">
                        Line total
                      </span>
                      <p className="min-h-[44px] flex items-center num-tabular text-sm font-semibold text-[var(--ink)]">
                        {draft.currency || 'USD'} {calculateLineTotal(item).toFixed(2)}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => removeItemRow(idx)}
                      aria-label={`Remove item ${item.name || idx + 1}`}
                      className="min-h-[44px] justify-self-end sm:justify-self-auto rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] px-3 py-2 text-xs sm:text-sm font-medium text-[var(--ink)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-ink)] transition-colors duration-150"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="ledger-rule-top pt-4 space-y-3">
            <div className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-muted)] px-3.5 py-2.5 text-sm space-y-1 num-tabular">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--ink-muted)]">Items subtotal</span>
                <span className="font-medium text-[var(--ink)]">
                  {draft.currency || 'USD'} {itemsSubtotal.toFixed(2)}
                </span>
              </div>
              {Math.abs(totalAdjustment) >= 0.01 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--ink-muted)]">
                    Tax / fees / discount
                  </span>
                  <span className="font-medium text-[var(--ink)]">
                    {totalAdjustment > 0 ? '+' : '-'}
                    {draft.currency || 'USD'} {Math.abs(totalAdjustment).toFixed(2)}
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1.5 w-full sm:w-48">
              <label
                htmlFor="draft-total"
                className="block text-sm font-semibold text-[var(--ink)]"
              >
                Grand total
              </label>
              <input
                id="draft-total"
                type="number"
                min={0}
                step="0.01"
                value={draft.total}
                onChange={(e) =>
                  updateDraftField(
                    'total',
                    e.target.value === '' ? 0 : Number(e.target.value),
                  )
                }
                className={`${inputBaseClass} num-tabular font-semibold`}
              />
            </div>

            <div className="text-right">
              <p className="text-xs uppercase tracking-wider text-[var(--ink-muted)]">
                Formatted total
              </p>
              <p className="num-tabular text-2xl font-semibold text-[var(--ink)]">
                {draft.currency || 'USD'} {Number(draft.total || 0).toFixed(2)}
              </p>
            </div>
            </div>
          </div>

          <details className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2">
            <summary className="min-h-[44px] flex items-center text-sm font-medium text-[var(--ink)]">
              Inspect validated JSON
            </summary>
            <pre className="num-tabular mt-2 max-w-full overflow-x-auto rounded-[6px] border border-[var(--border)] bg-[var(--surface)] p-3 text-xs text-[var(--ink)]">
              {JSON.stringify(draft, null, 2)}
            </pre>
          </details>

          {(draftValidationError || saveError) && (
            <div
              role="alert"
              className="rounded-[6px] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-sm font-medium text-[var(--danger-ink)]"
            >
              Error: {draftValidationError ?? saveError}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={isSaving}
              className="min-h-[44px] rounded-[6px] bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-60 transition-colors duration-150"
            >
              {isSaving
                ? 'Saving...'
                : draft.id
                  ? 'Update Expense'
                  : 'Save to Ledger'}
            </button>

            <button
              type="button"
              disabled={isSaving}
              onClick={onCancelDraft}
              className="min-h-[44px] rounded-[6px] border border-[var(--border-control)] bg-[var(--surface)] px-4 py-2.5 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] disabled:opacity-60 transition-colors duration-150"
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="rounded-[10px] border border-dashed border-[var(--border-control)] bg-[var(--surface-muted)] px-4 py-5 text-sm text-[var(--ink-muted)]">
          Ready when you are. Scan a receipt above or click Manual Entry to
          inspect and edit the structured JSON slip before saving.
        </div>
      )}
    </section>
  );
}
