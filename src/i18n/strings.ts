/**
 * Externalised UI string catalogue (SRS 10.4: enables Hindi & Gujarati localisation
 * without redesigning core screens).
 */
export const UI_STRINGS = {
  appName: 'HisabKitab.AI',
  tagline: 'Intelligent Small Business OS',
  nav: {
    dashboard: 'Dashboard',
    customers: 'Customers',
    leads: 'Lead Rescue & AI',
    pos: 'New Sale / POS',
    sales: 'Sales & Invoices',
    payments: 'Payments & Expenses',
    catalogue: 'Products & Services',
    inventory: 'Stock & Suppliers',
    operations: 'Orders, Bookings & Jobs',
    tasks: 'Team Tasks',
    reports: 'Reports & Export',
    team: 'Staff & Roles',
    settings: 'Business Settings',
  },
  labels: {
    customerDue: 'Customer due',
    stockOnHand: 'Stock on hand',
    jobStatus: 'Job status',
    grossSales: 'Gross sales',
    netSales: 'Net sales',
    collections: 'Collections',
    outstandingReceivables: 'Outstanding receivables',
    expenses: 'Expenses',
    estimatedGrossMargin: 'Estimated gross margin',
    manualUpiNotice: 'Manual entry (not provider-confirmed)',
  },
} as const;
