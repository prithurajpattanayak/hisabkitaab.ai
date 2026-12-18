import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  Download,
  Lock,
  Mail,
  Shield,
  Sliders,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  changeTenantPlan,
  inviteEmployee,
  submitPrivacyRequest,
  updateMemberRoleOrStatus,
  updateTenantSettings,
  type ActorContext,
} from '../services/ubosService';
import {
  INDIAN_STATES,
  PLAN_CATALOGUE,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  type CatalogueItem,
  type Customer,
  type Invitation,
  type ModuleKey,
  type Order,
  type Payment,
  type PlanCode,
  type PrivacyRequest,
  type RoleKey,
  type Sale,
  type Tenant,
  type TenantMember,
} from '../types/ubos';
import { formatDateIST, formatDateTimeIST } from '../utils/format';

interface TeamSettingsViewProps {
  mode: 'team' | 'settings';
  tenant: Tenant;
  actor: ActorContext;
  role: RoleKey;
  members: TenantMember[];
  invitations: Invitation[];
  customers: Customer[];
  catalogue: CatalogueItem[];
  sales: Sale[];
  payments: Payment[];
  orders: Order[];
  privacyRequests: PrivacyRequest[];
  onRefresh: () => Promise<void>;
  onSwitchMode: (mode: 'team' | 'settings') => void;
}

const ALL_MODULES: Array<{ key: ModuleKey; label: string; desc: string }> = [
  { key: 'crm', label: 'Customer CRM', desc: 'Customer directory, ledger balance, timeline & notes' },
  { key: 'catalogue', label: 'Products & Services', desc: 'SKU, GST tax codes, prices & active/inactive state' },
  { key: 'sales', label: 'POS & Invoicing', desc: 'Billing counter, split payments, receipts & credit notes' },
  { key: 'payments', label: 'Payments & Expenses', desc: 'Repayment allocations, reversals & business expenses' },
  { key: 'inventory', label: 'Stock & Suppliers', desc: 'Stock on hand, purchase receipts, adjustments & alerts' },
  { key: 'orders', label: 'Orders', desc: 'Generic store, tailoring or laundry order tracking' },
  { key: 'appointments', label: 'Appointments', desc: 'Calendar slots with staff overlap & buffer protection' },
  { key: 'job_cards', label: 'Service Job Cards', desc: 'Asset/vehicle intake, diagnosis, estimate approval & parts' },
  { key: 'tasks', label: 'Team Tasks', desc: 'Internal staff task assignment & completion tracking' },
  { key: 'reports', label: 'Reports & Export', desc: 'Sales, receivables, inventory & staff reports' },
];

export const TeamSettingsView: React.FC<TeamSettingsViewProps> = ({
  mode,
  tenant,
  actor,
  role,
  members,
  invitations,
  customers,
  catalogue,
  sales,
  payments,
  orders,
  privacyRequests,
  onRefresh,
  onSwitchMode,
}) => {
  const perms = ROLE_PERMISSIONS[role];
  const tz = tenant.timezone || 'Asia/Kolkata';
  const currentPlan = PLAN_CATALOGUE[tenant.planCode];

  const [settingsTab, setSettingsTab] = useState<'profile' | 'modules' | 'plans' | 'privacy'>('profile');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Team invite form
  const [invName, setInvName] = useState('');
  const [invEmail, setInvEmail] = useState('');
  const [invRole, setInvRole] = useState<Exclude<RoleKey, 'owner'>>('cashier');
  const [invSubmitting, setInvSubmitting] = useState(false);

  // Business profile & GST form
  const [bizName, setBizName] = useState(tenant.name);
  const [legalName, setLegalName] = useState(tenant.legalName);
  const [bizPhone, setBizPhone] = useState(tenant.phone);
  const [bizEmail, setBizEmail] = useState(tenant.email);
  const [addrLine, setAddrLine] = useState(tenant.addressLine1);
  const [addrCity, setAddrCity] = useState(tenant.addressCity);
  const [addrState, setAddrState] = useState(tenant.addressState || 'Maharashtra');
  const [addrPin, setAddrPin] = useState(tenant.addressPin);
  const [gstRegistered, setGstRegistered] = useState(tenant.gstRegistered);
  const [gstin, setGstin] = useState(tenant.gstin);
  const [invoicePrefix, setInvoicePrefix] = useState(tenant.invoicePrefix);

  // Modules & Policies
  const [enabledModules, setEnabledModules] = useState<ModuleKey[]>(tenant.enabledModules);
  const [allowWalkInSales, setAllowWalkInSales] = useState(tenant.allowWalkInSales);
  const [allowNegativeStockOverride, setAllowNegativeStockOverride] = useState(tenant.allowNegativeStockOverride);
  const [allowBookingOverlap, setAllowBookingOverlap] = useState(tenant.allowBookingOverlap);
  const [bookingBufferMinutes, setBookingBufferMinutes] = useState(String(tenant.bookingBufferMinutes));

  const [savingSettings, setSavingSettings] = useState(false);

  // Privacy Request
  const [prvType, setPrvType] = useState<'DATA_EXPORT' | 'CUSTOMER_ERASURE' | 'TENANT_CLOSURE'>('DATA_EXPORT');
  const [prvTarget, setPrvTarget] = useState('');
  const [prvReason, setPrvReason] = useState('');
  const [prvSubmitting, setPrvSubmitting] = useState(false);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setInvSubmitting(true);
    try {
      await inviteEmployee({
        tenant,
        actor,
        employeeName: invName,
        email: invEmail,
        role: invRole,
      });
      await onRefresh();
      setInvName('');
      setInvEmail('');
      setFeedback({
        type: 'success',
        text: `Invitation sent to ${invEmail.toLowerCase()}. They can accept it immediately upon signing in with Google.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Unable to send invitation.' });
    } finally {
      setInvSubmitting(false);
    }
  };

  const handleMemberToggle = async (member: TenantMember, nextRole: RoleKey, nextStatus: 'active' | 'deactivated') => {
    setFeedback(null);
    try {
      await updateMemberRoleOrStatus({
        tenantId: tenant.id,
        actor,
        member,
        newRole: nextRole,
        newStatus: nextStatus,
      });
      await onRefresh();
      setFeedback({ type: 'success', text: `Updated membership for ${member.displayName}.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Unable to update member.' });
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setFeedback(null);
    try {
      const stateObj = INDIAN_STATES.find((s) => s.name === addrState);
      await updateTenantSettings(tenant.id, actor, {
        name: bizName.trim(),
        legalName: legalName.trim() || bizName.trim(),
        phone: bizPhone.trim(),
        email: bizEmail.trim(),
        addressLine1: addrLine.trim(),
        addressCity: addrCity.trim(),
        addressState: addrState,
        addressStateCode: stateObj?.code || tenant.addressStateCode || '27',
        addressPin: addrPin.trim(),
        gstRegistered,
        gstin: gstRegistered ? gstin.trim().toUpperCase() : '',
        invoicePrefix: (invoicePrefix.trim() || 'INV').toUpperCase(),
      });
      await onRefresh();
      setFeedback({ type: 'success', text: 'Business profile & GST configuration saved and audited.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to update settings.' });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveModulesPolicies = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setFeedback(null);
    try {
      await updateTenantSettings(tenant.id, actor, {
        enabledModules,
        allowWalkInSales,
        allowNegativeStockOverride,
        allowBookingOverlap,
        bookingBufferMinutes: Math.max(0, parseInt(bookingBufferMinutes, 10) || 0),
      });
      await onRefresh();
      setFeedback({
        type: 'success',
        text: 'Modules and operational policies updated. Historical data for disabled modules remains preserved.',
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to update policies.' });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSwitchPlan = async (planCode: PlanCode) => {
    setSavingSettings(true);
    setFeedback(null);
    try {
      await changeTenantPlan(tenant.id, actor, planCode);
      await onRefresh();
      setFeedback({
        type: 'success',
        text: `Workspace switched to ${PLAN_CATALOGUE[planCode].name}. All existing records remain intact and exportable.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Unable to change plan.' });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleFullBackupDownload = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      tenant,
      customers,
      catalogue,
      sales,
      payments,
      orders,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${tenant.invoicePrefix}-full-workspace-export.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleSubmitPrivacy = async (e: React.FormEvent) => {
    e.preventDefault();
    setPrvSubmitting(true);
    setFeedback(null);
    try {
      await submitPrivacyRequest({
        tenantId: tenant.id,
        actor,
        requestType: prvType,
        targetRef: prvTarget,
        reason: prvReason,
      });
      if (prvType === 'DATA_EXPORT') {
        handleFullBackupDownload();
      }
      await onRefresh();
      setPrvTarget('');
      setPrvReason('');
      setFeedback({ type: 'success', text: `Privacy request (${prvType}) logged and processed.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Unable to submit privacy request.' });
    } finally {
      setPrvSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            {mode === 'team' ? 'Staff Directory, Invitations & Roles' : 'Workspace Settings, Plans & Privacy'}
          </h1>
          <p className="text-sm text-slate-500">
            {mode === 'team'
              ? `Role-based access control for ${tenant.name}. Active seats: ${tenant.staffCount} / ${currentPlan.maxStaffAccounts}.`
              : 'Configure tax profile, optional modules, subscription entitlements, and DPDP data controls.'}
          </p>
        </div>
        {perms.manageSettings && (
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              onClick={() => onSwitchMode('team')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                mode === 'team' ? 'bg-teal-700 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Staff & Roles
            </button>
            <button
              type="button"
              onClick={() => onSwitchMode('settings')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                mode === 'settings' ? 'bg-teal-700 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Settings & Plans
            </button>
          </div>
        )}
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
          <button type="button" onClick={() => setFeedback(null)} className="opacity-70 hover:opacity-100">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* TEAM MODE */}
      {mode === 'team' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                <span className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Users className="h-4 w-4 text-teal-700" />
                  Business Employees ({members.filter((m) => m.status === 'active').length} active)
                </span>
                <span className="font-mono text-xs text-slate-500">
                  Plan seats: {tenant.staffCount} / {currentPlan.maxStaffAccounts}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Member</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Joined</th>
                      {perms.manageTeam && <th className="px-4 py-3 text-right">Manage</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {members.map((m) => (
                      <tr key={m.id} className={m.status === 'deactivated' ? 'bg-slate-50 text-slate-400' : ''}>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">{m.displayName}</div>
                          <div className="text-xs text-slate-500">
                            {m.email} · {m.employeeCode}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs font-semibold text-slate-700">
                          {perms.manageTeam && m.role !== 'owner' ? (
                            <select
                              value={m.role}
                              onChange={(e) => handleMemberToggle(m, e.target.value as RoleKey, m.status)}
                              aria-label={`Role for ${m.displayName}`}
                              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-800"
                            >
                              {(['manager', 'cashier', 'inventory', 'receptionist', 'technician'] as RoleKey[]).map(
                                (r) => (
                                  <option key={r} value={r}>
                                    {ROLE_LABELS[r]}
                                  </option>
                                ),
                              )}
                            </select>
                          ) : (
                            ROLE_LABELS[m.role]
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs font-semibold">
                          <span className={m.status === 'active' ? 'text-emerald-700' : 'text-rose-700'}>
                            {m.status === 'active' ? 'Active' : 'Deactivated'}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                          {formatDateIST(m.joinedAt, tz)}
                        </td>
                        {perms.manageTeam && (
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            {m.role === 'owner' ? (
                              <span className="text-xs text-slate-400">Primary Owner</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  handleMemberToggle(m, m.role, m.status === 'active' ? 'deactivated' : 'active')
                                }
                                className={`rounded border px-2.5 py-1 text-xs font-medium ${
                                  m.status === 'active'
                                    ? 'border-rose-200 text-rose-700 hover:bg-rose-50'
                                    : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                                }`}
                              >
                                {m.status === 'active' ? 'Deactivate' : 'Reactivate'}
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {invitations.length > 0 && (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <div className="border-b border-slate-200 px-4 py-3 text-sm font-bold text-slate-900">
                  Sent Invitations
                </div>
                <div className="divide-y divide-slate-100 text-sm">
                  {invitations.map((inv) => (
                    <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                      <div>
                        <div className="font-medium text-slate-900">
                          {inv.employeeName} <span className="text-xs text-slate-500">({inv.email})</span>
                        </div>
                        <div className="text-xs text-slate-500">
                          Role: {ROLE_LABELS[inv.role]} · Expires {formatDateIST(inv.expiresAt, tz)}
                        </div>
                      </div>
                      <span
                        className={`text-xs font-semibold uppercase ${
                          inv.status === 'accepted'
                            ? 'text-emerald-700'
                            : inv.status === 'pending'
                              ? 'text-amber-700'
                              : 'text-slate-500'
                        }`}
                      >
                        {inv.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Invite Employee Panel */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <UserPlus className="h-4 w-4 text-teal-700" />
              Invite Employee
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Employees sign in with their verified Google email and accept access strictly for this workspace.
            </p>
            {perms.manageTeam ? (
              <form onSubmit={handleInvite} className="mt-4 space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Employee Name *</label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={invName}
                    onChange={(e) => setInvName(e.target.value)}
                    placeholder="e.g. Priya Sharma"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Verified Google Email *</label>
                  <div className="relative mt-1">
                    <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                    <input
                      type="email"
                      required
                      maxLength={200}
                      value={invEmail}
                      onChange={(e) => setInvEmail(e.target.value)}
                      placeholder="staff@example.com"
                      className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Role Template *</label>
                  <select
                    value={invRole}
                    onChange={(e) => setInvRole(e.target.value as Exclude<RoleKey, 'owner'>)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  >
                    <option value="manager">Business Manager</option>
                    <option value="cashier">Cashier / Sales Executive</option>
                    <option value="inventory">Inventory Manager</option>
                    <option value="receptionist">Receptionist</option>
                    <option value="technician">Technician / Specialist</option>
                  </select>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                  Server rules block non-owners from elevating roles. Deactivating a member preserves historical
                  invoices and audit attribution.
                </div>
                <button
                  type="submit"
                  disabled={invSubmitting}
                  className="w-full rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {invSubmitting ? 'Sending...' : 'Create Invitation'}
                </button>
              </form>
            ) : (
              <div className="mt-4 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                <Lock className="h-4 w-4 shrink-0 text-slate-400" />
                Only the Business Owner can invite staff or change roles.
              </div>
            )}
          </div>
        </div>
      )}

      {/* SETTINGS MODE */}
      {mode === 'settings' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
            <button
              type="button"
              onClick={() => setSettingsTab('profile')}
              className={`rounded-lg px-3.5 py-2 text-sm font-semibold ${
                settingsTab === 'profile' ? 'bg-teal-50 text-teal-800' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Business Profile & GST
            </button>
            <button
              type="button"
              onClick={() => setSettingsTab('modules')}
              className={`rounded-lg px-3.5 py-2 text-sm font-semibold ${
                settingsTab === 'modules' ? 'bg-teal-50 text-teal-800' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Sliders className="mr-1.5 inline h-4 w-4" />
              Modules & Policies
            </button>
            <button
              type="button"
              onClick={() => setSettingsTab('plans')}
              className={`rounded-lg px-3.5 py-2 text-sm font-semibold ${
                settingsTab === 'plans' ? 'bg-teal-50 text-teal-800' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <CreditCard className="mr-1.5 inline h-4 w-4" />
              Plans & Usage ({currentPlan.name})
            </button>
            <button
              type="button"
              onClick={() => setSettingsTab('privacy')}
              className={`rounded-lg px-3.5 py-2 text-sm font-semibold ${
                settingsTab === 'privacy' ? 'bg-teal-50 text-teal-800' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Shield className="mr-1.5 inline h-4 w-4" />
              Data & Privacy (DPDP)
            </button>
          </div>

          {settingsTab === 'profile' && (
            <form onSubmit={handleSaveProfile} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Display Name *</label>
                  <input
                    type="text"
                    required
                    value={bizName}
                    onChange={(e) => setBizName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Legal Entity Name</label>
                  <input
                    type="text"
                    value={legalName}
                    onChange={(e) => setLegalName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Business Phone</label>
                  <input
                    type="tel"
                    value={bizPhone}
                    onChange={(e) => setBizPhone(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Contact Email</label>
                  <input
                    type="email"
                    value={bizEmail}
                    onChange={(e) => setBizEmail(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700">Address Line</label>
                  <input
                    type="text"
                    value={addrLine}
                    onChange={(e) => setAddrLine(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">City / District</label>
                  <input
                    type="text"
                    value={addrCity}
                    onChange={(e) => setAddrCity(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">State</label>
                    <select
                      value={addrState}
                      onChange={(e) => setAddrState(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                    >
                      {INDIAN_STATES.map((st) => (
                        <option key={st.code} value={st.name}>
                          {st.name} ({st.code})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">PIN Code</label>
                    <input
                      type="text"
                      maxLength={10}
                      value={addrPin}
                      onChange={(e) => setAddrPin(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="border-t border-slate-200 pt-4 space-y-3">
                <label className="inline-flex items-center gap-2 text-sm font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    checked={gstRegistered}
                    onChange={(e) => setGstRegistered(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700"
                  />
                  Business is GST Registered (compute CGST/SGST or IGST on invoices)
                </label>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">GSTIN (15 characters)</label>
                    <input
                      type="text"
                      maxLength={15}
                      disabled={!gstRegistered}
                      value={gstin}
                      onChange={(e) => setGstin(e.target.value.toUpperCase())}
                      placeholder="27AABCU9603R1ZM"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 disabled:bg-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Invoice Series Prefix</label>
                    <input
                      type="text"
                      maxLength={12}
                      required
                      value={invoicePrefix}
                      onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase())}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {savingSettings ? 'Saving...' : 'Save Business Profile'}
                </button>
              </div>
            </form>
          )}

          {settingsTab === 'modules' && (
            <form onSubmit={handleSaveModulesPolicies} className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Enabled Modules</h2>
                <p className="text-xs text-slate-500">
                  Enable only what your business uses. Disabling a module hides its navigation while preserving all
                  historical records.
                </p>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {ALL_MODULES.map((m) => {
                    const checked = enabledModules.includes(m.key);
                    return (
                      <label
                        key={m.key}
                        className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3 hover:bg-slate-50"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setEnabledModules((prev) => Array.from(new Set([...prev, m.key])));
                            } else {
                              setEnabledModules((prev) => prev.filter((k) => k !== m.key));
                            }
                          }}
                          className="mt-0.5 rounded border-slate-300 text-teal-700"
                        />
                        <div>
                          <div className="text-sm font-semibold text-slate-900">{m.label}</div>
                          <div className="text-xs text-slate-500">{m.desc}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="border-t border-slate-200 pt-5 space-y-3">
                <h2 className="text-sm font-bold text-slate-900">Operational Safeguards</h2>
                <label className="flex items-center gap-2.5 text-sm text-slate-800">
                  <input
                    type="checkbox"
                    checked={allowWalkInSales}
                    onChange={(e) => setAllowWalkInSales(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700"
                  />
                  Allow anonymous walk-in sales (paid in full only)
                </label>
                <label className="flex items-center gap-2.5 text-sm text-slate-800">
                  <input
                    type="checkbox"
                    checked={allowNegativeStockOverride}
                    onChange={(e) => setAllowNegativeStockOverride(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700"
                  />
                  Permit authorised negative-stock override during POS billing
                </label>
                <label className="flex items-center gap-2.5 text-sm text-slate-800">
                  <input
                    type="checkbox"
                    checked={allowBookingOverlap}
                    onChange={(e) => setAllowBookingOverlap(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700"
                  />
                  Allow overlapping staff appointments (disable conflict blocking)
                </label>
                <div className="max-w-xs pt-1">
                  <label className="block text-xs font-semibold text-slate-700">Appointment Buffer Window (mins)</label>
                  <input
                    type="number"
                    min="0"
                    max="120"
                    value={bookingBufferMinutes}
                    onChange={(e) => setBookingBufferMinutes(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-sm text-slate-900"
                  />
                </div>
              </div>

              <div className="flex justify-end border-t border-slate-200 pt-4">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {savingSettings ? 'Saving...' : 'Save Modules & Policies'}
                </button>
              </div>
            </form>
          )}

          {settingsTab === 'plans' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-xs font-medium uppercase text-slate-500">Team Seats Used</div>
                  <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                    {tenant.staffCount} / {currentPlan.maxStaffAccounts}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-xs font-medium uppercase text-slate-500">Customers Used</div>
                  <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                    {tenant.customerCount} / {currentPlan.maxCustomers}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-xs font-medium uppercase text-slate-500">Catalogue Items Used</div>
                  <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                    {tenant.catalogueCount} / {currentPlan.maxCatalogueItems}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                {(['free', 'standard', 'professional'] as PlanCode[]).map((code) => {
                  const p = PLAN_CATALOGUE[code];
                  const isCurrent = tenant.planCode === code;
                  return (
                    <div
                      key={code}
                      className={`flex flex-col justify-between rounded-xl border p-5 ${
                        isCurrent ? 'border-teal-600 bg-teal-50/40' : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between">
                          <h3 className="text-base font-bold text-slate-900">{p.name}</h3>
                          {isCurrent && <span className="text-xs font-bold text-teal-800">ACTIVE PLAN</span>}
                        </div>
                        <div className="mt-1 text-xs text-slate-500">{p.audience}</div>
                        <div className="mt-3 font-mono text-2xl font-bold text-slate-900">{p.monthlyPriceINR}</div>
                        <ul className="mt-4 space-y-2 text-xs text-slate-700">
                          {p.highlights.map((h) => (
                            <li key={h} className="flex items-start gap-2">
                              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-700" />
                              <span>{h}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <button
                        type="button"
                        disabled={isCurrent || savingSettings}
                        onClick={() => handleSwitchPlan(code)}
                        className={`mt-5 w-full rounded-lg px-4 py-2 text-sm font-semibold ${
                          isCurrent
                            ? 'border border-teal-300 bg-white text-teal-800 opacity-75'
                            : 'bg-slate-900 text-white hover:bg-slate-800'
                        } disabled:cursor-not-allowed`}
                      >
                        {isCurrent ? 'Current Plan' : code === 'free' ? 'Downgrade to Free' : `Switch to ${p.name}`}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                <strong>No lock-in guarantee (BR-015 / UB-SUB-006):</strong> Downgrading never deletes or hides
                previously created customers, sales, payments, or invoices. Server-side limits only restrict adding new
                records beyond the active plan cap.
              </div>
            </div>
          )}

          {settingsTab === 'privacy' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                <h2 className="text-base font-bold text-slate-900">Privacy Notice & DPDP Controls</h2>
                <p className="text-xs leading-relaxed text-slate-600">
                  HisabKitab.AI stores customer contact details, invoices, payment records, and audit logs strictly inside
                  your isolated workspace boundary. Opted-out customers are suppressed from outbound payment reminders.
                  Financial invoices and security logs are retained per statutory CGST and CERT-In 180-day obligations.
                </p>
                <button
                  type="button"
                  onClick={handleFullBackupDownload}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <Download className="h-4 w-4" />
                  Download Full Workspace JSON Backup
                </button>

                <form onSubmit={handleSubmitPrivacy} className="space-y-3 border-t border-slate-200 pt-4">
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-700">
                    Log Tracked Privacy / Closure Request
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Request Type</label>
                    <select
                      value={prvType}
                      onChange={(e) => setPrvType(e.target.value as typeof prvType)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                    >
                      <option value="DATA_EXPORT">Tenant Data Export Package</option>
                      <option value="CUSTOMER_ERASURE">Customer Personal Data Erasure</option>
                      <option value="TENANT_CLOSURE">Workspace Closure Request</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Customer Ref / Scope (optional)
                    </label>
                    <input
                      type="text"
                      value={prvTarget}
                      onChange={(e) => setPrvTarget(e.target.value)}
                      placeholder="e.g. CUST-0004 or Full Workspace"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Reason / Retention Context</label>
                    <textarea
                      rows={2}
                      value={prvReason}
                      onChange={(e) => setPrvReason(e.target.value)}
                      placeholder="Document user request or compliance reason..."
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={prvSubmitting}
                    className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    {prvSubmitting ? 'Submitting...' : 'Submit Privacy Request'}
                  </button>
                </form>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="text-base font-bold text-slate-900">Privacy & Retention Request History</h2>
                <div className="mt-4 divide-y divide-slate-100 text-sm">
                  {privacyRequests.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-500">No privacy requests logged yet.</div>
                  ) : (
                    privacyRequests.map((req) => (
                      <div key={req.id} className="py-3">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-mono font-bold text-slate-900">{req.requestType}</span>
                          <span className="font-semibold text-teal-800">{req.status}</span>
                        </div>
                        <div className="mt-1 text-xs text-slate-700">
                          Scope: {req.targetRef || 'Workspace'} · {formatDateTimeIST(req.createdAt, tz)}
                        </div>
                        <div className="mt-1 text-xs text-slate-500">{req.retentionNote}</div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
