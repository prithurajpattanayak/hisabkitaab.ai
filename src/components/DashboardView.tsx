import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarClock,
  IndianRupee,
  Plus,
  Receipt,
  Sparkles,
  UserPlus,
  Users,
} from 'lucide-react';
import { UI_STRINGS } from '../i18n/strings';
import {
  ROLE_PERMISSIONS,
  type CatalogueItem,
  type Customer,
  type Expense,
  type Lead,
  type Order,
  type Payment,
  type RoleKey,
  type Sale,
  type Task,
  type Tenant,
} from '../types/ubos';
import { formatDateIST, formatDateTimeIST, formatINR, getISTDateKey, toDateObj } from '../utils/format';

export type NavTab =
  | 'dashboard'
  | 'customers'
  | 'leads'
  | 'pos'
  | 'sales'
  | 'payments'
  | 'catalogue'
  | 'inventory'
  | 'operations'
  | 'tasks'
  | 'reports'
  | 'team'
  | 'settings';

interface DashboardViewProps {
  tenant: Tenant;
  role: RoleKey;
  customers: Customer[];
  catalogue: CatalogueItem[];
  sales: Sale[];
  payments: Payment[];
  expenses: Expense[];
  orders: Order[];
  tasks: Task[];
  leads?: Lead[];
  onNavigate: (tab: NavTab) => void;
}

type PeriodPreset = 'today' | 'yesterday' | 'week' | 'month' | 'custom';

export const DashboardView: React.FC<DashboardViewProps> = ({
  tenant,
  role,
  customers,
  catalogue,
  sales,
  payments,
  expenses,
  orders,
  tasks,
  leads = [],
  onNavigate,
}) => {
  const perms = ROLE_PERMISSIONS[role];
  const tz = tenant.timezone || 'Asia/Kolkata';
  const todayKey = getISTDateKey(new Date(), tz);

  const [preset, setPreset] = useState<PeriodPreset>('month');
  const [customStart, setCustomStart] = useState(todayKey);
  const [customEnd, setCustomEnd] = useState(todayKey);
  const [showChartTable, setShowChartTable] = useState(false);

  const { startKey, endKey, rangeLabel } = useMemo(() => {
    const now = new Date();
    if (preset === 'today') {
      return { startKey: todayKey, endKey: todayKey, rangeLabel: `Today (${formatDateIST(now, tz)})` };
    }
    if (preset === 'yesterday') {
      const yest = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      const yKey = getISTDateKey(yest, tz);
      return { startKey: yKey, endKey: yKey, rangeLabel: `Yesterday (${formatDateIST(yest, tz)})` };
    }
    if (preset === 'week') {
      const weekAgo = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
      return { startKey: getISTDateKey(weekAgo, tz), endKey: todayKey, rangeLabel: 'Last 7 days' };
    }
    if (preset === 'month') {
      const monthStart = `${todayKey.slice(0, 7)}-01`;
      return { startKey: monthStart, endKey: todayKey, rangeLabel: 'This month' };
    }
    return { startKey: customStart, endKey: customEnd, rangeLabel: `${customStart} to ${customEnd}` };
  }, [preset, todayKey, customStart, customEnd, tz]);

  const metrics = useMemo(() => {
    const inRange = (d: Date | null) => {
      if (!d) return false;
      const key = getISTDateKey(d, tz);
      return key >= startKey && key <= endKey;
    };

    const finalisedInPeriod = sales.filter((s) => s.status === 'FINALISED' && inRange(toDateObj(s.finalisedAt) || toDateObj(s.createdAt)));
    const voidedInPeriod = sales.filter((s) => s.status === 'VOIDED' && inRange(toDateObj(s.finalisedAt) || toDateObj(s.createdAt)));

    const grossSalesPaise = [...finalisedInPeriod, ...voidedInPeriod].reduce((sum, s) => sum + s.subtotalPaise, 0);
    const netSalesPaise = finalisedInPeriod.reduce((sum, s) => sum + s.grandTotalPaise, 0);

    const paymentsInPeriod = payments.filter((p) => p.status === 'RECORDED' && inRange(toDateObj(p.receivedAt) || toDateObj(p.createdAt)));
    const collectionsPaise = paymentsInPeriod.reduce((sum, p) => sum + p.amountPaise, 0);

    const outstandingPaise = customers.reduce((sum, c) => sum + Math.max(0, c.receivableBalancePaise || 0), 0);

    const expensesInPeriod = expenses.filter((e) => e.expenseDate >= startKey && e.expenseDate <= endKey);
    const expensesPaise = expensesInPeriod.reduce((sum, e) => sum + e.amountPaise, 0);

    // Estimated gross margin only for items with cost data recorded (SRS 13)
    let costKnownSalesPaise = 0;
    let costKnownCogsPaise = 0;
    finalisedInPeriod.forEach((s) => {
      s.items.forEach((it) => {
        if (it.costPricePaise > 0) {
          costKnownSalesPaise += it.taxablePaise;
          costKnownCogsPaise += Math.round(it.costPricePaise * it.quantity);
        }
      });
    });
    const estimatedGrossMarginPaise = costKnownSalesPaise - costKnownCogsPaise;

    // Repeat customers (>= 2 finalised sales in period)
    const custCounts = new Map<string, number>();
    finalisedInPeriod.forEach((s) => {
      if (s.customerId) {
        custCounts.set(s.customerId, (custCounts.get(s.customerId) || 0) + 1);
      }
    });
    const repeatCustomers = Array.from(custCounts.values()).filter((c) => c >= 2).length;
    const avgTransactionPaise = finalisedInPeriod.length > 0 ? Math.round(netSalesPaise / finalisedInPeriod.length) : 0;

    const lowStockItems = catalogue.filter((c) => c.active && c.isStockItem && c.quantityOnHand <= c.reorderThreshold);

    // Daily chart buckets (last 7 days or selected range up to 14 points)
    const dayMap = new Map<string, { sales: number; collections: number }>();
    finalisedInPeriod.forEach((s) => {
      const k = getISTDateKey(toDateObj(s.finalisedAt) || toDateObj(s.createdAt), tz);
      const prev = dayMap.get(k) || { sales: 0, collections: 0 };
      prev.sales += s.grandTotalPaise;
      dayMap.set(k, prev);
    });
    paymentsInPeriod.forEach((p) => {
      const k = getISTDateKey(toDateObj(p.receivedAt) || toDateObj(p.createdAt), tz);
      const prev = dayMap.get(k) || { sales: 0, collections: 0 };
      prev.collections += p.amountPaise;
      dayMap.set(k, prev);
    });
    const chartSeries = Array.from(dayMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-10)
      .map(([dateKey, vals]) => ({ dateKey, ...vals }));

    return {
      grossSalesPaise,
      netSalesPaise,
      collectionsPaise,
      outstandingPaise,
      expensesPaise,
      estimatedGrossMarginPaise,
      hasCostData: costKnownSalesPaise > 0,
      repeatCustomers,
      avgTransactionPaise,
      finalisedCount: finalisedInPeriod.length,
      lowStockItems,
      chartSeries,
    };
  }, [sales, payments, customers, expenses, catalogue, startKey, endKey, tz]);

  const openOrders = orders.filter((o) => !o.isTerminal).slice(0, 6);
  const openTasks = tasks.filter((t) => t.status !== 'COMPLETED').slice(0, 5);
  const maxChartVal = Math.max(100, ...metrics.chartSeries.flatMap((d) => [d.sales, d.collections]));

  const missedFollowUpsCount = useMemo(() => {
    const nowMs = Date.now();
    return leads.filter((l) => {
      if (l.stage === 'CONVERTED' || l.stage === 'LOST') return false;
      const nextDue = toDateObj(l.nextFollowUpAt);
      if (nextDue && nextDue.getTime() < nowMs) return true;
      const last = toDateObj(l.lastContactedAt) || toDateObj(l.updatedAt) || toDateObj(l.createdAt);
      return last ? nowMs - last.getTime() >= 24 * 60 * 60 * 1000 : false;
    }).length;
  }, [leads]);

  const urgentHighLeadsCount = useMemo(
    () =>
      leads.filter(
        (l) => (l.priority === 'URGENT' || l.priority === 'HIGH') && l.stage !== 'CONVERTED' && l.stage !== 'LOST',
      ).length,
    [leads],
  );

  return (
    <div className="space-y-6">
      {/* Toolbar: Period filters & Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
            {(
              [
                ['today', 'Today'],
                ['yesterday', 'Yesterday'],
                ['week', 'This Week'],
                ['month', 'This Month'],
                ['custom', 'Custom'],
              ] as Array<[PeriodPreset, string]>
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setPreset(k)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  preset === k ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {preset === 'custom' && (
            <div className="flex items-center gap-2 text-xs">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-200 rounded-md bg-white"
              />
              <span className="text-slate-400">to</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-200 rounded-md bg-white"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {perms.createSales && tenant.enabledModules.includes('sales') && (
            <button
              type="button"
              onClick={() => onNavigate('pos')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              New Sale
            </button>
          )}
          {perms.manageCustomers && tenant.enabledModules.includes('crm') && (
            <button
              type="button"
              onClick={() => onNavigate('customers')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Add Customer
            </button>
          )}
          {perms.manageOperations &&
            (tenant.enabledModules.includes('appointments') ||
              tenant.enabledModules.includes('job_cards') ||
              tenant.enabledModules.includes('orders')) && (
              <button
                type="button"
                onClick={() => onNavigate('operations')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
              >
                <CalendarClock className="w-3.5 h-3.5" />
                New Booking / Job
              </button>
            )}
          {tenant.enabledModules.includes('crm') && (perms.manageCustomers || perms.manageOperations) && (
            <button
              type="button"
              onClick={() => onNavigate('leads')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Lead Rescue &amp; AI
            </button>
          )}
        </div>
      </div>

      {/* Smart Lead Rescue & Performance Callout */}
      {tenant.enabledModules.includes('crm') && (perms.manageCustomers || perms.manageOperations || perms.viewDashboardFinancials) && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-5 text-xs">
            <div>
              <span className="text-slate-500">Active Leads: </span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {leads.filter((l) => l.stage !== 'CONVERTED' && l.stage !== 'LOST').length}
              </span>
            </div>
            <div>
              <span className="text-slate-500">Urgent / High Priority: </span>
              <span className="font-mono font-semibold text-rose-700 tabular-nums">{urgentHighLeadsCount}</span>
            </div>
            <div>
              <span className="text-slate-500">Missed Follow-ups: </span>
              <span className={`font-mono font-semibold tabular-nums ${missedFollowUpsCount > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                {missedFollowUpsCount}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('leads')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:underline whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Open Intake Agent, Rescue &amp; AI Insights →
          </button>
        </div>
      )}

      {/* Role-scoped KPI Grid (SRS 13 & 13.1) */}
      {perms.viewDashboardFinancials ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <button
            type="button"
            onClick={() => onNavigate('sales')}
            className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-300 transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>{UI_STRINGS.labels.netSales}</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
            </div>
            <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums mt-2">
              {formatINR(metrics.netSalesPaise)}
            </p>
            <p className="text-xs text-slate-500 mt-1.5">
              Gross: <span className="font-mono tabular-nums">{formatINR(metrics.grossSalesPaise)}</span> · {metrics.finalisedCount} finalised
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('payments')}
            className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-300 transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>{UI_STRINGS.labels.collections}</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
            </div>
            <p className="font-mono text-2xl font-semibold text-emerald-700 tabular-nums mt-2">
              {formatINR(metrics.collectionsPaise)}
            </p>
            <p className="text-xs text-slate-500 mt-1.5">Includes manual cash/UPI entries</p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('customers')}
            className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-300 transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>{UI_STRINGS.labels.outstandingReceivables}</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
            </div>
            <p className="font-mono text-2xl font-semibold text-amber-700 tabular-nums mt-2">
              {formatINR(metrics.outstandingPaise)}
            </p>
            <p className="text-xs text-slate-500 mt-1.5">Total unpaid customer ledger balance</p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('payments')}
            className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-300 transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>{UI_STRINGS.labels.expenses}</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
            </div>
            <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums mt-2">
              {formatINR(metrics.expensesPaise)}
            </p>
            <p className="text-xs text-slate-500 mt-1.5">
              {metrics.hasCostData
                ? `Est. margin: ${formatINR(metrics.estimatedGrossMarginPaise)}`
                : 'Add item cost prices for margin estimate'}
            </p>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs text-slate-500">Active Customers</p>
            <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums mt-2">{customers.length}</p>
            <p className="text-xs text-slate-500 mt-1">Tenant directory</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs text-slate-500">Open Orders / Jobs</p>
            <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums mt-2">{openOrders.length}</p>
            <p className="text-xs text-slate-500 mt-1">In progress across workspace</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs text-slate-500">Low Stock Alerts</p>
            <p className="font-mono text-2xl font-semibold text-amber-700 tabular-nums mt-2">{metrics.lowStockItems.length}</p>
            <p className="text-xs text-slate-500 mt-1">Items at or below reorder threshold</p>
          </div>
        </div>
      )}

      {/* Secondary operational metrics + Chart (Owner/Manager only for financials) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {perms.viewDashboardFinancials && (
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Net Sales vs Collections</h3>
                <p className="text-xs text-slate-500">{rangeLabel} · Timezone {tz}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowChartTable((v) => !v)}
                className="text-xs font-medium text-teal-700 hover:underline whitespace-nowrap shrink-0"
              >
                {showChartTable ? 'View Chart' : 'View Table'}
              </button>
            </div>

            {metrics.chartSeries.length === 0 ? (
              <div className="py-12 text-center border border-dashed border-slate-200 rounded-lg">
                <Receipt className="w-6 h-6 text-slate-300 mx-auto mb-2" />
                <p className="text-sm text-slate-600">No finalised sales or payments in this period</p>
                <p className="text-xs text-slate-400 mt-1">Create a sale in POS to see daily cashflow reconciliation.</p>
              </div>
            ) : showChartTable ? (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="text-left py-2 font-medium">Date</th>
                      <th className="text-right py-2 font-medium">Net Sales</th>
                      <th className="text-right py-2 font-medium">Collections</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {metrics.chartSeries.map((d) => (
                      <tr key={d.dateKey}>
                        <td className="py-2 text-slate-700">{formatDateIST(d.dateKey, tz)}</td>
                        <td className="py-2 text-right text-slate-900">{formatINR(d.sales)}</td>
                        <td className="py-2 text-right text-emerald-700">{formatINR(d.collections)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="h-48 flex items-end gap-3 pt-4 border-b border-slate-100 pb-2" role="img" aria-label="Bar chart comparing net sales and collections">
                  {metrics.chartSeries.map((d) => {
                    const salesH = Math.max(4, Math.round((d.sales / maxChartVal) * 140));
                    const collH = Math.max(4, Math.round((d.collections / maxChartVal) * 140));
                    return (
                      <div key={d.dateKey} className="flex-1 flex flex-col items-center gap-1 min-w-0">
                        <div className="w-full flex items-end justify-center gap-1 h-36">
                          <div
                            title={`Net Sales: ${formatINR(d.sales)}`}
                            style={{ height: `${salesH}px` }}
                            className="w-3 sm:w-4 bg-slate-800 rounded-t"
                          />
                          <div
                            title={`Collections: ${formatINR(d.collections)}`}
                            style={{ height: `${collH}px` }}
                            className="w-3 sm:w-4 bg-teal-600 rounded-t"
                          />
                        </div>
                        <span className="text-[11px] font-mono text-slate-500 truncate max-w-full">
                          {d.dateKey.slice(5)}
                        </span>
                      </div>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
                  <div className="flex items-center gap-4">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 bg-slate-800 rounded-xs inline-block" /> Net sales
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 bg-teal-600 rounded-xs inline-block" /> Collections
                    </span>
                  </div>
                  <div className="flex items-center gap-4 font-mono tabular-nums">
                    <span>Avg bill: {formatINR(metrics.avgTransactionPaise)}</span>
                    <span>Repeat customers: {metrics.repeatCustomers}</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Recent Activity & Pending Work */}
        <div className={`${perms.viewDashboardFinancials ? 'lg:col-span-5' : 'lg:col-span-12'} bg-white border border-slate-200 rounded-xl p-5 space-y-4`}>
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Recent Transactions &amp; Activity</h3>
            <button
              type="button"
              onClick={() => onNavigate('sales')}
              className="text-xs font-medium text-teal-700 hover:underline"
            >
              View all
            </button>
          </div>

          {sales.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">No sales recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {sales.slice(0, 6).map((s) => (
                <div key={s.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">
                      {s.invoiceNumber || s.saleRef} · {s.customerName}
                    </p>
                    <p className="text-xs text-slate-500">
                      {formatDateTimeIST(s.finalisedAt || s.createdAt, tz)} · {s.status} · {s.paymentStatus}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono text-sm font-medium text-slate-900 tabular-nums">
                      {formatINR(s.grandTotalPaise)}
                    </p>
                    {s.dueAmountPaise > 0 && s.status === 'FINALISED' && (
                      <p className="font-mono text-xs text-amber-700 tabular-nums">Due {formatINR(s.dueAmountPaise)}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Row: Low Stock Alerts + Active Orders/Jobs + Open Tasks */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              Low Stock Items ({metrics.lowStockItems.length})
            </h3>
            {perms.manageInventory && (
              <button type="button" onClick={() => onNavigate('inventory')} className="text-xs font-medium text-teal-700 hover:underline">
                Restock
              </button>
            )}
          </div>
          {metrics.lowStockItems.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">All stocked items are above reorder thresholds.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {metrics.lowStockItems.slice(0, 5).map((item) => (
                <div key={item.id} className="py-2 flex items-center justify-between text-xs">
                  <span className="text-slate-800 font-medium truncate pr-2">{item.name}</span>
                  <span className="font-mono tabular-nums text-red-700 shrink-0">
                    {item.quantityOnHand} / {item.reorderThreshold} {item.unit}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <Users className="w-4 h-4 text-slate-500" />
              Active Orders &amp; Jobs ({openOrders.length})
            </h3>
            <button type="button" onClick={() => onNavigate('operations')} className="text-xs font-medium text-teal-700 hover:underline">
              Open board
            </button>
          </div>
          {openOrders.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">No open orders, bookings, or job cards.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {openOrders.map((o) => (
                <div key={o.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-800 truncate">
                      {o.orderRef} · {o.customerName}
                    </p>
                    <p className="text-slate-500 truncate">
                      {o.assigneeName} · {o.assetIdentifier || o.serviceName || o.orderKind}
                    </p>
                  </div>
                  <span className="text-slate-700 font-medium shrink-0">{o.stageLabel}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <IndianRupee className="w-4 h-4 text-slate-500" />
              Open Team Tasks ({openTasks.length})
            </h3>
            <button type="button" onClick={() => onNavigate('tasks')} className="text-xs font-medium text-teal-700 hover:underline">
              All tasks
            </button>
          </div>
          {openTasks.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">All assigned team tasks are completed.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {openTasks.map((t) => (
                <div key={t.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-800 truncate">{t.title}</p>
                    <p className="text-slate-500">{t.assigneeName} · Due {t.dueDate || 'Unscheduled'}</p>
                  </div>
                  <span className="text-amber-700 font-medium shrink-0">{t.status}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
