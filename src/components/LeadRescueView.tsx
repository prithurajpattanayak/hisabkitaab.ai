import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  Flame,
  LineChart,
  MessageSquareText,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  createLead,
  createLeadRescueNotification,
  updateLead,
  type ActorContext,
} from '../services/ubosService';
import {
  ROLE_PERMISSIONS,
  type BusinessPerformanceInsight,
  type CatalogueItem,
  type Customer,
  type Expense,
  type Lead,
  type LeadPriority,
  type LeadSource,
  type LeadStage,
  type Order,
  type Payment,
  type RoleKey,
  type Sale,
  type Tenant,
  type TenantMember,
} from '../types/ubos';
import {
  formatDateIST,
  formatDateTimeIST,
  formatINR,
  paiseToRupees,
  rupeesToPaise,
  toDateObj,
} from '../utils/format';

interface LeadRescueViewProps {
  tenant: Tenant;
  actor: ActorContext;
  role: RoleKey;
  customers: Customer[];
  catalogue: CatalogueItem[];
  sales: Sale[];
  payments: Payment[];
  expenses: Expense[];
  orders: Order[];
  members: TenantMember[];
  leads: Lead[];
  onRefresh: () => Promise<void>;
  onConvertLeadToSale: (lead: Lead) => void;
}

type LeadSubTab = 'pipeline' | 'intake' | 'rescue' | 'analytics';

const PRIORITY_STYLE: Record<LeadPriority, string> = {
  URGENT: 'text-rose-700 bg-rose-50 border-rose-200',
  HIGH: 'text-amber-700 bg-amber-50 border-amber-200',
  MEDIUM: 'text-teal-700 bg-teal-50 border-teal-200',
  LOW: 'text-slate-600 bg-slate-100 border-slate-200',
};

const STAGE_LABEL: Record<LeadStage, string> = {
  NEW: 'New Inquiry',
  INTAKE_SENT: 'Intake Sent',
  QUALIFIED: 'Qualified',
  RESCUED: 'Rescued',
  CONVERTED: 'Converted',
  LOST: 'Lost',
};

const SOURCE_OPTIONS: Array<{ value: LeadSource; label: string }> = [
  { value: 'WHATSAPP', label: 'WhatsApp' },
  { value: 'PHONE', label: 'Phone Call' },
  { value: 'WALK_IN', label: 'Walk-in' },
  { value: 'INSTAGRAM', label: 'Instagram / Social' },
  { value: 'REFERRAL', label: 'Customer Referral' },
  { value: 'WEB_FORM', label: 'Web Form' },
];

export const LeadRescueView: React.FC<LeadRescueViewProps> = ({
  tenant,
  actor,
  role,
  customers,
  catalogue,
  sales,
  payments,
  expenses,
  orders,
  members,
  leads,
  onRefresh,
  onConvertLeadToSale,
}) => {
  const perms = ROLE_PERMISSIONS[role];
  const tz = tenant.timezone || 'Asia/Kolkata';

  const [subTab, setSubTab] = useState<LeadSubTab>('pipeline');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Pipeline filters
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | LeadPriority>('ALL');
  const [stageFilter, setStageFilter] = useState<'ALL' | LeadStage>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Quick Add Lead modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedCustId, setSelectedCustId] = useState('');
  const [leadName, setLeadName] = useState('');
  const [leadPhone, setLeadPhone] = useState('');
  const [leadEmail, setLeadEmail] = useState('');
  const [leadSource, setLeadSource] = useState<LeadSource>('WHATSAPP');
  const [leadEstRupees, setLeadEstRupees] = useState('');
  const [leadProblem, setLeadProblem] = useState('');
  const [leadFollowUpDate, setLeadFollowUpDate] = useState(() => {
    const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
    return d.toISOString().slice(0, 16);
  });
  const [creatingLead, setCreatingLead] = useState(false);

  // Personalised Customer Intake Agent state
  const [intakeCustId, setIntakeCustId] = useState('');
  const [intakeName, setIntakeName] = useState('');
  const [intakePhone, setIntakePhone] = useState('');
  const [intakeEmail, setIntakeEmail] = useState('');
  const [intakeSource, setIntakeSource] = useState<LeadSource>('WHATSAPP');
  const [intakeEstRupees, setIntakeEstRupees] = useState('2500');
  const [intakeContext, setIntakeContext] = useState('');
  const [aiIntakeLoading, setAiIntakeLoading] = useState(false);
  const [aiIntakeDraft, setAiIntakeDraft] = useState<{
    priority: LeadPriority;
    priorityScore: number;
    priorityReason: string;
    formTitle: string;
    introMessage: string;
    intakeQuestions: string[];
  } | null>(null);
  const [savingIntakeLead, setSavingIntakeLead] = useState(false);

  // Interactive Customer Problem Intake Form modal (simulate/capture customer responses)
  const [activeIntakeLead, setActiveIntakeLead] = useState<Lead | null>(null);
  const [intakeAnswers, setIntakeAnswers] = useState<Record<number, string>>({});
  const [intakeExtraNote, setIntakeExtraNote] = useState('');
  const [submittingCustomerForm, setSubmittingCustomerForm] = useState(false);

  // Lead Rescue & AI Re-score busy tracker
  const [busyLeadId, setBusyLeadId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Smart Feature 4: Business Performance Insights
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [aiInsights, setAiInsights] = useState<{
    executiveSummary: string;
    insights: BusinessPerformanceInsight[];
  } | null>(null);

  const nowMs = Date.now();

  const isLeadOverdue = (lead: Lead) => {
    if (lead.stage === 'CONVERTED' || lead.stage === 'LOST') return false;
    if (!lead.nextFollowUpAt) return false;
    const d = toDateObj(lead.nextFollowUpAt);
    return d ? d.getTime() < nowMs : false;
  };

  const getDaysIdle = (lead: Lead) => {
    const last = toDateObj(lead.lastContactedAt) || toDateObj(lead.updatedAt) || toDateObj(lead.createdAt);
    if (!last) return 0;
    return Math.max(0, Math.floor((nowMs - last.getTime()) / (24 * 60 * 60 * 1000)));
  };

  const missedFollowUpLeads = useMemo(() => {
    return leads
      .filter((l) => {
        if (l.stage === 'CONVERTED' || l.stage === 'LOST') return false;
        const overdue = isLeadOverdue(l);
        const idleHours = (() => {
          const last = toDateObj(l.lastContactedAt) || toDateObj(l.updatedAt) || toDateObj(l.createdAt);
          return last ? (nowMs - last.getTime()) / (60 * 60 * 1000) : 0;
        })();
        return overdue || idleHours >= 24 || (l.intakeStatus === 'SENT' && idleHours >= 12);
      })
      .sort((a, b) => b.priorityScore - a.priorityScore);
  }, [leads, nowMs]);

  const pendingEstimateOrders = useMemo(() => {
    return orders.filter((o) => !o.isTerminal && o.estimateStatus === 'PENDING');
  }, [orders]);

  const filteredLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return leads
      .filter((l) => {
        if (priorityFilter !== 'ALL' && l.priority !== priorityFilter) return false;
        if (stageFilter !== 'ALL' && l.stage !== stageFilter) return false;
        if (!q) return true;
        return (
          l.customerName.toLowerCase().includes(q) ||
          l.leadRef.toLowerCase().includes(q) ||
          l.phone.toLowerCase().includes(q) ||
          l.problemSummary.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.priorityScore - a.priorityScore);
  }, [leads, priorityFilter, stageFilter, searchQuery]);

  // Smart Feature 3: Lead Conversion Analytics
  const analytics = useMemo(() => {
    const total = leads.length;
    const converted = leads.filter((l) => l.stage === 'CONVERTED');
    const rescued = leads.filter(
      (l) => l.stage === 'RESCUED' || (l.stage === 'CONVERTED' && Boolean(l.rescueOutreachDraft)),
    );
    const active = leads.filter((l) => l.stage !== 'CONVERTED' && l.stage !== 'LOST');
    const lost = leads.filter((l) => l.stage === 'LOST');

    const pipelineValuePaise = active.reduce((s, l) => s + (l.estimatedValuePaise || 0), 0);
    const convertedValuePaise = converted.reduce((s, l) => s + (l.estimatedValuePaise || 0), 0);
    const rescuedValuePaise = rescued.reduce((s, l) => s + (l.estimatedValuePaise || 0), 0);
    const conversionRatePct = total > 0 ? Math.round((converted.length / total) * 100) : 0;
    const intakeRespondedCount = leads.filter((l) => l.intakeStatus === 'RESPONDED').length;
    const intakeSentOrResponded = leads.filter((l) => l.intakeStatus !== 'NOT_SENT').length;

    const byPriority = (['URGENT', 'HIGH', 'MEDIUM', 'LOW'] as LeadPriority[]).map((p) => {
      const list = leads.filter((l) => l.priority === p);
      const conv = list.filter((l) => l.stage === 'CONVERTED').length;
      return {
        priority: p,
        count: list.length,
        converted: conv,
        valuePaise: list.reduce((s, l) => s + (l.estimatedValuePaise || 0), 0),
      };
    });

    const bySource = SOURCE_OPTIONS.map((src) => {
      const list = leads.filter((l) => l.source === src.value);
      const conv = list.filter((l) => l.stage === 'CONVERTED').length;
      return {
        source: src.label,
        count: list.length,
        converted: conv,
        ratePct: list.length > 0 ? Math.round((conv / list.length) * 100) : 0,
      };
    }).filter((row) => row.count > 0);

    return {
      total,
      convertedCount: converted.length,
      rescuedCount: rescued.length,
      activeCount: active.length,
      lostCount: lost.length,
      pipelineValuePaise,
      convertedValuePaise,
      rescuedValuePaise,
      conversionRatePct,
      intakeRespondedCount,
      intakeSentOrResponded,
      byPriority,
      bySource,
    };
  }, [leads]);

  const operationalSummary = useMemo(() => {
    const finalisedSales = sales.filter((s) => s.status === 'FINALISED');
    const netSalesPaise = finalisedSales.reduce((s, x) => s + x.grandTotalPaise, 0);
    const collectionsPaise = payments.filter((p) => p.status === 'RECORDED').reduce((s, x) => s + x.amountPaise, 0);
    const outstandingPaise = customers.reduce((s, c) => s + Math.max(0, c.receivableBalancePaise || 0), 0);
    const expensesPaise = expenses.reduce((s, e) => s + e.amountPaise, 0);
    const lowStockCount = catalogue.filter((c) => c.active && c.isStockItem && c.quantityOnHand <= c.reorderThreshold).length;
    const openOrdersCount = orders.filter((o) => !o.isTerminal).length;

    return {
      netSalesPaise,
      finalisedSalesCount: finalisedSales.length,
      collectionsPaise,
      outstandingPaise,
      expensesPaise,
      lowStockCount,
      openOrdersCount,
    };
  }, [sales, payments, customers, expenses, catalogue, orders]);

  const copyText = (id: string, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleSelectExistingCustForModal = (custId: string) => {
    setSelectedCustId(custId);
    const c = customers.find((x) => x.id === custId);
    if (c) {
      setLeadName(c.name);
      setLeadPhone(c.phone);
      setLeadEmail(c.email);
    }
  };

  const handleSelectExistingCustForIntake = (custId: string) => {
    setIntakeCustId(custId);
    const c = customers.find((x) => x.id === custId);
    if (c) {
      setIntakeName(c.name);
      setIntakePhone(c.phone);
      setIntakeEmail(c.email);
    }
  };

  const handleCreateQuickLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadName.trim()) return;
    setCreatingLead(true);
    setFeedback(null);
    try {
      await createLead({
        tenantId: tenant.id,
        actor,
        existingLeadCount: leads.length,
        customerId: selectedCustId,
        customerName: leadName,
        phone: leadPhone,
        email: leadEmail,
        source: leadSource,
        problemSummary: leadProblem,
        estimatedValueRupees: parseFloat(leadEstRupees) || 0,
        nextFollowUpAt: leadFollowUpDate ? new Date(leadFollowUpDate).toISOString() : undefined,
      });
      await onRefresh();
      setShowAddModal(false);
      setSelectedCustId('');
      setLeadName('');
      setLeadPhone('');
      setLeadEmail('');
      setLeadEstRupees('');
      setLeadProblem('');
      setFeedback({ type: 'success', text: 'Lead added with automatic baseline priority detection.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Unable to save lead.' });
    } finally {
      setCreatingLead(false);
    }
  };

  const handleGeneratePersonalisedIntake = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!intakeName.trim()) {
      setFeedback({ type: 'error', text: 'Enter customer or lead name first.' });
      return;
    }
    setAiIntakeLoading(true);
    setFeedback(null);
    try {
      const resp = await fetch('/api/ai/personalised-intake', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessName: tenant.name,
          industryTemplate: tenant.industryTemplate,
          customerName: intakeName.trim(),
          source: intakeSource,
          initialContext: intakeContext.trim(),
          estimatedValueRupees: parseFloat(intakeEstRupees) || 0,
        }),
      });
      const data = (await resp.json()) as {
        error?: string;
        priority?: LeadPriority;
        priorityScore?: number;
        priorityReason?: string;
        formTitle?: string;
        introMessage?: string;
        intakeQuestions?: string[];
      };
      if (!resp.ok || data.error) {
        throw new Error(data.error || `AI request failed (${resp.status}).`);
      }
      setAiIntakeDraft({
        priority: data.priority || 'MEDIUM',
        priorityScore: data.priorityScore ?? 60,
        priorityReason: data.priorityReason || '',
        formTitle: data.formTitle || 'Customer Problem Check',
        introMessage: data.introMessage || '',
        intakeQuestions: data.intakeQuestions || [],
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to generate intake form.' });
    } finally {
      setAiIntakeLoading(false);
    }
  };

  const handleSaveAndSendIntakeForm = async (openCustomerFormImmediately: boolean) => {
    if (!aiIntakeDraft || !intakeName.trim()) return;
    setSavingIntakeLead(true);
    setFeedback(null);
    try {
      const newLeadId = await createLead({
        tenantId: tenant.id,
        actor,
        existingLeadCount: leads.length,
        customerId: intakeCustId,
        customerName: intakeName.trim(),
        phone: intakePhone,
        email: intakeEmail,
        source: intakeSource,
        problemSummary: intakeContext.trim() || aiIntakeDraft.formTitle,
        intakeQuestions: aiIntakeDraft.intakeQuestions,
        intakeStatus: 'SENT',
        estimatedValueRupees: parseFloat(intakeEstRupees) || 0,
        priority: aiIntakeDraft.priority,
        priorityScore: aiIntakeDraft.priorityScore,
        priorityReason: aiIntakeDraft.priorityReason,
        stage: 'INTAKE_SENT',
        rescueOutreachDraft: aiIntakeDraft.introMessage,
      });
      await createLeadRescueNotification({
        tenantId: tenant.id,
        recipientId: actor.uid,
        title: `Personalised intake ready for ${intakeName.trim()}`,
        message: `AI detected ${aiIntakeDraft.priority} priority (${aiIntakeDraft.priorityScore}/100) with ${aiIntakeDraft.intakeQuestions.length} diagnostic questions.`,
      });
      await onRefresh();
      setFeedback({
        type: 'success',
        text: `Personalised intake saved & marked SENT for ${intakeName.trim()}.`,
      });
      if (openCustomerFormImmediately) {
        setActiveIntakeLead({
          id: newLeadId,
          tenantId: tenant.id,
          leadRef: 'NEW',
          customerId: intakeCustId,
          customerName: intakeName.trim(),
          phone: intakePhone,
          email: intakeEmail,
          source: intakeSource,
          problemSummary: intakeContext.trim(),
          intakeQuestions: aiIntakeDraft.intakeQuestions,
          intakeResponses: '',
          intakeFormToken: 'preview',
          intakeStatus: 'SENT',
          estimatedValuePaise: rupeesToPaise(parseFloat(intakeEstRupees) || 0),
          priority: aiIntakeDraft.priority,
          priorityScore: aiIntakeDraft.priorityScore,
          priorityReason: aiIntakeDraft.priorityReason,
          nextFollowUpAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
          lastContactedAt: new Date().toISOString(),
          stage: 'INTAKE_SENT',
          rescueOutreachDraft: aiIntakeDraft.introMessage,
          assigneeId: actor.uid,
          assigneeName: actor.displayName,
          linkedSaleId: '',
          lostReason: '',
          createdBy: actor.uid,
        });
        setIntakeAnswers({});
        setIntakeExtraNote('');
      }
      setAiIntakeDraft(null);
      setIntakeCustId('');
      setIntakeName('');
      setIntakePhone('');
      setIntakeEmail('');
      setIntakeContext('');
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Unable to save intake lead.' });
    } finally {
      setSavingIntakeLead(false);
    }
  };

  const handleSubmitCustomerIntakeModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeIntakeLead) return;
    setSubmittingCustomerForm(true);
    setFeedback(null);
    try {
      const compiledAnswers = activeIntakeLead.intakeQuestions
        .map((q, idx) => `Q${idx + 1}: ${q}\nA: ${intakeAnswers[idx]?.trim() || 'Not specified'}`)
        .join('\n\n');
      const fullResponses = [compiledAnswers, intakeExtraNote.trim() ? `Additional note: ${intakeExtraNote.trim()}` : '']
        .filter(Boolean)
        .join('\n\n')
        .slice(0, 1950);

      const newSummary = (
        intakeExtraNote.trim() ||
        Object.values(intakeAnswers).find((v) => v.trim().length > 0) ||
        activeIntakeLead.problemSummary
      ).slice(0, 950);

      // Ask Gemini AI to re-score priority & draft follow-up based on customer's actual problem answers
      let priorityUpdate: Partial<Lead> = {};
      const resp = await fetch('/api/ai/lead-rescue-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessName: tenant.name,
          industryTemplate: tenant.industryTemplate,
          customerName: activeIntakeLead.customerName,
          source: activeIntakeLead.source,
          problemSummary: newSummary,
          intakeResponses: fullResponses,
          estimatedValueRupees: paiseToRupees(activeIntakeLead.estimatedValuePaise),
          daysIdle: 0,
          isOverdue: false,
          stage: 'QUALIFIED',
        }),
      });
      const aiData = (await resp.json()) as {
        error?: string;
        priority?: LeadPriority;
        priorityScore?: number;
        priorityReason?: string;
        rescueMessage?: string;
      };
      if (!resp.ok || aiData.error) {
        throw new Error(aiData.error || `AI re-evaluation failed (${resp.status}).`);
      }
      priorityUpdate = {
        priority: aiData.priority || activeIntakeLead.priority,
        priorityScore: aiData.priorityScore ?? activeIntakeLead.priorityScore,
        priorityReason: (aiData.priorityReason || activeIntakeLead.priorityReason).slice(0, 500),
        rescueOutreachDraft: (aiData.rescueMessage || activeIntakeLead.rescueOutreachDraft).slice(0, 1500),
      };

      await updateLead(tenant.id, activeIntakeLead.id, {
        problemSummary: newSummary,
        intakeResponses: fullResponses,
        intakeStatus: 'RESPONDED',
        stage: 'QUALIFIED',
        lastContactedAt: new Date().toISOString(),
        ...priorityUpdate,
      });
      await onRefresh();
      setActiveIntakeLead(null);
      setSubTab('pipeline');
      setFeedback({
        type: 'success',
        text: `Customer problem captured for ${activeIntakeLead.customerName} and priority updated by AI.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Unable to save intake responses.' });
    } finally {
      setSubmittingCustomerForm(false);
    }
  };

  const handleGenerateRescuePlan = async (lead: Lead) => {
    setBusyLeadId(lead.id);
    setFeedback(null);
    try {
      const resp = await fetch('/api/ai/lead-rescue-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessName: tenant.name,
          industryTemplate: tenant.industryTemplate,
          customerName: lead.customerName,
          source: lead.source,
          problemSummary: lead.problemSummary,
          intakeResponses: lead.intakeResponses,
          estimatedValueRupees: paiseToRupees(lead.estimatedValuePaise),
          daysIdle: getDaysIdle(lead),
          isOverdue: isLeadOverdue(lead),
          stage: lead.stage,
        }),
      });
      const data = (await resp.json()) as {
        error?: string;
        priority?: LeadPriority;
        priorityScore?: number;
        priorityReason?: string;
        rescueAngle?: string;
        rescueMessage?: string;
        recommendedAction?: string;
      };
      if (!resp.ok || data.error) {
        throw new Error(data.error || `AI rescue plan failed (${resp.status}).`);
      }

      const combinedDraft = [
        data.rescueMessage || '',
        data.rescueAngle ? `\n[Rescue Angle: ${data.rescueAngle}]` : '',
        data.recommendedAction ? `\n[Next Staff Action: ${data.recommendedAction}]` : '',
      ]
        .join('')
        .trim()
        .slice(0, 1500);

      await updateLead(tenant.id, lead.id, {
        priority: data.priority || lead.priority,
        priorityScore: data.priorityScore ?? lead.priorityScore,
        priorityReason: (data.priorityReason || lead.priorityReason).slice(0, 500),
        rescueOutreachDraft: combinedDraft,
      });
      await onRefresh();
      setFeedback({
        type: 'success',
        text: `AI Rescue Plan drafted for ${lead.customerName}. Review before sending.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Unable to generate rescue plan.' });
    } finally {
      setBusyLeadId(null);
    }
  };

  const handleMarkRescued = async (lead: Lead) => {
    setBusyLeadId(lead.id);
    setFeedback(null);
    try {
      const nextFollowUp = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
      await updateLead(tenant.id, lead.id, {
        stage: 'RESCUED',
        lastContactedAt: new Date().toISOString(),
        nextFollowUpAt: nextFollowUp,
      });
      await onRefresh();
      setFeedback({ type: 'success', text: `${lead.customerName} marked as Rescued with 48h follow-up scheduled.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to update lead stage.' });
    } finally {
      setBusyLeadId(null);
    }
  };

  const handleGenerateBusinessInsights = async () => {
    setInsightsLoading(true);
    setFeedback(null);
    try {
      // Strictly permission-scoped payload (SRS 13.1: never leak owner financials to restricted roles)
      const scopedMetrics = perms.viewDashboardFinancials
        ? {
            netSalesINR: paiseToRupees(operationalSummary.netSalesPaise),
            finalisedSalesCount: operationalSummary.finalisedSalesCount,
            collectionsINR: paiseToRupees(operationalSummary.collectionsPaise),
            outstandingReceivablesINR: paiseToRupees(operationalSummary.outstandingPaise),
            expensesINR: paiseToRupees(operationalSummary.expensesPaise),
            lowStockItemsCount: operationalSummary.lowStockCount,
            openOrdersCount: operationalSummary.openOrdersCount,
            totalLeads: analytics.total,
            missedFollowUpsCount: missedFollowUpLeads.length,
            rescuedLeadsCount: analytics.rescuedCount,
            convertedLeadsCount: analytics.convertedCount,
            leadConversionRatePct: analytics.conversionRatePct,
            activePipelineValueINR: paiseToRupees(analytics.pipelineValuePaise),
          }
        : {
            lowStockItemsCount: operationalSummary.lowStockCount,
            openOrdersCount: operationalSummary.openOrdersCount,
            totalLeads: analytics.total,
            missedFollowUpsCount: missedFollowUpLeads.length,
            rescuedLeadsCount: analytics.rescuedCount,
            convertedLeadsCount: analytics.convertedCount,
            leadConversionRatePct: analytics.conversionRatePct,
          };

      const resp = await fetch('/api/ai/business-insights', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessName: tenant.name,
          industryTemplate: tenant.industryTemplate,
          role,
          metrics: scopedMetrics,
        }),
      });
      const data = (await resp.json()) as {
        error?: string;
        executiveSummary?: string;
        insights?: BusinessPerformanceInsight[];
      };
      if (!resp.ok || data.error) {
        throw new Error(data.error || `Business insights request failed (${resp.status}).`);
      }
      setAiInsights({
        executiveSummary: data.executiveSummary || '',
        insights: data.insights || [],
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Unable to generate insights.' });
    } finally {
      setInsightsLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Sub-navigation */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">Lead Rescue &amp; Smart AI Insights</h1>
          <p className="text-sm text-slate-500">
            Personalised customer problem intake agent, priority scoring, missed follow-up rescue, and conversion analytics.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('intake')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
          >
            <Sparkles className="h-3.5 w-3.5" />
            AI Intake Form Agent
          </button>
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            Quick Add Lead
          </button>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
        {(
          [
            ['pipeline', `Priority Pipeline (${leads.length})`],
            ['intake', 'Personalised Intake Agent'],
            ['rescue', `Missed Follow-ups (${missedFollowUpLeads.length})`],
            ['analytics', 'Conversion & Business Insights'],
          ] as Array<[LeadSubTab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSubTab(key)}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              subTab === key ? 'bg-teal-50 text-teal-800' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-lg border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
          role="alert"
        >
          <span className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            {feedback.text}
          </span>
          <button type="button" onClick={() => setFeedback(null)} className="opacity-70 hover:opacity-100">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* TAB 1: Smart Feature 1 — Lead Priority Detection & Pipeline */}
      {subTab === 'pipeline' && (
        <div className="space-y-5">
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Active Leads</p>
              <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums mt-1">{analytics.activeCount}</p>
              <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                Pipeline: {formatINR(analytics.pipelineValuePaise)}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Urgent / High Priority</p>
              <p className="font-mono text-2xl font-semibold text-rose-700 tabular-nums mt-1">
                {leads.filter((l) => (l.priority === 'URGENT' || l.priority === 'HIGH') && l.stage !== 'CONVERTED' && l.stage !== 'LOST').length}
              </p>
              <p className="text-xs text-slate-500 mt-1">Detected by priority score</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Missed / Overdue Follow-ups</p>
              <p className="font-mono text-2xl font-semibold text-amber-700 tabular-nums mt-1">
                {missedFollowUpLeads.length}
              </p>
              <button
                type="button"
                onClick={() => setSubTab('rescue')}
                className="text-xs font-medium text-teal-700 hover:underline mt-1"
              >
                Open rescue queue →
              </button>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Lead Conversion Rate</p>
              <p className="font-mono text-2xl font-semibold text-emerald-700 tabular-nums mt-1">
                {analytics.conversionRatePct}%
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {analytics.convertedCount} converted · {analytics.rescuedCount} rescued
              </p>
            </div>
          </div>

          {/* Filter Bar */}
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search lead ref, customer, phone, or problem..."
              className="flex-1 min-w-[220px] max-w-sm rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            />
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value as typeof priorityFilter)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700"
            >
              <option value="ALL">All Priorities</option>
              <option value="URGENT">URGENT</option>
              <option value="HIGH">HIGH</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="LOW">LOW</option>
            </select>
            <select
              value={stageFilter}
              onChange={(e) => setStageFilter(e.target.value as typeof stageFilter)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700"
            >
              <option value="ALL">All Stages</option>
              {(Object.keys(STAGE_LABEL) as LeadStage[]).map((st) => (
                <option key={st} value={st}>
                  {STAGE_LABEL[st]}
                </option>
              ))}
            </select>
          </div>

          {/* Leads Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {filteredLeads.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-2">
                <Flame className="h-6 w-6 text-slate-300 mx-auto" />
                <p className="text-sm font-medium text-slate-700">No leads match your filters</p>
                <p className="text-xs text-slate-500">
                  Use the Personalised Intake Agent or Quick Add Lead to capture incoming customer enquiries.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                      <th className="text-left px-4 py-2.5 font-medium">Lead &amp; Customer</th>
                      <th className="text-left px-4 py-2.5 font-medium">Problem &amp; Intake</th>
                      <th className="text-left px-4 py-2.5 font-medium">Priority Score (SF1)</th>
                      <th className="text-right px-4 py-2.5 font-medium">Est. Value</th>
                      <th className="text-left px-4 py-2.5 font-medium">Stage &amp; Follow-up</th>
                      <th className="text-right px-4 py-2.5 font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredLeads.map((lead) => {
                      const overdue = isLeadOverdue(lead);
                      return (
                        <tr key={lead.id} className="hover:bg-slate-50/70 align-top">
                          <td className="px-4 py-3">
                            <div className="font-medium text-slate-900">{lead.customerName}</div>
                            <div className="text-xs font-mono text-slate-500">
                              {lead.leadRef} · {lead.source}
                            </div>
                            {lead.phone && <div className="text-xs text-slate-500">{lead.phone}</div>}
                          </td>
                          <td className="px-4 py-3 max-w-xs">
                            <p className="text-xs text-slate-800 line-clamp-2">
                              {lead.problemSummary || 'No problem description yet'}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
                              <span
                                className={`font-semibold ${
                                  lead.intakeStatus === 'RESPONDED'
                                    ? 'text-emerald-700'
                                    : lead.intakeStatus === 'SENT'
                                      ? 'text-amber-700'
                                      : 'text-slate-500'
                                }`}
                              >
                                Intake: {lead.intakeStatus}
                              </span>
                              {lead.intakeQuestions.length > 0 && lead.intakeStatus !== 'RESPONDED' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveIntakeLead(lead);
                                    setIntakeAnswers({});
                                    setIntakeExtraNote('');
                                  }}
                                  className="text-teal-700 font-medium hover:underline"
                                >
                                  Capture customer form
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <span
                                className={`inline-block rounded border px-2 py-0.5 text-[11px] font-semibold ${PRIORITY_STYLE[lead.priority]}`}
                              >
                                {lead.priority}
                              </span>
                              <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                                {lead.priorityScore}/100
                              </span>
                            </div>
                            {lead.priorityReason && (
                              <p className="mt-1 text-[11px] text-slate-500 max-w-[230px]">{lead.priorityReason}</p>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                            {formatINR(lead.estimatedValuePaise)}
                          </td>
                          <td className="px-4 py-3 text-xs">
                            <select
                              value={lead.stage}
                              disabled={busyLeadId === lead.id}
                              onChange={async (e) => {
                                setBusyLeadId(lead.id);
                                try {
                                  await updateLead(tenant.id, lead.id, { stage: e.target.value as LeadStage });
                                  await onRefresh();
                                } finally {
                                  setBusyLeadId(null);
                                }
                              }}
                              className="rounded border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-800"
                            >
                              {(Object.keys(STAGE_LABEL) as LeadStage[]).map((st) => (
                                <option key={st} value={st}>
                                  {STAGE_LABEL[st]}
                                </option>
                              ))}
                            </select>
                            <div className={`mt-1 ${overdue ? 'text-rose-700 font-semibold' : 'text-slate-500'}`}>
                              {overdue ? 'Overdue: ' : 'Next: '}
                              {lead.nextFollowUpAt ? formatDateIST(lead.nextFollowUpAt, tz) : 'Unscheduled'}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex flex-col items-end gap-1.5 text-xs">
                              <button
                                type="button"
                                disabled={busyLeadId === lead.id}
                                onClick={() => handleGenerateRescuePlan(lead)}
                                className="text-teal-700 font-medium hover:underline disabled:opacity-50"
                              >
                                {busyLeadId === lead.id ? 'Scoring...' : 'AI Rescue / Re-score'}
                              </button>
                              {lead.stage !== 'CONVERTED' && lead.stage !== 'LOST' && perms.createSales && (
                                <button
                                  type="button"
                                  onClick={() => onConvertLeadToSale(lead)}
                                  className="inline-flex items-center gap-1 font-medium text-slate-800 hover:text-teal-700"
                                >
                                  Convert to Sale <ArrowRight className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Personalised Customer Problem Intake Agent */}
      {subTab === 'intake' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleGeneratePersonalisedIntake}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
          >
            <div>
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <ClipboardList className="h-4 w-4 text-teal-700" />
                AI Customer Intake Form Generator
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Create a personalised diagnostic form and outreach message tailored to the customer&apos;s inquiry so your team understands their exact problem before quoting.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Link Existing Customer (optional)</label>
              <select
                value={intakeCustId}
                onChange={(e) => handleSelectExistingCustForIntake(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                <option value="">New prospect / walk-in inquiry...</option>
                {customers
                  .filter((c) => c.status === 'active')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.customerRef})
                    </option>
                  ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Customer Name *</label>
                <input
                  type="text"
                  required
                  value={intakeName}
                  onChange={(e) => setIntakeName(e.target.value)}
                  placeholder="e.g. Suresh Kulkarni"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Phone / WhatsApp</label>
                <input
                  type="tel"
                  value={intakePhone}
                  onChange={(e) => setIntakePhone(e.target.value)}
                  placeholder="9820112233"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Inquiry Source</label>
                <select
                  value={intakeSource}
                  onChange={(e) => setIntakeSource(e.target.value as LeadSource)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  {SOURCE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Estimated Value (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="50"
                  value={intakeEstRupees}
                  onChange={(e) => setIntakeEstRupees(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Initial Context / Hint</label>
              <textarea
                rows={3}
                value={intakeContext}
                onChange={(e) => setIntakeContext(e.target.value)}
                placeholder="e.g. Messaged on WhatsApp asking about AC cooling issue in Swift Dzire before weekend trip..."
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={aiIntakeLoading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              {aiIntakeLoading ? 'Drafting Personalised Form...' : 'Generate Personalised Intake Form (AI)'}
            </button>
          </form>

          {/* Right: AI Draft Preview & Approval */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            {!aiIntakeDraft ? (
              <div className="py-16 text-center space-y-2">
                <MessageSquareText className="h-7 w-7 text-slate-300 mx-auto" />
                <p className="text-sm font-medium text-slate-700">No personalised form drafted yet</p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Enter the customer&apos;s inquiry hint on the left and let HisabKitab.AI generate a tailored diagnostic questionnaire and WhatsApp/SMS outreach draft for your review.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                  <div>
                    <p className="text-xs text-slate-500">Generated Personalised Form</p>
                    <h3 className="text-base font-bold text-slate-900">{aiIntakeDraft.formTitle}</h3>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded border px-2 py-0.5 text-xs font-semibold ${PRIORITY_STYLE[aiIntakeDraft.priority]}`}
                    >
                      {aiIntakeDraft.priority} · {aiIntakeDraft.priorityScore}/100
                    </span>
                  </div>
                </div>

                <p className="text-xs text-slate-600">{aiIntakeDraft.priorityReason}</p>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-700">
                      Personalised Outreach Message (Human Review Required)
                    </label>
                    <button
                      type="button"
                      onClick={() => copyText('intro', aiIntakeDraft.introMessage)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline"
                    >
                      {copiedId === 'intro' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      {copiedId === 'intro' ? 'Copied' : 'Copy Message'}
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={aiIntakeDraft.introMessage}
                    onChange={(e) =>
                      setAiIntakeDraft((prev) => (prev ? { ...prev, introMessage: e.target.value } : null))
                    }
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800"
                  />
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Tailored Diagnostic Questions ({aiIntakeDraft.intakeQuestions.length})
                  </label>
                  {aiIntakeDraft.intakeQuestions.map((q, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <span className="font-mono text-xs text-slate-400 w-5">{idx + 1}.</span>
                      <input
                        type="text"
                        value={q}
                        onChange={(e) => {
                          const val = e.target.value;
                          setAiIntakeDraft((prev) => {
                            if (!prev) return null;
                            const next = [...prev.intakeQuestions];
                            next[idx] = val;
                            return { ...prev, intakeQuestions: next };
                          });
                        }}
                        className="flex-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-800"
                      />
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    disabled={savingIntakeLead}
                    onClick={() => handleSaveAndSendIntakeForm(false)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Save &amp; Mark Intake Sent
                  </button>
                  <button
                    type="button"
                    disabled={savingIntakeLead}
                    onClick={() => handleSaveAndSendIntakeForm(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    <ClipboardList className="h-3.5 w-3.5" />
                    {savingIntakeLead ? 'Saving...' : 'Save & Open Form for Customer'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Smart Feature 2 — Missed Follow-up Detection & Lead Rescue */}
      {subTab === 'rescue' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <Clock className="h-4 w-4 text-amber-600" />
                  Missed &amp; Overdue Follow-ups ({missedFollowUpLeads.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Automatically flags leads past scheduled follow-up, silent &gt;24h, or waiting on an unanswered intake form.
                </p>
              </div>
            </div>

            {missedFollowUpLeads.length === 0 ? (
              <div className="py-10 text-center border border-dashed border-slate-200 rounded-lg text-xs text-slate-500">
                All active leads are within their follow-up window. Great responsiveness!
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {missedFollowUpLeads.map((lead) => {
                  const overdue = isLeadOverdue(lead);
                  const daysIdle = getDaysIdle(lead);
                  return (
                    <div key={lead.id} className="py-4 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900">{lead.customerName}</span>
                            <span
                              className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${PRIORITY_STYLE[lead.priority]}`}
                            >
                              {lead.priority} · {lead.priorityScore}/100
                            </span>
                            <span className="text-xs font-mono text-rose-700 font-medium">
                              {overdue ? 'Follow-up Overdue' : `${daysIdle}d idle`}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600">
                            {lead.leadRef} · {lead.source} · Est. Value:{' '}
                            <span className="font-mono font-semibold text-slate-900">
                              {formatINR(lead.estimatedValuePaise)}
                            </span>
                          </p>
                          <p className="text-xs text-slate-700">{lead.problemSummary || 'No problem recorded yet'}</p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={busyLeadId === lead.id}
                            onClick={() => handleGenerateRescuePlan(lead)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            {busyLeadId === lead.id ? 'Drafting...' : 'Generate AI Rescue Plan'}
                          </button>
                          <button
                            type="button"
                            disabled={busyLeadId === lead.id}
                            onClick={() => handleMarkRescued(lead)}
                            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Mark Contacted &amp; Rescued
                          </button>
                          {perms.createSales && (
                            <button
                              type="button"
                              onClick={() => onConvertLeadToSale(lead)}
                              className="rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                            >
                              Convert to Sale
                            </button>
                          )}
                        </div>
                      </div>

                      {lead.rescueOutreachDraft && (
                        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700">
                            <span>AI Rescue Draft (Review &amp; Approve before sending)</span>
                            <button
                              type="button"
                              onClick={() => copyText(lead.id, lead.rescueOutreachDraft)}
                              className="inline-flex items-center gap-1 text-teal-700 hover:underline"
                            >
                              {copiedId === lead.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                              {copiedId === lead.id ? 'Copied' : 'Copy Draft'}
                            </button>
                          </div>
                          <p className="text-xs text-slate-800 whitespace-pre-wrap">{lead.rescueOutreachDraft}</p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {pendingEstimateOrders.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Pending Job Estimates Awaiting Customer Approval ({pendingEstimateOrders.length})
              </h3>
              <div className="divide-y divide-slate-100 text-xs">
                {pendingEstimateOrders.map((ord) => (
                  <div key={ord.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-semibold text-slate-900">{ord.orderRef}</span> ·{' '}
                      <span className="font-medium text-slate-800">{ord.customerName}</span>
                      <p className="text-slate-500 mt-0.5">{ord.complaint || ord.serviceName}</p>
                    </div>
                    <span className="font-mono font-semibold text-amber-700">
                      Est: {formatINR(ord.estimatePaise)} · {formatDateTimeIST(ord.updatedAt, tz)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: Smart Features 3 & 4 — Lead Conversion Analytics + Business Performance Insights */}
      {subTab === 'analytics' && (
        <div className="space-y-6">
          {/* Smart Feature 3: Lead Conversion Analytics */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <LineChart className="h-4 w-4 text-teal-700" />
                Lead Conversion Analytics (Smart Feature 3)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Funnel conversion performance, rescued revenue impact, and breakdown by AI priority &amp; channel.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="rounded-lg border border-slate-200 p-3.5">
                <p className="text-xs text-slate-500">Total Leads</p>
                <p className="font-mono text-xl font-bold text-slate-900 tabular-nums mt-1">{analytics.total}</p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Intake response: {analytics.intakeRespondedCount}/{analytics.intakeSentOrResponded}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 p-3.5">
                <p className="text-xs text-slate-500">Converted Leads</p>
                <p className="font-mono text-xl font-bold text-emerald-700 tabular-nums mt-1">
                  {analytics.convertedCount} ({analytics.conversionRatePct}%)
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  Value: {formatINR(analytics.convertedValuePaise)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 p-3.5">
                <p className="text-xs text-slate-500">Rescued Leads</p>
                <p className="font-mono text-xl font-bold text-teal-700 tabular-nums mt-1">
                  {analytics.rescuedCount}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  Rescued ₹: {formatINR(analytics.rescuedValuePaise)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 p-3.5">
                <p className="text-xs text-slate-500">Open Pipeline</p>
                <p className="font-mono text-xl font-bold text-slate-900 tabular-nums mt-1">
                  {formatINR(analytics.pipelineValuePaise)}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {analytics.activeCount} open · {analytics.lostCount} lost
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                  By Detected Priority
                </h3>
                <table className="w-full text-xs border border-slate-200 rounded-lg overflow-hidden">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="text-left px-3 py-2 font-medium">Priority</th>
                      <th className="text-right px-3 py-2 font-medium">Leads</th>
                      <th className="text-right px-3 py-2 font-medium">Converted</th>
                      <th className="text-right px-3 py-2 font-medium">Est. Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {analytics.byPriority.map((row) => (
                      <tr key={row.priority}>
                        <td className="px-3 py-2 font-sans font-semibold text-slate-800">{row.priority}</td>
                        <td className="px-3 py-2 text-right">{row.count}</td>
                        <td className="px-3 py-2 text-right text-emerald-700">{row.converted}</td>
                        <td className="px-3 py-2 text-right">{formatINR(row.valuePaise)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                  By Lead Source
                </h3>
                {analytics.bySource.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 border border-dashed border-slate-200 rounded-lg text-center">
                    Add leads to see channel conversion breakdown.
                  </p>
                ) : (
                  <table className="w-full text-xs border border-slate-200 rounded-lg overflow-hidden">
                    <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="text-left px-3 py-2 font-medium">Channel</th>
                        <th className="text-right px-3 py-2 font-medium">Leads</th>
                        <th className="text-right px-3 py-2 font-medium">Converted</th>
                        <th className="text-right px-3 py-2 font-medium">Rate</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {analytics.bySource.map((row) => (
                        <tr key={row.source}>
                          <td className="px-3 py-2 font-sans font-medium text-slate-800">{row.source}</td>
                          <td className="px-3 py-2 text-right">{row.count}</td>
                          <td className="px-3 py-2 text-right text-emerald-700">{row.converted}</td>
                          <td className="px-3 py-2 text-right font-semibold">{row.ratePct}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>

          {/* Smart Feature 4: Business Performance Insights */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-teal-700" />
                  Business Performance Insights (Smart Feature 4)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  AI synthesis of your live sales, receivables, inventory, and lead rescue metrics (scoped to your role permissions).
                </p>
              </div>
              <button
                type="button"
                disabled={insightsLoading}
                onClick={handleGenerateBusinessInsights}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${insightsLoading ? 'animate-spin' : ''}`} />
                {insightsLoading ? 'Analyzing Workspace...' : 'Generate AI Business Insights'}
              </button>
            </div>

            {!aiInsights ? (
              <div className="py-10 text-center border border-dashed border-slate-200 rounded-lg text-xs text-slate-500">
                Click &ldquo;Generate AI Business Insights&rdquo; to analyze your live workspace KPIs and get actionable recommendations.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-teal-800 mb-1">Executive Summary</p>
                  <p className="text-sm text-slate-800 leading-relaxed">{aiInsights.executiveSummary}</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {aiInsights.insights.map((ins, idx) => (
                    <div key={idx} className="rounded-lg border border-slate-200 p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-mono font-semibold text-slate-500">{ins.category}</span>
                        <span
                          className={`font-semibold ${
                            ins.severity === 'ATTENTION'
                              ? 'text-rose-700'
                              : ins.severity === 'OPPORTUNITY'
                                ? 'text-emerald-700'
                                : 'text-teal-700'
                          }`}
                        >
                          {ins.severity}
                        </span>
                      </div>
                      <h4 className="text-sm font-semibold text-slate-900">{ins.title}</h4>
                      <p className="text-xs text-slate-600 leading-relaxed">{ins.observation}</p>
                      <p className="text-xs font-medium text-slate-800 pt-1 border-t border-slate-100">
                        Action: {ins.recommendedAction}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Quick Add Lead Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900">Quick Add Lead</h3>
              <button type="button" onClick={() => setShowAddModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateQuickLead} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Existing Customer (optional)</label>
                <select
                  value={selectedCustId}
                  onChange={(e) => handleSelectExistingCustForModal(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  <option value="">New prospect...</option>
                  {customers
                    .filter((c) => c.status === 'active')
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.customerRef})
                      </option>
                    ))}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Name *</label>
                  <input
                    type="text"
                    required
                    value={leadName}
                    onChange={(e) => setLeadName(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                  <input
                    type="tel"
                    value={leadPhone}
                    onChange={(e) => setLeadPhone(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Source</label>
                  <select
                    value={leadSource}
                    onChange={(e) => setLeadSource(e.target.value as LeadSource)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    {SOURCE_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Est. Value (₹)</label>
                  <input
                    type="number"
                    min="0"
                    step="50"
                    value={leadEstRupees}
                    onChange={(e) => setLeadEstRupees(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Problem / Requirement Summary</label>
                <textarea
                  rows={2}
                  value={leadProblem}
                  onChange={(e) => setLeadProblem(e.target.value)}
                  placeholder="Describe what the customer needs..."
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Next Follow-up</label>
                <input
                  type="datetime-local"
                  value={leadFollowUpDate}
                  onChange={(e) => setLeadFollowUpDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingLead}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {creatingLead ? 'Saving...' : 'Save Lead'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Interactive Customer Problem Intake Form Modal */}
      {activeIntakeLead && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-teal-700">{tenant.name} · Customer Problem Intake Form</p>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Hi {activeIntakeLead.customerName}, tell us about your requirement
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveIntakeLead(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitCustomerIntakeModal} className="space-y-4">
              {activeIntakeLead.intakeQuestions.map((q, idx) => (
                <div key={idx}>
                  <label className="block text-xs font-semibold text-slate-800 mb-1">
                    {idx + 1}. {q}
                  </label>
                  <input
                    type="text"
                    required
                    value={intakeAnswers[idx] || ''}
                    onChange={(e) => setIntakeAnswers((prev) => ({ ...prev, [idx]: e.target.value }))}
                    placeholder="Enter customer's answer..."
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              ))}

              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1">
                  Additional Problem Details (optional)
                </label>
                <textarea
                  rows={2}
                  value={intakeExtraNote}
                  onChange={(e) => setIntakeExtraNote(e.target.value)}
                  placeholder="Any urgency, model/part info, or preferred callback time..."
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setActiveIntakeLead(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={submittingCustomerForm}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {submittingCustomerForm ? 'Analyzing & Saving...' : 'Submit Responses & AI Re-score'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
