import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  BellRing,
  Download,
  FileText,
  IndianRupee,
  MessageSquarePlus,
  Search,
  UserPlus,
  X,
} from 'lucide-react';
import {
  addCustomerNote,
  createCustomerAtomic,
  createPaymentReminderNotification,
  listCustomerLedger,
  listCustomerNotes,
  updateCustomer,
  type ActorContext,
} from '../services/ubosService';
import {
  INDIAN_STATES,
  PLAN_CATALOGUE,
  ROLE_PERMISSIONS,
  type Customer,
  type CustomerNote,
  type LedgerEntry,
  type Order,
  type Payment,
  type RoleKey,
  type Sale,
  type Tenant,
} from '../types/ubos';
import { exportToCsv, formatDateTimeIST, formatINR, normalizeIndianPhone, toDateObj } from '../utils/format';

interface CustomersViewProps {
  tenant: Tenant;
  actor: ActorContext;
  role: RoleKey;
  customers: Customer[];
  sales: Sale[];
  payments: Payment[];
  orders: Order[];
  onRefresh: () => Promise<void>;
  onCollectRepayment: (customerId: string) => void;
}

export const CustomersView: React.FC<CustomersViewProps> = ({
  tenant,
  actor,
  role,
  customers,
  sales,
  payments,
  orders,
  onRefresh,
  onCollectRepayment,
}) => {
  const perms = ROLE_PERMISSIONS[role];
  const plan = PLAN_CATALOGUE[tenant.planCode];
  const tz = tenant.timezone || 'Asia/Kolkata';

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'due' | 'archived'>('all');
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Create form state
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [state, setState] = useState(tenant.addressState || 'Maharashtra');
  const [pinCode, setPinCode] = useState('');
  const [tagsRaw, setTagsRaw] = useState('');
  const [marketingOptOut, setMarketingOptOut] = useState(false);
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Customer 360 Drawer
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [drawerTab, setDrawerTab] = useState<'timeline' | 'ledger' | 'notes'>('timeline');
  const [notes, setNotes] = useState<CustomerNote[]>([]);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [newNote, setNewNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return customers.filter((c) => {
      if (statusFilter === 'active' && c.status !== 'active') return false;
      if (statusFilter === 'archived' && c.status !== 'archived') return false;
      if (statusFilter === 'due' && (c.receivableBalancePaise || 0) <= 0) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.customerRef.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q)
      );
    });
  }, [customers, searchQuery, statusFilter]);

  // UB-CRM-005: Probable duplicate detection on phone/email
  const probableDuplicates = useMemo(() => {
    const normPhone = normalizeIndianPhone(phone);
    const normEmail = email.trim().toLowerCase();
    if (!normPhone && !normEmail) return [];
    return customers.filter(
      (c) => (normPhone && c.phone === normPhone) || (normEmail && c.email.toLowerCase() === normEmail),
    );
  }, [customers, phone, email]);

  const openCustomerDrawer = async (cust: Customer) => {
    setSelectedCustomer(cust);
    setDrawerTab('timeline');
    setActionMsg(null);
    setLoadingDetail(true);
    try {
      const [nList, lList] = await Promise.all([
        listCustomerNotes(tenant.id, cust.id),
        listCustomerLedger(tenant.id, cust.id),
      ]);
      setNotes(nList);
      setLedger(lList);
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!name.trim()) {
      setFormError('Customer name is required.');
      return;
    }
    if (probableDuplicates.length > 0 && !confirmDuplicate) {
      setFormError('Probable duplicate found below. Open the existing profile or tick "Create separate profile anyway".');
      return;
    }
    setCreating(true);
    try {
      await createCustomerAtomic({
        tenantId: tenant.id,
        actor,
        name,
        phone,
        email,
        address,
        state,
        pinCode,
        tags: tagsRaw
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        marketingOptOut,
      });
      setShowCreateModal(false);
      setName('');
      setPhone('');
      setEmail('');
      setAddress('');
      setPinCode('');
      setTagsRaw('');
      setMarketingOptOut(false);
      setConfirmDuplicate(false);
      await onRefresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to create customer.');
    } finally {
      setCreating(false);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer || !newNote.trim()) return;
    setSavingNote(true);
    try {
      await addCustomerNote(tenant.id, selectedCustomer.id, actor, newNote);
      setNewNote('');
      const updated = await listCustomerNotes(tenant.id, selectedCustomer.id);
      setNotes(updated);
    } finally {
      setSavingNote(false);
    }
  };

  const handleToggleConsent = async () => {
    if (!selectedCustomer || !perms.manageCustomers) return;
    const nextOptOut = !selectedCustomer.marketingOptOut;
    await updateCustomer(tenant.id, selectedCustomer.id, actor, { marketingOptOut: nextOptOut });
    setSelectedCustomer({ ...selectedCustomer, marketingOptOut: nextOptOut });
    await onRefresh();
  };

  const handleDraftReminder = async () => {
    if (!selectedCustomer) return;
    setActionMsg(null);
    try {
      await createPaymentReminderNotification({
        tenantId: tenant.id,
        actor,
        customer: selectedCustomer,
        formattedDue: formatINR(selectedCustomer.receivableBalancePaise),
      });
      setActionMsg('Payment reminder queued in Notification Centre.');
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Unable to create reminder.');
    }
  };

  const handleExportCustomers = () => {
    if (!perms.exportData) return;
    exportToCsv(
      `${tenant.name.replace(/\s+/g, '_')}_customers.csv`,
      ['Ref', 'Name', 'Phone', 'Email', 'State', 'PIN', 'Receivable (INR)', 'Opt-Out', 'Status'],
      filteredCustomers.map((c) => [
        c.customerRef,
        c.name,
        c.phone,
        c.email,
        c.state,
        c.pinCode,
        (c.receivableBalancePaise / 100).toFixed(2),
        c.marketingOptOut ? 'Yes' : 'No',
        c.status,
      ]),
    );
  };

  // Build chronological timeline for selected customer (UB-CRM-006)
  const timelineEvents = useMemo(() => {
    if (!selectedCustomer) return [];
    const items: Array<{ id: string; kind: string; title: string; subtitle: string; amountPaise?: number; ts: Date }> = [];

    sales
      .filter((s) => s.customerId === selectedCustomer.id)
      .forEach((s) => {
        const dt = toDateObj(s.finalisedAt) || toDateObj(s.createdAt) || new Date();
        items.push({
          id: `sale_${s.id}`,
          kind: 'Sale',
          title: `${s.invoiceNumber || s.saleRef} (${s.status})`,
          subtitle: `${s.items.length} line item(s) · ${s.paymentStatus}`,
          amountPaise: s.grandTotalPaise,
          ts: dt,
        });
      });

    payments
      .filter((p) => p.customerId === selectedCustomer.id)
      .forEach((p) => {
        const dt = toDateObj(p.receivedAt) || toDateObj(p.createdAt) || new Date();
        items.push({
          id: `pay_${p.id}`,
          kind: 'Payment',
          title: `${p.paymentRef} · ${p.method} (${p.status})`,
          subtitle: p.verificationSource === 'MANUAL_ENTRY' ? 'Manual entry' : 'Provider confirmed',
          amountPaise: p.amountPaise,
          ts: dt,
        });
      });

    orders
      .filter((o) => o.customerId === selectedCustomer.id)
      .forEach((o) => {
        const dt = toDateObj(o.createdAt) || new Date();
        items.push({
          id: `ord_${o.id}`,
          kind: o.orderKind,
          title: `${o.orderRef} · ${o.stageLabel}`,
          subtitle: o.assetIdentifier || o.serviceName || o.complaint || 'Operational record',
          ts: dt,
        });
      });

    return items.sort((a, b) => b.ts.getTime() - a.ts.getTime());
  }, [selectedCustomer, sales, payments, orders]);

  // Ledger running balance calculation (UB-PAY-005)
  const ledgerWithBalance = useMemo(() => {
    let running = 0;
    return ledger.map((e) => {
      running += (e.debitPaise || 0) - (e.creditPaise || 0);
      return { ...e, runningPaise: running };
    });
  }, [ledger]);

  const atCustomerCap = tenant.planCode === 'free' && tenant.customerCount >= plan.maxCustomers;

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, phone, or CUST ref..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
            {(
              [
                ['all', 'All'],
                ['active', 'Active'],
                ['due', 'With Due'],
                ['archived', 'Archived'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setStatusFilter(k)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                  statusFilter === k ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-500 font-mono tabular-nums mr-2">
            {tenant.customerCount} / {plan.maxCustomers} used
          </span>
          {perms.exportData && (
            <button
              type="button"
              onClick={handleExportCustomers}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          )}
          {perms.manageCustomers && (
            <button
              type="button"
              onClick={() => {
                setFormError(null);
                setShowCreateModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Add Customer
            </button>
          )}
        </div>
      </div>

      {atCustomerCap && (
        <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-3">
          <span>
            Free plan customer cap ({plan.maxCustomers}) reached. Existing profiles remain viewable and exportable; upgrade in Business Settings to add new customers.
          </span>
        </div>
      )}

      {/* Customer Directory Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filteredCustomers.length === 0 ? (
          <div className="py-12 px-4 text-center">
            <p className="text-sm font-medium text-slate-700">No matching customers found</p>
            <p className="text-xs text-slate-500 mt-1">
              {customers.length === 0
                ? 'Add your first customer to track orders, credit ledger, and notes.'
                : 'Try adjusting your search query or filter.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                  <th className="text-left px-4 py-2.5 font-medium">Reference &amp; Name</th>
                  <th className="text-left px-4 py-2.5 font-medium">Contact</th>
                  <th className="text-left px-4 py-2.5 font-medium">Location &amp; Tags</th>
                  <th className="text-right px-4 py-2.5 font-medium">Customer due</th>
                  <th className="text-right px-4 py-2.5 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCustomers.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => openCustomerDrawer(c)}
                    className="hover:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{c.name}</p>
                      <p className="text-xs font-mono text-slate-500">{c.customerRef}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <p className="font-mono">{c.phone || 'No phone'}</p>
                      {c.email && <p className="text-slate-400">{c.email}</p>}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <span>{c.state || '—'}</span>
                      {c.tags.length > 0 && (
                        <span className="text-slate-400"> · {c.tags.join(', ')}</span>
                      )}
                      {c.marketingOptOut && (
                        <span className="text-amber-700"> · Opted out</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-medium">
                      <span className={c.receivableBalancePaise > 0 ? 'text-amber-700' : 'text-slate-700'}>
                        {formatINR(c.receivableBalancePaise || 0)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center gap-2">
                        {c.receivableBalancePaise > 0 && perms.recordPayments && (
                          <button
                            type="button"
                            onClick={() => onCollectRepayment(c.id)}
                            className="px-2.5 py-1 text-xs font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-md whitespace-nowrap"
                          >
                            Collect Due
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openCustomerDrawer(c)}
                          className="px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md"
                        >
                          Open
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Customer Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-slate-900">Add Customer</h3>
              <button type="button" onClick={() => setShowCreateModal(false)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700" role="alert">
                {formError}
              </div>
            )}

            {probableDuplicates.length > 0 && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 space-y-2 text-xs text-amber-900">
                <p className="font-semibold flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4" />
                  Probable duplicate customer detected
                </p>
                {probableDuplicates.map((dup) => (
                  <div key={dup.id} className="flex items-center justify-between bg-white/80 px-2.5 py-1.5 rounded border border-amber-200">
                    <span>
                      {dup.customerRef} · {dup.name} ({dup.phone || dup.email})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setShowCreateModal(false);
                        openCustomerDrawer(dup);
                      }}
                      className="text-teal-700 font-medium hover:underline"
                    >
                      Open existing
                    </button>
                  </div>
                ))}
                <label className="flex items-center gap-2 pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmDuplicate}
                    onChange={(e) => setConfirmDuplicate(e.target.checked)}
                    className="rounded border-amber-400"
                  />
                  Create separate profile anyway
                </label>
              </div>
            )}

            <form onSubmit={handleCreate} className="space-y-3">
              <div>
                <label htmlFor="cust-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Customer Name *
                </label>
                <input
                  id="cust-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="cust-phone" className="block text-xs font-medium text-slate-700 mb-1">
                    Mobile Phone (Optional)
                  </label>
                  <input
                    id="cust-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="10-digit mobile"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label htmlFor="cust-email" className="block text-xs font-medium text-slate-700 mb-1">
                    Email (Optional)
                  </label>
                  <input
                    id="cust-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="cust-addr" className="block text-xs font-medium text-slate-700 mb-1">
                  Address
                </label>
                <input
                  id="cust-addr"
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="cust-state" className="block text-xs font-medium text-slate-700 mb-1">
                    State
                  </label>
                  <select
                    id="cust-state"
                    value={state}
                    onChange={(e) => setState(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {INDIAN_STATES.map((s) => (
                      <option key={s.code} value={s.name}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="cust-pin" className="block text-xs font-medium text-slate-700 mb-1">
                    PIN Code
                  </label>
                  <input
                    id="cust-pin"
                    type="text"
                    value={pinCode}
                    onChange={(e) => setPinCode(e.target.value)}
                    maxLength={10}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="cust-tags" className="block text-xs font-medium text-slate-700 mb-1">
                  Tags (comma separated)
                </label>
                <input
                  id="cust-tags"
                  type="text"
                  value={tagsRaw}
                  onChange={(e) => setTagsRaw(e.target.value)}
                  placeholder="VIP, Wholesale, Credit"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={marketingOptOut}
                  onChange={(e) => setMarketingOptOut(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Customer opted out of promotional/payment reminder messages
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-50"
                >
                  {creating ? 'Saving...' : 'Save Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Customer 360 Drawer */}
      {selectedCustomer && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex justify-end">
          <div className="bg-white w-full max-w-2xl h-full overflow-y-auto border-l border-slate-200 flex flex-col">
            <div className="p-6 border-b border-slate-200 flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-mono text-slate-500">{selectedCustomer.customerRef}</p>
                <h3 className="font-display text-xl font-bold text-slate-900 mt-0.5">{selectedCustomer.name}</h3>
                <p className="text-xs text-slate-500 mt-1">
                  {selectedCustomer.phone || 'No phone'} · {selectedCustomer.email || 'No email'} · {selectedCustomer.state}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCustomer(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs text-slate-500">Ledger-derived Customer due</p>
                <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                  {formatINR(selectedCustomer.receivableBalancePaise || 0)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {selectedCustomer.receivableBalancePaise > 0 && perms.recordPayments && (
                  <button
                    type="button"
                    onClick={() => {
                      const id = selectedCustomer.id;
                      setSelectedCustomer(null);
                      onCollectRepayment(id);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                  >
                    <IndianRupee className="w-3.5 h-3.5" />
                    Collect Repayment
                  </button>
                )}
                {selectedCustomer.receivableBalancePaise > 0 && (
                  <button
                    type="button"
                    onClick={handleDraftReminder}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
                  >
                    <BellRing className="w-3.5 h-3.5" />
                    Payment Reminder
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleToggleConsent}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
                >
                  {selectedCustomer.marketingOptOut ? 'Opted Out (Enable)' : 'Opt-Out Reminders'}
                </button>
              </div>
            </div>

            {actionMsg && (
              <div className="mx-6 mt-4 p-3 rounded-lg bg-slate-100 text-xs text-slate-800">{actionMsg}</div>
            )}

            {/* Sub-tabs */}
            <div className="px-6 pt-4 border-b border-slate-200 flex items-center gap-6">
              {(
                [
                  ['timeline', 'Activity Timeline'],
                  ['ledger', 'Customer Ledger'],
                  ['notes', `Internal Notes (${notes.length})`],
                ] as const
              ).map(([tabKey, label]) => (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => setDrawerTab(tabKey)}
                  className={`pb-3 text-xs font-medium border-b-2 transition-colors ${
                    drawerTab === tabKey
                      ? 'border-teal-700 text-teal-800'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="p-6 flex-1 space-y-4">
              {loadingDetail ? (
                <p className="text-xs text-slate-500">Loading customer history...</p>
              ) : drawerTab === 'timeline' ? (
                timelineEvents.length === 0 ? (
                  <p className="text-xs text-slate-500 py-8 text-center">No sales, payments, or service records for this customer yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {timelineEvents.map((ev) => (
                      <div key={ev.id} className="py-3 flex items-start justify-between gap-4">
                        <div>
                          <p className="text-xs text-slate-400">
                            {ev.kind} · {formatDateTimeIST(ev.ts, tz)}
                          </p>
                          <p className="text-sm font-medium text-slate-900 mt-0.5">{ev.title}</p>
                          <p className="text-xs text-slate-500">{ev.subtitle}</p>
                        </div>
                        {ev.amountPaise !== undefined && (
                          <span className="font-mono text-sm font-medium text-slate-900 tabular-nums shrink-0">
                            {formatINR(ev.amountPaise)}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )
              ) : drawerTab === 'ledger' ? (
                ledgerWithBalance.length === 0 ? (
                  <div className="py-8 text-center space-y-1">
                    <FileText className="w-5 h-5 text-slate-300 mx-auto" />
                    <p className="text-xs text-slate-500">Opening balance: ₹0.00 · No ledger entries posted yet.</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="text-left py-2 font-medium">Date &amp; Ref</th>
                          <th className="text-left py-2 font-medium">Particulars</th>
                          <th className="text-right py-2 font-medium">Debit</th>
                          <th className="text-right py-2 font-medium">Credit</th>
                          <th className="text-right py-2 font-medium">Balance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                        {ledgerWithBalance.map((entry) => (
                          <tr key={entry.id}>
                            <td className="py-2 pr-2 font-sans">
                              <p className="text-slate-900 font-medium">{entry.sourceRef}</p>
                              <p className="text-slate-400">{formatDateTimeIST(entry.postedAt, tz)}</p>
                            </td>
                            <td className="py-2 pr-2 font-sans text-slate-600">{entry.description}</td>
                            <td className="py-2 text-right text-slate-900">
                              {entry.debitPaise > 0 ? formatINR(entry.debitPaise) : '—'}
                            </td>
                            <td className="py-2 text-right text-emerald-700">
                              {entry.creditPaise > 0 ? formatINR(entry.creditPaise) : '—'}
                            </td>
                            <td className="py-2 text-right font-semibold text-slate-900">
                              {formatINR(entry.runningPaise)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              ) : (
                <div className="space-y-4">
                  <form onSubmit={handleAddNote} className="space-y-2">
                    <textarea
                      rows={3}
                      value={newNote}
                      onChange={(e) => setNewNote(e.target.value)}
                      placeholder="Add an internal note (visible to staff only)..."
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={savingNote || !newNote.trim()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50"
                      >
                        <MessageSquarePlus className="w-3.5 h-3.5" />
                        {savingNote ? 'Saving...' : 'Save Note'}
                      </button>
                    </div>
                  </form>

                  {notes.length === 0 ? (
                    <p className="text-xs text-slate-500 text-center py-4">No internal notes yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {notes.map((n) => (
                        <div key={n.id} className="py-3">
                          <p className="text-xs text-slate-500">
                            {n.authorName} · {formatDateTimeIST(n.createdAt, tz)}
                          </p>
                          <p className="text-sm text-slate-800 mt-1 whitespace-pre-wrap">{n.note}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
