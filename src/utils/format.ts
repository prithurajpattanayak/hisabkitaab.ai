import type { Timestamp } from 'firebase/firestore';
import type { SaleLineItem } from '../types/ubos';

/**
 * BR-020: Fixed-precision integer arithmetic in paise (1 INR = 100 paise)
 * with explicit half-up rounding policy.
 */
export function rupeesToPaise(rupees: number | string): number {
  const num = typeof rupees === 'string' ? parseFloat(rupees) : rupees;
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function paiseToRupees(paise: number): number {
  return Math.round(paise) / 100;
}

export function formatINR(paise: number): string {
  const rupees = paiseToRupees(paise);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}

export function formatINRCompact(paise: number): string {
  const rupees = paiseToRupees(paise);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(rupees);
}

export function toDateObj(val: Timestamp | Date | string | number | undefined | null): Date | null {
  if (!val) return null;
  if (val instanceof Date) return val;
  if (typeof val === 'string' || typeof val === 'number') {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof val === 'object' && 'toDate' in val && typeof val.toDate === 'function') {
    return val.toDate();
  }
  return null;
}

/**
 * BR-004 & BR-005: Render stored UTC timestamps in tenant timezone (Asia/Kolkata)
 * and DD-MM-YYYY format by default.
 */
export function formatDateIST(val: Timestamp | Date | string | number | undefined | null, timezone = 'Asia/Kolkata'): string {
  const d = toDateObj(val);
  if (!d) return '—';
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).formatToParts(d);
    const day = parts.find((p) => p.type === 'day')?.value ?? '01';
    const month = parts.find((p) => p.type === 'month')?.value ?? '01';
    const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
    return `${day}-${month}-${year}`;
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

export function formatDateTimeIST(val: Timestamp | Date | string | number | undefined | null, timezone = 'Asia/Kolkata'): string {
  const d = toDateObj(val);
  if (!d) return '—';
  try {
    const dateStr = formatDateIST(d, timezone);
    const timeStr = new Intl.DateTimeFormat('en-IN', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(d);
    return `${dateStr}, ${timeStr}`;
  } catch {
    return d.toISOString();
  }
}

export function getISTDateKey(val: Timestamp | Date | string | number | undefined | null, timezone = 'Asia/Kolkata'): string {
  const d = toDateObj(val);
  if (!d) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(d);
    const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
    const m = parts.find((p) => p.type === 'month')?.value ?? '01';
    const day = parts.find((p) => p.type === 'day')?.value ?? '01';
    return `${y}-${m}-${day}`;
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

export function normalizeIndianPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  if (digits.startsWith('0') && digits.length === 11) return `+91${digits.slice(1)}`;
  return raw.trim();
}

export interface CalculatedSaleTotals {
  items: SaleLineItem[];
  subtotalPaise: number;
  discountTotalPaise: number;
  taxableTotalPaise: number;
  cgstTotalPaise: number;
  sgstTotalPaise: number;
  igstTotalPaise: number;
  taxTotalPaise: number;
  grandTotalPaise: number;
}

export function calculateSaleTotals(params: {
  rawItems: Array<{
    itemType: 'PRODUCT' | 'SERVICE' | 'MANUAL';
    itemId: string;
    name: string;
    hsnSac: string;
    unit: string;
    quantity: number;
    unitPricePaise: number;
    costPricePaise: number;
    lineDiscountPaise: number;
    taxRateBps: number;
    isStockItem: boolean;
  }>;
  discountType: 'AMOUNT' | 'PERCENT';
  discountValue: number;
  gstRegistered: boolean;
  tenantState: string;
  placeOfSupplyState: string;
}): CalculatedSaleTotals {
  const { rawItems, discountType, discountValue, gstRegistered, tenantState, placeOfSupplyState } = params;

  let subtotalPaise = 0;
  let lineDiscountSum = 0;

  const preparedLines = rawItems.map((line) => {
    const qty = Math.max(0.01, Number(line.quantity) || 0);
    const gross = Math.round(qty * Math.max(0, Math.round(line.unitPricePaise)));
    const lDisc = Math.min(gross, Math.max(0, Math.round(line.lineDiscountPaise)));
    subtotalPaise += gross;
    lineDiscountSum += lDisc;
    return {
      ...line,
      quantity: qty,
      grossPaise: gross,
      lineDiscountPaise: lDisc,
      netAfterLineDiscPaise: gross - lDisc,
    };
  });

  const netBeforeBillDisc = Math.max(0, subtotalPaise - lineDiscountSum);
  let billDiscountPaise = 0;
  if (discountType === 'PERCENT') {
    const pct = Math.min(100, Math.max(0, discountValue));
    billDiscountPaise = Math.round((netBeforeBillDisc * pct) / 100);
  } else {
    billDiscountPaise = Math.min(netBeforeBillDisc, Math.max(0, rupeesToPaise(discountValue)));
  }

  const isInterState =
    gstRegistered &&
    Boolean(placeOfSupplyState) &&
    Boolean(tenantState) &&
    placeOfSupplyState.trim().toLowerCase() !== tenantState.trim().toLowerCase();

  let taxableTotalPaise = 0;
  let cgstTotalPaise = 0;
  let sgstTotalPaise = 0;
  let igstTotalPaise = 0;

  // Allocate transaction discount proportionally across lines so tax rounding stays consistent (F-06)
  let allocatedBillDisc = 0;
  const items: SaleLineItem[] = preparedLines.map((line, idx) => {
    let lineBillDiscShare = 0;
    if (netBeforeBillDisc > 0 && billDiscountPaise > 0) {
      if (idx === preparedLines.length - 1) {
        lineBillDiscShare = billDiscountPaise - allocatedBillDisc;
      } else {
        lineBillDiscShare = Math.round((billDiscountPaise * line.netAfterLineDiscPaise) / netBeforeBillDisc);
        allocatedBillDisc += lineBillDiscShare;
      }
    }
    const taxablePaise = Math.max(0, line.netAfterLineDiscPaise - lineBillDiscShare);
    const effectiveRateBps = gstRegistered ? Math.max(0, Math.round(line.taxRateBps)) : 0;
    const taxAmountPaise = Math.round((taxablePaise * effectiveRateBps) / 10000);
    const lineTotalPaise = taxablePaise + taxAmountPaise;

    taxableTotalPaise += taxablePaise;
    if (gstRegistered && taxAmountPaise > 0) {
      if (isInterState) {
        igstTotalPaise += taxAmountPaise;
      } else {
        const half = Math.floor(taxAmountPaise / 2);
        cgstTotalPaise += half;
        sgstTotalPaise += taxAmountPaise - half;
      }
    }

    return {
      itemType: line.itemType,
      itemId: line.itemId,
      name: line.name,
      hsnSac: line.hsnSac,
      unit: line.unit,
      quantity: line.quantity,
      unitPricePaise: Math.round(line.unitPricePaise),
      costPricePaise: Math.round(line.costPricePaise),
      lineDiscountPaise: line.lineDiscountPaise,
      taxRateBps: effectiveRateBps,
      taxablePaise,
      taxAmountPaise,
      lineTotalPaise,
      isStockItem: line.isStockItem,
    };
  });

  const taxTotalPaise = cgstTotalPaise + sgstTotalPaise + igstTotalPaise;
  const discountTotalPaise = lineDiscountSum + billDiscountPaise;
  const grandTotalPaise = taxableTotalPaise + taxTotalPaise;

  return {
    items,
    subtotalPaise,
    discountTotalPaise,
    taxableTotalPaise,
    cgstTotalPaise,
    sgstTotalPaise,
    igstTotalPaise,
    taxTotalPaise,
    grandTotalPaise,
  };
}

export function exportToCsv(filename: string, headers: string[], rows: Array<Array<string | number>>): void {
  const escapeCell = (val: string | number) => {
    const s = String(val ?? '');
    if (/[",\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const time = Date.now().toString(36);
  return `${prefix}_${time}_${rand}`;
}
