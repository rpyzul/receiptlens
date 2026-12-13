import type { ReceiptItem } from '@/lib/receipt-constants';

export function roundCurrency(value: number): number {
  const safe = Number.isFinite(value) ? value : 0;
  return Number(safe.toFixed(2));
}

export function calculateLineTotal(
  item: Pick<ReceiptItem, 'qty' | 'price'>,
): number {
  const safeQty = Number.isFinite(item.qty) && item.qty > 0 ? item.qty : 0;
  const safePrice =
    Number.isFinite(item.price) && item.price >= 0 ? item.price : 0;
  return roundCurrency(safeQty * safePrice);
}

export function calculateItemsSubtotal(
  items: ReadonlyArray<Pick<ReceiptItem, 'qty' | 'price'>>,
): number {
  const sum = items.reduce((acc, item) => acc + calculateLineTotal(item), 0);
  return roundCurrency(sum);
}

export function calculateTotalAdjustment(
  total: number,
  items: ReadonlyArray<Pick<ReceiptItem, 'qty' | 'price'>>,
): number {
  const safeTotal = Number.isFinite(total) ? total : 0;
  return roundCurrency(safeTotal - calculateItemsSubtotal(items));
}

export function recalculateTotalOnItemsChange(params: {
  prevItems: ReadonlyArray<Pick<ReceiptItem, 'qty' | 'price'>>;
  nextItems: ReadonlyArray<Pick<ReceiptItem, 'qty' | 'price'>>;
  prevTotal: number;
}): number {
  if (params.nextItems.length === 0) {
    return 0;
  }

  const prevSubtotal = calculateItemsSubtotal(params.prevItems);
  const nextSubtotal = calculateItemsSubtotal(params.nextItems);
  const adjustment =
    params.prevItems.length > 0
      ? roundCurrency((Number.isFinite(params.prevTotal) ? params.prevTotal : 0) - prevSubtotal)
      : 0;

  return Math.max(0, roundCurrency(nextSubtotal + adjustment));
}
