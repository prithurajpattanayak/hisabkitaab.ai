import type { Timestamp } from 'firebase/firestore';

export type BusinessCategory = 'retail' | 'service' | 'hybrid';
export type IndustryTemplate = 'kirana' | 'salon' | 'garage' | 'tailoring' | 'laundry';
export type RoleKey = 'owner' | 'manager' | 'cashier' | 'inventory' | 'receptionist' | 'technician';
export type ModuleKey =
  | 'crm'
  | 'catalogue'
  | 'sales'
  | 'payments'
  | 'inventory'
  | 'orders'
  | 'appointments'
  | 'job_cards'
  | 'tasks'
  | 'reports';

export type PlanCode = 'free' | 'standard' | 'professional';
export type PaymentMethod = 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER';
export type VerificationSource = 'MANUAL_ENTRY' | 'PROVIDER_CONFIRMED';

export interface PermissionSet {
  viewDashboardFinancials: boolean;
  manageCustomers: boolean;
  exportData: boolean;
  manageCatalogue: boolean;
  createSales: boolean;
  finaliseSales: boolean;
  voidSales: boolean;
  maxDiscountPercent: number;
  recordPayments: boolean;
  reversePayments: boolean;
  manageExpenses: boolean;
  manageInventory: boolean;
  adjustStock: boolean;
  manageOperations: boolean;
  updateAssignedJobsOnly: boolean;
  manageTasks: boolean;
  manageTeam: boolean;
  manageSettings: boolean;
  viewAuditLogs: boolean;
  viewReports: boolean;
}

export const ROLE_LABELS: Record<RoleKey, string> = {
  owner: 'Business Owner',
  manager: 'Business Manager',
  cashier: 'Cashier / Sales Executive',
  inventory: 'Inventory Manager',
  receptionist: 'Receptionist',
  technician: 'Technician / Specialist',
};

export const ROLE_PERMISSIONS: Record<RoleKey, PermissionSet> = {
  owner: {
    viewDashboardFinancials: true,
    manageCustomers: true,
    exportData: true,
    manageCatalogue: true,
    createSales: true,
    finaliseSales: true,
    voidSales: true,
    maxDiscountPercent: 100,
    recordPayments: true,
    reversePayments: true,
    manageExpenses: true,
    manageInventory: true,
    adjustStock: true,
    manageOperations: true,
    updateAssignedJobsOnly: false,
    manageTasks: true,
    manageTeam: true,
    manageSettings: true,
    viewAuditLogs: true,
    viewReports: true,
  },
  manager: {
    viewDashboardFinancials: true,
    manageCustomers: true,
    exportData: true,
    manageCatalogue: true,
    createSales: true,
    finaliseSales: true,
    voidSales: true,
    maxDiscountPercent: 50,
    recordPayments: true,
    reversePayments: true,
    manageExpenses: true,
    manageInventory: true,
    adjustStock: true,
    manageOperations: true,
    updateAssignedJobsOnly: false,
    manageTasks: true,
    manageTeam: false,
    manageSettings: false,
    viewAuditLogs: true,
    viewReports: true,
  },
  cashier: {
    viewDashboardFinancials: false,
    manageCustomers: true,
    exportData: false,
    manageCatalogue: false,
    createSales: true,
    finaliseSales: true,
    voidSales: false,
    maxDiscountPercent: 15,
    recordPayments: true,
    reversePayments: false,
    manageExpenses: false,
    manageInventory: false,
    adjustStock: false,
    manageOperations: true,
    updateAssignedJobsOnly: false,
    manageTasks: false,
    manageTeam: false,
    manageSettings: false,
    viewAuditLogs: false,
    viewReports: false,
  },
  inventory: {
    viewDashboardFinancials: false,
    manageCustomers: false,
    exportData: false,
    manageCatalogue: true,
    createSales: false,
    finaliseSales: false,
    voidSales: false,
    maxDiscountPercent: 0,
    recordPayments: false,
    reversePayments: false,
    manageExpenses: false,
    manageInventory: true,
    adjustStock: true,
    manageOperations: false,
    updateAssignedJobsOnly: false,
    manageTasks: false,
    manageTeam: false,
    manageSettings: false,
    viewAuditLogs: false,
    viewReports: true,
  },
  receptionist: {
    viewDashboardFinancials: false,
    manageCustomers: true,
    exportData: false,
    manageCatalogue: false,
    createSales: true,
    finaliseSales: true,
    voidSales: false,
    maxDiscountPercent: 10,
    recordPayments: true,
    reversePayments: false,
    manageExpenses: false,
    manageInventory: false,
    adjustStock: false,
    manageOperations: true,
    updateAssignedJobsOnly: false,
    manageTasks: false,
    manageTeam: false,
    manageSettings: false,
    viewAuditLogs: false,
    viewReports: false,
  },
  technician: {
    viewDashboardFinancials: false,
    manageCustomers: false,
    exportData: false,
    manageCatalogue: false,
    createSales: false,
    finaliseSales: false,
    voidSales: false,
    maxDiscountPercent: 0,
    recordPayments: false,
    reversePayments: false,
    manageExpenses: false,
    manageInventory: false,
    adjustStock: false,
    manageOperations: true,
    updateAssignedJobsOnly: true,
    manageTasks: false,
    manageTeam: false,
    manageSettings: false,
    viewAuditLogs: false,
    viewReports: false,
  },
};

export interface WorkflowStageDef {
  key: string;
  label: string;
  isTerminal: boolean;
  nextKeys: string[];
}

export interface IndustryTemplateConfig {
  key: IndustryTemplate;
  label: string;
  category: BusinessCategory;
  description: string;
  defaultModules: ModuleKey[];
  orderLabel: string;
  assetLabel?: string;
  stages: WorkflowStageDef[];
}

export const INDUSTRY_TEMPLATES: Record<IndustryTemplate, IndustryTemplateConfig> = {
  kirana: {
    key: 'kirana',
    label: 'Kirana / Retail Store',
    category: 'retail',
    description: 'Fast POS billing, stock on hand, supplier receipts, and customer credit khata.',
    defaultModules: ['crm', 'catalogue', 'sales', 'payments', 'inventory', 'orders', 'tasks', 'reports'],
    orderLabel: 'Store Order',
    stages: [
      { key: 'RECEIVED', label: 'Received', isTerminal: false, nextKeys: ['PACKING', 'READY', 'CANCELLED'] },
      { key: 'PACKING', label: 'Packing', isTerminal: false, nextKeys: ['READY', 'CANCELLED'] },
      { key: 'READY', label: 'Ready for Pickup / Delivery', isTerminal: false, nextKeys: ['DELIVERED'] },
      { key: 'DELIVERED', label: 'Delivered', isTerminal: true, nextKeys: [] },
      { key: 'CANCELLED', label: 'Cancelled', isTerminal: true, nextKeys: [] },
    ],
  },
  salon: {
    key: 'salon',
    label: 'Salon / Wellness Parlour',
    category: 'service',
    description: 'Appointments with staff conflict checks, service menu, and quick checkout.',
    defaultModules: ['crm', 'catalogue', 'sales', 'payments', 'appointments', 'tasks', 'reports'],
    orderLabel: 'Appointment',
    stages: [
      { key: 'REQUESTED', label: 'Requested', isTerminal: false, nextKeys: ['CONFIRMED', 'CANCELLED'] },
      { key: 'CONFIRMED', label: 'Confirmed', isTerminal: false, nextKeys: ['CHECKED_IN', 'NO_SHOW', 'CANCELLED'] },
      { key: 'CHECKED_IN', label: 'Checked-in', isTerminal: false, nextKeys: ['IN_SERVICE', 'CANCELLED'] },
      { key: 'IN_SERVICE', label: 'In Service', isTerminal: false, nextKeys: ['COMPLETED'] },
      { key: 'COMPLETED', label: 'Completed', isTerminal: true, nextKeys: [] },
      { key: 'NO_SHOW', label: 'No-show', isTerminal: true, nextKeys: [] },
      { key: 'CANCELLED', label: 'Cancelled', isTerminal: true, nextKeys: [] },
    ],
  },
  garage: {
    key: 'garage',
    label: 'Automobile Garage / Repair Workshop',
    category: 'hybrid',
    description: 'Vehicle job cards, diagnosis, estimate approval, spare parts stock, and billing.',
    defaultModules: ['crm', 'catalogue', 'sales', 'payments', 'inventory', 'job_cards', 'appointments', 'tasks', 'reports'],
    orderLabel: 'Job Card',
    assetLabel: 'Vehicle Reg & Model',
    stages: [
      { key: 'RECEIVED', label: 'Received', isTerminal: false, nextKeys: ['DIAGNOSIS', 'CANCELLED'] },
      { key: 'DIAGNOSIS', label: 'Diagnosis', isTerminal: false, nextKeys: ['ESTIMATE_PENDING', 'CANCELLED'] },
      { key: 'ESTIMATE_PENDING', label: 'Estimate Pending', isTerminal: false, nextKeys: ['APPROVED', 'CANCELLED'] },
      { key: 'APPROVED', label: 'Approved', isTerminal: false, nextKeys: ['REPAIRING', 'CANCELLED'] },
      { key: 'REPAIRING', label: 'Repairing', isTerminal: false, nextKeys: ['QC', 'READY'] },
      { key: 'QC', label: 'Quality Check', isTerminal: false, nextKeys: ['READY', 'REPAIRING'] },
      { key: 'READY', label: 'Ready', isTerminal: false, nextKeys: ['DELIVERED'] },
      { key: 'DELIVERED', label: 'Delivered', isTerminal: true, nextKeys: [] },
      { key: 'CANCELLED', label: 'Cancelled', isTerminal: true, nextKeys: [] },
    ],
  },
  tailoring: {
    key: 'tailoring',
    label: 'Tailoring & Boutique',
    category: 'hybrid',
    description: 'Custom garment orders, fitting trials, alterations, due dates, and billing.',
    defaultModules: ['crm', 'catalogue', 'sales', 'payments', 'inventory', 'orders', 'tasks', 'reports'],
    orderLabel: 'Tailoring Order',
    assetLabel: 'Garment & Measurements',
    stages: [
      { key: 'RECEIVED', label: 'Received', isTerminal: false, nextKeys: ['CUTTING', 'CANCELLED'] },
      { key: 'CUTTING', label: 'Cutting', isTerminal: false, nextKeys: ['STITCHING'] },
      { key: 'STITCHING', label: 'Stitching', isTerminal: false, nextKeys: ['TRIAL', 'DELIVERED'] },
      { key: 'TRIAL', label: 'Trial', isTerminal: false, nextKeys: ['ALTERATION', 'DELIVERED'] },
      { key: 'ALTERATION', label: 'Alteration', isTerminal: false, nextKeys: ['DELIVERED'] },
      { key: 'DELIVERED', label: 'Delivered', isTerminal: true, nextKeys: [] },
      { key: 'CANCELLED', label: 'Cancelled', isTerminal: true, nextKeys: [] },
    ],
  },
  laundry: {
    key: 'laundry',
    label: 'Laundry & Dry Cleaning',
    category: 'service',
    description: 'Garment batches, stain/damage notes, processing stages, and delivery tracking.',
    defaultModules: ['crm', 'catalogue', 'sales', 'payments', 'orders', 'tasks', 'reports'],
    orderLabel: 'Laundry Batch',
    assetLabel: 'Garment Count & Notes',
    stages: [
      { key: 'RECEIVED', label: 'Received', isTerminal: false, nextKeys: ['SORTED', 'CANCELLED'] },
      { key: 'SORTED', label: 'Sorted', isTerminal: false, nextKeys: ['PROCESSING'] },
      { key: 'PROCESSING', label: 'Processing', isTerminal: false, nextKeys: ['QUALITY_CHECK'] },
      { key: 'QUALITY_CHECK', label: 'Quality Check', isTerminal: false, nextKeys: ['READY'] },
      { key: 'READY', label: 'Ready', isTerminal: false, nextKeys: ['DELIVERED'] },
      { key: 'DELIVERED', label: 'Delivered', isTerminal: true, nextKeys: [] },
      { key: 'CANCELLED', label: 'Cancelled', isTerminal: true, nextKeys: [] },
    ],
  },
};

export interface PlanSpec {
  code: PlanCode;
  name: string;
  audience: string;
  monthlyPriceINR: string;
  maxStaffAccounts: number; // total active members (1 owner + N staff)
  maxCustomers: number;
  maxCatalogueItems: number;
  csvExportEnabled: boolean;
  advancedReportsEnabled: boolean;
  customWorkflowsEnabled: boolean;
  highlights: string[];
}

export const PLAN_CATALOGUE: Record<PlanCode, PlanSpec> = {
  free: {
    code: 'free',
    name: 'Free Forever',
    audience: 'For solo owners & micro shops',
    monthlyPriceINR: '₹0 / month',
    maxStaffAccounts: 2, // 1 owner + 1 staff
    maxCustomers: 100,
    maxCatalogueItems: 100,
    csvExportEnabled: false,
    advancedReportsEnabled: false,
    customWorkflowsEnabled: false,
    highlights: [
      '1 Owner + 1 Staff account',
      'Up to 100 Customer profiles',
      'Up to 100 Products & Services combined',
      'POS billing, receipts, partial payments & ledger',
      'Basic stock quantities & daily dashboard',
    ],
  },
  standard: {
    code: 'standard',
    name: 'Standard',
    audience: 'For growing retail & service teams',
    monthlyPriceINR: '₹499 / month',
    maxStaffAccounts: 6, // 1 owner + 5 staff
    maxCustomers: 2000,
    maxCatalogueItems: 2500,
    csvExportEnabled: true,
    advancedReportsEnabled: true,
    customWorkflowsEnabled: true,
    highlights: [
      '1 Owner + up to 5 Staff accounts',
      'Up to 2,000 Customer profiles',
      'Up to 2,500 Products & Services',
      'Low-stock alerts, supplier tools & CSV exports',
      'Appointments, job cards & expanded reports',
    ],
  },
  professional: {
    code: 'professional',
    name: 'Professional',
    audience: 'For high-volume multi-staff enterprises',
    monthlyPriceINR: '₹1,299 / month',
    maxStaffAccounts: 16, // 1 owner + 15 staff
    maxCustomers: 25000,
    maxCatalogueItems: 25000,
    csvExportEnabled: true,
    advancedReportsEnabled: true,
    customWorkflowsEnabled: true,
    highlights: [
      '1 Owner + up to 15 Staff accounts',
      'Up to 25,000 Customer profiles & catalogue items',
      'Full audit history, privacy workflows & exports',
      'Priority operational reporting & gross margin tracking',
    ],
  },
};

export const INDIAN_STATES: Array<{ name: string; code: string }> = [
  { name: 'Maharashtra', code: '27' },
  { name: 'Gujarat', code: '24' },
  { name: 'Karnataka', code: '29' },
  { name: 'Delhi', code: '07' },
  { name: 'Tamil Nadu', code: '33' },
  { name: 'Uttar Pradesh', code: '09' },
  { name: 'Rajasthan', code: '08' },
  { name: 'West Bengal', code: '19' },
  { name: 'Telangana', code: '36' },
  { name: 'Kerala', code: '32' },
  { name: 'Madhya Pradesh', code: '23' },
  { name: 'Punjab', code: '03' },
  { name: 'Haryana', code: '06' },
  { name: 'Bihar', code: '10' },
  { name: 'Andhra Pradesh', code: '37' },
  { name: 'Odisha', code: '21' },
  { name: 'Assam', code: '18' },
  { name: 'Goa', code: '30' },
  { name: 'Chandigarh', code: '04' },
];

export interface UserTenantIndex {
  id: string;
  userId: string;
  tenantId: string;
  tenantName: string;
  businessCategory: BusinessCategory;
  industryTemplate: IndustryTemplate;
  role: RoleKey;
  status: 'active' | 'deactivated';
  joinedAt?: Timestamp;
}

export interface Invitation {
  id: string;
  tenantId: string;
  tenantName: string;
  email: string;
  employeeName: string;
  role: Exclude<RoleKey, 'owner'>;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  invitedBy: string;
  expiresAt: string;
  createdAt?: Timestamp;
}

export interface Tenant {
  id: string;
  name: string;
  legalName: string;
  businessCategory: BusinessCategory;
  industryTemplate: IndustryTemplate;
  status: 'active' | 'suspended' | 'closure_requested';
  timezone: string;
  currency: 'INR';
  phone: string;
  email: string;
  addressState: string;
  addressStateCode: string;
  addressCity: string;
  addressPin: string;
  addressLine1: string;
  gstRegistered: boolean;
  gstin: string;
  invoicePrefix: string;
  nextInvoiceSeq: number;
  nextCustomerSeq: number;
  nextSaleSeq: number;
  nextOrderSeq: number;
  nextPaymentSeq: number;
  allowWalkInSales: boolean;
  allowNegativeStockOverride: boolean;
  allowBookingOverlap: boolean;
  bookingBufferMinutes: number;
  enabledModules: ModuleKey[];
  planCode: PlanCode;
  planStatus: 'active' | 'grace';
  customerCount: number;
  catalogueCount: number;
  staffCount: number;
  ownerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface TenantMember {
  id: string;
  tenantId: string;
  userId: string;
  email: string;
  displayName: string;
  employeeCode: string;
  designation: string;
  inviteId?: string;
  role: RoleKey;
  status: 'active' | 'deactivated';
  joinedAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Customer {
  id: string;
  tenantId: string;
  customerRef: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  state: string;
  pinCode: string;
  tags: string[];
  marketingOptOut: boolean;
  consentSource: string;
  receivableBalancePaise: number;
  status: 'active' | 'archived';
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CustomerNote {
  id: string;
  tenantId: string;
  customerId: string;
  note: string;
  authorId: string;
  authorName: string;
  createdAt?: Timestamp;
}

export interface CatalogueItem {
  id: string;
  tenantId: string;
  itemType: 'PRODUCT' | 'SERVICE';
  sku: string;
  barcode: string;
  name: string;
  description: string;
  category: string;
  unit: string;
  sellingPricePaise: number;
  costPricePaise: number;
  taxRateBps: number;
  hsnSac: string;
  isStockItem: boolean;
  quantityOnHand: number;
  reorderThreshold: number;
  durationMinutes: number;
  active: boolean;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Supplier {
  id: string;
  tenantId: string;
  name: string;
  contactName: string;
  phone: string;
  email: string;
  gstin: string;
  address: string;
  status: 'active' | 'inactive';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface StockMovement {
  id: string;
  tenantId: string;
  productId: string;
  productName: string;
  movementType: 'OPENING' | 'RECEIPT' | 'SALE' | 'RETURN' | 'ADJUSTMENT' | 'JOB_PART';
  quantityDelta: number;
  balanceAfter: number;
  unitCostPaise: number;
  reasonCode: string;
  notes: string;
  sourceType: string;
  sourceId: string;
  supplierId: string;
  actorId: string;
  actorName: string;
  createdAt?: Timestamp;
}

export interface SaleLineItem {
  itemType: 'PRODUCT' | 'SERVICE' | 'MANUAL';
  itemId: string;
  name: string;
  hsnSac: string;
  unit: string;
  quantity: number;
  unitPricePaise: number;
  costPricePaise: number;
  lineDiscountPaise: number;
  taxRateBps: number;
  taxablePaise: number;
  taxAmountPaise: number;
  lineTotalPaise: number;
  isStockItem: boolean;
}

export interface Sale {
  id: string;
  tenantId: string;
  saleRef: string;
  invoiceNumber: string;
  idempotencyKey: string;
  customerId: string;
  customerName: string;
  isAnonymous: boolean;
  status: 'DRAFT' | 'FINALISED' | 'VOIDED' | 'PARTIALLY_RETURNED';
  currency: 'INR';
  items: SaleLineItem[];
  subtotalPaise: number;
  discountType: 'AMOUNT' | 'PERCENT';
  discountValue: number;
  discountTotalPaise: number;
  taxableTotalPaise: number;
  cgstTotalPaise: number;
  sgstTotalPaise: number;
  igstTotalPaise: number;
  taxTotalPaise: number;
  grandTotalPaise: number;
  paidAmountPaise: number;
  dueAmountPaise: number;
  paymentStatus: 'UNPAID' | 'PARTIAL' | 'PAID' | 'VOID';
  placeOfSupplyState: string;
  linkedOrderId: string;
  voidReason: string;
  creditNoteRef: string;
  createdBy: string;
  createdByName: string;
  finalisedAt: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PaymentAllocation {
  saleId: string;
  invoiceNumber: string;
  allocatedPaise: number;
}

export interface Payment {
  id: string;
  tenantId: string;
  paymentRef: string;
  customerId: string;
  customerName: string;
  amountPaise: number;
  currency: 'INR';
  method: PaymentMethod;
  verificationSource: VerificationSource;
  status: 'RECORDED' | 'REVERSED';
  unallocatedPaise: number;
  allocations: PaymentAllocation[];
  referenceNote: string;
  reversedPaymentId: string;
  reversalReason: string;
  recordedBy: string;
  recordedByName: string;
  receivedAt?: Timestamp;
  createdAt?: Timestamp;
}

export interface LedgerEntry {
  id: string;
  tenantId: string;
  customerId: string;
  entryType: 'CHARGE' | 'PAYMENT' | 'CREDIT_NOTE' | 'REVERSAL';
  debitPaise: number;
  creditPaise: number;
  sourceType: 'SALE' | 'PAYMENT' | 'CREDIT_NOTE' | 'REVERSAL';
  sourceId: string;
  sourceRef: string;
  description: string;
  actorId: string;
  postedAt?: Timestamp;
}

export interface Expense {
  id: string;
  tenantId: string;
  category: string;
  description: string;
  amountPaise: number;
  taxPaise: number;
  paymentMethod: PaymentMethod;
  expenseDate: string;
  recordedBy: string;
  recordedByName: string;
  createdAt?: Timestamp;
}

export interface StageTransitionEvent {
  fromStage: string;
  toStage: string;
  actorId: string;
  actorName: string;
  timestamp: string;
  note?: string;
}

export interface Order {
  id: string;
  tenantId: string;
  orderRef: string;
  orderKind: 'ORDER' | 'APPOINTMENT' | 'JOB_CARD';
  orderType: IndustryTemplate;
  customerId: string;
  customerName: string;
  assigneeId: string;
  assigneeName: string;
  stageKey: string;
  stageLabel: string;
  isTerminal: boolean;
  dueAt: string;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  serviceId: string;
  serviceName: string;
  assetIdentifier: string;
  assetMakeModel: string;
  complaint: string;
  diagnosis: string;
  estimatePaise: number;
  estimateStatus: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';
  estimateApprovedMethod: string;
  notes: string;
  linkedSaleId: string;
  stageHistory: StageTransitionEvent[];
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Task {
  id: string;
  tenantId: string;
  title: string;
  description: string;
  assigneeId: string;
  assigneeName: string;
  dueDate: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'COMPLETED';
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AppNotification {
  id: string;
  tenantId: string;
  recipientId: string;
  category: 'SYSTEM' | 'ASSIGNMENT' | 'LOW_STOCK' | 'PLAN_LIMIT' | 'PAYMENT_REMINDER' | 'LEAD_RESCUE';
  title: string;
  message: string;
  read: boolean;
  createdAt?: Timestamp;
}

export interface AuditLog {
  id: string;
  tenantId: string;
  actorId: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  outcome: 'SUCCESS' | 'DENIED';
  details: string;
  timestamp?: Timestamp;
}

export interface PrivacyRequest {
  id: string;
  tenantId: string;
  requestType: 'DATA_EXPORT' | 'CUSTOMER_ERASURE' | 'TENANT_CLOSURE';
  targetRef: string;
  status: 'REQUESTED' | 'COMPLETED' | 'HOLD_EXPLAINED';
  reason: string;
  retentionNote: string;
  requestedBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type LeadSource = 'WALK_IN' | 'PHONE' | 'WHATSAPP' | 'INSTAGRAM' | 'REFERRAL' | 'WEB_FORM';
export type LeadPriority = 'URGENT' | 'HIGH' | 'MEDIUM' | 'LOW';
export type LeadStage = 'NEW' | 'INTAKE_SENT' | 'QUALIFIED' | 'RESCUED' | 'CONVERTED' | 'LOST';

export interface Lead {
  id: string;
  tenantId: string;
  leadRef: string;
  customerId: string;
  customerName: string;
  phone: string;
  email: string;
  source: LeadSource;
  problemSummary: string;
  intakeQuestions: string[];
  intakeResponses: string;
  intakeFormToken: string;
  intakeStatus: 'NOT_SENT' | 'SENT' | 'RESPONDED';
  estimatedValuePaise: number;
  priority: LeadPriority;
  priorityScore: number;
  priorityReason: string;
  nextFollowUpAt: string;
  lastContactedAt: string;
  stage: LeadStage;
  rescueOutreachDraft: string;
  assigneeId: string;
  assigneeName: string;
  linkedSaleId: string;
  lostReason: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface BusinessPerformanceInsight {
  title: string;
  category: 'REVENUE' | 'RECEIVABLES' | 'LEADS' | 'INVENTORY';
  severity: 'INFO' | 'ATTENTION' | 'OPPORTUNITY';
  observation: string;
  recommendedAction: string;
}

