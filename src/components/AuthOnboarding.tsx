import React, { useState } from 'react';
import { Building2, Check, MailCheck, ShieldCheck, ArrowRight, Store, Scissors, Wrench, Shirt, Sparkles } from 'lucide-react';
import { signInWithGoogle } from '../lib/firebase';
import { acceptInvitation, createTenantAtomic } from '../services/ubosService';
import {
  INDIAN_STATES,
  INDUSTRY_TEMPLATES,
  ROLE_LABELS,
  type BusinessCategory,
  type IndustryTemplate,
  type Invitation,
} from '../types/ubos';

interface AuthOnboardingProps {
  user: { uid: string; email: string; displayName: string } | null;
  pendingInvitations: Invitation[];
  hasExistingTenants: boolean;
  onTenantReady: (tenantId: string) => void;
  onCancelNewWorkspace?: () => void;
}

const TEMPLATE_ICONS: Record<IndustryTemplate, React.ReactNode> = {
  kirana: <Store className="w-4 h-4" />,
  salon: <Scissors className="w-4 h-4" />,
  garage: <Wrench className="w-4 h-4" />,
  tailoring: <Shirt className="w-4 h-4" />,
  laundry: <Sparkles className="w-4 h-4" />,
};

export const AuthOnboarding: React.FC<AuthOnboardingProps> = ({
  user,
  pendingInvitations,
  hasExistingTenants,
  onTenantReady,
  onCancelNewWorkspace,
}) => {
  const [businessName, setBusinessName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [industryTemplate, setIndustryTemplate] = useState<IndustryTemplate>('kirana');
  const [businessCategory, setBusinessCategory] = useState<BusinessCategory>('retail');
  const [phone, setPhone] = useState('');
  const [addressLine1, setAddressLine1] = useState('');
  const [addressCity, setAddressCity] = useState('');
  const [addressState, setAddressState] = useState('Maharashtra');
  const [addressPin, setAddressPin] = useState('');
  const [gstRegistered, setGstRegistered] = useState(false);
  const [gstin, setGstin] = useState('');
  const [invoicePrefix, setInvoicePrefix] = useState('INV');
  const [seedSampleData, setSeedSampleData] = useState(true);
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSelectTemplate = (tpl: IndustryTemplate) => {
    setIndustryTemplate(tpl);
    setBusinessCategory(INDUSTRY_TEMPLATES[tpl].category);
  };

  const handleSignIn = async () => {
    setError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in could not be completed.');
    }
  };

  const handleAcceptInvite = async (inv: Invitation) => {
    if (!user) return;
    setAcceptingId(inv.id);
    setError(null);
    try {
      await acceptInvitation({
        invitation: inv,
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
      });
      onTenantReady(inv.tenantId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to accept invitation.');
    } finally {
      setAcceptingId(null);
    }
  };

  const handleCreateTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setError(null);
    if (!businessName.trim()) {
      setError('Enter your business display name.');
      return;
    }
    if (!acceptedPrivacy) {
      setError('Please acknowledge the terms and privacy notice to continue.');
      return;
    }
    if (gstRegistered && gstin.trim().length !== 15) {
      setError('Enter a valid 15-character GSTIN or uncheck GST registered.');
      return;
    }
    const stateObj = INDIAN_STATES.find((s) => s.name === addressState) ?? INDIAN_STATES[0];
    setSubmitting(true);
    try {
      const tenantId = await createTenantAtomic({
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        businessName,
        legalName,
        businessCategory,
        industryTemplate,
        phone,
        addressLine1,
        addressCity,
        addressState: stateObj.name,
        addressStateCode: stateObj.code,
        addressPin,
        gstRegistered,
        gstin,
        invoicePrefix,
        seedSampleData,
      });
      onTenantReady(tenantId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create workspace.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col justify-between px-4 py-10">
        <header className="max-w-5xl w-full mx-auto flex items-center justify-between">
          <span className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap">
            HisabKitab.AI
          </span>
          <span className="text-xs text-slate-500">Intelligent Small Business OS · India</span>
        </header>

        <main className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 items-center my-10">
          <div className="lg:col-span-7 space-y-6">
            <p className="text-xs font-medium text-teal-700 tracking-wide">
              CRM · POS Billing · Stock · Customer Ledger · Service Operations
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold text-slate-900 tracking-tight leading-tight text-balance">
              One dependable system for Indian retail shops and service businesses.
            </h1>
            <p className="text-base text-slate-600 leading-relaxed max-w-xl">
              Manage customer profiles, GST-ready or non-GST receipts, partial repayments, stock movements, appointments, and repair job cards in one tenant-isolated workspace. Start on the permanent Free plan with zero credit card required.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
              <div className="bg-white border border-slate-200 rounded-lg p-4">
                <p className="text-sm font-semibold text-slate-900">INR &amp; Asia/Kolkata</p>
                <p className="text-xs text-slate-500 mt-1">Fixed-precision paise totals and DD-MM-YYYY reporting.</p>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-4">
                <p className="text-sm font-semibold text-slate-900">Role-Based Access</p>
                <p className="text-xs text-slate-500 mt-1">Owner, Manager, Cashier, Inventory, Reception &amp; Technician.</p>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-4">
                <p className="text-sm font-semibold text-slate-900">No Data Lock-in</p>
                <p className="text-xs text-slate-500 mt-1">Full CSV exports and permanent record retention.</p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
              <div>
                <h2 className="font-display text-xl font-semibold text-slate-900">Sign in to your workspace</h2>
                <p className="text-sm text-slate-500 mt-1">
                  Verify your identity to create a business tenant or accept an employee invitation.
                </p>
              </div>

              {error && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700" role="alert">
                  {error}
                </div>
              )}

              <button
                type="button"
                onClick={handleSignIn}
                className="w-full flex items-center justify-center gap-3 px-4 py-3 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>Continue with Google</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <div className="pt-4 border-t border-slate-100 space-y-2 text-xs text-slate-500 leading-relaxed">
                <p className="font-medium text-slate-700">Privacy &amp; Data Notice (UB-PRV-001)</p>
                <p>
                  We collect only your verified sign-in identity and business records you enter. Each business workspace is isolated by tenant membership and role permissions. You may request export or closure from Business Settings at any time.
                </p>
              </div>
            </div>
          </div>
        </main>

        <footer className="max-w-5xl w-full mx-auto text-xs text-slate-400 flex flex-wrap justify-between gap-2">
          <span>HisabKitab.AI · Multi-tenant SaaS for Indian SMEs</span>
          <span>Permanent Free Plan · INR (₹)</span>
        </footer>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 py-8 px-4">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900">Set up your business workspace</h1>
            <p className="text-sm text-slate-500 mt-1">
              Signed in as {user.displayName || user.email} ({user.email})
            </p>
          </div>
          {hasExistingTenants && onCancelNewWorkspace && (
            <button
              type="button"
              onClick={onCancelNewWorkspace}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              Back to Workspace
            </button>
          )}
        </div>

        {pendingInvitations.length > 0 && (
          <div className="bg-white border border-teal-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-teal-800">
              <MailCheck className="w-4 h-4" />
              <h2 className="text-sm font-semibold">Pending Staff Invitations</h2>
            </div>
            <div className="divide-y divide-slate-100">
              {pendingInvitations.map((inv) => (
                <div key={inv.id} className="py-3 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-slate-900">{inv.tenantName}</p>
                    <p className="text-xs text-slate-500">
                      Invited as {ROLE_LABELS[inv.role]} · Expires {inv.expiresAt.slice(0, 10)}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={acceptingId === inv.id}
                    onClick={() => handleAcceptInvite(inv)}
                    className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-50"
                  >
                    {acceptingId === inv.id ? 'Joining...' : 'Accept & Join Business'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <form onSubmit={handleCreateTenant} className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-8">
          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700" role="alert">
              {error}
            </div>
          )}

          {/* Section 1: Industry Template */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-slate-500" />
              <h2 className="text-sm font-semibold text-slate-900">1. Choose an industry template</h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {(Object.keys(INDUSTRY_TEMPLATES) as IndustryTemplate[]).map((key) => {
                const tpl = INDUSTRY_TEMPLATES[key];
                const selected = industryTemplate === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handleSelectTemplate(key)}
                    className={`text-left p-4 rounded-lg border transition-colors ${
                      selected
                        ? 'border-teal-700 bg-teal-50/40'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between text-slate-900">
                      <span className="flex items-center gap-2 text-sm font-semibold">
                        {TEMPLATE_ICONS[key]}
                        {tpl.label}
                      </span>
                      {selected && <Check className="w-4 h-4 text-teal-700" />}
                    </div>
                    <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">{tpl.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Section 2: Business Identity */}
          <div className="space-y-4 pt-4 border-t border-slate-100">
            <h2 className="text-sm font-semibold text-slate-900">2. Business identity &amp; operating mode</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="biz-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Business Display Name *
                </label>
                <input
                  id="biz-name"
                  type="text"
                  required
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="e.g. Laxmi Super Mart"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div>
                <label htmlFor="legal-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Legal Entity Name
                </label>
                <input
                  id="legal-name"
                  type="text"
                  value={legalName}
                  onChange={(e) => setLegalName(e.target.value)}
                  placeholder="Optional registered name"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div>
                <label htmlFor="biz-cat" className="block text-xs font-medium text-slate-700 mb-1">
                  Business Category *
                </label>
                <select
                  id="biz-cat"
                  value={businessCategory}
                  onChange={(e) => setBusinessCategory(e.target.value as BusinessCategory)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  <option value="retail">Retail (Products &amp; Stock)</option>
                  <option value="service">Service (Bookings &amp; Jobs)</option>
                  <option value="hybrid">Hybrid (Products + Service Jobs)</option>
                </select>
              </div>
              <div>
                <label htmlFor="biz-phone" className="block text-xs font-medium text-slate-700 mb-1">
                  Business Phone
                </label>
                <input
                  id="biz-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="10-digit mobile number"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
            </div>
          </div>

          {/* Section 3: Address & Tax Defaults */}
          <div className="space-y-4 pt-4 border-t border-slate-100">
            <h2 className="text-sm font-semibold text-slate-900">3. Location &amp; invoicing defaults (INR · Asia/Kolkata)</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="sm:col-span-2">
                <label htmlFor="addr-line" className="block text-xs font-medium text-slate-700 mb-1">
                  Shop / Street Address
                </label>
                <input
                  id="addr-line"
                  type="text"
                  value={addressLine1}
                  onChange={(e) => setAddressLine1(e.target.value)}
                  placeholder="Shop 4, Station Road"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div>
                <label htmlFor="addr-city" className="block text-xs font-medium text-slate-700 mb-1">
                  City / District
                </label>
                <input
                  id="addr-city"
                  type="text"
                  value={addressCity}
                  onChange={(e) => setAddressCity(e.target.value)}
                  placeholder="Pune"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div>
                <label htmlFor="addr-pin" className="block text-xs font-medium text-slate-700 mb-1">
                  PIN Code
                </label>
                <input
                  id="addr-pin"
                  type="text"
                  value={addressPin}
                  onChange={(e) => setAddressPin(e.target.value)}
                  placeholder="411001"
                  maxLength={10}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="addr-state" className="block text-xs font-medium text-slate-700 mb-1">
                  State (Place of Supply)
                </label>
                <select
                  id="addr-state"
                  value={addressState}
                  onChange={(e) => setAddressState(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  {INDIAN_STATES.map((s) => (
                    <option key={s.code} value={s.name}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="inv-prefix" className="block text-xs font-medium text-slate-700 mb-1">
                  Invoice Prefix
                </label>
                <input
                  id="inv-prefix"
                  type="text"
                  value={invoicePrefix}
                  onChange={(e) => setInvoicePrefix(e.target.value)}
                  maxLength={12}
                  className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={gstRegistered}
                    onChange={(e) => setGstRegistered(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  GST Registered Business
                </label>
              </div>
            </div>

            {gstRegistered && (
              <div className="max-w-sm">
                <label htmlFor="gstin-input" className="block text-xs font-medium text-slate-700 mb-1">
                  15-Character GSTIN *
                </label>
                <input
                  id="gstin-input"
                  type="text"
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value.toUpperCase())}
                  maxLength={15}
                  placeholder="27AAPFU0939F1ZV"
                  className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
            )}
          </div>

          {/* Section 4: Starter data & privacy consent */}
          <div className="space-y-3 pt-4 border-t border-slate-100">
            <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={seedSampleData}
                onChange={(e) => setSeedSampleData(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span>
                Populate starter customers and {INDUSTRY_TEMPLATES[industryTemplate].label} products/services so I can test billing immediately.
              </span>
            </label>

            <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={acceptedPrivacy}
                onChange={(e) => setAcceptedPrivacy(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span>
                I accept the HisabKitab.AI operational terms and DPDP privacy notice. Invoices and receipts are operational tools and not a substitute for certified statutory tax filing.
              </span>
            </label>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-lg transition-colors disabled:opacity-50"
            >
              {submitting ? 'Creating Workspace...' : 'Create Free Business Workspace'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
