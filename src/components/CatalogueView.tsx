import React, { useMemo, useState } from 'react';
import { Package, Plus, Search, Wrench, X } from 'lucide-react';
import {
  createCatalogueItemAtomic,
  updateCatalogueItem,
  type ActorContext,
} from '../services/ubosService';
import {
  PLAN_CATALOGUE,
  ROLE_PERMISSIONS,
  type CatalogueItem,
  type RoleKey,
  type Tenant,
} from '../types/ubos';
import { formatINR, paiseToRupees, rupeesToPaise } from '../utils/format';

interface CatalogueViewProps {
  tenant: Tenant;
  actor: ActorContext;
  role: RoleKey;
  catalogue: CatalogueItem[];
  onRefresh: () => Promise<void>;
}

export const CatalogueView: React.FC<CatalogueViewProps> = ({
  tenant,
  actor,
  role,
  catalogue,
  onRefresh,
}) => {
  const perms = ROLE_PERMISSIONS[role];
  const plan = PLAN_CATALOGUE[tenant.planCode];

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'PRODUCT' | 'SERVICE'>('ALL');
  const [showModal, setShowModal] = useState(false);
  const [editingItem, setEditingItem] = useState<CatalogueItem | null>(null);

  const [itemType, setItemType] = useState<'PRODUCT' | 'SERVICE'>('PRODUCT');
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [category, setCategory] = useState('General');
  const [unit, setUnit] = useState('pcs');
  const [sellingPrice, setSellingPrice] = useState('0');
  const [costPrice, setCostPrice] = useState('0');
  const [taxRatePercent, setTaxRatePercent] = useState('18');
  const [hsnSac, setHsnSac] = useState('');
  const [isStockItem, setIsStockItem] = useState(true);
  const [openingQty, setOpeningQty] = useState('0');
  const [reorderThreshold, setReorderThreshold] = useState('5');
  const [durationMinutes, setDurationMinutes] = useState('30');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return catalogue.filter((item) => {
      if (typeFilter !== 'ALL' && item.itemType !== typeFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        item.barcode.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [catalogue, searchQuery, typeFilter]);

  const openCreate = () => {
    setEditingItem(null);
    setItemType(tenant.businessCategory === 'service' ? 'SERVICE' : 'PRODUCT');
    setName('');
    setSku('');
    setBarcode('');
    setCategory('General');
    setUnit(tenant.businessCategory === 'service' ? 'session' : 'pcs');
    setSellingPrice('');
    setCostPrice('0');
    setTaxRatePercent(tenant.gstRegistered ? '18' : '0');
    setHsnSac('');
    setIsStockItem(tenant.businessCategory !== 'service');
    setOpeningQty('0');
    setReorderThreshold('5');
    setDurationMinutes('30');
    setDescription('');
    setError(null);
    setShowModal(true);
  };

  const openEdit = (item: CatalogueItem) => {
    setEditingItem(item);
    setItemType(item.itemType);
    setName(item.name);
    setSku(item.sku);
    setBarcode(item.barcode);
    setCategory(item.category);
    setUnit(item.unit);
    setSellingPrice(String(paiseToRupees(item.sellingPricePaise)));
    setCostPrice(String(paiseToRupees(item.costPricePaise)));
    setTaxRatePercent(String(item.taxRateBps / 100));
    setHsnSac(item.hsnSac);
    setIsStockItem(item.isStockItem);
    setOpeningQty(String(item.quantityOnHand));
    setReorderThreshold(String(item.reorderThreshold));
    setDurationMinutes(String(item.durationMinutes));
    setDescription(item.description);
    setError(null);
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Item name is required.');
      return;
    }
    const priceNum = parseFloat(sellingPrice);
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      setError('Enter a valid non-negative selling price.');
      return;
    }

    setSaving(true);
    try {
      if (editingItem) {
        await updateCatalogueItem(tenant.id, editingItem.id, {
          name: name.trim(),
          sku: sku.trim(),
          barcode: barcode.trim(),
          description: description.trim(),
          category: category.trim() || 'General',
          unit: unit.trim() || 'pcs',
          sellingPricePaise: rupeesToPaise(priceNum),
          costPricePaise: rupeesToPaise(parseFloat(costPrice) || 0),
          taxRateBps: Math.round((parseFloat(taxRatePercent) || 0) * 100),
          hsnSac: hsnSac.trim(),
          reorderThreshold: Math.max(0, parseFloat(reorderThreshold) || 0),
          durationMinutes: Math.max(0, parseInt(durationMinutes, 10) || 0),
        });
      } else {
        await createCatalogueItemAtomic({
          tenantId: tenant.id,
          actor,
          itemType,
          sku,
          barcode,
          name,
          description,
          category,
          unit,
          sellingPriceRupees: priceNum,
          costPriceRupees: parseFloat(costPrice) || 0,
          taxRatePercent: parseFloat(taxRatePercent) || 0,
          hsnSac,
          isStockItem,
          openingQuantity: parseFloat(openingQty) || 0,
          reorderThreshold: parseFloat(reorderThreshold) || 0,
          durationMinutes: parseInt(durationMinutes, 10) || 0,
        });
      }
      setShowModal(false);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save item.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (item: CatalogueItem) => {
    if (!perms.manageCatalogue) return;
    await updateCatalogueItem(tenant.id, item.id, { active: !item.active });
    await onRefresh();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, SKU, barcode, or category..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
            {(
              [
                ['ALL', 'All Items'],
                ['PRODUCT', 'Products'],
                ['SERVICE', 'Services'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTypeFilter(k)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                  typeFilter === k ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            {tenant.catalogueCount} / {plan.maxCatalogueItems} items
          </span>
          {perms.manageCatalogue && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Product / Service
            </button>
          )}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="py-12 px-4 text-center">
            <p className="text-sm font-medium text-slate-700">No catalogue items found</p>
            <p className="text-xs text-slate-500 mt-1">Add products or services to start billing customers.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                  <th className="text-left px-4 py-2.5 font-medium">Item</th>
                  <th className="text-left px-4 py-2.5 font-medium">Type &amp; Category</th>
                  <th className="text-right px-4 py-2.5 font-medium">Selling Price</th>
                  <th className="text-right px-4 py-2.5 font-medium">Tax / HSN</th>
                  <th className="text-right px-4 py-2.5 font-medium">Stock on hand</th>
                  <th className="text-right px-4 py-2.5 font-medium">Status</th>
                  {perms.manageCatalogue && <th className="text-right px-4 py-2.5 font-medium">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((item) => (
                  <tr key={item.id} className={!item.active ? 'bg-slate-50/60 opacity-70' : 'hover:bg-slate-50'}>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{item.name}</p>
                      <p className="text-xs font-mono text-slate-500">
                        {item.sku || 'No SKU'}
                        {item.barcode ? ` · ${item.barcode}` : ''}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                        {item.itemType === 'PRODUCT' ? <Package className="w-3.5 h-3.5" /> : <Wrench className="w-3.5 h-3.5" />}
                        {item.itemType === 'PRODUCT' ? 'Product' : 'Service'}
                      </span>
                      <span className="text-slate-400"> · {item.category}</span>
                      {item.itemType === 'SERVICE' && item.durationMinutes > 0 && (
                        <span className="text-slate-400"> · {item.durationMinutes} min</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-slate-900">
                      {formatINR(item.sellingPricePaise)}
                      <span className="text-xs text-slate-400 font-sans"> / {item.unit}</span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-slate-600">
                      {(item.taxRateBps / 100).toFixed(0)}% {item.hsnSac ? `· ${item.hsnSac}` : ''}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                      {item.isStockItem ? (
                        <span className={item.quantityOnHand <= item.reorderThreshold ? 'text-red-700 font-semibold' : 'text-slate-800'}>
                          {item.quantityOnHand} {item.unit}
                        </span>
                      ) : (
                        <span className="text-slate-400">Non-stock</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right text-xs font-medium">
                      <span className={item.active ? 'text-emerald-700' : 'text-slate-500'}>
                        {item.active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    {perms.manageCatalogue && (
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => openEdit(item)}
                            className="text-teal-700 font-medium hover:underline"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleActive(item)}
                            className="text-slate-600 hover:underline"
                          >
                            {item.active ? 'Deactivate' : 'Activate'}
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-slate-900">
                {editingItem ? 'Edit Catalogue Item' : 'Add Product or Service'}
              </h3>
              <button type="button" onClick={() => setShowModal(false)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>

            {error && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700" role="alert">
                {error}
              </div>
            )}

            <form onSubmit={handleSave} className="space-y-4">
              {!editingItem && (
                <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setItemType('PRODUCT');
                      setIsStockItem(true);
                      setUnit('pcs');
                    }}
                    className={`px-3.5 py-1.5 text-xs font-medium rounded-md ${
                      itemType === 'PRODUCT' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    Product
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setItemType('SERVICE');
                      setIsStockItem(false);
                      setUnit('session');
                    }}
                    className={`px-3.5 py-1.5 text-xs font-medium rounded-md ${
                      itemType === 'SERVICE' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    Service
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Item Name *</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">SKU / Code</label>
                  <input
                    type="text"
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                  <input
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Selling Price (₹) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={sellingPrice}
                    onChange={(e) => setSellingPrice(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Cost Price (₹, optional)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={costPrice}
                    onChange={(e) => setCostPrice(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Unit</label>
                  <input
                    type="text"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    placeholder="pcs, kg, bottle, session"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tax Rate (%)</label>
                  <select
                    value={taxRatePercent}
                    onChange={(e) => setTaxRatePercent(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="0">0% (Exempt / Non-GST)</option>
                    <option value="5">5%</option>
                    <option value="12">12%</option>
                    <option value="18">18%</option>
                    <option value="28">28%</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">HSN / SAC Code</label>
                  <input
                    type="text"
                    value={hsnSac}
                    onChange={(e) => setHsnSac(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                {itemType === 'PRODUCT' ? (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Barcode</label>
                    <input
                      type="text"
                      value={barcode}
                      onChange={(e) => setBarcode(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Duration (minutes)</label>
                    <input
                      type="number"
                      min="0"
                      value={durationMinutes}
                      onChange={(e) => setDurationMinutes(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                    />
                  </div>
                )}
              </div>

              {itemType === 'PRODUCT' && !editingItem && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isStockItem}
                      onChange={(e) => setIsStockItem(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Track inventory stock for this product
                  </label>
                  {isStockItem && (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Opening Stock Qty</label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={openingQty}
                          onChange={(e) => setOpeningQty(e.target.value)}
                          className="w-full px-3 py-1.5 text-sm font-mono border border-slate-200 rounded-lg bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Low-Stock Threshold</label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={reorderThreshold}
                          onChange={(e) => setReorderThreshold(e.target.value)}
                          className="w-full px-3 py-1.5 text-sm font-mono border border-slate-200 rounded-lg bg-white"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {editingItem && editingItem.isStockItem && (
                <div className="max-w-xs">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Low-Stock Threshold</label>
                  <input
                    type="number"
                    min="0"
                    value={reorderThreshold}
                    onChange={(e) => setReorderThreshold(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editingItem ? 'Save Changes' : 'Create Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
