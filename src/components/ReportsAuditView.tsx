import React, { useMemo, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  ShieldCheck,
} from 'lucide-react';
import { UI_STRINGS } from '../i18n/strings';
import {
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  type AuditLog,
  type CatalogueItem,
  type Customer,
  type Expense,
  type Order,
  type Payment,
  type RoleKey,
  type Sale,
  type Tenant,
  type TenantMember,
} from '../types/ubos';
import {
  exportToCsv,
  formatDateIST,
  formatDateTimeIST,
  formatINR,
  getISTDateKey,
  paiseToRupees,
} from '../utils/format';

interface ReportsAuditViewProps {
  tenant: Tenant;
  role: RoleKey;
  customers: Customer[];
  catalogue: CatalogueItem[];
  sales: Sale[];
  payments: Payment[];
  expenses: Expense[];
  orders: Order[];
  members: TenantMember[];
  auditLogs: AuditLog[];
}

type ReportTab = 'sales' | 'receivables' | 'inventory' | 'staff' | 'audit';

export const ReportsAuditView: React.FC<ReportsAuditViewProps> = ({
  tenant,
  role,
  customers,
  catalogue,
  sales,
  payments,
  expenses,
  orders,
  members,
  auditLogs,
}) => {
  const perms = ROLE_PERMISSIONS[role];
  const tz = tenant.timezone || 'Asia/Kolkata';
  const todayKey = getISTDateKey(new Date(), tz);
  const monthStart = `${todayKey.slice(0, 7)}-01`;

  const [tab, setTab] = useState<ReportTab>(role === 'inventory' ? 'inventory' : 'sales');
  const [startDate, setStartDate] = useState(monthStart);
  const [endDate, setEndDate] = useState(todayKey);

  const validDateRange = !startDate || !endDate || startDate <= endDate;

  const periodData = useMemo(() => {
    const inRange = (val: Parameters<typeof getISTDateKey>[0]) => {
      const k = getISTDateKey(val, tz);
      if (!k) return false;
      if (startDate && k < startDate) return false;
      if (endDate && k > endDate) return false;
      return true;
    };

    const periodSales = sales.filter((s) => inRange(s.finalisedAt || s.createdAt));
    const finalisedSales = periodSales.filter((s) => s.status === 'FINALISED');
    const voidedSales = periodSales.filter((s) => s.status === 'VOIDED');
    const periodPayments = payments.filter((p) => p.status === 'RECORDED' && inRange(p.receivedAt || p.createdAt));
    const periodExpenses = expenses.filter((e) => {
      if (!e.expenseDate) return false;
      if (startDate && e.expenseDate < startDate) return false;
      if (endDate && e.expenseDate > endDate) return false;
      return true;
    });

    const grossSalesPaise = finalisedSales.reduce((acc, s) => acc + s.subtotalPaise, 0);
    const discountsPaise = finalisedSales.reduce((acc, s) => acc + s.discountTotalPaise, 0);
    const netSalesPaise = finalisedSales.reduce((acc, s) => acc + s.grandTotalPaise, 0);
    const taxCollectedPaise = finalisedSales.reduce((acc, s) => acc + s.taxTotalPaise, 0);
    const collectionsPaise = periodPayments.reduce((acc, p) => acc + p.amountPaise, 0);
    const expensesPaise = periodExpenses.reduce((acc, e) => acc + e.amountPaise, 0);
    const totalReceivablesPaise = customers.reduce((acc, c) => acc + Math.max(0, c.receivableBalancePaise || 0), 0);

    // Estimated gross margin: only lines where cost data > 0 (SRS Sec 13: missing cost not treated as zero)
    let costKnownRevenuePaise = 0;
    let costKnownCostPaise = 0;
    finalisedSales.forEach((s) => {
      s.items.forEach((item) => {
        if (item.costPricePaise > 0) {
          costKnownRevenuePaise += item.taxablePaise;
          costKnownCostPaise += Math.round(item.costPricePaise * item.quantity);
        }
      });
    });
    const estimatedGrossMarginPaise = costKnownRevenuePaise - costKnownCostPaise;

    // Repeat customers: > 1 finalised sale in selected period
    const custCounts = new Map<string, number>();
    finalisedSales.forEach((s) => {
      if (s.customerId) {
        custCounts.set(s.customerId, (custCounts.get(s.customerId) || 0) + 1);
      }
    });
    const repeatCustomersCount = Array.from(custCounts.values()).filter((c) => c > 1).length;
    const avgTransactionPaise = finalisedSales.length > 0 ? Math.round(netSalesPaise / finalisedSales.length) : 0;

    return {
      finalisedSales,
      voidedSales,
      periodPayments,
      periodExpenses,
      grossSalesPaise,
      discountsPaise,
      netSalesPaise,
      taxCollectedPaise,
      collectionsPaise,
      expensesPaise,
      totalReceivablesPaise,
      costKnownRevenuePaise,
      estimatedGrossMarginPaise,
      repeatCustomersCount,
      avgTransactionPaise,
    };
  }, [sales, payments, expenses, customers, startDate, endDate, tz]);

  const receivablesList = useMemo(
    () =>
      customers
        .filter((c) => (c.receivableBalancePaise || 0) > 0)
        .sort((a, b) => b.receivableBalancePaise - a.receivableBalancePaise),
    [customers],
  );

  const stockItems = useMemo(
    () => catalogue.filter((c) => c.itemType === 'PRODUCT' && c.isStockItem),
    [catalogue],
  );

  const staffPerformance = useMemo(() => {
    const map = new Map<
      string,
      { uid: string; name: string; role: string; salesCount: number; salesTotalPaise: number; ordersHandled: number }
    >();
    members.forEach((m) => {
      map.set(m.userId, {
        uid: m.userId,
        name: m.displayName,
        role: ROLE_LABELS[m.role] || m.role,
        salesCount: 0,
        salesTotalPaise: 0,
        ordersHandled: 0,
      });
    });
    periodData.finalisedSales.forEach((s) => {
      const existing = map.get(s.createdBy) || {
        uid: s.createdBy,
        name: s.createdByName,
        role: 'Staff',
        salesCount: 0,
        salesTotalPaise: 0,
        ordersHandled: 0,
      };
      existing.salesCount += 1;
      existing.salesTotalPaise += s.grandTotalPaise;
      map.set(s.createdBy, existing);
    });
    orders.forEach((o) => {
      if (!o.assigneeId) return;
      const existing = map.get(o.assigneeId);
      if (existing) existing.ordersHandled += 1;
    });
    return Array.from(map.values()).sort((a, b) => b.salesTotalPaise - a.salesTotalPaise);
  }, [members, periodData.finalisedSales, orders]);

  const handleExportCurrentCsv = () => {
    if (!perms.exportData) return;
    if (tab === 'sales') {
      exportToCsv(
        `${tenant.invoicePrefix}-sales-${startDate}-to-${endDate}.csv`,
        ['Invoice Number', 'Sale Ref', 'Date (IST)', 'Customer', 'Status', 'Taxable (INR)', 'Tax (INR)', 'Grand Total (INR)', 'Paid (INR)', 'Due (INR)'],
        periodData.finalisedSales.map((s) => [
          s.invoiceNumber,
          s.saleRef,
          formatDateTimeIST(s.finalisedAt || s.createdAt, tz),
          s.customerName,
          s.paymentStatus,
          paiseToRupees(s.taxableTotalPaise).toFixed(2),
          paiseToRupees(s.taxTotalPaise).toFixed(2),
          paiseToRupees(s.grandTotalPaise).toFixed(2),
          paiseToRupees(s.paidAmountPaise).toFixed(2),
          paiseToRupees(s.dueAmountPaise).toFixed(2),
        ]),
      );
    } else if (tab === 'receivables') {
      exportToCsv(
        `${tenant.invoicePrefix}-receivables-${todayKey}.csv`,
        ['Customer Ref', 'Name', 'Phone', 'Email', 'Customer Due (INR)'],
        receivablesList.map((c) => [
          c.customerRef,
          c.name,
          c.phone,
          c.email,
          paiseToRupees(c.receivableBalancePaise).toFixed(2),
        ]),
      );
    } else if (tab === 'inventory') {
      exportToCsv(
        `${tenant.invoicePrefix}-inventory-${todayKey}.csv`,
        ['SKU', 'Product Name', 'Category', 'Unit', 'Stock on Hand', 'Reorder Level', 'Cost Price (INR)', 'Selling Price (INR)'],
        stockItems.map((i) => [
          i.sku,
          i.name,
          i.category,
          i.unit,
          i.quantityOnHand,
          i.reorderThreshold,
          paiseToRupees(i.costPricePaise).toFixed(2),
          paiseToRupees(i.sellingPricePaise).toFixed(2),
        ]),
      );
    } else if (tab === 'staff') {
      exportToCsv(
        `${tenant.invoicePrefix}-staff-activity-${startDate}-to-${endDate}.csv`,
        ['Staff Name', 'Role', 'Finalised Sales Count', 'Net Sales Total (INR)', 'Assigned Orders/Jobs'],
        staffPerformance.map((st) => [
          st.name,
          st.role,
          st.salesCount,
          paiseToRupees(st.salesTotalPaise).toFixed(2),
          st.ordersHandled,
        ]),
      );
    } else if (tab === 'audit') {
      exportToCsv(
        `${tenant.invoicePrefix}-audit-logs-${todayKey}.csv`,
        ['Timestamp (IST)', 'Actor Email', 'Role', 'Action', 'Target', 'Outcome', 'Details'],
        auditLogs.map((a) => [
          formatDateTimeIST(a.timestamp, tz),
          a.actorEmail,
          a.actorRole,
          a.action,
          `${a.targetType}:${a.targetId}`,
          a.outcome,
          a.details,
        ]),
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Reports, Exports & Audit Trail</h1>
          <p className="text-sm text-slate-500">
            Timezone: <span className="font-mono">{tz}</span> · Reconciled directly to finalised sales, payments, and
            ledger records.
          </p>
        </div>
        {perms.exportData ? (
          <button
            type="button"
            onClick={handleExportCurrentCsv}
            disabled={!validDateRange}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            Export Current Report (CSV)
          </button>
        ) : (
          <div className="text-xs text-slate-500">CSV export requires Owner or Manager permission.</div>
        )}
      </div>

      {/* Date Range Filter */}
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <label className="block text-xs font-semibold text-slate-600">From Date (IST)</label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="mt-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600">To Date (IST)</label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="mt-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
          />
        </div>
        {!validDateRange && (
          <div className="text-xs font-semibold text-rose-700">Start date must be before or equal to End date.</div>
        )}
      </div>

      {/* Precise Financial Definitions Grid (UB-REP-008) */}
      {perms.viewDashboardFinancials && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
              {UI_STRINGS.labels.grossSales}
            </div>
            <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
              {formatINR(periodData.grossSalesPaise)}
            </div>
            <div className="mt-1 text-xs text-slate-500">Before discounts; excludes voided sales</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
              {UI_STRINGS.labels.netSales}
            </div>
            <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
              {formatINR(periodData.netSalesPaise)}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {periodData.finalisedSales.length} invoices · Avg {formatINR(periodData.avgTransactionPaise)}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
              {UI_STRINGS.labels.collections}
            </div>
            <div className="mt-1 font-mono text-xl font-bold text-emerald-700 tabular-nums">
              {formatINR(periodData.collectionsPaise)}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {periodData.periodPayments.length} recorded receipts (manual entries included)
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
              {UI_STRINGS.labels.estimatedGrossMargin}
            </div>
            <div className="mt-1 font-mono text-xl font-bold text-teal-800 tabular-nums">
              {periodData.costKnownRevenuePaise > 0 ? formatINR(periodData.estimatedGrossMarginPaise) : '—'}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              Estimate on lines with recorded cost only; {periodData.repeatCustomersCount} repeat customers
            </div>
          </div>
        </div>
      )}

      {/* Report Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
        {perms.viewDashboardFinancials && (
          <>
            <button
              type="button"
              onClick={() => setTab('sales')}
              className={`rounded-lg px-3.5 py-2 text-sm font-semibold ${
                tab === 'sales' ? 'bg-teal-50 text-teal-800' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <FileSpreadsheet className="mr-1.5 inline h-4 w-4" />
              Sales & Tax
            </button>
            <button
              type="button"
              onClick={() => setTab('receivables')}
              className={`rounded-lg px-3.5 py-2 text-sm font-semibold ${
                tab === 'receivables' ? 'bg-teal-50 text-teal-800' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Customer Receivables ({receivablesList.length})
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => setTab('inventory')}
          className={`rounded-lg px-3.5 py-2 text-sm font-semibold ${
            tab === 'inventory' ? 'bg-teal-50 text-teal-800' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Stock & Valuation
        </button>
        {perms.viewDashboardFinancials && (
          <button
            type="button"
            onClick={() => setTab('staff')}
            className={`rounded-lg px-3.5 py-2 text-sm font-semibold ${
              tab === 'staff' ? 'bg-teal-50 text-teal-800' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Staff Activity
          </button>
        )}
        {perms.viewAuditLogs && (
          <button
            type="button"
            onClick={() => setTab('audit')}
            className={`rounded-lg px-3.5 py-2 text-sm font-semibold ${
              tab === 'audit' ? 'bg-teal-50 text-teal-800' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <ShieldCheck className="mr-1.5 inline h-4 w-4" />
            Audit Trail ({auditLogs.length})
          </button>
        )}
      </div>

      {/* Tab Contents */}
      {tab === 'sales' && perms.viewDashboardFinancials && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Invoice</th>
                  <th className="px-4 py-3">Date (IST)</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3 text-right">Taxable</th>
                  <th className="px-4 py-3 text-right">GST / Tax</th>
                  <th className="px-4 py-3 text-right">Grand Total</th>
                  <th className="px-4 py-3 text-right">Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {periodData.finalisedSales.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-500">
                      No finalised invoices in this date range.
                    </td>
                  </tr>
                ) : (
                  periodData.finalisedSales.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                        {s.invoiceNumber}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600">
                        {formatDateIST(s.finalisedAt || s.createdAt, tz)}
                      </td>
                      <td className="px-4 py-3 text-slate-900">{s.customerName}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs tabular-nums">
                        {formatINR(s.taxableTotalPaise)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                        {formatINR(s.taxTotalPaise)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        {formatINR(s.grandTotalPaise)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs font-semibold text-amber-700 tabular-nums">
                        {s.dueAmountPaise > 0 ? formatINR(s.dueAmountPaise) : 'Settled'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'receivables' && perms.viewDashboardFinancials && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Ref</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Phone</th>
                  <th className="px-4 py-3 text-right">{UI_STRINGS.labels.customerDue}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {receivablesList.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-10 text-center text-sm text-slate-500">
                      Zero outstanding receivables across all customers.
                    </td>
                  </tr>
                ) : (
                  receivablesList.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-slate-700">
                        {c.customerRef}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">{c.name}</td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-600">{c.phone || '—'}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-bold text-amber-700 tabular-nums">
                        {formatINR(c.receivableBalancePaise)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'inventory' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">SKU</th>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3 text-right">{UI_STRINGS.labels.stockOnHand}</th>
                  <th className="px-4 py-3 text-right">Reorder At</th>
                  <th className="px-4 py-3 text-right">Est. Cost Valuation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {stockItems.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-sm text-slate-500">
                      No stocked items configured.
                    </td>
                  </tr>
                ) : (
                  stockItems.map((i) => (
                    <tr key={i.id} className="hover:bg-slate-50">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-600">{i.sku || '—'}</td>
                      <td className="px-4 py-3 font-medium text-slate-900">{i.name}</td>
                      <td
                        className={`whitespace-nowrap px-4 py-3 text-right font-mono font-semibold tabular-nums ${
                          i.quantityOnHand <= i.reorderThreshold ? 'text-amber-700' : 'text-slate-900'
                        }`}
                      >
                        {i.quantityOnHand} {i.unit}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs text-slate-500 tabular-nums">
                        {i.reorderThreshold}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        {formatINR(Math.max(0, i.quantityOnHand) * (i.costPricePaise || 0))}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'staff' && perms.viewDashboardFinancials && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3 text-right">Invoices Created</th>
                  <th className="px-4 py-3 text-right">Sales Volume</th>
                  <th className="px-4 py-3 text-right">Assigned Jobs/Orders</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {staffPerformance.map((st) => (
                  <tr key={st.uid} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-slate-900">{st.name}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{st.role}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono tabular-nums">{st.salesCount}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                      {formatINR(st.salesTotalPaise)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono tabular-nums">
                      {st.ordersHandled}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'audit' && perms.viewAuditLogs && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Timestamp (IST)</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Details</th>
                  <th className="px-4 py-3">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-sm text-slate-500">
                      No audit events logged yet.
                    </td>
                  </tr>
                ) : (
                  auditLogs.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-600">
                        {formatDateTimeIST(a.timestamp, tz)}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="font-medium text-slate-900">{a.actorEmail}</div>
                        <div className="text-slate-500">{a.actorRole}</div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-slate-800">
                        {a.action}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">{a.details}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs font-semibold">
                        <span className={a.outcome === 'SUCCESS' ? 'text-emerald-700' : 'text-rose-700'}>
                          {a.outcome}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
