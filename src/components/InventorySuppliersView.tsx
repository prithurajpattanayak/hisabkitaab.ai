import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  Building2,
  CheckCircle2,
  PackagePlus,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { UI_STRINGS } from '../i18n/strings';
import {
  createSupplier,
  recordStockMovementAtomic,
  type ActorContext,
} from '../services/ubosService';
import {
  ROLE_PERMISSIONS,
  type CatalogueItem,
  type RoleKey,
  type StockMovement,
  type Supplier,
  type Tenant,
} from '../types/ubos';
import { formatDateTimeIST, formatINR } from '../utils/format';

interface InventorySuppliersViewProps {
  tenant: Tenant;
  actor: ActorContext;
  role: RoleKey;
  catalogue: CatalogueItem[];
  suppliers: Supplier[];
  stockMovements: StockMovement[];
  onRefresh: () => Promise<void>;
  onNavigateToCatalogue: () => void;
}

const ADJUSTMENT_REASONS = [
  { code: 'COUNT_CORRECTION', label: 'Physical Stock Count Correction' },
  { code: 'DAMAGE', label: 'Damaged / Broken Goods' },
  { code: 'SHRINKAGE', label: 'Shrinkage / Loss' },
  { code: 'EXPIRY_WRITE_OFF', label: 'Expired Stock Write-off' },
  { code: 'OPENING_ADD', label: 'Opening Stock Addition' },
];

export const InventorySuppliersView: React.FC<InventorySuppliersViewProps> = ({
  tenant,
  actor,
  role,
  catalogue,
  suppliers,
  stockMovements,
  onRefresh,
  onNavigateToCatalogue,
}) => {
  const perms = ROLE_PERMISSIONS[role];
  const tz = tenant.timezone || 'Asia/Kolkata';

  const [tab, setTab] = useState<'stock' | 'movements' | 'suppliers'>('stock');
  const [search, setSearch] = useState('');
  const [onlyLowStock, setOnlyLowStock] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Receive Stock Modal
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [rcpProductId, setRcpProductId] = useState('');
  const [rcpSupplierId, setRcpSupplierId] = useState('');
  const [rcpQty, setRcpQty] = useState('');
  const [rcpCost, setRcpCost] = useState('');
  const [rcpNotes, setRcpNotes] = useState('');
  const [rcpSubmitting, setRcpSubmitting] = useState(false);
  const [rcpError, setRcpError] = useState<string | null>(null);

  // Stock Adjustment Modal
  const [showAdjustModal, setShowAdjustModal] = useState(false);
  const [adjProductId, setAdjProductId] = useState('');
  const [adjDirection, setAdjDirection] = useState<'ADD' | 'DEDUCT'>('ADD');
  const [adjQty, setAdjQty] = useState('');
  const [adjReason, setAdjReason] = useState(ADJUSTMENT_REASONS[0].code);
  const [adjNotes, setAdjNotes] = useState('');
  const [adjSubmitting, setAdjSubmitting] = useState(false);
  const [adjError, setAdjError] = useState<string | null>(null);

  // Add Supplier Modal
  const [showSupplierModal, setShowSupplierModal] = useState(false);
  const [supName, setSupName] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supEmail, setSupEmail] = useState('');
  const [supGstin, setSupGstin] = useState('');
  const [supAddress, setSupAddress] = useState('');
  const [supSubmitting, setSupSubmitting] = useState(false);
  const [supError, setSupError] = useState<string | null>(null);

  const stockItems = useMemo(
    () => catalogue.filter((c) => c.itemType === 'PRODUCT' && c.isStockItem),
    [catalogue],
  );

  const activeStockItems = useMemo(
    () => stockItems.filter((c) => c.active),
    [stockItems],
  );

  const lowStockItems = useMemo(
    () => activeStockItems.filter((c) => c.quantityOnHand <= c.reorderThreshold),
    [activeStockItems],
  );

  const totalStockValuePaise = useMemo(
    () =>
      activeStockItems.reduce(
        (acc, item) => acc + Math.max(0, item.quantityOnHand) * (item.costPricePaise || 0),
        0,
      ),
    [activeStockItems],
  );

  const filteredStock = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stockItems.filter((item) => {
      if (onlyLowStock && !(item.active && item.quantityOnHand <= item.reorderThreshold)) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [stockItems, search, onlyLowStock]);

  const filteredMovements = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return stockMovements;
    return stockMovements.filter(
      (m) =>
        m.productName.toLowerCase().includes(q) ||
        m.movementType.toLowerCase().includes(q) ||
        m.reasonCode.toLowerCase().includes(q) ||
        m.notes.toLowerCase().includes(q),
    );
  }, [stockMovements, search]);

  const filteredSuppliers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return suppliers;
    return suppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.contactName.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q),
    );
  }, [suppliers, search]);

  const openReceiveModal = (itemId = '') => {
    setRcpError(null);
    setRcpProductId(itemId);
    const found = stockItems.find((i) => i.id === itemId);
    setRcpCost(found ? String((found.costPricePaise || 0) / 100) : '');
    setRcpQty('');
    setRcpNotes('');
    setShowReceiptModal(true);
  };

  const openAdjustModal = (itemId = '') => {
    setAdjError(null);
    setAdjProductId(itemId);
    setAdjDirection('ADD');
    setAdjQty('');
    setAdjReason(ADJUSTMENT_REASONS[0].code);
    setAdjNotes('');
    setShowAdjustModal(true);
  };

  const handleSubmitReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    setRcpError(null);
    const qty = parseFloat(rcpQty);
    if (!rcpProductId) {
      setRcpError('Select a product.');
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      setRcpError('Quantity received must be greater than zero.');
      return;
    }
    setRcpSubmitting(true);
    try {
      await recordStockMovementAtomic({
        tenantId: tenant.id,
        actor,
        productId: rcpProductId,
        movementType: 'RECEIPT',
        quantityDelta: qty,
        unitCostRupees: rcpCost ? parseFloat(rcpCost) : undefined,
        reasonCode: 'PURCHASE_RECEIPT',
        notes: rcpNotes || 'Supplier stock delivery',
        supplierId: rcpSupplierId,
        sourceType: 'SUPPLIER_RECEIPT',
        sourceId: rcpSupplierId || rcpProductId,
      });
      await onRefresh();
      setShowReceiptModal(false);
      setFeedback({ type: 'success', text: 'Stock receipt recorded and on-hand balance updated.' });
    } catch (err) {
      setRcpError(err instanceof Error ? err.message : 'Unable to record stock receipt.');
    } finally {
      setRcpSubmitting(false);
    }
  };

  const handleSubmitAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdjError(null);
    const qty = parseFloat(adjQty);
    if (!adjProductId) {
      setAdjError('Select a product.');
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      setAdjError('Adjustment quantity must be greater than zero.');
      return;
    }
    if (!adjReason.trim()) {
      setAdjError('A reason code is mandatory for stock adjustments.');
      return;
    }
    const delta = adjDirection === 'ADD' ? qty : -qty;
    setAdjSubmitting(true);
    try {
      await recordStockMovementAtomic({
        tenantId: tenant.id,
        actor,
        productId: adjProductId,
        movementType: 'ADJUSTMENT',
        quantityDelta: delta,
        reasonCode: adjReason,
        notes: adjNotes || 'Authorised manual adjustment',
        sourceType: 'STOCK_ADJUSTMENT',
        sourceId: adjProductId,
        allowNegativeOverride: tenant.allowNegativeStockOverride,
      });
      await onRefresh();
      setShowAdjustModal(false);
      setFeedback({ type: 'success', text: 'Stock adjustment posted and audited.' });
    } catch (err) {
      setAdjError(err instanceof Error ? err.message : 'Unable to post adjustment.');
    } finally {
      setAdjSubmitting(false);
    }
  };

  const handleSubmitSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    setSupError(null);
    if (!supName.trim()) {
      setSupError('Supplier business name is required.');
      return;
    }
    setSupSubmitting(true);
    try {
      await createSupplier(tenant.id, {
        name: supName,
        contactName: supContact,
        phone: supPhone,
        email: supEmail,
        gstin: supGstin,
        address: supAddress,
      });
      await onRefresh();
      setShowSupplierModal(false);
      setSupName('');
      setSupContact('');
      setSupPhone('');
      setSupEmail('');
      setSupGstin('');
      setSupAddress('');
      setFeedback({ type: 'success', text: 'Supplier added to directory.' });
    } catch (err) {
      setSupError(err instanceof Error ? err.message : 'Unable to create supplier.');
    } finally {
      setSupSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Inventory & Suppliers</h1>
          <p className="text-sm text-slate-500">
            Track {UI_STRINGS.labels.stockOnHand.toLowerCase()}, supplier purchase receipts, and audited stock
            adjustments.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {perms.manageInventory && (
            <button
              type="button"
              onClick={() => openReceiveModal()}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-teal-800"
            >
              <PackagePlus className="h-4 w-4" />
              Receive Stock
            </button>
          )}
          {perms.adjustStock && (
            <button
              type="button"
              onClick={() => openAdjustModal()}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ArrowDownUp className="h-4 w-4" />
              Adjust Stock
            </button>
          )}
          {perms.manageInventory && (
            <button
              type="button"
              onClick={() => {
                setSupError(null);
                setShowSupplierModal(true);
              }}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Building2 className="h-4 w-4" />
              Add Supplier
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-lg border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {feedback.text}
          </span>
          <button type="button" onClick={() => setFeedback(null)} className="opacity-70 hover:opacity-100">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Tracked Stock Items</div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {activeStockItems.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">Active stocked SKUs</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Low Stock Alerts</div>
          <div
            className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${
              lowStockItems.length > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {lowStockItems.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">At or below reorder level</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Stock Value (Est. Cost)</div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatINR(totalStockValuePaise)}
          </div>
          <div className="mt-1 text-xs text-slate-500">Weighted by item cost price</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Suppliers</div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {suppliers.filter((s) => s.status === 'active').length}
          </div>
          <div className="mt-1 text-xs text-slate-500">Active vendor records</div>
        </div>
      </div>

      {lowStockItems.length > 0 && (
        <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5 text-sm text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <span className="font-semibold">Low stock alert:</span>{' '}
              {lowStockItems
                .slice(0, 4)
                .map((i) => `${i.name} (${i.quantityOnHand} ${i.unit})`)
                .join(' · ')}
              {lowStockItems.length > 4 && ` · +${lowStockItems.length - 4} more`}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setTab('stock');
              setOnlyLowStock((v) => !v);
            }}
            className="shrink-0 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            {onlyLowStock ? 'Show All Stock' : 'Filter Low Stock'}
          </button>
        </div>
      )}

      {/* Tabs + Search */}
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('stock')}
            className={`rounded-lg px-3.5 py-2 text-sm font-semibold ${
              tab === 'stock' ? 'bg-teal-50 text-teal-800' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {UI_STRINGS.labels.stockOnHand} ({stockItems.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('movements')}
            className={`rounded-lg px-3.5 py-2 text-sm font-semibold ${
              tab === 'movements' ? 'bg-teal-50 text-teal-800' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Movements ({stockMovements.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('suppliers')}
            className={`rounded-lg px-3.5 py-2 text-sm font-semibold ${
              tab === 'suppliers' ? 'bg-teal-50 text-teal-800' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Suppliers ({suppliers.length})
          </button>
        </div>
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${tab}...`}
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
          />
        </div>
      </div>

      {/* Stock on Hand Table */}
      {tab === 'stock' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Item & SKU</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3 text-right">{UI_STRINGS.labels.stockOnHand}</th>
                  <th className="px-4 py-3 text-right">Reorder Level</th>
                  <th className="px-4 py-3 text-right">Cost Price</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStock.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-500">
                      No stocked products found.{' '}
                      <button
                        type="button"
                        onClick={onNavigateToCatalogue}
                        className="font-semibold text-teal-700 hover:underline"
                      >
                        Add stocked products in Catalogue
                      </button>
                    </td>
                  </tr>
                ) : (
                  filteredStock.map((item) => {
                    const isOut = item.quantityOnHand <= 0;
                    const isLow = !isOut && item.quantityOnHand <= item.reorderThreshold;
                    return (
                      <tr key={item.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">{item.name}</div>
                          <div className="font-mono text-xs text-slate-500">{item.sku || 'No SKU'}</div>
                        </td>
                        <td className="px-4 py-3 text-slate-600">{item.category}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-bold text-slate-900 tabular-nums">
                          {item.quantityOnHand} {item.unit}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs text-slate-500 tabular-nums">
                          {item.reorderThreshold} {item.unit}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                          {formatINR(item.costPricePaise)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs font-semibold">
                          {!item.active ? (
                            <span className="text-slate-400">Inactive</span>
                          ) : isOut ? (
                            <span className="text-rose-700">Out of stock</span>
                          ) : isLow ? (
                            <span className="text-amber-700">Low stock</span>
                          ) : (
                            <span className="text-emerald-700">Available</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {perms.manageInventory && item.active && (
                              <button
                                type="button"
                                onClick={() => openReceiveModal(item.id)}
                                className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                              >
                                Receive
                              </button>
                            )}
                            {perms.adjustStock && item.active && (
                              <button
                                type="button"
                                onClick={() => openAdjustModal(item.id)}
                                className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                              >
                                Adjust
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Stock Movements Ledger */}
      {tab === 'movements' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3 text-right">Change</th>
                  <th className="px-4 py-3 text-right">Balance After</th>
                  <th className="px-4 py-3">Reason & Notes</th>
                  <th className="px-4 py-3">Actor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMovements.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-500">
                      No stock movement records yet.
                    </td>
                  </tr>
                ) : (
                  filteredMovements.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-600">
                        {formatDateTimeIST(m.createdAt, tz)}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">{m.productName}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs font-semibold text-slate-700">
                        {m.movementType}
                      </td>
                      <td
                        className={`whitespace-nowrap px-4 py-3 text-right font-mono font-bold tabular-nums ${
                          m.quantityDelta > 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-slate-800 tabular-nums">
                        {m.balanceAfter}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <span className="font-mono font-semibold text-slate-700">{m.reasonCode}</span>
                        {m.notes ? ` · ${m.notes}` : ''}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">{m.actorName}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Suppliers Table */}
      {tab === 'suppliers' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Supplier Name</th>
                  <th className="px-4 py-3">Contact Person</th>
                  <th className="px-4 py-3">Phone & Email</th>
                  <th className="px-4 py-3">GSTIN</th>
                  <th className="px-4 py-3">Address</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSuppliers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-sm text-slate-500">
                      No suppliers added yet.
                    </td>
                  </tr>
                ) : (
                  filteredSuppliers.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-slate-900">{s.name}</td>
                      <td className="px-4 py-3 text-slate-600">{s.contactName || '—'}</td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <div className="font-mono">{s.phone || '—'}</div>
                        <div>{s.email || ''}</div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-700">
                        {s.gstin || '—'}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">{s.address || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Receive Stock Modal */}
      {showReceiptModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-bold text-slate-900">Receive Stock (Purchase Receipt)</h2>
              <button type="button" onClick={() => setShowReceiptModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSubmitReceipt} className="space-y-4 p-5">
              {rcpError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{rcpError}</div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700">Stocked Product *</label>
                <select
                  required
                  value={rcpProductId}
                  onChange={(e) => {
                    setRcpProductId(e.target.value);
                    const found = stockItems.find((i) => i.id === e.target.value);
                    if (found) setRcpCost(String((found.costPricePaise || 0) / 100));
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                >
                  <option value="">Select product...</option>
                  {activeStockItems.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name} (On hand: {i.quantityOnHand} {i.unit})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Supplier (optional)</label>
                <select
                  value={rcpSupplierId}
                  onChange={(e) => setRcpSupplierId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                >
                  <option value="">Direct purchase / No supplier linked</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Quantity Received *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={rcpQty}
                    onChange={(e) => setRcpQty(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Unit Cost (INR)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={rcpCost}
                    onChange={(e) => setRcpCost(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Supplier Bill Ref / Notes</label>
                <input
                  type="text"
                  maxLength={250}
                  value={rcpNotes}
                  onChange={(e) => setRcpNotes(e.target.value)}
                  placeholder="e.g. Bill #SUP-2041"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setShowReceiptModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={rcpSubmitting}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {rcpSubmitting ? 'Posting...' : 'Receive Stock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Authorised Adjustment Modal */}
      {showAdjustModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-bold text-slate-900">Authorised Stock Adjustment</h2>
              <button type="button" onClick={() => setShowAdjustModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSubmitAdjustment} className="space-y-4 p-5">
              {adjError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{adjError}</div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700">Stocked Product *</label>
                <select
                  required
                  value={adjProductId}
                  onChange={(e) => setAdjProductId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                >
                  <option value="">Select product...</option>
                  {activeStockItems.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name} (On hand: {i.quantityOnHand} {i.unit})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Adjustment Type *</label>
                  <select
                    value={adjDirection}
                    onChange={(e) => setAdjDirection(e.target.value as 'ADD' | 'DEDUCT')}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  >
                    <option value="ADD">Add Stock (+)</option>
                    <option value="DEDUCT">Deduct Stock (-)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Quantity *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={adjQty}
                    onChange={(e) => setAdjQty(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Mandatory Reason Code *</label>
                <select
                  required
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                >
                  {ADJUSTMENT_REASONS.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.label} ({r.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Audit Notes</label>
                <input
                  type="text"
                  maxLength={250}
                  value={adjNotes}
                  onChange={(e) => setAdjNotes(e.target.value)}
                  placeholder="Explain count difference or damage"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setShowAdjustModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={adjSubmitting}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {adjSubmitting ? 'Posting...' : 'Post Adjustment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Supplier Modal */}
      {showSupplierModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-bold text-slate-900">Add Supplier</h2>
              <button type="button" onClick={() => setShowSupplierModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSubmitSupplier} className="space-y-3.5 p-5">
              {supError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{supError}</div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700">Supplier Name *</label>
                <input
                  type="text"
                  required
                  maxLength={140}
                  value={supName}
                  onChange={(e) => setSupName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Contact Person</label>
                  <input
                    type="text"
                    maxLength={100}
                    value={supContact}
                    onChange={(e) => setSupContact(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Phone</label>
                  <input
                    type="tel"
                    maxLength={20}
                    value={supPhone}
                    onChange={(e) => setSupPhone(e.target.value)}
                    placeholder="10-digit mobile"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Email</label>
                  <input
                    type="email"
                    maxLength={200}
                    value={supEmail}
                    onChange={(e) => setSupEmail(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">GSTIN</label>
                  <input
                    type="text"
                    maxLength={15}
                    value={supGstin}
                    onChange={(e) => setSupGstin(e.target.value.toUpperCase())}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Address</label>
                <input
                  type="text"
                  maxLength={250}
                  value={supAddress}
                  onChange={(e) => setSupAddress(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setShowSupplierModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={supSubmitting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" />
                  {supSubmitting ? 'Saving...' : 'Save Supplier'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
