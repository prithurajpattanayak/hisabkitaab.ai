import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  BarChart3,
  Bell,
  Building2,
  CalendarClock,
  Check,
  CheckSquare,
  ChevronDown,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Plus,
  Receipt,
  RefreshCw,
  Settings,
  ShoppingCart,
  ShieldAlert,
  Sparkles,
  Tag,
  Users,
  UserCog,
  X,
} from 'lucide-react';
import { AuthOnboarding } from './components/AuthOnboarding';
import { CatalogueView } from './components/CatalogueView';
import { CustomersView } from './components/CustomersView';
import { DashboardView, type NavTab } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { InventorySuppliersView } from './components/InventorySuppliersView';
import { LeadRescueView } from './components/LeadRescueView';
import { OperationsTasksView } from './components/OperationsTasksView';
import { PaymentsExpensesView } from './components/PaymentsExpensesView';
import { PosSalesView } from './components/PosSalesView';
import { ReportsAuditView } from './components/ReportsAuditView';
import { TeamSettingsView } from './components/TeamSettingsView';
import { UI_STRINGS } from './i18n/strings';
import { auth, logOut, testConnection } from './lib/firebase';
import {
  getTenant,
  getTenantMember,
  listAuditLogs,
  listCatalogue,
  listCustomers,
  listExpenses,
  listLeads,
  listMembers,
  listNotifications,
  listOrders,
  listPayments,
  listPendingInvitationsForEmail,
  listPrivacyRequests,
  listSales,
  listStockMovements,
  listSuppliers,
  listTasks,
  listTenantInvitations,
  listUserTenants,
  markNotificationRead,
  upsertUserProfile,
  type ActorContext,
} from './services/ubosService';
import {
  INDUSTRY_TEMPLATES,
  PLAN_CATALOGUE,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  type AppNotification,
  type AuditLog,
  type CatalogueItem,
  type Customer,
  type Expense,
  type Invitation,
  type Lead,
  type Order,
  type Payment,
  type PrivacyRequest,
  type RoleKey,
  type Sale,
  type StockMovement,
  type Supplier,
  type Task,
  type Tenant,
  type TenantMember,
  type UserTenantIndex,
} from './types/ubos';
import { formatDateTimeIST } from './utils/format';

interface WorkspaceBundle {
  tenant: Tenant;
  member: TenantMember;
  members: TenantMember[];
  invitations: Invitation[];
  customers: Customer[];
  catalogue: CatalogueItem[];
  suppliers: Supplier[];
  stockMovements: StockMovement[];
  sales: Sale[];
  payments: Payment[];
  expenses: Expense[];
  orders: Order[];
  tasks: Task[];
  leads: Lead[];
  notifications: AppNotification[];
  auditLogs: AuditLog[];
  privacyRequests: PrivacyRequest[];
}

function HisabKitabWorkspace() {
  const [authReady, setAuthReady] = useState(false);
  const [connectionOk, setConnectionOk] = useState(true);
  const [authUser, setAuthUser] = useState<{ uid: string; email: string; displayName: string } | null>(null);

  const [userTenants, setUserTenants] = useState<UserTenantIndex[]>([]);
  const [pendingInvites, setPendingInvites] = useState<Invitation[]>([]);
  const [activeTenantId, setActiveTenantId] = useState<string | null>(null);
  const [creatingNewWorkspace, setCreatingNewWorkspace] = useState(false);

  const [bundle, setBundle] = useState<WorkspaceBundle | null>(null);
  const [loadingTenant, setLoadingTenant] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [prefillOrderForPos, setPrefillOrderForPos] = useState<Order | null>(null);
  const [prefillLeadForPos, setPrefillLeadForPos] = useState<Lead | null>(null);
  const [preselectedRepayCustomerId, setPreselectedRepayCustomerId] = useState<string | null>(null);

  useEffect(() => {
    testConnection().then((ok) => setConnectionOk(ok));
  }, []);

  const loadAccountContext = useCallback(async (uid: string, email: string, displayName: string) => {
    await upsertUserProfile(uid, email, displayName);
    const [tenantsList, invitesList] = await Promise.all([
      listUserTenants(uid),
      email ? listPendingInvitationsForEmail(email) : Promise.resolve([]),
    ]);
    const activeMemberships = tenantsList.filter((t) => t.status === 'active');
    setUserTenants(activeMemberships);
    setPendingInvites(invitesList);

    const savedId = localStorage.getItem(`ubos_active_tenant_${uid}`);
    const match = activeMemberships.find((t) => t.tenantId === savedId) || activeMemberships[0];
    setActiveTenantId(match ? match.tenantId : null);
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser || !fbUser.email) {
        setAuthUser(null);
        setUserTenants([]);
        setPendingInvites([]);
        setActiveTenantId(null);
        setBundle(null);
        setAuthReady(true);
        return;
      }
      const u = {
        uid: fbUser.uid,
        email: fbUser.email,
        displayName: fbUser.displayName || fbUser.email.split('@')[0] || 'Business User',
      };
      setAuthUser(u);
      try {
        await loadAccountContext(u.uid, u.email, u.displayName);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Unable to load account memberships.');
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, [loadAccountContext]);

  const loadTenantBundle = useCallback(
    async (tenantId: string, uid: string, silent = false) => {
      if (!silent) setLoadingTenant(true);
      else setRefreshing(true);
      setLoadError(null);
      try {
        const [tenant, member] = await Promise.all([
          getTenant(tenantId),
          getTenantMember(tenantId, uid),
        ]);
        if (!tenant || !member) {
          setBundle(null);
          setLoadError('Workspace or membership could not be found.');
          return;
        }
        if (member.status !== 'active' || tenant.status === 'suspended') {
          setBundle({
            tenant,
            member,
            members: [],
            invitations: [],
            customers: [],
            catalogue: [],
            suppliers: [],
            stockMovements: [],
            sales: [],
            payments: [],
            expenses: [],
            orders: [],
            tasks: [],
            leads: [],
            notifications: [],
            auditLogs: [],
            privacyRequests: [],
          });
          return;
        }

        const perms = ROLE_PERMISSIONS[member.role];
        const [
          members,
          customers,
          catalogue,
          suppliers,
          stockMovements,
          sales,
          payments,
          orders,
          tasks,
          leads,
          notifications,
          expenses,
          auditLogs,
          invitations,
          privacyRequests,
        ] = await Promise.all([
          listMembers(tenantId),
          listCustomers(tenantId),
          listCatalogue(tenantId),
          listSuppliers(tenantId),
          listStockMovements(tenantId),
          listSales(tenantId),
          listPayments(tenantId),
          listOrders(tenantId),
          listTasks(tenantId),
          listLeads(tenantId),
          listNotifications(tenantId),
          perms.manageExpenses ? listExpenses(tenantId) : Promise.resolve([]),
          perms.viewAuditLogs ? listAuditLogs(tenantId) : Promise.resolve([]),
          member.role === 'owner' ? listTenantInvitations(tenantId) : Promise.resolve([]),
          member.role === 'owner' ? listPrivacyRequests(tenantId) : Promise.resolve([]),
        ]);

        setBundle({
          tenant,
          member,
          members,
          invitations,
          customers,
          catalogue,
          suppliers,
          stockMovements,
          sales,
          payments,
          expenses,
          orders,
          tasks,
          leads,
          notifications,
          auditLogs,
          privacyRequests,
        });
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Unable to load workspace data.');
      } finally {
        setLoadingTenant(false);
        setRefreshing(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (authUser && activeTenantId && !creatingNewWorkspace) {
      localStorage.setItem(`ubos_active_tenant_${authUser.uid}`, activeTenantId);
      loadTenantBundle(activeTenantId, authUser.uid);
    }
  }, [authUser, activeTenantId, creatingNewWorkspace, loadTenantBundle]);

  const handleTenantReady = async (tenantId: string) => {
    if (!authUser) return;
    setCreatingNewWorkspace(false);
    await loadAccountContext(authUser.uid, authUser.email, authUser.displayName);
    setActiveTenantId(tenantId);
    setActiveTab('dashboard');
  };

  const handleRefresh = useCallback(async () => {
    if (!authUser || !activeTenantId) return;
    await loadTenantBundle(activeTenantId, authUser.uid, true);
  }, [authUser, activeTenantId, loadTenantBundle]);

  const navItems = useMemo(() => {
    if (!bundle) return [];
    const { tenant, member } = bundle;
    const perms = ROLE_PERMISSIONS[member.role];
    const mods = new Set(tenant.enabledModules);

    const items: Array<{ id: NavTab; label: string; icon: React.ReactNode }> = [
      { id: 'dashboard', label: UI_STRINGS.nav.dashboard, icon: <LayoutDashboard className="h-4 w-4" /> },
    ];

    if (mods.has('crm') && (perms.manageCustomers || perms.viewDashboardFinancials || perms.manageOperations)) {
      items.push({ id: 'customers', label: UI_STRINGS.nav.customers, icon: <Users className="h-4 w-4" /> });
      items.push({ id: 'leads', label: UI_STRINGS.nav.leads, icon: <Sparkles className="h-4 w-4" /> });
    }
    if (mods.has('sales') && perms.createSales) {
      items.push({ id: 'pos', label: UI_STRINGS.nav.pos, icon: <ShoppingCart className="h-4 w-4" /> });
    }
    if (mods.has('sales') && (perms.createSales || perms.viewDashboardFinancials)) {
      items.push({ id: 'sales', label: UI_STRINGS.nav.sales, icon: <Receipt className="h-4 w-4" /> });
    }
    if (mods.has('payments') && (perms.recordPayments || perms.viewDashboardFinancials)) {
      items.push({ id: 'payments', label: UI_STRINGS.nav.payments, icon: <CreditCard className="h-4 w-4" /> });
    }
    if (mods.has('catalogue') && (perms.manageCatalogue || perms.createSales || perms.manageOperations)) {
      items.push({ id: 'catalogue', label: UI_STRINGS.nav.catalogue, icon: <Tag className="h-4 w-4" /> });
    }
    if (mods.has('inventory') && (perms.manageInventory || perms.adjustStock || perms.viewReports)) {
      items.push({ id: 'inventory', label: UI_STRINGS.nav.inventory, icon: <Package className="h-4 w-4" /> });
    }
    if ((mods.has('orders') || mods.has('appointments') || mods.has('job_cards')) && perms.manageOperations) {
      items.push({ id: 'operations', label: UI_STRINGS.nav.operations, icon: <CalendarClock className="h-4 w-4" /> });
    }
    if (mods.has('tasks')) {
      items.push({ id: 'tasks', label: UI_STRINGS.nav.tasks, icon: <CheckSquare className="h-4 w-4" /> });
    }
    if (mods.has('reports') && perms.viewReports) {
      items.push({ id: 'reports', label: UI_STRINGS.nav.reports, icon: <BarChart3 className="h-4 w-4" /> });
    }
    if (perms.manageTeam || member.role === 'manager') {
      items.push({ id: 'team', label: UI_STRINGS.nav.team, icon: <UserCog className="h-4 w-4" /> });
    }
    if (perms.manageSettings) {
      items.push({ id: 'settings', label: UI_STRINGS.nav.settings, icon: <Settings className="h-4 w-4" /> });
    }
    return items;
  }, [bundle]);

  // Keep activeTab valid when switching tenants or toggling modules
  useEffect(() => {
    if (navItems.length > 0 && !navItems.some((item) => item.id === activeTab)) {
      setActiveTab('dashboard');
    }
  }, [navItems, activeTab]);

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
        Initialising HisabKitab.AI workspace...
      </div>
    );
  }

  if (!connectionOk) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md rounded-xl border border-rose-200 bg-white p-6 text-center space-y-3">
          <h1 className="text-lg font-bold text-slate-900">Unable to reach cloud database</h1>
          <p className="text-sm text-slate-600">
            Please verify your network connection and reload the workspace.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  if (!authUser || !activeTenantId || creatingNewWorkspace) {
    return (
      <AuthOnboarding
        user={authUser}
        pendingInvitations={pendingInvites}
        hasExistingTenants={userTenants.length > 0}
        onTenantReady={handleTenantReady}
        onCancelNewWorkspace={userTenants.length > 0 ? () => setCreatingNewWorkspace(false) : undefined}
      />
    );
  }

  if (loadingTenant && !bundle) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
        Loading business workspace...
      </div>
    );
  }

  if (loadError && !bundle) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <h2 className="text-lg font-bold text-slate-900">Workspace Load Error</h2>
          <p className="text-sm text-slate-600">{loadError}</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => loadTenantBundle(activeTenantId, authUser.uid)}
              className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => logOut()}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!bundle) return null;

  const { tenant, member } = bundle;
  const role: RoleKey = member.role;
  const actor: ActorContext = {
    uid: authUser.uid,
    email: authUser.email,
    displayName: member.displayName || authUser.displayName,
    role,
  };

  // Deactivated employee or suspended tenant gate (UB-ACC-009 / UB-IAM-004)
  if (member.status !== 'active' || tenant.status === 'suspended') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md rounded-xl border border-rose-200 bg-white p-6 space-y-4">
          <div className="flex items-center gap-2 text-rose-700">
            <ShieldAlert className="h-5 w-5" />
            <h2 className="text-base font-bold">
              {tenant.status === 'suspended' ? 'Workspace Suspended' : 'Workspace Access Deactivated'}
            </h2>
          </div>
          <p className="text-sm text-slate-600">
            Your membership in <strong>{tenant.name}</strong> is currently inactive. Historical transactions remain
            preserved for the business owner.
          </p>
          <div className="flex flex-wrap gap-2">
            {userTenants
              .filter((t) => t.tenantId !== tenant.id)
              .map((t) => (
                <button
                  key={t.tenantId}
                  type="button"
                  onClick={() => setActiveTenantId(t.tenantId)}
                  className="rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white"
                >
                  Switch to {t.tenantName}
                </button>
              ))}
            <button
              type="button"
              onClick={() => logOut()}
              className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  const unreadNotifications = bundle.notifications.filter(
    (n) => !n.read && (n.recipientId === authUser.uid || role === 'owner'),
  );

  const visibleNotifications = bundle.notifications.filter(
    (n) => n.recipientId === authUser.uid || role === 'owner' || role === 'manager',
  );

  const template = INDUSTRY_TEMPLATES[tenant.industryTemplate];
  const plan = PLAN_CATALOGUE[tenant.planCode];
  const activePageTitle = navItems.find((i) => i.id === activeTab)?.label || UI_STRINGS.appName;

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-white border-r border-slate-200">
      <div>
        {/* Brand + Workspace Switcher */}
        <div className="border-b border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-sm font-bold text-white">
                H
              </div>
              <div>
                <div className="text-sm font-bold tracking-tight text-slate-900">{UI_STRINGS.appName}</div>
                <div className="text-[11px] text-slate-500">{template.label}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="rounded p-1 text-slate-400 hover:bg-slate-100 lg:hidden"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Active Business Workspace
            </label>
            <div className="relative">
              <select
                value={activeTenantId}
                onChange={(e) => {
                  if (e.target.value === '__NEW__') {
                    setCreatingNewWorkspace(true);
                    return;
                  }
                  setActiveTenantId(e.target.value);
                  setActiveTab('dashboard');
                  setMobileMenuOpen(false);
                }}
                aria-label="Switch business workspace"
                className="w-full appearance-none rounded-lg border border-slate-300 bg-slate-50 py-1.5 pl-2.5 pr-7 text-xs font-semibold text-slate-900 focus:border-teal-600 focus:outline-none"
              >
                {userTenants.map((ut) => (
                  <option key={ut.tenantId} value={ut.tenantId}>
                    {ut.tenantName} ({ROLE_LABELS[ut.role]})
                  </option>
                ))}
                <option value="__NEW__">+ Create New Business Workspace</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 top-2 h-3.5 w-3.5 text-slate-500" />
            </div>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="space-y-0.5 p-3">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${
                  active
                    ? 'bg-teal-50 font-semibold text-teal-800'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className={active ? 'text-teal-700' : 'text-slate-400'}>{item.icon}</span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Footer User & Plan Context */}
      <div className="border-t border-slate-200 p-3 space-y-2.5">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs">
          <div className="font-semibold text-slate-900 truncate">{actor.displayName}</div>
          <div className="text-slate-500 truncate">{ROLE_LABELS[role]}</div>
          <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
            <span>{plan.name}</span>
            <span className="font-mono">{tenant.currency}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => logOut()}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 lg:block print:hidden">{sidebarContent}</aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden print:hidden">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative z-10 w-72 max-w-[85vw]">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-6 print:hidden">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 truncate">
                <Building2 className="hidden h-4 w-4 shrink-0 text-teal-700 sm:inline" />
                <span className="truncate">{tenant.name}</span>
                <span className="hidden text-slate-300 sm:inline">/</span>
                <span className="hidden text-slate-600 font-medium sm:inline truncate">{activePageTitle}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {pendingInvites.length > 0 && (
              <button
                type="button"
                onClick={() => setCreatingNewWorkspace(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
              >
                <Plus className="h-3.5 w-3.5" />
                {pendingInvites.length} Invite
              </button>
            )}

            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              title="Refresh workspace data"
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>

            {/* Notification Centre */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Notifications"
                className="relative rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100"
              >
                <Bell className="h-4 w-4" />
                {unreadNotifications.length > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-teal-700 px-1 font-mono text-[10px] font-bold text-white">
                    {unreadNotifications.length}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-xl border border-slate-200 bg-white shadow-xl z-40">
                  <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                    <span className="text-xs font-bold uppercase tracking-wide text-slate-700">
                      In-App Notifications
                    </span>
                    <button type="button" onClick={() => setNotifOpen(false)} className="text-slate-400 hover:text-slate-600">
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
                    {visibleNotifications.length === 0 ? (
                      <div className="px-4 py-8 text-center text-xs text-slate-500">No notifications yet.</div>
                    ) : (
                      visibleNotifications.map((n) => (
                        <div key={n.id} className={`px-4 py-3 text-xs ${n.read ? 'bg-white' : 'bg-teal-50/40'}`}>
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-semibold text-slate-900">{n.title}</span>
                            {!n.read && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await markNotificationRead(tenant.id, n.id);
                                  await handleRefresh();
                                }}
                                title="Mark read"
                                className="text-teal-700 hover:text-teal-900"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                          <p className="mt-1 text-slate-600">{n.message}</p>
                          <div className="mt-1 text-[11px] text-slate-400">
                            {n.category} · {formatDateTimeIST(n.createdAt, tenant.timezone)}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Active Workspace View */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {activeTab === 'dashboard' && (
            <DashboardView
              tenant={tenant}
              role={role}
              customers={bundle.customers}
              catalogue={bundle.catalogue}
              sales={bundle.sales}
              payments={bundle.payments}
              expenses={bundle.expenses}
              orders={bundle.orders}
              tasks={bundle.tasks}
              leads={bundle.leads}
              onNavigate={(tab) => setActiveTab(tab)}
            />
          )}

          {activeTab === 'customers' && (
            <CustomersView
              tenant={tenant}
              actor={actor}
              role={role}
              customers={bundle.customers}
              sales={bundle.sales}
              payments={bundle.payments}
              orders={bundle.orders}
              onRefresh={handleRefresh}
              onCollectRepayment={(custId) => {
                setPreselectedRepayCustomerId(custId);
                setActiveTab('payments');
              }}
            />
          )}

          {activeTab === 'leads' && (
            <LeadRescueView
              tenant={tenant}
              actor={actor}
              role={role}
              customers={bundle.customers}
              catalogue={bundle.catalogue}
              sales={bundle.sales}
              payments={bundle.payments}
              expenses={bundle.expenses}
              orders={bundle.orders}
              members={bundle.members}
              leads={bundle.leads}
              onRefresh={handleRefresh}
              onConvertLeadToSale={(lead) => {
                setPrefillLeadForPos(lead);
                setActiveTab('pos');
              }}
            />
          )}

          {activeTab === 'catalogue' && (
            <CatalogueView
              tenant={tenant}
              actor={actor}
              role={role}
              catalogue={bundle.catalogue}
              onRefresh={handleRefresh}
            />
          )}

          {(activeTab === 'pos' || activeTab === 'sales') && (
            <PosSalesView
              mode={activeTab}
              tenant={tenant}
              actor={actor}
              role={role}
              customers={bundle.customers}
              catalogue={bundle.catalogue}
              sales={bundle.sales}
              prefillOrder={prefillOrderForPos}
              onClearPrefillOrder={() => setPrefillOrderForPos(null)}
              prefillLead={prefillLeadForPos}
              onClearPrefillLead={() => setPrefillLeadForPos(null)}
              onRefresh={handleRefresh}
              onSwitchMode={(m) => setActiveTab(m)}
            />
          )}

          {activeTab === 'payments' && (
            <PaymentsExpensesView
              tenant={tenant}
              actor={actor}
              role={role}
              customers={bundle.customers}
              sales={bundle.sales}
              payments={bundle.payments}
              expenses={bundle.expenses}
              preselectedCustomerId={preselectedRepayCustomerId}
              onClearPreselectedCustomer={() => setPreselectedRepayCustomerId(null)}
              onRefresh={handleRefresh}
            />
          )}

          {activeTab === 'inventory' && (
            <InventorySuppliersView
              tenant={tenant}
              actor={actor}
              role={role}
              catalogue={bundle.catalogue}
              suppliers={bundle.suppliers}
              stockMovements={bundle.stockMovements}
              onRefresh={handleRefresh}
              onNavigateToCatalogue={() => setActiveTab('catalogue')}
            />
          )}

          {(activeTab === 'operations' || activeTab === 'tasks') && (
            <OperationsTasksView
              mode={activeTab}
              tenant={tenant}
              actor={actor}
              role={role}
              customers={bundle.customers}
              catalogue={bundle.catalogue}
              members={bundle.members}
              orders={bundle.orders}
              tasks={bundle.tasks}
              onConvertToSale={(ord) => {
                setPrefillOrderForPos(ord);
                setActiveTab('pos');
              }}
              onRefresh={handleRefresh}
              onSwitchMode={(m) => setActiveTab(m)}
            />
          )}

          {activeTab === 'reports' && (
            <ReportsAuditView
              tenant={tenant}
              role={role}
              customers={bundle.customers}
              catalogue={bundle.catalogue}
              sales={bundle.sales}
              payments={bundle.payments}
              expenses={bundle.expenses}
              orders={bundle.orders}
              members={bundle.members}
              auditLogs={bundle.auditLogs}
            />
          )}

          {(activeTab === 'team' || activeTab === 'settings') && (
            <TeamSettingsView
              mode={activeTab}
              tenant={tenant}
              actor={actor}
              role={role}
              members={bundle.members}
              invitations={bundle.invitations}
              customers={bundle.customers}
              catalogue={bundle.catalogue}
              sales={bundle.sales}
              payments={bundle.payments}
              orders={bundle.orders}
              privacyRequests={bundle.privacyRequests}
              onRefresh={handleRefresh}
              onSwitchMode={(m) => setActiveTab(m)}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <HisabKitabWorkspace />
    </ErrorBoundary>
  );
}
