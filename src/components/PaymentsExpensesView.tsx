import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  IndianRupee,
  Plus,
  RotateCcw,
  Search,
  Wallet,
  X,
} from 'lucide-react';
import { UI_STRINGS } from '../i18n/strings';
import {
  createExpense,
  recordCustomerRepaymentAtomic,
  reversePaymentAtomic,
  type ActorContext,
} from '../services/ubosService';
import {
  ROLE_PERMISSIONS,
  type Customer,
  type Expense,
  type Payment,
  type PaymentMethod,
  type RoleKey,
  type Sale,
  type Tenant,
} from '../types/ubos';
import {
  formatDateIST,
  formatDateTimeIST,
  formatINR,
  getISTDateKey,
  paiseToRupees,
  rupeesToPaise,
} from '../utils/format';

interface PaymentsExpensesViewProps {
  tenant: Tenant;
  actor: ActorContext;
  role: RoleKey;
  customers: Customer[];
  sales: Sale[];
  payments: Payment[];
  expenses: Expense[];
  preselectedCustomerId?: string | null;
  onClearPreselectedCustomer?: () => void;
  onRefresh: () => Promise<void>;
}

const EXPENSE_CATEGORIES = [
  'Rent & Premises',
  'Electricity & Utilities',
  'Stock & Consumables',
  'Staff & Welfare',
  'Transport & Delivery',
  'Repairs & Maintenance',
  'Marketing & Print',
  'Miscellaneous',
];

export const PaymentsExpensesView: React.FC<PaymentsExpensesViewProps> = ({
  tenant,
  actor,
  role,
  customers,
  sales,
  payments,
  expenses,
  preselectedCustomerId,
  onClearPreselectedCustomer,
  onRefresh,
}) => {
  const perms = ROLE_PERMISSIONS[role];
  const tz = tenant.timezone || 'Asia/Kolkata';

  const [activeTab, setActiveTab] = useState<'payments' | 'expenses'>('payments');
  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState<'ALL' | PaymentMethod>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'RECORDED' | 'REVERSED'>('ALL');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Repayment modal state
  const [showRepayModal, setShowRepayModal] = useState(false);
  const [repayCustomerId, setRepayCustomerId] = useState('');
  const [repayAmount, setRepayAmount] = useState('');
  const [repayMethod, setRepayMethod] = useState<PaymentMethod>('CASH');
  const [repayRefNote, setRepayRefNote] = useState('');
  const [allocInputs, setAllocInputs] = useState<Record<string, string>>({});
  const [repaySubmitting, setRepaySubmitting] = useState(false);
  const [repayError, setRepayError] = useState<string | null>(null);

  // Reversal modal state
  const [reversingPayment, setReversingPayment] = useState<Payment | null>(null);
  const [reversalReason, setReversalReason] = useState('');
  const [reversalSubmitting, setReversalSubmitting] = useState(false);

  // Expense modal state
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [expCategory, setExpCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [expDescription, setExpDescription] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expTax, setExpTax] = useState('0');
  const [expMethod, setExpMethod] = useState<PaymentMethod>('CASH');
  const [expDate, setExpDate] = useState(() => getISTDateKey(new Date(), tz));
  const [expSubmitting, setExpSubmitting] = useState(false);
  const [expError, setExpError] = useState<string | null>(null);

  // Open repayment modal automatically if navigated from Customer 360 "Collect Due"
  useEffect(() => {
    if (preselectedCustomerId && perms.recordPayments) {
      setActiveTab('payments');
      setRepayCustomerId(preselectedCustomerId);
      setShowRepayModal(true);
      onClearPreselectedCustomer?.();
    }
  }, [preselectedCustomerId, perms.recordPayments, onClearPreselectedCustomer]);

  const customersWithDue = useMemo(
    () =>
      [...customers]
        .filter((c) => c.status === 'active')
        .sort((a, b) => (b.receivableBalancePaise || 0) - (a.receivableBalancePaise || 0)),
    [customers],
  );

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === repayCustomerId) ?? null,
    [customers, repayCustomerId],
  );

  const unpaidInvoicesForCustomer = useMemo(() => {
    if (!repayCustomerId) return [];
    return sales
      .filter((s) => s.customerId === repayCustomerId && s.status === 'FINALISED' && s.dueAmountPaise > 0)
      .sort((a, b) => (a.finalisedAt || '').localeCompare(b.finalisedAt || ''));
  }, [sales, repayCustomerId]);

  const handleAutoAllocate = (amountStr: string, targetCustomerId = repayCustomerId) => {
    const targetSales = sales
      .filter((s) => s.customerId === targetCustomerId && s.status === 'FINALISED' && s.dueAmountPaise > 0)
      .sort((a, b) => (a.finalisedAt || '').localeCompare(b.finalisedAt || ''));
    let remainingPaise = rupeesToPaise(amountStr);
    const nextAllocs: Record<string, string> = {};
    for (const inv of targetSales) {
      if (remainingPaise <= 0) {
        nextAllocs[inv.id] = '0';
        continue;
      }
      const take = Math.min(remainingPaise, inv.dueAmountPaise);
      nextAllocs[inv.id] = String(paiseToRupees(take));
      remainingPaise -= take;
    }
    setAllocInputs(nextAllocs);
  };

  const handleSelectRepayCustomer = (custId: string) => {
    setRepayCustomerId(custId);
    const cust = customers.find((c) => c.id === custId);
    const defaultAmt = cust && cust.receivableBalancePaise > 0 ? String(paiseToRupees(cust.receivableBalancePaise)) : '';
    setRepayAmount(defaultAmt);
    handleAutoAllocate(defaultAmt, custId);
  };

  const summary = useMemo(() => {
    const recorded = payments.filter((p) => p.status === 'RECORDED');
    const totalCollectedPaise = recorded.reduce((acc, p) => acc + p.amountPaise, 0);
    const manualUpiPaise = recorded.filter((p) => p.method === 'UPI').reduce((acc, p) => acc + p.amountPaise, 0);
    const totalReceivablesPaise = customers.reduce((acc, c) => acc + Math.max(0, c.receivableBalancePaise || 0), 0);
    const totalExpensesPaise = expenses.reduce((acc, e) => acc + e.amountPaise, 0);
    return { totalCollectedPaise, manualUpiPaise, totalReceivablesPaise, totalExpensesPaise };
  }, [payments, customers, expenses]);

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      if (methodFilter !== 'ALL' && p.method !== methodFilter) return false;
      if (statusFilter !== 'ALL' && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.paymentRef.toLowerCase().includes(q) ||
        p.customerName.toLowerCase().includes(q) ||
        p.referenceNote.toLowerCase().includes(q)
      );
    });
  }, [payments, search, methodFilter, statusFilter]);

  const totalAllocatedPaise = useMemo(
    () =>
      unpaidInvoicesForCustomer.reduce((acc, inv) => acc + rupeesToPaise(allocInputs[inv.id] || '0'), 0),
    [unpaidInvoicesForCustomer, allocInputs],
  );

  const handleSubmitRepayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setRepayError(null);
    if (!repayCustomerId) {
      setRepayError('Please select a customer.');
      return;
    }
    const amt = parseFloat(repayAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setRepayError('Enter a valid positive payment amount.');
      return;
    }
    const amtPaise = rupeesToPaise(amt);
    if (totalAllocatedPaise > amtPaise) {
      setRepayError('Total allocated to invoices cannot exceed the payment amount.');
      return;
    }

    setRepaySubmitting(true);
    try {
      const allocations = unpaidInvoicesForCustomer
        .map((inv) => ({
          saleId: inv.id,
          amountRupees: parseFloat(allocInputs[inv.id] || '0') || 0,
        }))
        .filter((a) => a.amountRupees > 0);

      await recordCustomerRepaymentAtomic({
        tenantId: tenant.id,
        actor,
        customerId: repayCustomerId,
        amountRupees: amt,
        method: repayMethod,
        referenceNote: repayRefNote,
        allocations,
      });
      await onRefresh();
      setShowRepayModal(false);
      setRepayCustomerId('');
      setRepayAmount('');
      setRepayRefNote('');
      setAllocInputs({});
      setFeedback({ type: 'success', text: 'Customer repayment recorded and ledger updated.' });
    } catch (err) {
      setRepayError(err instanceof Error ? err.message : 'Unable to record repayment.');
    } finally {
      setRepaySubmitting(false);
    }
  };

  const handleConfirmReversal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reversingPayment) return;
    if (!reversalReason.trim()) {
      setFeedback({ type: 'error', text: 'A reversal reason is required.' });
      return;
    }
    setReversalSubmitting(true);
    try {
      await reversePaymentAtomic({
        tenantId: tenant.id,
        actor,
        paymentId: reversingPayment.id,
        reason: reversalReason.trim(),
      });
      await onRefresh();
      setReversingPayment(null);
      setReversalReason('');
      setFeedback({
        type: 'success',
        text: `Payment ${reversingPayment.paymentRef} reversed. Original record preserved in history.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Reversal failed.' });
    } finally {
      setReversalSubmitting(false);
    }
  };

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setExpError(null);
    const amt = parseFloat(expAmount);
    const tax = parseFloat(expTax || '0') || 0;
    if (!Number.isFinite(amt) || amt <= 0) {
      setExpError('Enter a valid expense amount greater than zero.');
      return;
    }
    if (!expDate) {
      setExpError('Select an expense date.');
      return;
    }
    setExpSubmitting(true);
    try {
      await createExpense({
        tenantId: tenant.id,
        actor,
        category: expCategory,
        description: expDescription,
        amountRupees: amt,
        taxRupees: tax,
        paymentMethod: expMethod,
        expenseDate: expDate,
      });
      await onRefresh();
      setShowExpenseModal(false);
      setExpDescription('');
      setExpAmount('');
      setExpTax('0');
      setFeedback({ type: 'success', text: 'Business expense recorded.' });
    } catch (err) {
      setExpError(err instanceof Error ? err.message : 'Unable to save expense.');
    } finally {
      setExpSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Payments, Receivables & Expenses</h1>
          <p className="text-sm text-slate-500">
            Separate payment events, invoice allocations, authorised reversals, and business outgoings.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {perms.recordPayments && (
            <button
              type="button"
              onClick={() => {
                setRepayError(null);
                setShowRepayModal(true);
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-4 w-4" />
              Collect Repayment
            </button>
          )}
          {perms.manageExpenses && (
            <button
              type="button"
              onClick={() => {
                setExpError(null);
                setShowExpenseModal(true);
              }}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Wallet className="h-4 w-4" />
              Record Expense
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
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            {feedback.text}
          </span>
          <button type="button" onClick={() => setFeedback(null)} className="text-current opacity-70 hover:opacity-100">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{UI_STRINGS.labels.collections}</div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatINR(summary.totalCollectedPaise)}
          </div>
          <div className="mt-1 text-xs text-slate-500">Active recorded receipts</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">UPI Recorded (Manual)</div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatINR(summary.manualUpiPaise)}
          </div>
          <div className="mt-1 text-xs text-amber-700">{UI_STRINGS.labels.manualUpiNotice}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
            {UI_STRINGS.labels.outstandingReceivables}
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-amber-700 tabular-nums">
            {formatINR(summary.totalReceivablesPaise)}
          </div>
          <div className="mt-1 text-xs text-slate-500">Derived from customer ledgers</div>
        </div>
        {perms.manageExpenses && (
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{UI_STRINGS.labels.expenses}</div>
            <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {formatINR(summary.totalExpensesPaise)}
            </div>
            <div className="mt-1 text-xs text-slate-500">{expenses.length} entries logged</div>
          </div>
        )}
      </div>

      {/* Mode Switch */}
      <div className="flex items-center gap-2 border-b border-slate-200">
        <button
          type="button"
          onClick={() => setActiveTab('payments')}
          className={`border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors ${
            activeTab === 'payments'
              ? 'border-teal-700 text-teal-800'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Customer Payments ({payments.length})
        </button>
        {perms.manageExpenses && (
          <button
            type="button"
            onClick={() => setActiveTab('expenses')}
            className={`border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors ${
              activeTab === 'expenses'
                ? 'border-teal-700 text-teal-800'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Business Expenses ({expenses.length})
          </button>
        )}
      </div>

      {activeTab === 'payments' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search payment ref, customer..."
                className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={methodFilter}
                onChange={(e) => setMethodFilter(e.target.value as 'ALL' | PaymentMethod)}
                aria-label="Filter by payment method"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
              >
                <option value="ALL">All methods</option>
                <option value="CASH">Cash</option>
                <option value="UPI">UPI</option>
                <option value="CARD">Card</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'RECORDED' | 'REVERSED')}
                aria-label="Filter by payment status"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
              >
                <option value="ALL">All statuses</option>
                <option value="RECORDED">Recorded</option>
                <option value="REVERSED">Reversed</option>
              </select>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Payment Ref</th>
                    <th className="px-4 py-3">Date & Actor</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Method & Source</th>
                    <th className="px-4 py-3">Allocated Invoices</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPayments.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-10 text-center text-sm text-slate-500">
                        No matching payments found.
                      </td>
                    </tr>
                  ) : (
                    filteredPayments.map((p) => (
                      <tr key={p.id} className={p.status === 'REVERSED' ? 'bg-slate-50/70 text-slate-500' : 'hover:bg-slate-50'}>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                          {p.paymentRef}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600">
                          <div>{formatDateTimeIST(p.receivedAt || p.createdAt, tz)}</div>
                          <div className="text-slate-400">By {p.recordedByName}</div>
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900">{p.customerName || 'Walk-in Customer'}</td>
                        <td className="px-4 py-3 text-xs">
                          <div className="font-semibold text-slate-800">{p.method.replace('_', ' ')}</div>
                          <div className="text-amber-700">
                            {p.verificationSource === 'PROVIDER_CONFIRMED'
                              ? 'Provider-confirmed'
                              : UI_STRINGS.labels.manualUpiNotice}
                          </div>
                          {p.referenceNote && <div className="text-slate-500">Ref: {p.referenceNote}</div>}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {p.allocations && p.allocations.length > 0 ? (
                            <div className="space-y-0.5">
                              {p.allocations.map((a, i) => (
                                <div key={`${a.saleId}_${i}`} className="font-mono">
                                  {a.invoiceNumber} · {formatINR(a.allocatedPaise)}
                                </div>
                              ))}
                              {p.unallocatedPaise > 0 && (
                                <div className="text-teal-700">Unapplied credit: {formatINR(p.unallocatedPaise)}</div>
                              )}
                            </div>
                          ) : (
                            <span className="text-teal-700">Unapplied credit: {formatINR(p.unallocatedPaise)}</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          {formatINR(p.amountPaise)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs">
                          {p.status === 'REVERSED' ? (
                            <div>
                              <span className="font-semibold text-rose-700">REVERSED</span>
                              {p.reversalReason && (
                                <div className="max-w-[180px] truncate text-slate-500" title={p.reversalReason}>
                                  {p.reversalReason}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="font-semibold text-emerald-700">RECORDED</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          {perms.reversePayments && p.status === 'RECORDED' ? (
                            <button
                              type="button"
                              onClick={() => {
                                setReversingPayment(p);
                                setReversalReason('');
                              }}
                              className="inline-flex items-center gap-1 rounded border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              Reverse
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'expenses' && perms.manageExpenses && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Description</th>
                  <th className="px-4 py-3">Method</th>
                  <th className="px-4 py-3 text-right">Input Tax</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Recorded By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expenses.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-500">
                      No business expenses recorded yet. Click "Record Expense" to add rent, utilities, or purchases.
                    </td>
                  </tr>
                ) : (
                  expenses.map((exp) => (
                    <tr key={exp.id} className="hover:bg-slate-50">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-700">
                        {formatDateIST(exp.expenseDate, tz)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">{exp.category}</td>
                      <td className="px-4 py-3 text-slate-600">{exp.description || '—'}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600">
                        {exp.paymentMethod.replace('_', ' ')}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                        {formatINR(exp.taxPaise)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        {formatINR(exp.amountPaise)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">{exp.recordedByName}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Collect Customer Repayment Modal */}
      {showRepayModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">Collect Customer Repayment</h2>
                <p className="text-xs text-slate-500">Allocate received funds across unpaid customer invoices.</p>
              </div>
              <button
                type="button"
                onClick={() => setShowRepayModal(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitRepayment} className="space-y-4 p-5">
              {repayError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {repayError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700">Customer *</label>
                <select
                  value={repayCustomerId}
                  onChange={(e) => handleSelectRepayCustomer(e.target.value)}
                  required
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                >
                  <option value="">Select customer...</option>
                  {customersWithDue.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.customerRef}) — Due: {formatINR(c.receivableBalancePaise)}
                    </option>
                  ))}
                </select>
              </div>

              {selectedCustomer && (
                <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm">
                  <span className="text-slate-600">Current {UI_STRINGS.labels.customerDue}</span>
                  <span className="font-mono font-bold text-amber-700 tabular-nums">
                    {formatINR(selectedCustomer.receivableBalancePaise)}
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Amount Received (INR) *</label>
                  <div className="relative mt-1">
                    <IndianRupee className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={repayAmount}
                      onChange={(e) => {
                        setRepayAmount(e.target.value);
                        handleAutoAllocate(e.target.value);
                      }}
                      className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                      placeholder="0.00"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">Payment Method *</label>
                  <select
                    value={repayMethod}
                    onChange={(e) => setRepayMethod(e.target.value as PaymentMethod)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  >
                    <option value="CASH">Cash</option>
                    <option value="UPI">UPI (Manual entry)</option>
                    <option value="CARD">Card (Manual entry)</option>
                    <option value="BANK_TRANSFER">Bank Transfer (Manual entry)</option>
                  </select>
                </div>
              </div>

              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Verification status: <strong>{UI_STRINGS.labels.manualUpiNotice}</strong>. Recorded payments are never
                marked as gateway-settled unless confirmed via a payment provider webhook.
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Reference Note / UTR (optional)</label>
                <input
                  type="text"
                  maxLength={180}
                  value={repayRefNote}
                  onChange={(e) => setRepayRefNote(e.target.value)}
                  placeholder="e.g. GPay UTR 4321..., Cheque #102"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>

              {/* Invoice allocation table */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Allocate to Unpaid Invoices
                  </span>
                  <span className="font-mono text-xs text-slate-600 tabular-nums">
                    Allocated: {formatINR(totalAllocatedPaise)} / {formatINR(rupeesToPaise(repayAmount || '0'))}
                  </span>
                </div>
                {unpaidInvoicesForCustomer.length === 0 ? (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 text-xs text-slate-500">
                    No open due invoices for this customer. Any amount recorded will be held as unapplied credit on the
                    customer ledger.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                    {unpaidInvoicesForCustomer.map((inv) => (
                      <div key={inv.id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                        <div>
                          <div className="font-mono text-xs font-semibold text-slate-900">{inv.invoiceNumber}</div>
                          <div className="text-xs text-slate-500">
                            {formatDateIST(inv.finalisedAt || inv.createdAt, tz)} · Due:{' '}
                            <span className="font-mono font-medium text-amber-700">{formatINR(inv.dueAmountPaise)}</span>
                          </div>
                        </div>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          max={paiseToRupees(inv.dueAmountPaise)}
                          value={allocInputs[inv.id] ?? '0'}
                          onChange={(e) =>
                            setAllocInputs((prev) => ({
                              ...prev,
                              [inv.id]: e.target.value,
                            }))
                          }
                          aria-label={`Allocation for ${inv.invoiceNumber}`}
                          className="w-28 rounded-lg border border-slate-300 px-2.5 py-1.5 text-right font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setShowRepayModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={repaySubmitting}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {repaySubmitting ? 'Recording...' : 'Record Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reversal Modal */}
      {reversingPayment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-bold text-slate-900">Reverse Payment {reversingPayment.paymentRef}</h2>
              <button
                type="button"
                onClick={() => setReversingPayment(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleConfirmReversal} className="space-y-4 p-5">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                <div>
                  Customer: <strong>{reversingPayment.customerName}</strong>
                </div>
                <div className="mt-1">
                  Amount to reverse:{' '}
                  <strong className="font-mono">{formatINR(reversingPayment.amountPaise)}</strong>
                </div>
                <div className="mt-1 text-slate-500">
                  Original payment remains visible in history. A linked REVERSAL ledger entry will restore due balances.
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Mandatory Reversal Reason *</label>
                <textarea
                  required
                  rows={3}
                  maxLength={280}
                  value={reversalReason}
                  onChange={(e) => setReversalReason(e.target.value)}
                  placeholder="e.g. Cheque bounced, duplicate entry, refunded in cash"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReversingPayment(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reversalSubmitting}
                  className="rounded-lg bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
                >
                  {reversalSubmitting ? 'Reversing...' : 'Confirm Reversal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record Expense Modal */}
      {showExpenseModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-bold text-slate-900">Record Business Expense</h2>
              <button
                type="button"
                onClick={() => setShowExpenseModal(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateExpense} className="space-y-4 p-5">
              {expError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {expError}
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700">Category *</label>
                <select
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                >
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Description</label>
                <input
                  type="text"
                  maxLength={250}
                  value={expDescription}
                  onChange={(e) => setExpDescription(e.target.value)}
                  placeholder="e.g. Monthly shop electricity bill"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Amount (INR) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={expAmount}
                    onChange={(e) => setExpAmount(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">GST / Input Tax (INR)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={expTax}
                    onChange={(e) => setExpTax(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Paid Via *</label>
                  <select
                    value={expMethod}
                    onChange={(e) => setExpMethod(e.target.value as PaymentMethod)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  >
                    <option value="CASH">Cash</option>
                    <option value="UPI">UPI</option>
                    <option value="CARD">Card</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Expense Date *</label>
                  <input
                    type="date"
                    required
                    value={expDate}
                    onChange={(e) => setExpDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setShowExpenseModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={expSubmitting}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {expSubmitting ? 'Saving...' : 'Save Expense'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
