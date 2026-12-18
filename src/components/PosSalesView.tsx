import React, { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  FileText,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { UI_STRINGS } from '../i18n/strings';
import {
  createOrFinaliseSaleAtomic,
  updateLead,
  voidFinalisedSaleAtomic,
  type ActorContext,
} from '../services/ubosService';
import {
  INDIAN_STATES,
  ROLE_PERMISSIONS,
  type CatalogueItem,
  type Customer,
  type Lead,
  type Order,
  type PaymentMethod,
  type RoleKey,
  type Sale,
  type Tenant,
} from '../types/ubos';
import {
  calculateSaleTotals,
  formatDateTimeIST,
  formatINR,
  makeId,
  paiseToRupees,
} from '../utils/format';

interface PosSalesViewProps {
  mode: 'pos' | 'sales';
  tenant: Tenant;
  actor: ActorContext;
  role: RoleKey;
  customers: Customer[];
  catalogue: CatalogueItem[];
  sales: Sale[];
  prefillOrder?: Order | null;
  onClearPrefillOrder?: () => void;
  prefillLead?: Lead | null;
  onClearPrefillLead?: () => void;
  onRefresh: () => Promise<void>;
  onSwitchMode: (mode: 'pos' | 'sales') => void;
}

interface DraftLine {
  uid: string;
  itemType: 'PRODUCT' | 'SERVICE' | 'MANUAL';
  itemId: string;
  name: string;
  hsnSac: string;
  unit: string;
  quantity: number;
  unitPriceRupees: number;
  costPricePaise: number;
  taxRatePercent: number;
  lineDiscountRupees: number;
  isStockItem: boolean;
  availableStock: number;
}

interface SplitPaymentRow {
  uid: string;
  method: PaymentMethod;
  amountRupees: string;
  referenceNote: string;
}

export const PosSalesView: React.FC<PosSalesViewProps> = ({
  mode,
  tenant,
  actor,
  role,
  customers,
  catalogue,
  sales,
  prefillOrder,
  onClearPrefillOrder,
  prefillLead,
  onClearPrefillLead,
  onRefresh,
  onSwitchMode,
}) => {
  const perms = ROLE_PERMISSIONS[role];
  const tz = tenant.timezone || 'Asia/Kolkata';

  // POS builder state
  const [idempotencyKey, setIdempotencyKey] = useState(() => makeId('idem'));
  const [customerId, setCustomerId] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [placeOfSupplyState, setPlaceOfSupplyState] = useState(tenant.addressState || 'Maharashtra');
  const [itemSearch, setItemSearch] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [discountType, setDiscountType] = useState<'AMOUNT' | 'PERCENT'>('AMOUNT');
  const [discountValue, setDiscountValue] = useState('0');
  const [overrideNegativeStock, setOverrideNegativeStock] = useState(false);
  const [paymentRows, setPaymentRows] = useState<SplitPaymentRow[]>([
    { uid: 'p1', method: 'CASH', amountRupees: '', referenceNote: '' },
  ]);
  const [linkedOrderId, setLinkedOrderId] = useState('');
  const [linkedLeadId, setLinkedLeadId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [posError, setPosError] = useState<string | null>(null);
  const [lastCreatedSale, setLastCreatedSale] = useState<Sale | null>(null);

  // Manual line modal
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualPrice, setManualPrice] = useState('');
  const [manualQty, setManualQty] = useState('1');
  const [manualTax, setManualTax] = useState('0');

  // Sales list & invoice modal state
  const [salesSearch, setSalesSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'FINALISED' | 'DRAFT' | 'VOIDED'>('ALL');
  const [viewingInvoice, setViewingInvoice] = useState<Sale | null>(null);
  const [voidingSale, setVoidingSale] = useState<Sale | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidingBusy, setVoidingBusy] = useState(false);
  const [voidError, setVoidError] = useState<string | null>(null);

  useEffect(() => {
    if (prefillOrder) {
      setCustomerId(prefillOrder.customerId || '');
      setIsAnonymous(!prefillOrder.customerId);
      setLinkedOrderId(prefillOrder.id);
      const matchedItem = prefillOrder.serviceId ? catalogue.find((c) => c.id === prefillOrder.serviceId && c.active) : null;
      if (matchedItem) {
        setLines([
          {
            uid: makeId('ln'),
            itemType: matchedItem.itemType,
            itemId: matchedItem.id,
            name: matchedItem.name,
            hsnSac: matchedItem.hsnSac,
            unit: matchedItem.unit,
            quantity: 1,
            unitPriceRupees: paiseToRupees(matchedItem.sellingPricePaise),
            costPricePaise: matchedItem.costPricePaise,
            taxRatePercent: matchedItem.taxRateBps / 100,
            lineDiscountRupees: 0,
            isStockItem: matchedItem.isStockItem,
            availableStock: matchedItem.quantityOnHand,
          },
        ]);
      } else if (prefillOrder.estimatePaise > 0) {
        setLines([
          {
            uid: makeId('ln'),
            itemType: 'MANUAL',
            itemId: 'manual',
            name: `${prefillOrder.orderRef}: ${prefillOrder.complaint || prefillOrder.serviceName || 'Service Work'}`,
            hsnSac: '9987',
            unit: 'job',
            quantity: 1,
            unitPriceRupees: paiseToRupees(prefillOrder.estimatePaise),
            costPricePaise: 0,
            taxRatePercent: tenant.gstRegistered ? 18 : 0,
            lineDiscountRupees: 0,
            isStockItem: false,
            availableStock: 0,
          },
        ]);
      }
      onClearPrefillOrder?.();
    }
  }, [prefillOrder, catalogue, tenant.gstRegistered, onClearPrefillOrder]);

  useEffect(() => {
    if (prefillLead) {
      setCustomerId(prefillLead.customerId || '');
      setIsAnonymous(!prefillLead.customerId);
      setLinkedLeadId(prefillLead.id);
      setLines([
        {
          uid: makeId('ln'),
          itemType: 'MANUAL',
          itemId: 'manual',
          name: `${prefillLead.leadRef}: ${prefillLead.problemSummary || prefillLead.customerName}`.slice(0, 120),
          hsnSac: '',
          unit: 'job',
          quantity: 1,
          unitPriceRupees: paiseToRupees(prefillLead.estimatedValuePaise || 0),
          costPricePaise: 0,
          taxRatePercent: tenant.gstRegistered ? 18 : 0,
          lineDiscountRupees: 0,
          isStockItem: false,
          availableStock: 0,
        },
      ]);
      onClearPrefillLead?.();
    }
  }, [prefillLead, tenant.gstRegistered, onClearPrefillLead]);

  const activeCatalogue = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    return catalogue.filter((c) => {
      if (!c.active) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.sku.toLowerCase().includes(q) ||
        c.barcode.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q)
      );
    });
  }, [catalogue, itemSearch]);

  const selectedCustomer = customers.find((c) => c.id === customerId) || null;

  useEffect(() => {
    if (selectedCustomer?.state) {
      setPlaceOfSupplyState(selectedCustomer.state);
    }
  }, [selectedCustomer]);

  const computedTotals = useMemo(() => {
    return calculateSaleTotals({
      rawItems: lines.map((l) => ({
        itemType: l.itemType,
        itemId: l.itemId,
        name: l.name,
        hsnSac: l.hsnSac,
        unit: l.unit,
        quantity: l.quantity,
        unitPricePaise: Math.round(l.unitPriceRupees * 100),
        costPricePaise: l.costPricePaise,
        lineDiscountPaise: Math.round(l.lineDiscountRupees * 100),
        taxRateBps: Math.round(l.taxRatePercent * 100),
        isStockItem: l.isStockItem,
      })),
      discountType,
      discountValue: parseFloat(discountValue) || 0,
      gstRegistered: tenant.gstRegistered,
      tenantState: tenant.addressState,
      placeOfSupplyState,
    });
  }, [lines, discountType, discountValue, tenant.gstRegistered, tenant.addressState, placeOfSupplyState]);

  const totalPaymentEnteredPaise = useMemo(() => {
    return paymentRows.reduce((sum, p) => sum + Math.round((parseFloat(p.amountRupees) || 0) * 100), 0);
  }, [paymentRows]);

  const addCatalogueLine = (item: CatalogueItem) => {
    setPosError(null);
    setLines((prev) => {
      const existingIdx = prev.findIndex((l) => l.itemId === item.id && l.itemType === item.itemType);
      if (existingIdx >= 0) {
        const updated = [...prev];
        updated[existingIdx] = { ...updated[existingIdx], quantity: updated[existingIdx].quantity + 1 };
        return updated;
      }
      return [
        ...prev,
        {
          uid: makeId('ln'),
          itemType: item.itemType,
          itemId: item.id,
          name: item.name,
          hsnSac: item.hsnSac,
          unit: item.unit,
          quantity: 1,
          unitPriceRupees: paiseToRupees(item.sellingPricePaise),
          costPricePaise: item.costPricePaise,
          taxRatePercent: item.taxRateBps / 100,
          lineDiscountRupees: 0,
          isStockItem: item.isStockItem,
          availableStock: item.quantityOnHand,
        },
      ];
    });
  };

  const handleAddManualLine = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualName.trim()) return;
    setLines((prev) => [
      ...prev,
      {
        uid: makeId('ln'),
        itemType: 'MANUAL',
        itemId: 'manual',
        name: manualName.trim(),
        hsnSac: '',
        unit: 'unit',
        quantity: Math.max(1, parseFloat(manualQty) || 1),
        unitPriceRupees: Math.max(0, parseFloat(manualPrice) || 0),
        costPricePaise: 0,
        taxRatePercent: Math.max(0, parseFloat(manualTax) || 0),
        lineDiscountRupees: 0,
        isStockItem: false,
        availableStock: 0,
      },
    ]);
    setManualName('');
    setManualPrice('');
    setManualQty('1');
    setManualTax('0');
    setShowManualModal(false);
  };

  const handleFillFullPayment = () => {
    const fullRupees = paiseToRupees(computedTotals.grandTotalPaise).toFixed(2);
    setPaymentRows([{ uid: 'p1', method: paymentRows[0]?.method || 'CASH', amountRupees: fullRupees, referenceNote: '' }]);
  };

  const handleCheckout = async (finaliseNow: boolean) => {
    setPosError(null);
    if (lines.length === 0) {
      setPosError('Add at least one item to the sale.');
      return;
    }
    const maxDiscPct = perms.maxDiscountPercent;
    if (computedTotals.subtotalPaise > 0) {
      const effectiveDiscPct = (computedTotals.discountTotalPaise / computedTotals.subtotalPaise) * 100;
      if (effectiveDiscPct > maxDiscPct + 0.01) {
        setPosError(`Your role (${role}) allows a maximum discount of ${maxDiscPct}%. Reduce the discount or ask a Manager/Owner.`);
        return;
      }
    }

    setSubmitting(true);
    try {
      const sale = await createOrFinaliseSaleAtomic({
        tenantId: tenant.id,
        actor,
        idempotencyKey,
        customerId: isAnonymous ? '' : customerId,
        isAnonymous,
        finaliseNow,
        lines: lines.map((l) => ({
          itemType: l.itemType,
          itemId: l.itemId,
          name: l.name,
          quantity: l.quantity,
          unitPriceRupees: l.unitPriceRupees,
          taxRatePercent: l.taxRatePercent,
          lineDiscountRupees: l.lineDiscountRupees,
        })),
        discountType,
        discountValue: parseFloat(discountValue) || 0,
        placeOfSupplyState,
        payments: paymentRows.map((p) => ({
          method: p.method,
          amountRupees: parseFloat(p.amountRupees) || 0,
          referenceNote: p.referenceNote,
        })),
        linkedOrderId,
        overrideNegativeStock,
      });
      if (linkedLeadId) {
        await updateLead(tenant.id, linkedLeadId, {
          stage: 'CONVERTED',
          linkedSaleId: sale.id,
        });
      }
      setLastCreatedSale(sale);
      setLines([]);
      setDiscountValue('0');
      setPaymentRows([{ uid: makeId('p'), method: 'CASH', amountRupees: '', referenceNote: '' }]);
      setLinkedOrderId('');
      setLinkedLeadId('');
      setIdempotencyKey(makeId('idem'));
      await onRefresh();
    } catch (err) {
      setPosError(err instanceof Error ? err.message : 'Checkout failed. You can safely retry without creating a duplicate.');
    } finally {
      setSubmitting(false);
    }
  };

  const filteredSales = useMemo(() => {
    const q = salesSearch.trim().toLowerCase();
    return sales.filter((s) => {
      if (statusFilter !== 'ALL' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.saleRef.toLowerCase().includes(q) ||
        s.invoiceNumber.toLowerCase().includes(q) ||
        s.customerName.toLowerCase().includes(q)
      );
    });
  }, [sales, salesSearch, statusFilter]);

  const handleVoidSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidingSale) return;
    setVoidError(null);
    setVoidingBusy(true);
    try {
      await voidFinalisedSaleAtomic({
        tenantId: tenant.id,
        actor,
        saleId: voidingSale.id,
        reason: voidReason,
      });
      setVoidingSale(null);
      setVoidReason('');
      await onRefresh();
    } catch (err) {
      setVoidError(err instanceof Error ? err.message : 'Could not void invoice.');
    } finally {
      setVoidingBusy(false);
    }
  };

  if (mode === 'pos') {
    const estimatedDuePaise = Math.max(0, computedTotals.grandTotalPaise - totalPaymentEnteredPaise);

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">Point of Sale &amp; Billing</h2>
            <p className="text-xs text-slate-500">
              {tenant.gstRegistered
                ? `GST Mode (${tenant.gstin}) · Origin state: ${tenant.addressState}`
                : 'Non-GST Operational Billing · Totals in INR (₹)'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onSwitchMode('sales')}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
            >
              View Sales &amp; Invoices
            </button>
          </div>
        </div>

        {lastCreatedSale && (
          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-emerald-900">
              <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
              <div>
                <p className="text-sm font-semibold">
                  {lastCreatedSale.status === 'FINALISED'
                    ? `Invoice ${lastCreatedSale.invoiceNumber} finalised`
                    : `Draft ${lastCreatedSale.saleRef} saved`}
                </p>
                <p className="text-xs text-emerald-800 font-mono tabular-nums">
                  Total: {formatINR(lastCreatedSale.grandTotalPaise)} · Paid: {formatINR(lastCreatedSale.paidAmountPaise)} · Due: {formatINR(lastCreatedSale.dueAmountPaise)}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setViewingInvoice(lastCreatedSale)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-900 bg-white border border-emerald-300 rounded-lg hover:bg-emerald-100"
              >
                <Printer className="w-3.5 h-3.5" />
                View / Print Receipt
              </button>
              <button
                type="button"
                onClick={() => setLastCreatedSale(null)}
                className="p-1 text-emerald-700 hover:text-emerald-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Catalogue Picker */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={itemSearch}
                  onChange={(e) => setItemSearch(e.target.value)}
                  placeholder="Search active products or services..."
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <button
                type="button"
                onClick={() => setShowManualModal(true)}
                className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0"
              >
                + Manual Item
              </button>
            </div>

            <div className="divide-y divide-slate-100 max-h-[480px] overflow-y-auto">
              {activeCatalogue.length === 0 ? (
                <p className="text-xs text-slate-500 py-8 text-center">No active catalogue items match.</p>
              ) : (
                activeCatalogue.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => addCatalogueLine(item)}
                    className="w-full text-left py-2.5 px-2 hover:bg-slate-50 rounded-lg flex items-center justify-between gap-3 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{item.name}</p>
                      <p className="text-xs text-slate-500">
                        {item.itemType === 'PRODUCT' ? 'Product' : 'Service'} · {item.category}
                        {item.isStockItem && (
                          <span className={item.quantityOnHand <= 0 ? ' text-red-600 font-medium' : ''}>
                            {' '}· Stock: {item.quantityOnHand} {item.unit}
                          </span>
                        )}
                      </p>
                    </div>
                    <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums shrink-0">
                      {formatINR(item.sellingPricePaise)}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Right: Bill Cart & Payments */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            {posError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700" role="alert">
                {posError}
              </div>
            )}

            {/* Customer Selection */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-4 border-b border-slate-100">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-700">Customer *</label>
                  {tenant.allowWalkInSales && (
                    <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isAnonymous}
                        onChange={(e) => {
                          setIsAnonymous(e.target.checked);
                          if (e.target.checked) setCustomerId('');
                        }}
                        className="rounded border-slate-300"
                      />
                      Walk-in (anonymous)
                    </label>
                  )}
                </div>
                <select
                  disabled={isAnonymous}
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white disabled:bg-slate-100"
                >
                  <option value="">{isAnonymous ? 'Walk-in Customer' : 'Select customer...'}</option>
                  {customers
                    .filter((c) => c.status === 'active')
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.customerRef}){c.phone ? ` · ${c.phone}` : ''}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Place of Supply (State)</label>
                <select
                  value={placeOfSupplyState}
                  onChange={(e) => setPlaceOfSupplyState(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {INDIAN_STATES.map((s) => (
                    <option key={s.code} value={s.name}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Line Items Table */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-700">Bill Items ({lines.length})</h3>
              {lines.length === 0 ? (
                <div className="py-8 text-center border border-dashed border-slate-200 rounded-lg text-xs text-slate-500">
                  Select items from the left catalogue to build this invoice.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="text-left py-2 font-medium">Item</th>
                        <th className="text-right py-2 font-medium w-20">Qty</th>
                        <th className="text-right py-2 font-medium">Rate</th>
                        <th className="text-right py-2 font-medium w-20">Disc (₹)</th>
                        <th className="text-right py-2 font-medium">Tax</th>
                        <th className="text-right py-2 font-medium">Total</th>
                        <th className="w-8" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {lines.map((line, idx) => {
                        const calcLine = computedTotals.items[idx];
                        return (
                          <tr key={line.uid}>
                            <td className="py-2 pr-2">
                              <p className="font-medium text-slate-900">{line.name}</p>
                              {line.isStockItem && line.quantity > line.availableStock && (
                                <p className="text-[11px] text-red-600">
                                  Exceeds stock ({line.availableStock} {line.unit})
                                </p>
                              )}
                            </td>
                            <td className="py-2 text-right">
                              <input
                                type="number"
                                min="0.01"
                                step="1"
                                value={line.quantity}
                                onChange={(e) => {
                                  const q = Math.max(0.01, parseFloat(e.target.value) || 0);
                                  setLines((prev) => prev.map((p) => (p.uid === line.uid ? { ...p, quantity: q } : p)));
                                }}
                                className="w-16 px-2 py-1 text-right font-mono border border-slate-200 rounded"
                              />
                            </td>
                            <td className="py-2 text-right font-mono tabular-nums text-slate-700">
                              ₹{line.unitPriceRupees.toFixed(2)}
                            </td>
                            <td className="py-2 text-right">
                              <input
                                type="number"
                                min="0"
                                step="1"
                                value={line.lineDiscountRupees}
                                onChange={(e) => {
                                  const d = Math.max(0, parseFloat(e.target.value) || 0);
                                  setLines((prev) => prev.map((p) => (p.uid === line.uid ? { ...p, lineDiscountRupees: d } : p)));
                                }}
                                className="w-16 px-2 py-1 text-right font-mono border border-slate-200 rounded"
                              />
                            </td>
                            <td className="py-2 text-right font-mono tabular-nums text-slate-500">
                              {tenant.gstRegistered ? `${line.taxRatePercent}%` : '—'}
                            </td>
                            <td className="py-2 text-right font-mono tabular-nums font-medium text-slate-900">
                              {calcLine ? formatINR(calcLine.lineTotalPaise) : '—'}
                            </td>
                            <td className="py-2 text-right">
                              <button
                                type="button"
                                onClick={() => setLines((prev) => prev.filter((p) => p.uid !== line.uid))}
                                className="p-1 text-slate-400 hover:text-red-600"
                                aria-label="Remove item"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Discount & Summary Breakdown */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Bill Discount (Role max: {perms.maxDiscountPercent}%)
                  </label>
                  <div className="flex gap-2">
                    <select
                      value={discountType}
                      onChange={(e) => setDiscountType(e.target.value as 'AMOUNT' | 'PERCENT')}
                      className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="AMOUNT">₹ Amount</option>
                      <option value="PERCENT">% Percent</option>
                    </select>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={discountValue}
                      onChange={(e) => setDiscountValue(e.target.value)}
                      className="flex-1 px-3 py-1.5 text-sm font-mono border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>
                {tenant.allowNegativeStockOverride && (
                  <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={overrideNegativeStock}
                      onChange={(e) => setOverrideNegativeStock(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Override negative stock check (tenant policy enabled)
                  </label>
                )}
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1.5 text-xs font-mono tabular-nums">
                <div className="flex justify-between text-slate-600">
                  <span className="font-sans">Subtotal</span>
                  <span>{formatINR(computedTotals.subtotalPaise)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span className="font-sans">Discount</span>
                  <span>-{formatINR(computedTotals.discountTotalPaise)}</span>
                </div>
                {tenant.gstRegistered && (
                  <>
                    <div className="flex justify-between text-slate-600">
                      <span className="font-sans">Taxable value</span>
                      <span>{formatINR(computedTotals.taxableTotalPaise)}</span>
                    </div>
                    {computedTotals.igstTotalPaise > 0 ? (
                      <div className="flex justify-between text-slate-600">
                        <span className="font-sans">IGST</span>
                        <span>{formatINR(computedTotals.igstTotalPaise)}</span>
                      </div>
                    ) : (
                      <>
                        <div className="flex justify-between text-slate-600">
                          <span className="font-sans">CGST</span>
                          <span>{formatINR(computedTotals.cgstTotalPaise)}</span>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span className="font-sans">SGST</span>
                          <span>{formatINR(computedTotals.sgstTotalPaise)}</span>
                        </div>
                      </>
                    )}
                  </>
                )}
                <div className="flex justify-between text-sm font-semibold text-slate-900 pt-1.5 border-t border-slate-200">
                  <span className="font-sans">Grand Total</span>
                  <span>{formatINR(computedTotals.grandTotalPaise)}</span>
                </div>
              </div>
            </div>

            {/* Split Payments Section */}
            <div className="space-y-2.5 pt-3 border-t border-slate-100">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-slate-700">Payment Recording</h3>
                  <p className="text-[11px] text-slate-500">{UI_STRINGS.labels.manualUpiNotice}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleFillFullPayment}
                    className="text-xs font-medium text-teal-700 hover:underline"
                  >
                    Mark Full Paid
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPaymentRows((prev) => [
                        ...prev,
                        { uid: makeId('p'), method: 'UPI', amountRupees: '', referenceNote: '' },
                      ])
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                  >
                    <Plus className="w-3 h-3" /> Split Method
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {paymentRows.map((row) => (
                  <div key={row.uid} className="grid grid-cols-12 gap-2 items-center">
                    <select
                      value={row.method}
                      onChange={(e) =>
                        setPaymentRows((prev) =>
                          prev.map((p) => (p.uid === row.uid ? { ...p, method: e.target.value as PaymentMethod } : p)),
                        )
                      }
                      className="col-span-4 px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="CASH">Cash</option>
                      <option value="UPI">UPI (Manual entry)</option>
                      <option value="CARD">Card</option>
                      <option value="BANK_TRANSFER">Bank Transfer</option>
                    </select>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="Amount ₹"
                      value={row.amountRupees}
                      onChange={(e) =>
                        setPaymentRows((prev) =>
                          prev.map((p) => (p.uid === row.uid ? { ...p, amountRupees: e.target.value } : p)),
                        )
                      }
                      className="col-span-3 px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg"
                    />
                    <input
                      type="text"
                      placeholder="Ref / UTR note (optional)"
                      value={row.referenceNote}
                      onChange={(e) =>
                        setPaymentRows((prev) =>
                          prev.map((p) => (p.uid === row.uid ? { ...p, referenceNote: e.target.value } : p)),
                        )
                      }
                      className="col-span-4 px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                    />
                    {paymentRows.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setPaymentRows((prev) => prev.filter((p) => p.uid !== row.uid))}
                        className="col-span-1 p-1 text-slate-400 hover:text-red-600"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs font-mono tabular-nums">
                <span className="text-slate-600">
                  Paying now: <strong className="text-slate-900">{formatINR(totalPaymentEnteredPaise)}</strong>
                </span>
                <span className={estimatedDuePaise > 0 ? 'text-amber-700 font-semibold' : 'text-emerald-700 font-semibold'}>
                  Balance Due: {formatINR(estimatedDuePaise)}
                </span>
              </div>
            </div>

            {/* Submit Actions */}
            <div className="flex flex-wrap items-center justify-end gap-3 pt-3 border-t border-slate-100">
              <button
                type="button"
                disabled={submitting || lines.length === 0}
                onClick={() => handleCheckout(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50"
              >
                Save as Draft
              </button>
              <button
                type="button"
                disabled={submitting || lines.length === 0 || !perms.finaliseSales}
                onClick={() => handleCheckout(true)}
                className="px-5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-50"
              >
                {submitting ? 'Finalising...' : 'Finalise Sale & Issue Invoice'}
              </button>
            </div>
          </div>
        </div>

        {/* Manual Item Modal */}
        {showManualModal && (
          <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">Add Manual Line Item</h3>
                <button type="button" onClick={() => setShowManualModal(false)} className="text-slate-400 hover:text-slate-700">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleAddManualLine} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Description *</label>
                  <input
                    type="text"
                    required
                    value={manualName}
                    onChange={(e) => setManualName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Qty</label>
                    <input
                      type="number"
                      min="0.01"
                      step="1"
                      value={manualQty}
                      onChange={(e) => setManualQty(e.target.value)}
                      className="w-full px-2.5 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Rate (₹)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      value={manualPrice}
                      onChange={(e) => setManualPrice(e.target.value)}
                      className="w-full px-2.5 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Tax %</label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={manualTax}
                      onChange={(e) => setManualTax(e.target.value)}
                      className="w-full px-2.5 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setShowManualModal(false)} className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg">
                    Cancel
                  </button>
                  <button type="submit" className="px-3.5 py-1.5 text-xs font-medium text-white bg-teal-700 rounded-lg">
                    Add to Bill
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {viewingInvoice && <InvoiceModal tenant={tenant} sale={viewingInvoice} onClose={() => setViewingInvoice(null)} />}
      </div>
    );
  }

  // Sales & Invoices History View
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={salesSearch}
              onChange={(e) => setSalesSearch(e.target.value)}
              placeholder="Search invoice #, sale ref, or customer..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
            />
          </div>
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
            {(['ALL', 'FINALISED', 'DRAFT', 'VOIDED'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                  statusFilter === st ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {perms.createSales && (
          <button
            type="button"
            onClick={() => onSwitchMode('pos')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            New Sale
          </button>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filteredSales.length === 0 ? (
          <div className="py-12 px-4 text-center">
            <FileText className="w-6 h-6 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-700">No sales or invoices found</p>
            <p className="text-xs text-slate-500 mt-1">Create a new bill from POS to generate invoices and track dues.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                  <th className="text-left px-4 py-2.5 font-medium">Invoice / Ref</th>
                  <th className="text-left px-4 py-2.5 font-medium">Customer</th>
                  <th className="text-left px-4 py-2.5 font-medium">Date</th>
                  <th className="text-left px-4 py-2.5 font-medium">Status</th>
                  <th className="text-right px-4 py-2.5 font-medium">Total</th>
                  <th className="text-right px-4 py-2.5 font-medium">Customer due</th>
                  <th className="text-right px-4 py-2.5 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSales.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <p className="font-mono font-medium text-slate-900">{s.invoiceNumber || s.saleRef}</p>
                      <p className="text-xs text-slate-500">{s.items.length} item(s)</p>
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-800">{s.customerName}</td>
                    <td className="px-4 py-3 text-xs text-slate-500 font-mono">
                      {formatDateTimeIST(s.finalisedAt || s.createdAt, tz)}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className={s.status === 'VOIDED' ? 'text-red-700 font-medium' : s.status === 'FINALISED' ? 'text-emerald-700 font-medium' : 'text-slate-600'}>
                        {s.status}
                      </span>
                      <span className="text-slate-400"> · {s.paymentStatus}</span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-slate-900">
                      {formatINR(s.grandTotalPaise)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      <span className={s.dueAmountPaise > 0 ? 'text-amber-700 font-semibold' : 'text-slate-500'}>
                        {formatINR(s.dueAmountPaise)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => setViewingInvoice(s)}
                          className="text-teal-700 font-medium hover:underline"
                        >
                          Receipt
                        </button>
                        {s.status === 'FINALISED' && perms.voidSales && (
                          <button
                            type="button"
                            onClick={() => {
                              setVoidingSale(s);
                              setVoidReason('');
                              setVoidError(null);
                            }}
                            className="text-red-700 hover:underline inline-flex items-center gap-1"
                          >
                            <Ban className="w-3 h-3" /> Void
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {viewingInvoice && <InvoiceModal tenant={tenant} sale={viewingInvoice} onClose={() => setViewingInvoice(null)} />}

      {voidingSale && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <h3 className="font-display text-base font-semibold text-slate-900">
              Void &amp; Issue Credit Note ({voidingSale.invoiceNumber})
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Finalised invoices are immutable. Voiding creates a linked credit note, restores stocked items to inventory, and reduces unpaid customer dues.
            </p>
            {voidError && (
              <div className="p-2.5 rounded bg-red-50 border border-red-200 text-xs text-red-700">{voidError}</div>
            )}
            <form onSubmit={handleVoidSale} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Reason for void / credit note *</label>
                <input
                  type="text"
                  required
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  placeholder="e.g. Customer returned damaged goods"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setVoidingSale(null)}
                  className="px-3.5 py-2 text-xs font-medium border border-slate-200 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={voidingBusy}
                  className="px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-lg disabled:opacity-50"
                >
                  {voidingBusy ? 'Processing...' : 'Confirm Void & Credit Note'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

const InvoiceModal: React.FC<{ tenant: Tenant; sale: Sale; onClose: () => void }> = ({ tenant, sale, onClose }) => {
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-6 sm:p-8 space-y-5 max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 no-print">
          <span className="text-xs font-medium text-slate-500">
            {tenant.gstRegistered ? 'Tax Invoice Preview' : 'Operational Receipt Preview'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
            >
              <Printer className="w-3.5 h-3.5" />
              Print / Save PDF
            </button>
            <button type="button" onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-700">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="border border-slate-200 rounded-lg p-6 space-y-5">
          <div className="flex flex-wrap justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <h2 className="font-display text-xl font-bold text-slate-900">{tenant.name}</h2>
              {tenant.legalName && tenant.legalName !== tenant.name && (
                <p className="text-xs text-slate-500">{tenant.legalName}</p>
              )}
              <p className="text-xs text-slate-600 mt-1">
                {[tenant.addressLine1, tenant.addressCity, tenant.addressState, tenant.addressPin].filter(Boolean).join(', ')}
              </p>
              {tenant.phone && <p className="text-xs text-slate-600">Phone: {tenant.phone}</p>}
              {tenant.gstRegistered && tenant.gstin && (
                <p className="text-xs font-mono font-medium text-slate-800 mt-1">GSTIN: {tenant.gstin}</p>
              )}
            </div>
            <div className="text-right">
              <p className="text-sm font-semibold text-slate-900">
                {tenant.gstRegistered ? 'TAX INVOICE' : 'SALES RECEIPT'}
              </p>
              <p className="font-mono text-base font-bold text-slate-900 mt-0.5">
                {sale.invoiceNumber || sale.saleRef}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Date: {formatDateTimeIST(sale.finalisedAt || sale.createdAt, tenant.timezone)}
              </p>
              <p className="text-xs text-slate-500">Status: {sale.status} · {sale.paymentStatus}</p>
            </div>
          </div>

          <div className="flex flex-wrap justify-between gap-4 text-xs">
            <div>
              <p className="text-slate-400 font-medium">Billed To</p>
              <p className="text-sm font-semibold text-slate-900">{sale.customerName}</p>
              <p className="text-slate-500">Place of supply: {sale.placeOfSupplyState || tenant.addressState}</p>
            </div>
            {sale.creditNoteRef && (
              <div className="text-right">
                <p className="text-red-700 font-semibold">VOIDED · {sale.creditNoteRef}</p>
                <p className="text-slate-500">{sale.voidReason}</p>
              </div>
            )}
          </div>

          <table className="w-full text-xs">
            <thead>
              <tr className="border-y border-slate-200 text-slate-500">
                <th className="text-left py-2 font-medium">Item / HSN</th>
                <th className="text-right py-2 font-medium">Qty</th>
                <th className="text-right py-2 font-medium">Rate</th>
                <th className="text-right py-2 font-medium">Tax</th>
                <th className="text-right py-2 font-medium">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
              {sale.items.map((it, i) => (
                <tr key={i}>
                  <td className="py-2 font-sans">
                    <p className="text-slate-900 font-medium">{it.name}</p>
                    {it.hsnSac && <p className="text-[11px] text-slate-400 font-mono">HSN/SAC: {it.hsnSac}</p>}
                  </td>
                  <td className="py-2 text-right">{it.quantity} {it.unit}</td>
                  <td className="py-2 text-right">{formatINR(it.unitPricePaise)}</td>
                  <td className="py-2 text-right">{tenant.gstRegistered ? formatINR(it.taxAmountPaise) : '—'}</td>
                  <td className="py-2 text-right font-medium text-slate-900">{formatINR(it.lineTotalPaise)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="flex justify-end pt-3 border-t border-slate-200">
            <div className="w-64 space-y-1 text-xs font-mono tabular-nums">
              <div className="flex justify-between text-slate-600">
                <span className="font-sans">Subtotal</span>
                <span>{formatINR(sale.subtotalPaise)}</span>
              </div>
              {sale.discountTotalPaise > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span className="font-sans">Discount</span>
                  <span>-{formatINR(sale.discountTotalPaise)}</span>
                </div>
              )}
              {tenant.gstRegistered && (
                <>
                  {sale.igstTotalPaise > 0 ? (
                    <div className="flex justify-between text-slate-600">
                      <span className="font-sans">IGST</span>
                      <span>{formatINR(sale.igstTotalPaise)}</span>
                    </div>
                  ) : (
                    <>
                      <div className="flex justify-between text-slate-600">
                        <span className="font-sans">CGST</span>
                        <span>{formatINR(sale.cgstTotalPaise)}</span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span className="font-sans">SGST</span>
                        <span>{formatINR(sale.sgstTotalPaise)}</span>
                      </div>
                    </>
                  )}
                </>
              )}
              <div className="flex justify-between text-sm font-bold text-slate-900 pt-1.5 border-t border-slate-200">
                <span className="font-sans">Grand Total</span>
                <span>{formatINR(sale.grandTotalPaise)}</span>
              </div>
              <div className="flex justify-between text-emerald-700">
                <span className="font-sans">Paid</span>
                <span>{formatINR(sale.paidAmountPaise)}</span>
              </div>
              <div className="flex justify-between text-amber-700 font-semibold">
                <span className="font-sans">Balance Due</span>
                <span>{formatINR(sale.dueAmountPaise)}</span>
              </div>
            </div>
          </div>

          <p className="text-[11px] text-slate-400 pt-3 border-t border-slate-100">
            {tenant.gstRegistered
              ? 'Operational GST invoice generated per tenant tax configuration. Verify statutory compliance before tax filing.'
              : 'Operational business receipt (tenant is not configured as GST-registered).'}
          </p>
        </div>
      </div>
    </div>
  );
};
