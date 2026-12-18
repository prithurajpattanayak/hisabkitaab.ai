import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  FilePlus2,
  Package,
  Plus,
  Search,
  Wrench,
  X,
} from 'lucide-react';
import { UI_STRINGS } from '../i18n/strings';
import {
  createOrderAtomic,
  createTask,
  recordStockMovementAtomic,
  transitionOrderStage,
  updateOrderDetails,
  updateTaskStatus,
  type ActorContext,
} from '../services/ubosService';
import {
  INDUSTRY_TEMPLATES,
  ROLE_PERMISSIONS,
  type CatalogueItem,
  type Customer,
  type Order,
  type RoleKey,
  type Task,
  type Tenant,
  type TenantMember,
} from '../types/ubos';
import { formatDateIST, formatDateTimeIST, formatINR, getISTDateKey, paiseToRupees, rupeesToPaise } from '../utils/format';

interface OperationsTasksViewProps {
  mode: 'operations' | 'tasks';
  tenant: Tenant;
  actor: ActorContext;
  role: RoleKey;
  customers: Customer[];
  catalogue: CatalogueItem[];
  members: TenantMember[];
  orders: Order[];
  tasks: Task[];
  onConvertToSale: (order: Order) => void;
  onRefresh: () => Promise<void>;
  onSwitchMode: (mode: 'operations' | 'tasks') => void;
}

export const OperationsTasksView: React.FC<OperationsTasksViewProps> = ({
  mode,
  tenant,
  actor,
  role,
  customers,
  catalogue,
  members,
  orders,
  tasks,
  onConvertToSale,
  onRefresh,
  onSwitchMode,
}) => {
  const perms = ROLE_PERMISSIONS[role];
  const tz = tenant.timezone || 'Asia/Kolkata';
  const template = INDUSTRY_TEMPLATES[tenant.industryTemplate];

  const [kindFilter, setKindFilter] = useState<'ALL' | 'ORDER' | 'APPOINTMENT' | 'JOB_CARD'>('ALL');
  const [showCompleted, setShowCompleted] = useState(false);
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Create order / booking / job modal
  const defaultKind: Order['orderKind'] = tenant.enabledModules.includes('job_cards')
    ? 'JOB_CARD'
    : tenant.enabledModules.includes('appointments')
      ? 'APPOINTMENT'
      : 'ORDER';

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newKind, setNewKind] = useState<Order['orderKind']>(defaultKind);
  const [newCustomerId, setNewCustomerId] = useState('');
  const [newAssigneeId, setNewAssigneeId] = useState('');
  const [newServiceId, setNewServiceId] = useState('');
  const [newStartsAt, setNewStartsAt] = useState('');
  const [newDuration, setNewDuration] = useState('45');
  const [newDueAt, setNewDueAt] = useState(() => getISTDateKey(new Date(), tz));
  const [newAssetId, setNewAssetId] = useState('');
  const [newAssetModel, setNewAssetModel] = useState('');
  const [newComplaint, setNewComplaint] = useState('');
  const [newDiagnosis, setNewDiagnosis] = useState('');
  const [newEstimate, setNewEstimate] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Detail modal
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [editDiagnosis, setEditDiagnosis] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editEstimate, setEditEstimate] = useState('');
  const [approvalMethod, setApprovalMethod] = useState('In-person / Phone');
  const [partProductId, setPartProductId] = useState('');
  const [partQty, setPartQty] = useState('1');
  const [detailSaving, setDetailSaving] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Tasks state
  const [taskFilterMine, setTaskFilterMine] = useState(false);
  const [showTaskModal, setShowTaskModal] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDesc, setTaskDesc] = useState('');
  const [taskAssigneeId, setTaskAssigneeId] = useState('');
  const [taskDueDate, setTaskDueDate] = useState(() => getISTDateKey(new Date(), tz));
  const [taskSubmitting, setTaskSubmitting] = useState(false);

  const activeMembers = useMemo(() => members.filter((m) => m.status === 'active'), [members]);
  const activeCustomers = useMemo(() => customers.filter((c) => c.status === 'active'), [customers]);
  const activeServices = useMemo(
    () => catalogue.filter((c) => c.active && c.itemType === 'SERVICE'),
    [catalogue],
  );
  const activeStockParts = useMemo(
    () => catalogue.filter((c) => c.active && c.itemType === 'PRODUCT' && c.isStockItem),
    [catalogue],
  );

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (perms.updateAssignedJobsOnly && o.assigneeId && o.assigneeId !== actor.uid) {
        return false;
      }
      if (!showCompleted && o.isTerminal) return false;
      if (kindFilter !== 'ALL' && o.orderKind !== kindFilter) return false;
      if (!q) return true;
      return (
        o.orderRef.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.assetIdentifier.toLowerCase().includes(q) ||
        o.assetMakeModel.toLowerCase().includes(q) ||
        o.serviceName.toLowerCase().includes(q)
      );
    });
  }, [orders, perms.updateAssignedJobsOnly, actor.uid, showCompleted, kindFilter, search]);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (taskFilterMine && t.assigneeId !== actor.uid) return false;
      if (!q) return true;
      return t.title.toLowerCase().includes(q) || t.assigneeName.toLowerCase().includes(q);
    });
  }, [tasks, taskFilterMine, actor.uid, search]);

  const openDetailModal = (order: Order) => {
    setSelectedOrder(order);
    setEditDiagnosis(order.diagnosis || '');
    setEditNotes(order.notes || '');
    setEditEstimate(order.estimatePaise > 0 ? String(paiseToRupees(order.estimatePaise)) : '');
    setPartProductId('');
    setPartQty('1');
    setDetailError(null);
  };

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    if (newKind === 'APPOINTMENT' && !newStartsAt) {
      setCreateError('Please select a date and start time for the appointment.');
      return;
    }
    const cust = activeCustomers.find((c) => c.id === newCustomerId);
    const staff = activeMembers.find((m) => m.userId === newAssigneeId);
    const svc = activeServices.find((s) => s.id === newServiceId);

    setCreateSubmitting(true);
    try {
      await createOrderAtomic({
        tenant,
        actor,
        orderKind: newKind,
        customerId: cust?.id || '',
        customerName: cust?.name || 'Walk-in Customer',
        assigneeId: staff?.userId || '',
        assigneeName: staff?.displayName || 'Unassigned',
        dueAt: newDueAt,
        startsAt: newKind === 'APPOINTMENT' ? new Date(newStartsAt).toISOString() : '',
        durationMinutes: newKind === 'APPOINTMENT' ? parseInt(newDuration, 10) || 30 : 0,
        serviceId: svc?.id || '',
        serviceName: svc?.name || '',
        assetIdentifier: newAssetId,
        assetMakeModel: newAssetModel,
        complaint: newComplaint,
        diagnosis: newDiagnosis,
        estimateRupees: parseFloat(newEstimate || '0') || 0,
        notes: newNotes,
        existingOrders: orders,
      });
      await onRefresh();
      setShowCreateModal(false);
      setNewAssetId('');
      setNewAssetModel('');
      setNewComplaint('');
      setNewDiagnosis('');
      setNewEstimate('');
      setNewNotes('');
      setFeedback({ type: 'success', text: `${newKind.replace('_', ' ')} created.` });
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Unable to create work item.');
    } finally {
      setCreateSubmitting(false);
    }
  };

  const handleTransition = async (order: Order, nextStageKey: string) => {
    setFeedback(null);
    try {
      await transitionOrderStage({
        tenant,
        actor,
        order,
        nextStageKey,
      });
      await onRefresh();
      if (selectedOrder && selectedOrder.id === order.id) {
        setSelectedOrder(null);
      }
      setFeedback({ type: 'success', text: `Updated ${order.orderRef} stage.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Stage transition blocked.' });
    }
  };

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder) return;
    setDetailSaving(true);
    setDetailError(null);
    try {
      const updates: Parameters<typeof updateOrderDetails>[2] = {
        diagnosis: editDiagnosis.trim(),
        notes: editNotes.trim(),
      };
      if (role !== 'technician') {
        const estNum = parseFloat(editEstimate || '0') || 0;
        const estPaise = rupeesToPaise(estNum);
        updates.estimatePaise = estPaise;
        if (estPaise > 0 && selectedOrder.estimateStatus === 'NONE') {
          updates.estimateStatus = 'PENDING';
        }
      }
      await updateOrderDetails(tenant.id, selectedOrder.id, updates);
      await onRefresh();
      setSelectedOrder(null);
      setFeedback({ type: 'success', text: `Saved updates on ${selectedOrder.orderRef}.` });
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'Unable to save details.');
    } finally {
      setDetailSaving(false);
    }
  };

  const handleEstimateDecision = async (status: 'APPROVED' | 'REJECTED') => {
    if (!selectedOrder) return;
    setDetailSaving(true);
    setDetailError(null);
    try {
      await updateOrderDetails(tenant.id, selectedOrder.id, {
        estimateStatus: status,
        estimateApprovedMethod: approvalMethod,
        estimatePaise: rupeesToPaise(parseFloat(editEstimate || '0') || paiseToRupees(selectedOrder.estimatePaise)),
      });
      if (status === 'APPROVED' && selectedOrder.stageKey === 'ESTIMATE_PENDING') {
        await transitionOrderStage({
          tenant,
          actor,
          order: { ...selectedOrder, estimateStatus: 'APPROVED' },
          nextStageKey: 'APPROVED',
          note: `Estimate approved via ${approvalMethod}`,
        });
      } else if (status === 'REJECTED' && !selectedOrder.isTerminal) {
        const canCancel = INDUSTRY_TEMPLATES[selectedOrder.orderType].stages
          .find((s) => s.key === selectedOrder.stageKey)
          ?.nextKeys.includes('CANCELLED');
        if (canCancel) {
          await transitionOrderStage({
            tenant,
            actor,
            order: selectedOrder,
            nextStageKey: 'CANCELLED',
            note: 'Customer declined estimate',
          });
        }
      }
      await onRefresh();
      setSelectedOrder(null);
      setFeedback({ type: 'success', text: `Estimate marked ${status.toLowerCase()}.` });
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'Unable to update estimate decision.');
    } finally {
      setDetailSaving(false);
    }
  };

  const handleIssuePart = async () => {
    if (!selectedOrder || !partProductId) return;
    const qty = parseFloat(partQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      setDetailError('Part quantity must be greater than zero.');
      return;
    }
    setDetailSaving(true);
    setDetailError(null);
    try {
      await recordStockMovementAtomic({
        tenantId: tenant.id,
        actor,
        productId: partProductId,
        movementType: 'JOB_PART',
        quantityDelta: -qty,
        reasonCode: 'JOB_CONSUMPTION',
        notes: `Used on ${selectedOrder.orderRef} (${selectedOrder.customerName})`,
        sourceType: 'JOB_CARD',
        sourceId: selectedOrder.id,
        allowNegativeOverride: tenant.allowNegativeStockOverride,
      });
      await onRefresh();
      setPartProductId('');
      setPartQty('1');
      setFeedback({ type: 'success', text: `Issued spare part to ${selectedOrder.orderRef} and updated stock.` });
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'Unable to issue part.');
    } finally {
      setDetailSaving(false);
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    const staff = activeMembers.find((m) => m.userId === taskAssigneeId);
    setTaskSubmitting(true);
    try {
      await createTask({
        tenantId: tenant.id,
        actor,
        title: taskTitle,
        description: taskDesc,
        assigneeId: staff?.userId || actor.uid,
        assigneeName: staff?.displayName || actor.displayName,
        dueDate: taskDueDate,
      });
      await onRefresh();
      setShowTaskModal(false);
      setTaskTitle('');
      setTaskDesc('');
      setFeedback({ type: 'success', text: 'Task assigned and team member notified.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to create task.' });
    } finally {
      setTaskSubmitting(false);
    }
  };

  const handleAdvanceTask = async (task: Task, nextStatus: Task['status']) => {
    try {
      await updateTaskStatus(tenant.id, task.id, nextStatus);
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Unable to update task.' });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            {mode === 'tasks' ? UI_STRINGS.nav.tasks : `${template.label} Operations`}
          </h1>
          <p className="text-sm text-slate-500">
            {mode === 'tasks'
              ? 'Assign operational tasks to active staff and track completion.'
              : 'Manage customer orders, staff-checked appointments, and service job cards.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              onClick={() => onSwitchMode('operations')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                mode === 'operations' ? 'bg-teal-700 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Orders & Jobs
            </button>
            <button
              type="button"
              onClick={() => onSwitchMode('tasks')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                mode === 'tasks' ? 'bg-teal-700 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Team Tasks ({tasks.filter((t) => t.status !== 'COMPLETED').length})
            </button>
          </div>
          {mode === 'operations' && perms.manageOperations && role !== 'technician' && (
            <button
              type="button"
              onClick={() => {
                setCreateError(null);
                setNewKind(defaultKind);
                setShowCreateModal(true);
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-4 w-4" />
              New {template.orderLabel}
            </button>
          )}
          {mode === 'tasks' && perms.manageTasks && (
            <button
              type="button"
              onClick={() => setShowTaskModal(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-4 w-4" />
              Assign Task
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
          <button type="button" onClick={() => setFeedback(null)} className="opacity-70 hover:opacity-100">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Search & Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={mode === 'tasks' ? 'Search tasks...' : 'Search ref, customer, vehicle...'}
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
          />
        </div>

        {mode === 'operations' ? (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value as 'ALL' | 'ORDER' | 'APPOINTMENT' | 'JOB_CARD')}
              aria-label="Filter by work type"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
            >
              <option value="ALL">All types</option>
              <option value="ORDER">Orders</option>
              <option value="APPOINTMENT">Appointments</option>
              <option value="JOB_CARD">Job Cards</option>
            </select>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={showCompleted}
                onChange={(e) => setShowCompleted(e.target.checked)}
                className="rounded border-slate-300 text-teal-700"
              />
              Show closed/completed
            </label>
          </div>
        ) : (
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={taskFilterMine}
              onChange={(e) => setTaskFilterMine(e.target.checked)}
              className="rounded border-slate-300 text-teal-700"
            />
            Assigned to me only
          </label>
        )}
      </div>

      {/* Operations Cards / Table */}
      {mode === 'operations' && (
        <div className="space-y-3">
          {filteredOrders.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center text-sm text-slate-500">
              No active {template.orderLabel.toLowerCase()}s match the current filters.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {filteredOrders.map((o) => {
                const orderStages = INDUSTRY_TEMPLATES[o.orderType]?.stages || template.stages;
                const currentStage = orderStages.find((s) => s.key === o.stageKey);
                const nextStages = (currentStage?.nextKeys || [])
                  .map((k) => orderStages.find((s) => s.key === k))
                  .filter((s): s is NonNullable<typeof s> => Boolean(s));
                const canTechAct =
                  !perms.updateAssignedJobsOnly || !o.assigneeId || o.assigneeId === actor.uid;

                return (
                  <div
                    key={o.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                            <span className="font-mono font-bold text-slate-900">{o.orderRef}</span>
                            <span>·</span>
                            <span>{o.orderKind.replace('_', ' ')}</span>
                            <span>·</span>
                            <span>{formatDateTimeIST(o.createdAt, tz)}</span>
                          </div>
                          <h3 className="mt-0.5 text-base font-bold text-slate-900">{o.customerName}</h3>
                        </div>
                        <div className="text-right">
                          <div className="text-xs text-slate-400">{UI_STRINGS.labels.jobStatus}</div>
                          <div
                            className={`text-xs font-bold ${
                              o.isTerminal ? 'text-slate-600' : 'text-teal-800'
                            }`}
                          >
                            {o.stageLabel}
                          </div>
                        </div>
                      </div>

                      <div className="space-y-1 text-xs text-slate-600">
                        <div>
                          Staff: <span className="font-semibold text-slate-800">{o.assigneeName}</span>
                          {o.startsAt && (
                            <>
                              {' '}
                              · <CalendarClock className="inline h-3.5 w-3.5 text-slate-400" />{' '}
                              {formatDateTimeIST(o.startsAt, tz)} ({o.durationMinutes} min)
                            </>
                          )}
                          {!o.startsAt && o.dueAt && <> · Due: {formatDateIST(o.dueAt, tz)}</>}
                        </div>
                        {o.serviceName && (
                          <div>
                            Service: <span className="font-medium text-slate-800">{o.serviceName}</span>
                          </div>
                        )}
                        {(o.assetIdentifier || o.assetMakeModel) && (
                          <div>
                            Asset: <span className="font-mono font-semibold text-slate-800">{o.assetIdentifier}</span>{' '}
                            {o.assetMakeModel}
                          </div>
                        )}
                        {o.complaint && <div className="text-slate-700">Complaint/Notes: {o.complaint}</div>}
                        {o.estimatePaise > 0 && (
                          <div>
                            Estimate: <span className="font-mono font-semibold">{formatINR(o.estimatePaise)}</span> ·{' '}
                            <span
                              className={`font-semibold ${
                                o.estimateStatus === 'APPROVED'
                                  ? 'text-emerald-700'
                                  : o.estimateStatus === 'REJECTED'
                                    ? 'text-rose-700'
                                    : 'text-amber-700'
                              }`}
                            >
                              {o.estimateStatus}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {canTechAct &&
                          nextStages.map((ns) => (
                            <button
                              key={ns.key}
                              type="button"
                              onClick={() => handleTransition(o, ns.key)}
                              className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                                ns.key === 'CANCELLED' || ns.key === 'NO_SHOW'
                                  ? 'border border-rose-200 text-rose-700 hover:bg-rose-50'
                                  : 'bg-teal-50 text-teal-800 hover:bg-teal-100'
                              }`}
                            >
                              → {ns.label}
                            </button>
                          ))}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openDetailModal(o)}
                          className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Details & Parts
                        </button>
                        {!o.linkedSaleId && perms.createSales && o.stageKey !== 'CANCELLED' && (
                          <button
                            type="button"
                            onClick={() => onConvertToSale(o)}
                            className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-800"
                          >
                            <FilePlus2 className="h-3.5 w-3.5" />
                            Bill / Invoice
                          </button>
                        )}
                        {o.linkedSaleId && (
                          <span className="text-xs font-semibold text-emerald-700">Billed</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tasks Mode */}
      {mode === 'tasks' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Task</th>
                  <th className="px-4 py-3">Assignee</th>
                  <th className="px-4 py-3">Due Date</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTasks.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-sm text-slate-500">
                      No tasks found.
                    </td>
                  </tr>
                ) : (
                  filteredTasks.map((t) => {
                    const canUpdate = perms.manageTasks || t.assigneeId === actor.uid;
                    return (
                      <tr key={t.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">{t.title}</div>
                          {t.description && <div className="text-xs text-slate-500">{t.description}</div>}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-700">{t.assigneeName}</td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-600">
                          {formatDateIST(t.dueDate, tz)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs font-semibold">
                          {t.status === 'COMPLETED' ? (
                            <span className="text-emerald-700">COMPLETED</span>
                          ) : t.status === 'IN_PROGRESS' ? (
                            <span className="text-teal-700">IN PROGRESS</span>
                          ) : (
                            <span className="text-amber-700">OPEN</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          {canUpdate && t.status === 'OPEN' && (
                            <button
                              type="button"
                              onClick={() => handleAdvanceTask(t, 'IN_PROGRESS')}
                              className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                            >
                              Start
                            </button>
                          )}
                          {canUpdate && t.status === 'IN_PROGRESS' && (
                            <button
                              type="button"
                              onClick={() => handleAdvanceTask(t, 'COMPLETED')}
                              className="rounded bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
                            >
                              Mark Complete
                            </button>
                          )}
                          {t.status === 'COMPLETED' && <span className="text-xs text-slate-400">Done</span>}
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

      {/* Create Order / Booking / Job Card Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-bold text-slate-900">New {template.orderLabel}</h2>
              <button type="button" onClick={() => setShowCreateModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateOrder} className="space-y-4 p-5">
              {createError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {createError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Record Type</label>
                  <select
                    value={newKind}
                    onChange={(e) => setNewKind(e.target.value as Order['orderKind'])}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  >
                    {tenant.enabledModules.includes('orders') && <option value="ORDER">Order</option>}
                    {tenant.enabledModules.includes('appointments') && <option value="APPOINTMENT">Appointment</option>}
                    {tenant.enabledModules.includes('job_cards') && <option value="JOB_CARD">Service Job Card</option>}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Customer</label>
                  <select
                    value={newCustomerId}
                    onChange={(e) => setNewCustomerId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  >
                    <option value="">Walk-in Customer</option>
                    {activeCustomers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.customerRef})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Assigned Staff</label>
                  <select
                    value={newAssigneeId}
                    onChange={(e) => setNewAssigneeId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  >
                    <option value="">Unassigned</option>
                    {activeMembers.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.displayName} ({m.role})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Service (optional)</label>
                  <select
                    value={newServiceId}
                    onChange={(e) => {
                      setNewServiceId(e.target.value);
                      const svc = activeServices.find((s) => s.id === e.target.value);
                      if (svc?.durationMinutes) setNewDuration(String(svc.durationMinutes));
                      if (svc && !newEstimate) setNewEstimate(String(paiseToRupees(svc.sellingPricePaise)));
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  >
                    <option value="">Select catalogue service...</option>
                    {activeServices.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({formatINR(s.sellingPricePaise)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {newKind === 'APPOINTMENT' ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Start Date & Time *</label>
                    <input
                      type="datetime-local"
                      required
                      value={newStartsAt}
                      onChange={(e) => setNewStartsAt(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Duration (mins) · Buffer {tenant.bookingBufferMinutes}m
                    </label>
                    <input
                      type="number"
                      min="15"
                      step="5"
                      value={newDuration}
                      onChange={(e) => setNewDuration(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Promised / Due Date</label>
                    <input
                      type="date"
                      value={newDueAt}
                      onChange={(e) => setNewDueAt(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Initial Estimate (INR)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={newEstimate}
                      onChange={(e) => setNewEstimate(e.target.value)}
                      placeholder="0.00"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {(newKind === 'JOB_CARD' || template.assetLabel) && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {template.assetLabel || 'Asset / Item Ref'}
                    </label>
                    <input
                      type="text"
                      maxLength={70}
                      value={newAssetId}
                      onChange={(e) => setNewAssetId(e.target.value)}
                      placeholder={tenant.industryTemplate === 'garage' ? 'e.g. MH12AB1234' : 'e.g. Kurta #12 / 6 pcs'}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Make / Model / Specification</label>
                    <input
                      type="text"
                      maxLength={100}
                      value={newAssetModel}
                      onChange={(e) => setNewAssetModel(e.target.value)}
                      placeholder={tenant.industryTemplate === 'garage' ? 'e.g. Swift VXi Petrol, 42k km' : 'Fabric / colour'}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700">Customer Request / Complaint</label>
                <textarea
                  rows={2}
                  maxLength={450}
                  value={newComplaint}
                  onChange={(e) => setNewComplaint(e.target.value)}
                  placeholder="Describe requested work, measurements, or issue reported..."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createSubmitting}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {createSubmitting ? 'Creating...' : `Create ${newKind.replace('_', ' ')}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Order / Job Card Detail, Estimate & Parts Modal */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono font-bold text-slate-900">{selectedOrder.orderRef}</span>
                  <span>·</span>
                  <span>{selectedOrder.stageLabel}</span>
                </div>
                <h2 className="text-base font-bold text-slate-900">{selectedOrder.customerName}</h2>
              </div>
              <button type="button" onClick={() => setSelectedOrder(null)} className="text-slate-400 hover:text-slate-600">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-5 p-5">
              {detailError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {detailError}
                </div>
              )}

              <form onSubmit={handleSaveDetails} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    <Wrench className="mr-1 inline h-3.5 w-3.5 text-slate-500" />
                    Diagnosis / Work Findings
                  </label>
                  <textarea
                    rows={2}
                    maxLength={450}
                    value={editDiagnosis}
                    onChange={(e) => setEditDiagnosis(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Internal Work Notes</label>
                  <textarea
                    rows={2}
                    maxLength={900}
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>

                {role !== 'technician' && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wide text-slate-700">
                        Customer Estimate & Approval
                      </span>
                      <span className="text-xs font-semibold text-slate-600">
                        Status: {selectedOrder.estimateStatus}
                        {selectedOrder.estimateApprovedMethod ? ` (${selectedOrder.estimateApprovedMethod})` : ''}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-medium text-slate-600">Estimate Total (INR)</label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={editEstimate}
                          onChange={(e) => setEditEstimate(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600">Approval Channel</label>
                        <select
                          value={approvalMethod}
                          onChange={(e) => setApprovalMethod(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                        >
                          <option value="In-person / Signed">In-person / Signed</option>
                          <option value="Phone Confirmation">Phone Confirmation</option>
                          <option value="WhatsApp Message">WhatsApp Message</option>
                        </select>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={detailSaving}
                        onClick={() => handleEstimateDecision('APPROVED')}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                      >
                        <ClipboardCheck className="h-3.5 w-3.5" />
                        Record Customer Approval
                      </button>
                      <button
                        type="button"
                        disabled={detailSaving}
                        onClick={() => handleEstimateDecision('REJECTED')}
                        className="rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                      >
                        Mark Rejected
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={detailSaving}
                    className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    {detailSaving ? 'Saving...' : 'Save Work Notes'}
                  </button>
                </div>
              </form>

              {/* Issue Parts from Inventory */}
              {tenant.enabledModules.includes('inventory') && activeStockParts.length > 0 && (
                <div className="rounded-lg border border-slate-200 p-3.5 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700">
                    <Package className="h-4 w-4 text-teal-700" />
                    Issue Spare Parts / Consumables to Job
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <select
                      value={partProductId}
                      onChange={(e) => setPartProductId(e.target.value)}
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                    >
                      <option value="">Select stocked part...</option>
                      {activeStockParts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} (On hand: {p.quantityOnHand} {p.unit})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={partQty}
                      onChange={(e) => setPartQty(e.target.value)}
                      aria-label="Part quantity"
                      className="w-24 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={detailSaving || !partProductId}
                      onClick={handleIssuePart}
                      className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      Issue Part
                    </button>
                  </div>
                </div>
              )}

              {/* Stage History */}
              <div>
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">Stage Event History</h3>
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-xs">
                  {(selectedOrder.stageHistory || []).map((ev, idx) => (
                    <div key={`${ev.timestamp}_${idx}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <div>
                        <span className="font-semibold text-slate-800">
                          {ev.fromStage} → {ev.toStage}
                        </span>
                        {ev.note && <span className="text-slate-500"> · {ev.note}</span>}
                      </div>
                      <div className="text-slate-500">
                        {ev.actorName} · {formatDateTimeIST(ev.timestamp, tz)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Assign Task Modal */}
      {showTaskModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-bold text-slate-900">Assign Team Task</h2>
              <button type="button" onClick={() => setShowTaskModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateTask} className="space-y-4 p-5">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Task Title *</label>
                <input
                  type="text"
                  required
                  maxLength={150}
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="e.g. Follow up with Aarav Patel for pending payment"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Details</label>
                <textarea
                  rows={2}
                  maxLength={450}
                  value={taskDesc}
                  onChange={(e) => setTaskDesc(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Assign To *</label>
                  <select
                    value={taskAssigneeId}
                    onChange={(e) => setTaskAssigneeId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  >
                    <option value="">Self ({actor.displayName})</option>
                    {activeMembers.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.displayName} ({m.role})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Due Date</label>
                  <input
                    type="date"
                    value={taskDueDate}
                    onChange={(e) => setTaskDueDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setShowTaskModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={taskSubmitting}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {taskSubmitting ? 'Assigning...' : 'Assign Task'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
