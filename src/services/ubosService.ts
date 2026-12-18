import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  INDUSTRY_TEMPLATES,
  PLAN_CATALOGUE,
  type AppNotification,
  type AuditLog,
  type BusinessCategory,
  type CatalogueItem,
  type Customer,
  type CustomerNote,
  type Expense,
  type IndustryTemplate,
  type Invitation,
  type Lead,
  type LeadPriority,
  type LeadSource,
  type LeadStage,
  type LedgerEntry,
  type ModuleKey,
  type Order,
  type Payment,
  type PaymentAllocation,
  type PaymentMethod,
  type PlanCode,
  type PrivacyRequest,
  type RoleKey,
  type Sale,
  type StockMovement,
  type Supplier,
  type Task,
  type Tenant,
  type TenantMember,
  type UserTenantIndex,
} from '../types/ubos';
import { calculateSaleTotals, makeId, normalizeIndianPhone, rupeesToPaise } from '../utils/format';

export interface ActorContext {
  uid: string;
  email: string;
  displayName: string;
  role: RoleKey;
}

function buildAuditDoc(
  tenantId: string,
  actor: ActorContext,
  action: string,
  targetType: string,
  targetId: string,
  outcome: 'SUCCESS' | 'DENIED',
  details: string,
) {
  return {
    tenantId,
    actorId: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: action.slice(0, 80),
    targetType: targetType.slice(0, 64),
    targetId: targetId.slice(0, 128),
    outcome,
    details: details.slice(0, 500),
    timestamp: serverTimestamp(),
  };
}

export async function upsertUserProfile(uid: string, email: string, displayName: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid,
        email,
        displayName: displayName || email.split('@')[0] || 'Business User',
        phone: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        email,
        displayName: displayName || snap.data().displayName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listUserTenants(uid: string): Promise<UserTenantIndex[]> {
  const path = 'userTenants';
  try {
    const q = query(collection(db, path), where('userId', '==', uid), limit(25));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<UserTenantIndex, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listPendingInvitationsForEmail(email: string): Promise<Invitation[]> {
  const path = 'invitations';
  try {
    const q = query(
      collection(db, path),
      where('email', '==', email.toLowerCase()),
      limit(25),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Invitation, 'id'>) }))
      .filter((inv) => inv.status === 'pending');
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getTenant(tenantId: string): Promise<Tenant | null> {
  const path = `tenants/${tenantId}`;
  try {
    const snap = await getDoc(doc(db, 'tenants', tenantId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<Tenant, 'id'>) };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function getTenantMember(tenantId: string, uid: string): Promise<TenantMember | null> {
  const path = `tenants/${tenantId}/members/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'tenants', tenantId, 'members', uid));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<TenantMember, 'id'>) };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createTenantAtomic(params: {
  uid: string;
  email: string;
  displayName: string;
  businessName: string;
  legalName: string;
  businessCategory: BusinessCategory;
  industryTemplate: IndustryTemplate;
  phone: string;
  addressLine1: string;
  addressCity: string;
  addressState: string;
  addressStateCode: string;
  addressPin: string;
  gstRegistered: boolean;
  gstin: string;
  invoicePrefix: string;
  seedSampleData: boolean;
}): Promise<string> {
  const tenantId = makeId('ten');
  const template = INDUSTRY_TEMPLATES[params.industryTemplate];
  const batch = writeBatch(db);
  const tenantRef = doc(db, 'tenants', tenantId);
  const memberRef = doc(db, 'tenants', tenantId, 'members', params.uid);
  const indexRef = doc(db, 'userTenants', `${params.uid}_${tenantId}`);
  const auditRef = doc(db, 'tenants', tenantId, 'auditLogs', makeId('aud'));

  const actor: ActorContext = {
    uid: params.uid,
    email: params.email,
    displayName: params.displayName,
    role: 'owner',
  };

  batch.set(tenantRef, {
    name: params.businessName.trim(),
    legalName: (params.legalName || params.businessName).trim(),
    businessCategory: params.businessCategory,
    industryTemplate: params.industryTemplate,
    status: 'active',
    timezone: 'Asia/Kolkata',
    currency: 'INR',
    phone: normalizeIndianPhone(params.phone),
    email: params.email,
    addressState: params.addressState,
    addressStateCode: params.addressStateCode,
    addressCity: params.addressCity.trim(),
    addressPin: params.addressPin.trim(),
    addressLine1: params.addressLine1.trim(),
    gstRegistered: params.gstRegistered,
    gstin: params.gstRegistered ? params.gstin.trim().toUpperCase() : '',
    invoicePrefix: (params.invoicePrefix || 'INV').trim().toUpperCase(),
    nextInvoiceSeq: 1,
    nextCustomerSeq: params.seedSampleData ? 4 : 1,
    nextSaleSeq: 1,
    nextOrderSeq: params.seedSampleData ? 3 : 1,
    nextPaymentSeq: 1,
    allowWalkInSales: true,
    allowNegativeStockOverride: false,
    allowBookingOverlap: false,
    bookingBufferMinutes: 15,
    enabledModules: template.defaultModules,
    planCode: 'free',
    planStatus: 'active',
    customerCount: params.seedSampleData ? 3 : 0,
    catalogueCount: params.seedSampleData ? 4 : 0,
    staffCount: 1,
    ownerId: params.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(memberRef, {
    tenantId,
    userId: params.uid,
    email: params.email,
    displayName: params.displayName || params.email.split('@')[0],
    employeeCode: 'EMP-001',
    designation: 'Owner',
    role: 'owner',
    status: 'active',
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(indexRef, {
    userId: params.uid,
    tenantId,
    tenantName: params.businessName.trim(),
    businessCategory: params.businessCategory,
    industryTemplate: params.industryTemplate,
    role: 'owner',
    status: 'active',
    joinedAt: serverTimestamp(),
  });

  await batch.commit();

  // Write initial audit log & optional sample dataset after membership exists
  const postBatch = writeBatch(db);
  postBatch.set(
    auditRef,
    buildAuditDoc(
      tenantId,
      actor,
      'TENANT_CREATED',
      'tenant',
      tenantId,
      'SUCCESS',
      `Created ${template.label} workspace (${params.businessName.trim()}) on Free plan.`,
    ),
  );

  if (params.seedSampleData) {
    const sampleCustomers = [
      { ref: 'CUST-0001', name: 'Aarav Patel', phone: '+919820112233', email: 'aarav.patel@example.in', city: params.addressCity || 'Ahmedabad', tags: ['Regular'] },
      { ref: 'CUST-0002', name: 'Meera Nair', phone: '+919845098765', email: 'meera.nair@example.in', city: params.addressCity || 'Mumbai', tags: ['VIP'] },
      { ref: 'CUST-0003', name: 'Rohan Deshmukh', phone: '+919765432109', email: '', city: params.addressCity || 'Pune', tags: ['Credit'] },
    ];
    sampleCustomers.forEach((c) => {
      const cId = makeId('cust');
      postBatch.set(doc(db, 'tenants', tenantId, 'customers', cId), {
        tenantId,
        customerRef: c.ref,
        name: c.name,
        phone: c.phone,
        email: c.email,
        address: `${c.city}, ${params.addressState}`,
        state: params.addressState,
        pinCode: params.addressPin || '380001',
        tags: c.tags,
        marketingOptOut: false,
        consentSource: 'Onboarding sample',
        receivableBalancePaise: 0,
        status: 'active',
        createdBy: params.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    const sampleCatalogueByTemplate: Record<
      IndustryTemplate,
      Array<{ type: 'PRODUCT' | 'SERVICE'; sku: string; name: string; cat: string; unit: string; price: number; cost: number; tax: number; hsn: string; stock: boolean; qty: number; min: number; dur: number }>
    > = {
      kirana: [
        { type: 'PRODUCT', sku: 'KIR-RICE-5K', name: 'Basmati Rice 5kg', cat: 'Staples', unit: 'bag', price: 650, cost: 520, tax: 500, hsn: '1006', stock: true, qty: 40, min: 8, dur: 0 },
        { type: 'PRODUCT', sku: 'KIR-OIL-1L', name: 'Groundnut Oil 1L', cat: 'Cooking Oil', unit: 'bottle', price: 210, cost: 175, tax: 500, hsn: '1508', stock: true, qty: 50, min: 10, dur: 0 },
        { type: 'PRODUCT', sku: 'KIR-TEA-500', name: 'Assam Leaf Tea 500g', cat: 'Beverages', unit: 'pack', price: 260, cost: 205, tax: 500, hsn: '0902', stock: true, qty: 30, min: 6, dur: 0 },
        { type: 'SERVICE', sku: 'SVC-DELIVERY', name: 'Home Delivery Charge', cat: 'Delivery', unit: 'trip', price: 30, cost: 0, tax: 1800, hsn: '9968', stock: false, qty: 0, min: 0, dur: 0 },
      ],
      salon: [
        { type: 'SERVICE', sku: 'SAL-HAIRCUT', name: 'Signature Haircut & Styling', cat: 'Hair', unit: 'session', price: 600, cost: 0, tax: 1800, hsn: '9997', stock: false, qty: 0, min: 0, dur: 45 },
        { type: 'SERVICE', sku: 'SAL-FACIAL', name: 'Hydrating Glow Facial', cat: 'Skin', unit: 'session', price: 1500, cost: 250, tax: 1800, hsn: '9997', stock: false, qty: 0, min: 0, dur: 60 },
        { type: 'PRODUCT', sku: 'SAL-SERUM', name: 'Argan Hair Serum 100ml', cat: 'Retail Care', unit: 'bottle', price: 480, cost: 310, tax: 1800, hsn: '3305', stock: true, qty: 18, min: 5, dur: 0 },
        { type: 'SERVICE', sku: 'SAL-GROOM', name: 'Beard Trim & Hot Towel', cat: 'Grooming', unit: 'session', price: 350, cost: 0, tax: 1800, hsn: '9997', stock: false, qty: 0, min: 0, dur: 30 },
      ],
      garage: [
        { type: 'SERVICE', sku: 'GAR-PMS', name: 'Periodic Maintenance Service', cat: 'Labour', unit: 'job', price: 1800, cost: 0, tax: 1800, hsn: '9987', stock: false, qty: 0, min: 0, dur: 90 },
        { type: 'PRODUCT', sku: 'GAR-OIL-5W30', name: 'Synthetic Engine Oil 5W-30 (1L)', cat: 'Lubricants', unit: 'litre', price: 750, cost: 540, tax: 1800, hsn: '2710', stock: true, qty: 24, min: 6, dur: 0 },
        { type: 'PRODUCT', sku: 'GAR-FILTER', name: 'OEM Oil Filter', cat: 'Spares', unit: 'pcs', price: 380, cost: 240, tax: 2800, hsn: '8421', stock: true, qty: 15, min: 4, dur: 0 },
        { type: 'SERVICE', sku: 'GAR-ALIGN', name: '4-Wheel Alignment & Balancing', cat: 'Wheel Care', unit: 'job', price: 950, cost: 0, tax: 1800, hsn: '9987', stock: false, qty: 0, min: 0, dur: 45 },
      ],
      tailoring: [
        { type: 'SERVICE', sku: 'TLR-SHIRT', name: 'Custom Tailored Formal Shirt', cat: 'Stitching', unit: 'garment', price: 950, cost: 150, tax: 500, hsn: '9988', stock: false, qty: 0, min: 0, dur: 60 },
        { type: 'SERVICE', sku: 'TLR-SUIT', name: '2-Piece Bespoke Suit Stitching', cat: 'Bespoke', unit: 'set', price: 5500, cost: 900, tax: 1200, hsn: '9988', stock: false, qty: 0, min: 0, dur: 120 },
        { type: 'PRODUCT', sku: 'TLR-LINEN', name: 'Pure Linen Shirting Fabric (1m)', cat: 'Fabrics', unit: 'metre', price: 820, cost: 580, tax: 500, hsn: '5309', stock: true, qty: 35, min: 8, dur: 0 },
        { type: 'SERVICE', sku: 'TLR-ALTER', name: 'Express Trouser Alteration', cat: 'Alteration', unit: 'garment', price: 250, cost: 0, tax: 500, hsn: '9988', stock: false, qty: 0, min: 0, dur: 30 },
      ],
      laundry: [
        { type: 'SERVICE', sku: 'LND-WASHFOLD', name: 'Wash & Fold (per kg)', cat: 'Laundry', unit: 'kg', price: 90, cost: 20, tax: 1800, hsn: '9997', stock: false, qty: 0, min: 0, dur: 30 },
        { type: 'SERVICE', sku: 'LND-DRYSUIT', name: 'Suit Dry Cleaning (2-Piece)', cat: 'Dry Clean', unit: 'set', price: 420, cost: 80, tax: 1800, hsn: '9997', stock: false, qty: 0, min: 0, dur: 45 },
        { type: 'SERVICE', sku: 'LND-SAREE', name: 'Silk Saree Polishing & Dry Clean', cat: 'Ethnic Care', unit: 'piece', price: 380, cost: 65, tax: 1800, hsn: '9997', stock: false, qty: 0, min: 0, dur: 45 },
        { type: 'PRODUCT', sku: 'LND-COVER', name: 'Breathable Garment Storage Bag', cat: 'Accessories', unit: 'pcs', price: 120, cost: 60, tax: 1800, hsn: '4202', stock: true, qty: 50, min: 10, dur: 0 },
      ],
    };

    const items = sampleCatalogueByTemplate[params.industryTemplate];
    items.forEach((it) => {
      const itemId = makeId('itm');
      postBatch.set(doc(db, 'tenants', tenantId, 'catalogue', itemId), {
        tenantId,
        itemType: it.type,
        sku: it.sku,
        barcode: '',
        name: it.name,
        description: '',
        category: it.cat,
        unit: it.unit,
        sellingPricePaise: rupeesToPaise(it.price),
        costPricePaise: rupeesToPaise(it.cost),
        taxRateBps: it.tax,
        hsnSac: it.hsn,
        isStockItem: it.stock,
        quantityOnHand: it.qty,
        reorderThreshold: it.min,
        durationMinutes: it.dur,
        active: true,
        createdBy: params.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (it.stock && it.qty > 0) {
        postBatch.set(doc(db, 'tenants', tenantId, 'stockMovements', makeId('mov')), {
          tenantId,
          productId: itemId,
          productName: it.name,
          movementType: 'OPENING',
          quantityDelta: it.qty,
          balanceAfter: it.qty,
          unitCostPaise: rupeesToPaise(it.cost),
          reasonCode: 'OPENING_SETUP',
          notes: 'Initial onboarding stock',
          sourceType: 'ONBOARDING',
          sourceId: tenantId,
          supplierId: '',
          actorId: params.uid,
          actorName: params.displayName || params.email,
          createdAt: serverTimestamp(),
        });
      }
    });
  }

  try {
    await postBatch.commit();
    return tenantId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tenants/${tenantId}`);
  }
}

export async function updateTenantSettings(
  tenantId: string,
  actor: ActorContext,
  updates: Partial<{
    name: string;
    legalName: string;
    phone: string;
    email: string;
    addressLine1: string;
    addressCity: string;
    addressState: string;
    addressStateCode: string;
    addressPin: string;
    gstRegistered: boolean;
    gstin: string;
    invoicePrefix: string;
    allowWalkInSales: boolean;
    allowNegativeStockOverride: boolean;
    allowBookingOverlap: boolean;
    bookingBufferMinutes: number;
    enabledModules: ModuleKey[];
  }>,
): Promise<void> {
  const path = `tenants/${tenantId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'tenants', tenantId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
    if (updates.name) {
      batch.update(doc(db, 'userTenants', `${actor.uid}_${tenantId}`), {
        tenantName: updates.name,
      });
    }
    batch.set(
      doc(db, 'tenants', tenantId, 'auditLogs', makeId('aud')),
      buildAuditDoc(tenantId, actor, 'TENANT_SETTINGS_UPDATED', 'tenant', tenantId, 'SUCCESS', `Updated fields: ${Object.keys(updates).join(', ')}`),
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function changeTenantPlan(tenantId: string, actor: ActorContext, planCode: PlanCode): Promise<void> {
  const path = `tenants/${tenantId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'tenants', tenantId), {
      planCode,
      planStatus: 'active',
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(db, 'tenants', tenantId, 'auditLogs', makeId('aud')),
      buildAuditDoc(
        tenantId,
        actor,
        'SUBSCRIPTION_PLAN_CHANGED',
        'subscription',
        tenantId,
        'SUCCESS',
        `Switched workspace subscription to ${PLAN_CATALOGUE[planCode].name}. Historical data preserved.`,
      ),
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listMembers(tenantId: string): Promise<TenantMember[]> {
  const path = `tenants/${tenantId}/members`;
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TenantMember, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listTenantInvitations(tenantId: string): Promise<Invitation[]> {
  const path = 'invitations';
  try {
    const q = query(collection(db, path), where('tenantId', '==', tenantId), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Invitation, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function inviteEmployee(params: {
  tenant: Tenant;
  actor: ActorContext;
  employeeName: string;
  email: string;
  role: Exclude<RoleKey, 'owner'>;
}): Promise<string> {
  const plan = PLAN_CATALOGUE[params.tenant.planCode];
  if (params.tenant.staffCount >= plan.maxStaffAccounts) {
    throw new Error(`Plan limit reached: ${plan.name} allows up to ${plan.maxStaffAccounts} total team accounts. Upgrade your plan to invite more staff.`);
  }
  const inviteId = makeId('inv');
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const batch = writeBatch(db);
  batch.set(doc(db, 'invitations', inviteId), {
    tenantId: params.tenant.id,
    tenantName: params.tenant.name,
    email: params.email.trim().toLowerCase(),
    employeeName: params.employeeName.trim(),
    role: params.role,
    status: 'pending',
    invitedBy: params.actor.uid,
    expiresAt,
    createdAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'tenants', params.tenant.id, 'auditLogs', makeId('aud')),
    buildAuditDoc(
      params.tenant.id,
      params.actor,
      'EMPLOYEE_INVITED',
      'invitation',
      inviteId,
      'SUCCESS',
      `Invited ${params.email.trim().toLowerCase()} as ${params.role}.`,
    ),
  );
  try {
    await batch.commit();
    return inviteId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `invitations/${inviteId}`);
  }
}

export async function acceptInvitation(params: {
  invitation: Invitation;
  uid: string;
  email: string;
  displayName: string;
}): Promise<void> {
  const { invitation, uid, email, displayName } = params;
  if (new Date(invitation.expiresAt).getTime() < Date.now()) {
    throw new Error('This invitation has expired. Ask the business owner to send a fresh invitation.');
  }
  try {
    await runTransaction(db, async (tx) => {
      const tenantRef = doc(db, 'tenants', invitation.tenantId);
      const tenantSnap = await tx.get(tenantRef);
      if (!tenantSnap.exists()) {
        throw new Error('Business workspace no longer exists.');
      }
      const tenantData = tenantSnap.data() as Omit<Tenant, 'id'>;
      const plan = PLAN_CATALOGUE[tenantData.planCode];
      if (tenantData.staffCount >= plan.maxStaffAccounts) {
        throw new Error('This business has reached its staff seat limit for its current plan.');
      }
      const memberRef = doc(db, 'tenants', invitation.tenantId, 'members', uid);
      const indexRef = doc(db, 'userTenants', `${uid}_${invitation.tenantId}`);
      const inviteRef = doc(db, 'invitations', invitation.id);

      tx.update(inviteRef, { status: 'accepted' });
      tx.set(memberRef, {
        tenantId: invitation.tenantId,
        userId: uid,
        email: email.toLowerCase(),
        displayName: displayName || invitation.employeeName,
        employeeCode: `EMP-${String(tenantData.staffCount + 1).padStart(3, '0')}`,
        designation: invitation.role,
        inviteId: invitation.id,
        role: invitation.role,
        status: 'active',
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      tx.set(indexRef, {
        userId: uid,
        tenantId: invitation.tenantId,
        tenantName: tenantData.name,
        businessCategory: tenantData.businessCategory,
        industryTemplate: tenantData.industryTemplate,
        role: invitation.role,
        status: 'active',
        joinedAt: serverTimestamp(),
      });
      tx.update(tenantRef, {
        staffCount: tenantData.staffCount + 1,
        updatedAt: serverTimestamp(),
      });
    });

    await setDoc(
      doc(db, 'tenants', invitation.tenantId, 'auditLogs', makeId('aud')),
      buildAuditDoc(
        invitation.tenantId,
        { uid, email, displayName, role: invitation.role },
        'INVITATION_ACCEPTED',
        'member',
        uid,
        'SUCCESS',
        `Accepted invitation as ${invitation.role}.`,
      ),
    );
  } catch (error) {
    if (error instanceof Error && (error.message.includes('limit') || error.message.includes('expired'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `tenants/${invitation.tenantId}/members/${uid}`);
  }
}

export async function updateMemberRoleOrStatus(params: {
  tenantId: string;
  actor: ActorContext;
  member: TenantMember;
  newRole: RoleKey;
  newStatus: 'active' | 'deactivated';
}): Promise<void> {
  if (params.member.role === 'owner' && params.newRole !== 'owner') {
    throw new Error('The primary business owner role cannot be downgraded.');
  }
  const batch = writeBatch(db);
  batch.update(doc(db, 'tenants', params.tenantId, 'members', params.member.id), {
    role: params.newRole,
    status: params.newStatus,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'userTenants', `${params.member.userId}_${params.tenantId}`), {
    role: params.newRole,
    status: params.newStatus,
  });
  batch.set(
    doc(db, 'tenants', params.tenantId, 'auditLogs', makeId('aud')),
    buildAuditDoc(
      params.tenantId,
      params.actor,
      'MEMBER_UPDATED',
      'member',
      params.member.userId,
      'SUCCESS',
      `Updated ${params.member.displayName} role=${params.newRole}, status=${params.newStatus}.`,
    ),
  );
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tenants/${params.tenantId}/members/${params.member.id}`);
  }
}

// ---------------------------------------------------------------------------
// CRM: Customers, Notes, Ledger & Timeline
// ---------------------------------------------------------------------------
export async function listCustomers(tenantId: string): Promise<Customer[]> {
  const path = `tenants/${tenantId}/customers`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(250)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Customer, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createCustomerAtomic(params: {
  tenantId: string;
  actor: ActorContext;
  name: string;
  phone: string;
  email: string;
  address: string;
  state: string;
  pinCode: string;
  tags: string[];
  marketingOptOut: boolean;
}): Promise<string> {
  const customerId = makeId('cust');
  try {
    await runTransaction(db, async (tx) => {
      const tenantRef = doc(db, 'tenants', params.tenantId);
      const tenantSnap = await tx.get(tenantRef);
      if (!tenantSnap.exists()) throw new Error('Workspace not found.');
      const tenant = tenantSnap.data() as Omit<Tenant, 'id'>;
      const plan = PLAN_CATALOGUE[tenant.planCode];
      if (tenant.customerCount >= plan.maxCustomers) {
        throw new Error(
          `Customer limit reached (${tenant.customerCount}/${plan.maxCustomers}) on the ${plan.name} plan. Existing customers remain viewable and exportable; upgrade to add more.`,
        );
      }
      const seq = tenant.nextCustomerSeq || 1;
      const customerRef = `CUST-${String(seq).padStart(4, '0')}`;

      tx.set(doc(db, 'tenants', params.tenantId, 'customers', customerId), {
        tenantId: params.tenantId,
        customerRef,
        name: params.name.trim(),
        phone: normalizeIndianPhone(params.phone),
        email: params.email.trim().toLowerCase(),
        address: params.address.trim(),
        state: params.state,
        pinCode: params.pinCode.trim(),
        tags: params.tags.slice(0, 10),
        marketingOptOut: params.marketingOptOut,
        consentSource: 'Manual capture',
        receivableBalancePaise: 0,
        status: 'active',
        createdBy: params.actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      tx.update(tenantRef, {
        nextCustomerSeq: seq + 1,
        customerCount: (tenant.customerCount || 0) + 1,
        updatedAt: serverTimestamp(),
      });
      tx.set(
        doc(db, 'tenants', params.tenantId, 'auditLogs', makeId('aud')),
        buildAuditDoc(params.tenantId, params.actor, 'CUSTOMER_CREATED', 'customer', customerId, 'SUCCESS', `Created customer ${customerRef} (${params.name.trim()})`),
      );
    });
    return customerId;
  } catch (error) {
    if (error instanceof Error && error.message.includes('limit reached')) throw error;
    handleFirestoreError(error, OperationType.CREATE, `tenants/${params.tenantId}/customers/${customerId}`);
  }
}

export async function updateCustomer(
  tenantId: string,
  customerId: string,
  actor: ActorContext,
  updates: Partial<Pick<Customer, 'name' | 'phone' | 'email' | 'address' | 'state' | 'pinCode' | 'tags' | 'marketingOptOut' | 'status'>>,
): Promise<void> {
  const path = `tenants/${tenantId}/customers/${customerId}`;
  try {
    const batch = writeBatch(db);
    const cleanUpdates: Record<string, unknown> = { ...updates, updatedAt: serverTimestamp() };
    if (updates.phone !== undefined) {
      cleanUpdates.phone = normalizeIndianPhone(updates.phone);
    }
    batch.update(doc(db, path), cleanUpdates);
    batch.set(
      doc(db, 'tenants', tenantId, 'auditLogs', makeId('aud')),
      buildAuditDoc(tenantId, actor, 'CUSTOMER_UPDATED', 'customer', customerId, 'SUCCESS', `Updated customer fields: ${Object.keys(updates).join(', ')}`),
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listCustomerNotes(tenantId: string, customerId: string): Promise<CustomerNote[]> {
  const path = `tenants/${tenantId}/customerNotes`;
  try {
    const q = query(collection(db, path), where('customerId', '==', customerId), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<CustomerNote, 'id'>) }))
      .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addCustomerNote(tenantId: string, customerId: string, actor: ActorContext, note: string): Promise<void> {
  const noteId = makeId('note');
  const path = `tenants/${tenantId}/customerNotes/${noteId}`;
  try {
    await setDoc(doc(db, path), {
      tenantId,
      customerId,
      note: note.trim(),
      authorId: actor.uid,
      authorName: actor.displayName || actor.email,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listCustomerLedger(tenantId: string, customerId: string): Promise<LedgerEntry[]> {
  const path = `tenants/${tenantId}/ledgerEntries`;
  try {
    const q = query(collection(db, path), where('customerId', '==', customerId), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<LedgerEntry, 'id'>) }))
      .sort((a, b) => (a.postedAt?.toMillis?.() ?? 0) - (b.postedAt?.toMillis?.() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// ---------------------------------------------------------------------------
// Catalogue & Inventory
// ---------------------------------------------------------------------------
export async function listCatalogue(tenantId: string): Promise<CatalogueItem[]> {
  const path = `tenants/${tenantId}/catalogue`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(250)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CatalogueItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createCatalogueItemAtomic(params: {
  tenantId: string;
  actor: ActorContext;
  itemType: 'PRODUCT' | 'SERVICE';
  sku: string;
  barcode: string;
  name: string;
  description: string;
  category: string;
  unit: string;
  sellingPriceRupees: number;
  costPriceRupees: number;
  taxRatePercent: number;
  hsnSac: string;
  isStockItem: boolean;
  openingQuantity: number;
  reorderThreshold: number;
  durationMinutes: number;
}): Promise<string> {
  const itemId = makeId('itm');
  try {
    await runTransaction(db, async (tx) => {
      const tenantRef = doc(db, 'tenants', params.tenantId);
      const tenantSnap = await tx.get(tenantRef);
      if (!tenantSnap.exists()) throw new Error('Workspace not found.');
      const tenant = tenantSnap.data() as Omit<Tenant, 'id'>;
      const plan = PLAN_CATALOGUE[tenant.planCode];
      if (tenant.catalogueCount >= plan.maxCatalogueItems) {
        throw new Error(
          `Catalogue limit reached (${tenant.catalogueCount}/${plan.maxCatalogueItems}) on the ${plan.name} plan. Upgrade to add more items.`,
        );
      }

      const qty = params.itemType === 'PRODUCT' && params.isStockItem ? Math.max(0, params.openingQuantity) : 0;
      const costPaise = rupeesToPaise(params.costPriceRupees);

      tx.set(doc(db, 'tenants', params.tenantId, 'catalogue', itemId), {
        tenantId: params.tenantId,
        itemType: params.itemType,
        sku: params.sku.trim(),
        barcode: params.barcode.trim(),
        name: params.name.trim(),
        description: params.description.trim(),
        category: params.category.trim() || 'General',
        unit: params.unit.trim() || (params.itemType === 'SERVICE' ? 'session' : 'pcs'),
        sellingPricePaise: rupeesToPaise(params.sellingPriceRupees),
        costPricePaise: costPaise,
        taxRateBps: Math.round(params.taxRatePercent * 100),
        hsnSac: params.hsnSac.trim(),
        isStockItem: params.itemType === 'PRODUCT' ? params.isStockItem : false,
        quantityOnHand: qty,
        reorderThreshold: Math.max(0, params.reorderThreshold),
        durationMinutes: params.itemType === 'SERVICE' ? Math.max(0, params.durationMinutes) : 0,
        active: true,
        createdBy: params.actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (params.itemType === 'PRODUCT' && params.isStockItem && qty > 0) {
        tx.set(doc(db, 'tenants', params.tenantId, 'stockMovements', makeId('mov')), {
          tenantId: params.tenantId,
          productId: itemId,
          productName: params.name.trim(),
          movementType: 'OPENING',
          quantityDelta: qty,
          balanceAfter: qty,
          unitCostPaise: costPaise,
          reasonCode: 'OPENING_STOCK',
          notes: 'Opening stock entry on item creation',
          sourceType: 'CATALOGUE_CREATE',
          sourceId: itemId,
          supplierId: '',
          actorId: params.actor.uid,
          actorName: params.actor.displayName || params.actor.email,
          createdAt: serverTimestamp(),
        });
      }

      tx.update(tenantRef, {
        catalogueCount: (tenant.catalogueCount || 0) + 1,
        updatedAt: serverTimestamp(),
      });
    });
    return itemId;
  } catch (error) {
    if (error instanceof Error && error.message.includes('limit reached')) throw error;
    handleFirestoreError(error, OperationType.CREATE, `tenants/${params.tenantId}/catalogue/${itemId}`);
  }
}

export async function updateCatalogueItem(
  tenantId: string,
  itemId: string,
  updates: Partial<
    Pick<
      CatalogueItem,
      | 'name'
      | 'sku'
      | 'barcode'
      | 'description'
      | 'category'
      | 'unit'
      | 'sellingPricePaise'
      | 'costPricePaise'
      | 'taxRateBps'
      | 'hsnSac'
      | 'reorderThreshold'
      | 'durationMinutes'
      | 'active'
    >
  >,
): Promise<void> {
  const path = `tenants/${tenantId}/catalogue/${itemId}`;
  try {
    await updateDoc(doc(db, path), { ...updates, updatedAt: serverTimestamp() });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listSuppliers(tenantId: string): Promise<Supplier[]> {
  const path = `tenants/${tenantId}/suppliers`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(100)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Supplier, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createSupplier(
  tenantId: string,
  data: { name: string; contactName: string; phone: string; email: string; gstin: string; address: string },
): Promise<void> {
  const id = makeId('sup');
  const path = `tenants/${tenantId}/suppliers/${id}`;
  try {
    await setDoc(doc(db, path), {
      tenantId,
      name: data.name.trim(),
      contactName: data.contactName.trim(),
      phone: normalizeIndianPhone(data.phone),
      email: data.email.trim(),
      gstin: data.gstin.trim().toUpperCase(),
      address: data.address.trim(),
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listStockMovements(tenantId: string): Promise<StockMovement[]> {
  const path = `tenants/${tenantId}/stockMovements`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(200)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StockMovement, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function recordStockMovementAtomic(params: {
  tenantId: string;
  actor: ActorContext;
  productId: string;
  movementType: 'OPENING' | 'RECEIPT' | 'ADJUSTMENT' | 'JOB_PART';
  quantityDelta: number;
  unitCostRupees?: number;
  reasonCode: string;
  notes: string;
  supplierId?: string;
  sourceType?: string;
  sourceId?: string;
  allowNegativeOverride?: boolean;
}): Promise<void> {
  if (!params.reasonCode.trim()) {
    throw new Error('A reason code is mandatory for stock movements and adjustments.');
  }
  if (params.quantityDelta === 0) {
    throw new Error('Quantity change cannot be zero.');
  }
  try {
    await runTransaction(db, async (tx) => {
      const prodRef = doc(db, 'tenants', params.tenantId, 'catalogue', params.productId);
      const prodSnap = await tx.get(prodRef);
      if (!prodSnap.exists()) throw new Error('Product not found.');
      const prod = prodSnap.data() as Omit<CatalogueItem, 'id'>;
      if (!prod.isStockItem) {
        throw new Error(`"${prod.name}" is configured as a non-stock item.`);
      }
      const nextQty = (prod.quantityOnHand || 0) + params.quantityDelta;
      if (nextQty < 0 && !params.allowNegativeOverride) {
        throw new Error(`Insufficient stock for "${prod.name}". Available: ${prod.quantityOnHand}, requested change: ${params.quantityDelta}.`);
      }

      tx.update(prodRef, {
        quantityOnHand: nextQty,
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(db, 'tenants', params.tenantId, 'stockMovements', makeId('mov')), {
        tenantId: params.tenantId,
        productId: params.productId,
        productName: prod.name,
        movementType: params.movementType,
        quantityDelta: params.quantityDelta,
        balanceAfter: nextQty,
        unitCostPaise: params.unitCostRupees !== undefined ? rupeesToPaise(params.unitCostRupees) : prod.costPricePaise,
        reasonCode: params.reasonCode.trim(),
        notes: params.notes.trim(),
        sourceType: params.sourceType || params.movementType,
        sourceId: params.sourceId || params.productId,
        supplierId: params.supplierId || '',
        actorId: params.actor.uid,
        actorName: params.actor.displayName || params.actor.email,
        createdAt: serverTimestamp(),
      });
      tx.set(
        doc(db, 'tenants', params.tenantId, 'auditLogs', makeId('aud')),
        buildAuditDoc(
          params.tenantId,
          params.actor,
          `STOCK_${params.movementType}`,
          'catalogue',
          params.productId,
          'SUCCESS',
          `${prod.name}: delta ${params.quantityDelta}, new balance ${nextQty} (${params.reasonCode})`,
        ),
      );
    });
  } catch (error) {
    if (error instanceof Error && (error.message.includes('Insufficient stock') || error.message.includes('mandatory') || error.message.includes('non-stock'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `tenants/${params.tenantId}/stockMovements`);
  }
}

// ---------------------------------------------------------------------------
// Sales, POS, Invoices & Voiding
// ---------------------------------------------------------------------------
export async function listSales(tenantId: string): Promise<Sale[]> {
  const path = `tenants/${tenantId}/sales`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(200)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Sale, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createOrFinaliseSaleAtomic(params: {
  tenantId: string;
  actor: ActorContext;
  idempotencyKey: string;
  customerId: string;
  isAnonymous: boolean;
  finaliseNow: boolean;
  lines: Array<{
    itemType: 'PRODUCT' | 'SERVICE' | 'MANUAL';
    itemId: string;
    name: string;
    quantity: number;
    unitPriceRupees?: number;
    taxRatePercent?: number;
    lineDiscountRupees?: number;
  }>;
  discountType: 'AMOUNT' | 'PERCENT';
  discountValue: number;
  placeOfSupplyState: string;
  payments: Array<{ method: PaymentMethod; amountRupees: number; referenceNote?: string }>;
  linkedOrderId?: string;
  overrideNegativeStock?: boolean;
}): Promise<Sale> {
  if (!params.lines.length) throw new Error('Add at least one product or service line item.');

  // Idempotency check before transaction (UB-SAL-014 / AT-008)
  if (params.idempotencyKey) {
    const existingQ = query(
      collection(db, 'tenants', params.tenantId, 'sales'),
      where('idempotencyKey', '==', params.idempotencyKey),
      limit(1),
    );
    const existingSnap = await getDocs(existingQ);
    if (!existingSnap.empty) {
      const d = existingSnap.docs[0];
      return { id: d.id, ...(d.data() as Omit<Sale, 'id'>) };
    }
  }

  const saleId = makeId('sal');

  try {
    const createdSale = await runTransaction(db, async (tx) => {
      const tenantRef = doc(db, 'tenants', params.tenantId);
      const tenantSnap = await tx.get(tenantRef);
      if (!tenantSnap.exists()) throw new Error('Workspace not found.');
      const tenant = tenantSnap.data() as Omit<Tenant, 'id'>;

      if (params.isAnonymous && !tenant.allowWalkInSales) {
        throw new Error('Anonymous walk-in sales are disabled in Business Settings.');
      }

      let customerSnapData: (Omit<Customer, 'id'>) | null = null;
      const customerRef = params.customerId ? doc(db, 'tenants', params.tenantId, 'customers', params.customerId) : null;
      if (customerRef) {
        const cSnap = await tx.get(customerRef);
        if (!cSnap.exists()) throw new Error('Selected customer not found in this tenant.');
        customerSnapData = cSnap.data() as Omit<Customer, 'id'>;
      } else if (!params.isAnonymous) {
        throw new Error('Please select a customer or choose Walk-in / Anonymous sale.');
      }

      // Resolve authoritative catalogue items server-equivalent inside transaction
      const catalogueRefs = new Map<string, { ref: ReturnType<typeof doc>; data: Omit<CatalogueItem, 'id'> }>();
      for (const line of params.lines) {
        if (line.itemType !== 'MANUAL' && line.itemId) {
          if (!catalogueRefs.has(line.itemId)) {
            const ref = doc(db, 'tenants', params.tenantId, 'catalogue', line.itemId);
            const snap = await tx.get(ref);
            if (!snap.exists()) throw new Error(`Catalogue item "${line.name}" no longer exists.`);
            const data = snap.data() as Omit<CatalogueItem, 'id'>;
            if (!data.active) {
              throw new Error(`"${data.name}" is inactive and cannot be selected for a new sale.`);
            }
            catalogueRefs.set(line.itemId, { ref, data });
          }
        }
      }

      // Aggregate requested stock quantities per product to verify total stock
      const stockDeductions = new Map<string, number>();
      const resolvedRawItems = params.lines.map((line) => {
        if (line.itemType === 'MANUAL') {
          return {
            itemType: 'MANUAL' as const,
            itemId: 'manual',
            name: line.name.trim() || 'Manual item',
            hsnSac: '',
            unit: 'unit',
            quantity: Math.max(0.01, line.quantity),
            unitPricePaise: rupeesToPaise(line.unitPriceRupees ?? 0),
            costPricePaise: 0,
            lineDiscountPaise: rupeesToPaise(line.lineDiscountRupees ?? 0),
            taxRateBps: Math.round((line.taxRatePercent ?? 0) * 100),
            isStockItem: false,
          };
        }
        const entry = catalogueRefs.get(line.itemId)!;
        const item = entry.data;
        if (params.finaliseNow && item.isStockItem) {
          stockDeductions.set(line.itemId, (stockDeductions.get(line.itemId) || 0) + line.quantity);
        }
        return {
          itemType: item.itemType,
          itemId: line.itemId,
          name: item.name,
          hsnSac: item.hsnSac,
          unit: item.unit,
          quantity: Math.max(0.01, line.quantity),
          unitPricePaise: item.sellingPricePaise,
          costPricePaise: item.costPricePaise,
          lineDiscountPaise: rupeesToPaise(line.lineDiscountRupees ?? 0),
          taxRateBps: item.taxRateBps,
          isStockItem: item.isStockItem,
        };
      });

      // Validate stock levels (BR-012 / AT-015)
      if (params.finaliseNow) {
        const allowOverride = params.overrideNegativeStock && tenant.allowNegativeStockOverride;
        for (const [itemId, qtyNeeded] of stockDeductions.entries()) {
          const item = catalogueRefs.get(itemId)!.data;
          if (item.quantityOnHand - qtyNeeded < 0 && !allowOverride) {
            throw new Error(
              `Insufficient stock for "${item.name}" (available: ${item.quantityOnHand} ${item.unit}, needed: ${qtyNeeded}). Enable negative stock override in settings or adjust quantity.`,
            );
          }
        }
      }

      const totals = calculateSaleTotals({
        rawItems: resolvedRawItems,
        discountType: params.discountType,
        discountValue: params.discountValue,
        gstRegistered: tenant.gstRegistered,
        tenantState: tenant.addressState,
        placeOfSupplyState: params.placeOfSupplyState || customerSnapData?.state || tenant.addressState,
      });

      const validPayments = params.finaliseNow
        ? params.payments.filter((p) => rupeesToPaise(p.amountRupees) > 0)
        : [];
      const paidAmountPaise = validPayments.reduce((acc, p) => acc + rupeesToPaise(p.amountRupees), 0);
      if (paidAmountPaise > totals.grandTotalPaise) {
        throw new Error('Payment total exceeds invoice grand total.');
      }
      if (params.isAnonymous && params.finaliseNow && paidAmountPaise < totals.grandTotalPaise) {
        throw new Error('Anonymous walk-in sales must be paid in full. Select a customer profile to record credit/partial payment.');
      }

      const dueAmountPaise = Math.max(0, totals.grandTotalPaise - paidAmountPaise);
      const paymentStatus: Sale['paymentStatus'] =
        dueAmountPaise === 0 ? 'PAID' : paidAmountPaise > 0 ? 'PARTIAL' : 'UNPAID';

      const nextSaleSeq = tenant.nextSaleSeq || 1;
      const nextInvoiceSeq = tenant.nextInvoiceSeq || 1;
      let nextPaymentSeq = tenant.nextPaymentSeq || 1;

      const saleRef = `SAL-${String(nextSaleSeq).padStart(4, '0')}`;
      const invoiceNumber = params.finaliseNow ? `${tenant.invoicePrefix}-${String(nextInvoiceSeq).padStart(4, '0')}` : '';
      const finalisedAt = params.finaliseNow ? new Date().toISOString() : '';

      const saleDocPayload: Omit<Sale, 'id' | 'createdAt' | 'updatedAt'> & {
        createdAt: ReturnType<typeof serverTimestamp>;
        updatedAt: ReturnType<typeof serverTimestamp>;
      } = {
        tenantId: params.tenantId,
        saleRef,
        invoiceNumber,
        idempotencyKey: params.idempotencyKey,
        customerId: params.customerId || '',
        customerName: customerSnapData ? customerSnapData.name : 'Walk-in Customer',
        isAnonymous: params.isAnonymous,
        status: params.finaliseNow ? 'FINALISED' : 'DRAFT',
        currency: 'INR',
        items: totals.items,
        subtotalPaise: totals.subtotalPaise,
        discountType: params.discountType,
        discountValue: params.discountValue,
        discountTotalPaise: totals.discountTotalPaise,
        taxableTotalPaise: totals.taxableTotalPaise,
        cgstTotalPaise: totals.cgstTotalPaise,
        sgstTotalPaise: totals.sgstTotalPaise,
        igstTotalPaise: totals.igstTotalPaise,
        taxTotalPaise: totals.taxTotalPaise,
        grandTotalPaise: totals.grandTotalPaise,
        paidAmountPaise,
        dueAmountPaise,
        paymentStatus,
        placeOfSupplyState: params.placeOfSupplyState || customerSnapData?.state || tenant.addressState,
        linkedOrderId: params.linkedOrderId || '',
        voidReason: '',
        creditNoteRef: '',
        createdBy: params.actor.uid,
        createdByName: params.actor.displayName || params.actor.email,
        finalisedAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      tx.set(doc(db, 'tenants', params.tenantId, 'sales', saleId), saleDocPayload);

      // Update tenant sequence counters
      tx.update(tenantRef, {
        nextSaleSeq: nextSaleSeq + 1,
        nextInvoiceSeq: params.finaliseNow ? nextInvoiceSeq + 1 : nextInvoiceSeq,
        nextPaymentSeq: nextPaymentSeq + validPayments.length,
        updatedAt: serverTimestamp(),
      });

      if (params.finaliseNow) {
        // Deduct stock and emit stock movements
        for (const [itemId, qtyNeeded] of stockDeductions.entries()) {
          const { ref, data } = catalogueRefs.get(itemId)!;
          const nextQty = data.quantityOnHand - qtyNeeded;
          tx.update(ref, { quantityOnHand: nextQty, updatedAt: serverTimestamp() });
          tx.set(doc(db, 'tenants', params.tenantId, 'stockMovements', makeId('mov')), {
            tenantId: params.tenantId,
            productId: itemId,
            productName: data.name,
            movementType: 'SALE',
            quantityDelta: -qtyNeeded,
            balanceAfter: nextQty,
            unitCostPaise: data.costPricePaise,
            reasonCode: 'SALE_FINALISATION',
            notes: `Invoice ${invoiceNumber}`,
            sourceType: 'SALE',
            sourceId: saleId,
            supplierId: '',
            actorId: params.actor.uid,
            actorName: params.actor.displayName || params.actor.email,
            createdAt: serverTimestamp(),
          });
        }

        // Post CHARGE to customer ledger
        if (customerRef && customerSnapData) {
          tx.set(doc(db, 'tenants', params.tenantId, 'ledgerEntries', makeId('ldg')), {
            tenantId: params.tenantId,
            customerId: params.customerId,
            entryType: 'CHARGE',
            debitPaise: totals.grandTotalPaise,
            creditPaise: 0,
            sourceType: 'SALE',
            sourceId: saleId,
            sourceRef: invoiceNumber,
            description: `Invoice ${invoiceNumber}`,
            actorId: params.actor.uid,
            postedAt: serverTimestamp(),
          });
        }

        // Record each payment method as a separate financial event
        for (const p of validPayments) {
          const pAmount = rupeesToPaise(p.amountRupees);
          const paymentId = makeId('pay');
          const paymentRef = `PAY-${String(nextPaymentSeq++).padStart(4, '0')}`;
          tx.set(doc(db, 'tenants', params.tenantId, 'payments', paymentId), {
            tenantId: params.tenantId,
            paymentRef,
            customerId: params.customerId || '',
            customerName: customerSnapData ? customerSnapData.name : 'Walk-in Customer',
            amountPaise: pAmount,
            currency: 'INR',
            method: p.method,
            verificationSource: 'MANUAL_ENTRY',
            status: 'RECORDED',
            unallocatedPaise: 0,
            allocations: [{ saleId, invoiceNumber, allocatedPaise: pAmount }],
            referenceNote: p.referenceNote?.trim() || '',
            reversedPaymentId: '',
            reversalReason: '',
            recordedBy: params.actor.uid,
            recordedByName: params.actor.displayName || params.actor.email,
            receivedAt: serverTimestamp(),
            createdAt: serverTimestamp(),
          });

          if (customerRef && customerSnapData) {
            tx.set(doc(db, 'tenants', params.tenantId, 'ledgerEntries', makeId('ldg')), {
              tenantId: params.tenantId,
              customerId: params.customerId,
              entryType: 'PAYMENT',
              debitPaise: 0,
              creditPaise: pAmount,
              sourceType: 'PAYMENT',
              sourceId: paymentId,
              sourceRef: paymentRef,
              description: `${p.method} payment (manual entry) against ${invoiceNumber}`,
              actorId: params.actor.uid,
              postedAt: serverTimestamp(),
            });
          }
        }

        if (customerRef && customerSnapData) {
          tx.update(customerRef, {
            receivableBalancePaise: (customerSnapData.receivableBalancePaise || 0) + dueAmountPaise,
            updatedAt: serverTimestamp(),
          });
        }

        if (params.linkedOrderId) {
          tx.update(doc(db, 'tenants', params.tenantId, 'orders', params.linkedOrderId), {
            linkedSaleId: saleId,
            updatedAt: serverTimestamp(),
          });
        }

        tx.set(
          doc(db, 'tenants', params.tenantId, 'auditLogs', makeId('aud')),
          buildAuditDoc(
            params.tenantId,
            params.actor,
            'SALE_FINALISED',
            'sale',
            saleId,
            'SUCCESS',
            `Finalised ${invoiceNumber} for ${totals.grandTotalPaise / 100} INR (paid ${paidAmountPaise / 100}, due ${dueAmountPaise / 100}).`,
          ),
        );
      }

      return {
        id: saleId,
        ...saleDocPayload,
        createdAt: undefined,
        updatedAt: undefined,
      } as Sale;
    });

    return createdSale;
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Insufficient stock') ||
        error.message.includes('inactive') ||
        error.message.includes('exceeds') ||
        error.message.includes('Walk-in') ||
        error.message.includes('select a customer'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `tenants/${params.tenantId}/sales/${saleId}`);
  }
}

export async function voidFinalisedSaleAtomic(params: {
  tenantId: string;
  actor: ActorContext;
  saleId: string;
  reason: string;
}): Promise<void> {
  if (!params.reason.trim()) throw new Error('A void/credit note reason is required.');
  try {
    await runTransaction(db, async (tx) => {
      const saleRef = doc(db, 'tenants', params.tenantId, 'sales', params.saleId);
      const saleSnap = await tx.get(saleRef);
      if (!saleSnap.exists()) throw new Error('Sale not found.');
      const sale = saleSnap.data() as Omit<Sale, 'id'>;
      if (sale.status !== 'FINALISED') {
        throw new Error('Only finalised sales can be voided.');
      }

      const creditNoteRef = `CN-${sale.invoiceNumber || sale.saleRef}`;
      const stockReturns: Array<{ itemId: string; qty: number; ref: ReturnType<typeof doc>; currentQty: number; name: string; cost: number }> = [];
      for (const item of sale.items) {
        if (item.isStockItem && item.itemId && item.itemId !== 'manual') {
          const prodRef = doc(db, 'tenants', params.tenantId, 'catalogue', item.itemId);
          const pSnap = await tx.get(prodRef);
          if (pSnap.exists()) {
            const pData = pSnap.data() as Omit<CatalogueItem, 'id'>;
            stockReturns.push({
              itemId: item.itemId,
              qty: item.quantity,
              ref: prodRef,
              currentQty: pData.quantityOnHand || 0,
              name: pData.name,
              cost: pData.costPricePaise,
            });
          }
        }
      }

      let customerSnapData: Omit<Customer, 'id'> | null = null;
      const customerRef = sale.customerId ? doc(db, 'tenants', params.tenantId, 'customers', sale.customerId) : null;
      if (customerRef) {
        const cSnap = await tx.get(customerRef);
        if (cSnap.exists()) customerSnapData = cSnap.data() as Omit<Customer, 'id'>;
      }

      tx.update(saleRef, {
        status: 'VOIDED',
        paymentStatus: 'VOID',
        dueAmountPaise: 0,
        voidReason: params.reason.trim(),
        creditNoteRef,
        updatedAt: serverTimestamp(),
      });

      for (const sr of stockReturns) {
        const nextQty = sr.currentQty + sr.qty;
        tx.update(sr.ref, { quantityOnHand: nextQty, updatedAt: serverTimestamp() });
        tx.set(doc(db, 'tenants', params.tenantId, 'stockMovements', makeId('mov')), {
          tenantId: params.tenantId,
          productId: sr.itemId,
          productName: sr.name,
          movementType: 'RETURN',
          quantityDelta: sr.qty,
          balanceAfter: nextQty,
          unitCostPaise: sr.cost,
          reasonCode: 'SALE_VOID_CREDIT_NOTE',
          notes: `Restored from voided ${sale.invoiceNumber}`,
          sourceType: 'CREDIT_NOTE',
          sourceId: params.saleId,
          supplierId: '',
          actorId: params.actor.uid,
          actorName: params.actor.displayName || params.actor.email,
          createdAt: serverTimestamp(),
        });
      }

      if (customerRef && customerSnapData && sale.dueAmountPaise > 0) {
        tx.set(doc(db, 'tenants', params.tenantId, 'ledgerEntries', makeId('ldg')), {
          tenantId: params.tenantId,
          customerId: sale.customerId,
          entryType: 'CREDIT_NOTE',
          debitPaise: 0,
          creditPaise: sale.dueAmountPaise,
          sourceType: 'CREDIT_NOTE',
          sourceId: params.saleId,
          sourceRef: creditNoteRef,
          description: `Credit note voiding ${sale.invoiceNumber}: ${params.reason.trim()}`,
          actorId: params.actor.uid,
          postedAt: serverTimestamp(),
        });
        tx.update(customerRef, {
          receivableBalancePaise: Math.max(0, (customerSnapData.receivableBalancePaise || 0) - sale.dueAmountPaise),
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(
        doc(db, 'tenants', params.tenantId, 'auditLogs', makeId('aud')),
        buildAuditDoc(
          params.tenantId,
          params.actor,
          'SALE_VOIDED',
          'sale',
          params.saleId,
          'SUCCESS',
          `Voided ${sale.invoiceNumber} with ${creditNoteRef}. Reason: ${params.reason.trim()}`,
        ),
      );
    });
  } catch (error) {
    if (error instanceof Error && (error.message.includes('reason') || error.message.includes('Only finalised'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `tenants/${params.tenantId}/sales/${params.saleId}`);
  }
}

// ---------------------------------------------------------------------------
// Payments, Repayments, Reversals & Expenses
// ---------------------------------------------------------------------------
export async function listPayments(tenantId: string): Promise<Payment[]> {
  const path = `tenants/${tenantId}/payments`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(200)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Payment, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function recordCustomerRepaymentAtomic(params: {
  tenantId: string;
  actor: ActorContext;
  customerId: string;
  amountRupees: number;
  method: PaymentMethod;
  referenceNote: string;
  allocations: Array<{ saleId: string; amountRupees: number }>;
}): Promise<void> {
  const amountPaise = rupeesToPaise(params.amountRupees);
  if (amountPaise <= 0) throw new Error('Payment amount must be greater than zero.');

  try {
    await runTransaction(db, async (tx) => {
      const tenantRef = doc(db, 'tenants', params.tenantId);
      const tenantSnap = await tx.get(tenantRef);
      if (!tenantSnap.exists()) throw new Error('Workspace not found.');
      const tenant = tenantSnap.data() as Omit<Tenant, 'id'>;

      const customerRef = doc(db, 'tenants', params.tenantId, 'customers', params.customerId);
      const custSnap = await tx.get(customerRef);
      if (!custSnap.exists()) throw new Error('Customer not found.');
      const cust = custSnap.data() as Omit<Customer, 'id'>;

      const saleSnapshots: Array<{ ref: ReturnType<typeof doc>; data: Omit<Sale, 'id'>; allocPaise: number }> = [];
      let totalAllocated = 0;

      for (const alloc of params.allocations) {
        const allocPaise = rupeesToPaise(alloc.amountRupees);
        if (allocPaise <= 0) continue;
        const sRef = doc(db, 'tenants', params.tenantId, 'sales', alloc.saleId);
        const sSnap = await tx.get(sRef);
        if (!sSnap.exists()) throw new Error('Allocated invoice not found.');
        const sData = sSnap.data() as Omit<Sale, 'id'>;
        if (sData.status !== 'FINALISED') throw new Error(`Invoice ${sData.invoiceNumber} is not active.`);
        if (allocPaise > sData.dueAmountPaise) {
          throw new Error(`Allocation for ${sData.invoiceNumber} exceeds due balance.`);
        }
        totalAllocated += allocPaise;
        saleSnapshots.push({ ref: sRef, data: sData, allocPaise });
      }

      if (totalAllocated > amountPaise) {
        throw new Error('Allocated amount cannot exceed total payment amount.');
      }

      const seq = tenant.nextPaymentSeq || 1;
      const paymentId = makeId('pay');
      const paymentRef = `PAY-${String(seq).padStart(4, '0')}`;
      const unallocatedPaise = amountPaise - totalAllocated;
      const finalAllocs: PaymentAllocation[] = saleSnapshots.map((s) => ({
        saleId: s.ref.id,
        invoiceNumber: s.data.invoiceNumber,
        allocatedPaise: s.allocPaise,
      }));

      tx.set(doc(db, 'tenants', params.tenantId, 'payments', paymentId), {
        tenantId: params.tenantId,
        paymentRef,
        customerId: params.customerId,
        customerName: cust.name,
        amountPaise,
        currency: 'INR',
        method: params.method,
        verificationSource: 'MANUAL_ENTRY',
        status: 'RECORDED',
        unallocatedPaise,
        allocations: finalAllocs,
        referenceNote: params.referenceNote.trim(),
        reversedPaymentId: '',
        reversalReason: '',
        recordedBy: params.actor.uid,
        recordedByName: params.actor.displayName || params.actor.email,
        receivedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
      });

      for (const s of saleSnapshots) {
        const nextPaid = s.data.paidAmountPaise + s.allocPaise;
        const nextDue = Math.max(0, s.data.dueAmountPaise - s.allocPaise);
        tx.update(s.ref, {
          paidAmountPaise: nextPaid,
          dueAmountPaise: nextDue,
          paymentStatus: nextDue === 0 ? 'PAID' : 'PARTIAL',
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(doc(db, 'tenants', params.tenantId, 'ledgerEntries', makeId('ldg')), {
        tenantId: params.tenantId,
        customerId: params.customerId,
        entryType: 'PAYMENT',
        debitPaise: 0,
        creditPaise: amountPaise,
        sourceType: 'PAYMENT',
        sourceId: paymentId,
        sourceRef: paymentRef,
        description: `${params.method} repayment (manual entry)${finalAllocs.length ? ` -> ${finalAllocs.map((a) => a.invoiceNumber).join(', ')}` : ''}`,
        actorId: params.actor.uid,
        postedAt: serverTimestamp(),
      });

      tx.update(customerRef, {
        receivableBalancePaise: (cust.receivableBalancePaise || 0) - amountPaise,
        updatedAt: serverTimestamp(),
      });

      tx.update(tenantRef, {
        nextPaymentSeq: seq + 1,
        updatedAt: serverTimestamp(),
      });

      tx.set(
        doc(db, 'tenants', params.tenantId, 'auditLogs', makeId('aud')),
        buildAuditDoc(
          params.tenantId,
          params.actor,
          'PAYMENT_RECORDED',
          'payment',
          paymentId,
          'SUCCESS',
          `Recorded ${paymentRef} (${amountPaise / 100} INR via ${params.method}) for ${cust.name}.`,
        ),
      );
    });
  } catch (error) {
    if (error instanceof Error && (error.message.includes('exceed') || error.message.includes('greater than zero'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `tenants/${params.tenantId}/payments`);
  }
}

export async function reversePaymentAtomic(params: {
  tenantId: string;
  actor: ActorContext;
  paymentId: string;
  reason: string;
}): Promise<void> {
  if (!params.reason.trim()) throw new Error('Reversal reason is mandatory.');
  try {
    await runTransaction(db, async (tx) => {
      const payRef = doc(db, 'tenants', params.tenantId, 'payments', params.paymentId);
      const paySnap = await tx.get(payRef);
      if (!paySnap.exists()) throw new Error('Payment record not found.');
      const payment = paySnap.data() as Omit<Payment, 'id'>;
      if (payment.status === 'REVERSED') throw new Error('This payment has already been reversed.');

      const custRef = payment.customerId ? doc(db, 'tenants', params.tenantId, 'customers', payment.customerId) : null;
      const custSnap = custRef ? await tx.get(custRef) : null;

      const saleUpdates: Array<{ ref: ReturnType<typeof doc>; data: Omit<Sale, 'id'>; allocPaise: number }> = [];
      for (const alloc of payment.allocations || []) {
        const sRef = doc(db, 'tenants', params.tenantId, 'sales', alloc.saleId);
        const sSnap = await tx.get(sRef);
        if (sSnap.exists()) {
          saleUpdates.push({ ref: sRef, data: sSnap.data() as Omit<Sale, 'id'>, allocPaise: alloc.allocatedPaise });
        }
      }

      tx.update(payRef, {
        status: 'REVERSED',
        reversalReason: params.reason.trim(),
        unallocatedPaise: 0,
      });

      for (const s of saleUpdates) {
        if (s.data.status === 'FINALISED') {
          const nextPaid = Math.max(0, s.data.paidAmountPaise - s.allocPaise);
          const nextDue = s.data.grandTotalPaise - nextPaid;
          tx.update(s.ref, {
            paidAmountPaise: nextPaid,
            dueAmountPaise: nextDue,
            paymentStatus: nextPaid === 0 ? 'UNPAID' : 'PARTIAL',
            updatedAt: serverTimestamp(),
          });
        }
      }

      if (custRef && custSnap && custSnap.exists()) {
        const cust = custSnap.data() as Omit<Customer, 'id'>;
        tx.set(doc(db, 'tenants', params.tenantId, 'ledgerEntries', makeId('ldg')), {
          tenantId: params.tenantId,
          customerId: payment.customerId,
          entryType: 'REVERSAL',
          debitPaise: payment.amountPaise,
          creditPaise: 0,
          sourceType: 'REVERSAL',
          sourceId: params.paymentId,
          sourceRef: `REV-${payment.paymentRef}`,
          description: `Reversal of ${payment.paymentRef}: ${params.reason.trim()}`,
          actorId: params.actor.uid,
          postedAt: serverTimestamp(),
        });
        tx.update(custRef, {
          receivableBalancePaise: (cust.receivableBalancePaise || 0) + payment.amountPaise,
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(
        doc(db, 'tenants', params.tenantId, 'auditLogs', makeId('aud')),
        buildAuditDoc(
          params.tenantId,
          params.actor,
          'PAYMENT_REVERSED',
          'payment',
          params.paymentId,
          'SUCCESS',
          `Reversed ${payment.paymentRef} (${payment.amountPaise / 100} INR). Reason: ${params.reason.trim()}`,
        ),
      );
    });
  } catch (error) {
    if (error instanceof Error && (error.message.includes('already') || error.message.includes('mandatory'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `tenants/${params.tenantId}/payments/${params.paymentId}`);
  }
}

export async function listExpenses(tenantId: string): Promise<Expense[]> {
  const path = `tenants/${tenantId}/expenses`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(150)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Expense, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createExpense(params: {
  tenantId: string;
  actor: ActorContext;
  category: string;
  description: string;
  amountRupees: number;
  taxRupees: number;
  paymentMethod: PaymentMethod;
  expenseDate: string;
}): Promise<void> {
  const id = makeId('exp');
  const path = `tenants/${params.tenantId}/expenses/${id}`;
  try {
    await setDoc(doc(db, path), {
      tenantId: params.tenantId,
      category: params.category.trim(),
      description: params.description.trim(),
      amountPaise: rupeesToPaise(params.amountRupees),
      taxPaise: rupeesToPaise(params.taxRupees),
      paymentMethod: params.paymentMethod,
      expenseDate: params.expenseDate,
      recordedBy: params.actor.uid,
      recordedByName: params.actor.displayName || params.actor.email,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// ---------------------------------------------------------------------------
// Operations: Orders, Appointments (BR-014 conflict detection) & Job Cards
// ---------------------------------------------------------------------------
export async function listOrders(tenantId: string): Promise<Order[]> {
  const path = `tenants/${tenantId}/orders`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(200)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createOrderAtomic(params: {
  tenant: Tenant;
  actor: ActorContext;
  orderKind: 'ORDER' | 'APPOINTMENT' | 'JOB_CARD';
  customerId: string;
  customerName: string;
  assigneeId: string;
  assigneeName: string;
  dueAt: string;
  startsAt: string;
  durationMinutes: number;
  serviceId: string;
  serviceName: string;
  assetIdentifier: string;
  assetMakeModel: string;
  complaint: string;
  diagnosis: string;
  estimateRupees: number;
  notes: string;
  existingOrders: Order[];
}): Promise<string> {
  const template = INDUSTRY_TEMPLATES[params.tenant.industryTemplate];
  const initialStage = template.stages[0];

  let endsAt = '';
  if (params.orderKind === 'APPOINTMENT' && params.startsAt) {
    const startMs = new Date(params.startsAt).getTime();
    const dur = Math.max(15, params.durationMinutes || 30);
    const endMs = startMs + dur * 60 * 1000;
    endsAt = new Date(endMs).toISOString();

    // BR-014: Check employee/resource conflict with configured buffer
    if (!params.tenant.allowBookingOverlap && params.assigneeId) {
      const bufferMs = (params.tenant.bookingBufferMinutes || 0) * 60 * 1000;
      const conflict = params.existingOrders.find((o) => {
        if (o.orderKind !== 'APPOINTMENT' || o.isTerminal || o.assigneeId !== params.assigneeId || !o.startsAt || !o.endsAt) {
          return false;
        }
        const oStart = new Date(o.startsAt).getTime() - bufferMs;
        const oEnd = new Date(o.endsAt).getTime() + bufferMs;
        return startMs < oEnd && endMs > oStart;
      });
      if (conflict) {
        throw new Error(
          `Booking conflict: ${params.assigneeName || 'Selected staff'} is already booked (${conflict.orderRef}) within the ${params.tenant.bookingBufferMinutes} min buffer window.`,
        );
      }
    }
  }

  const orderId = makeId('ord');
  try {
    await runTransaction(db, async (tx) => {
      const tenantRef = doc(db, 'tenants', params.tenant.id);
      const tSnap = await tx.get(tenantRef);
      if (!tSnap.exists()) throw new Error('Workspace not found.');
      const tData = tSnap.data() as Omit<Tenant, 'id'>;
      const seq = tData.nextOrderSeq || 1;
      const prefix = params.orderKind === 'APPOINTMENT' ? 'APT' : params.orderKind === 'JOB_CARD' ? 'JOB' : 'ORD';
      const orderRef = `${prefix}-${String(seq).padStart(4, '0')}`;

      tx.set(doc(db, 'tenants', params.tenant.id, 'orders', orderId), {
        tenantId: params.tenant.id,
        orderRef,
        orderKind: params.orderKind,
        orderType: params.tenant.industryTemplate,
        customerId: params.customerId || '',
        customerName: params.customerName || 'Walk-in',
        assigneeId: params.assigneeId || '',
        assigneeName: params.assigneeName || 'Unassigned',
        stageKey: initialStage.key,
        stageLabel: initialStage.label,
        isTerminal: initialStage.isTerminal,
        dueAt: params.dueAt,
        startsAt: params.startsAt,
        endsAt,
        durationMinutes: params.durationMinutes || 0,
        serviceId: params.serviceId || '',
        serviceName: params.serviceName || '',
        assetIdentifier: params.assetIdentifier.trim(),
        assetMakeModel: params.assetMakeModel.trim(),
        complaint: params.complaint.trim(),
        diagnosis: params.diagnosis.trim(),
        estimatePaise: rupeesToPaise(params.estimateRupees || 0),
        estimateStatus: params.estimateRupees > 0 ? 'PENDING' : 'NONE',
        estimateApprovedMethod: '',
        notes: params.notes.trim(),
        linkedSaleId: '',
        stageHistory: [
          {
            fromStage: 'NEW',
            toStage: initialStage.label,
            actorId: params.actor.uid,
            actorName: params.actor.displayName || params.actor.email,
            timestamp: new Date().toISOString(),
          },
        ],
        createdBy: params.actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.update(tenantRef, {
        nextOrderSeq: seq + 1,
        updatedAt: serverTimestamp(),
      });

      if (params.assigneeId && params.assigneeId !== params.actor.uid) {
        tx.set(doc(db, 'tenants', params.tenant.id, 'notifications', makeId('ntf')), {
          tenantId: params.tenant.id,
          recipientId: params.assigneeId,
          category: 'ASSIGNMENT',
          title: `New ${params.orderKind.replace('_', ' ')} assigned`,
          message: `${orderRef} for ${params.customerName || 'customer'} was assigned to you.`,
          read: false,
          createdAt: serverTimestamp(),
        });
      }
    });
    return orderId;
  } catch (error) {
    if (error instanceof Error && error.message.includes('Booking conflict')) throw error;
    handleFirestoreError(error, OperationType.CREATE, `tenants/${params.tenant.id}/orders/${orderId}`);
  }
}

export async function transitionOrderStage(params: {
  tenant: Tenant;
  actor: ActorContext;
  order: Order;
  nextStageKey: string;
  note?: string;
}): Promise<void> {
  const template = INDUSTRY_TEMPLATES[params.order.orderType];
  const currentDef = template.stages.find((s) => s.key === params.order.stageKey);
  const nextDef = template.stages.find((s) => s.key === params.nextStageKey);
  if (!nextDef) throw new Error('Invalid target workflow stage.');
  if (currentDef && !currentDef.nextKeys.includes(params.nextStageKey)) {
    throw new Error(`Transition from "${currentDef.label}" to "${nextDef.label}" is not permitted by the active workflow.`);
  }
  if (params.order.orderKind === 'JOB_CARD' && params.nextStageKey === 'REPAIRING' && params.order.estimateStatus === 'PENDING') {
    throw new Error('Customer approval of the estimate is required before moving to Repairing.');
  }

  const nextHistory = [
    ...(params.order.stageHistory || []).slice(-35),
    {
      fromStage: params.order.stageLabel,
      toStage: nextDef.label,
      actorId: params.actor.uid,
      actorName: params.actor.displayName || params.actor.email,
      timestamp: new Date().toISOString(),
      ...(params.note?.trim() ? { note: params.note.trim() } : {}),
    },
  ];

  const path = `tenants/${params.tenant.id}/orders/${params.order.id}`;
  try {
    await updateDoc(doc(db, path), {
      stageKey: nextDef.key,
      stageLabel: nextDef.label,
      isTerminal: nextDef.isTerminal,
      stageHistory: nextHistory,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateOrderDetails(
  tenantId: string,
  orderId: string,
  updates: Partial<
    Pick<Order, 'diagnosis' | 'estimatePaise' | 'estimateStatus' | 'estimateApprovedMethod' | 'notes' | 'startsAt' | 'endsAt' | 'assigneeId' | 'assigneeName'>
  >,
): Promise<void> {
  const path = `tenants/${tenantId}/orders/${orderId}`;
  try {
    await updateDoc(doc(db, path), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ---------------------------------------------------------------------------
// Tasks, Notifications, Audit Logs & Privacy Requests
// ---------------------------------------------------------------------------
export async function listTasks(tenantId: string): Promise<Task[]> {
  const path = `tenants/${tenantId}/tasks`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(150)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Task, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createTask(params: {
  tenantId: string;
  actor: ActorContext;
  title: string;
  description: string;
  assigneeId: string;
  assigneeName: string;
  dueDate: string;
}): Promise<void> {
  const id = makeId('tsk');
  const batch = writeBatch(db);
  batch.set(doc(db, 'tenants', params.tenantId, 'tasks', id), {
    tenantId: params.tenantId,
    title: params.title.trim(),
    description: params.description.trim(),
    assigneeId: params.assigneeId,
    assigneeName: params.assigneeName,
    dueDate: params.dueDate,
    status: 'OPEN',
    createdBy: params.actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  if (params.assigneeId) {
    batch.set(doc(db, 'tenants', params.tenantId, 'notifications', makeId('ntf')), {
      tenantId: params.tenantId,
      recipientId: params.assigneeId,
      category: 'ASSIGNMENT',
      title: 'New task assigned',
      message: `${params.title.trim()} (Due: ${params.dueDate || 'Soon'})`,
      read: false,
      createdAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `tenants/${params.tenantId}/tasks/${id}`);
  }
}

export async function updateTaskStatus(tenantId: string, taskId: string, status: Task['status']): Promise<void> {
  const path = `tenants/${tenantId}/tasks/${taskId}`;
  try {
    await updateDoc(doc(db, path), { status, updatedAt: serverTimestamp() });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listNotifications(tenantId: string): Promise<AppNotification[]> {
  const path = `tenants/${tenantId}/notifications`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(40)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AppNotification, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function markNotificationRead(tenantId: string, notificationId: string): Promise<void> {
  const path = `tenants/${tenantId}/notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, path), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createPaymentReminderNotification(params: {
  tenantId: string;
  actor: ActorContext;
  customer: Customer;
  formattedDue: string;
}): Promise<void> {
  if (params.customer.marketingOptOut) {
    throw new Error('Customer has opted out of communication reminders.');
  }
  const id = makeId('ntf');
  const path = `tenants/${params.tenantId}/notifications/${id}`;
  try {
    await setDoc(doc(db, path), {
      tenantId: params.tenantId,
      recipientId: params.actor.uid,
      category: 'PAYMENT_REMINDER',
      title: `Payment reminder drafted for ${params.customer.name}`,
      message: `Outstanding balance: ${params.formattedDue}. Ready to share via approved customer channel.`,
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listAuditLogs(tenantId: string): Promise<AuditLog[]> {
  const path = `tenants/${tenantId}/auditLogs`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('timestamp', 'desc'), limit(100)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLog, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listPrivacyRequests(tenantId: string): Promise<PrivacyRequest[]> {
  const path = `tenants/${tenantId}/privacyRequests`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(50)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PrivacyRequest, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function submitPrivacyRequest(params: {
  tenantId: string;
  actor: ActorContext;
  requestType: PrivacyRequest['requestType'];
  targetRef: string;
  reason: string;
}): Promise<void> {
  const id = makeId('prv');
  const path = `tenants/${params.tenantId}/privacyRequests/${id}`;
  const retentionNote =
    params.requestType === 'DATA_EXPORT'
      ? 'Tenant data package compiled for owner download.'
      : params.requestType === 'TENANT_CLOSURE'
        ? 'Financial invoices and statutory audit records retained under 180-day/tax retention rules.'
        : 'Customer personal fields queued for erasure unless linked to active financial receivables.';
  const batch = writeBatch(db);
  batch.set(doc(db, path), {
    tenantId: params.tenantId,
    requestType: params.requestType,
    targetRef: params.targetRef.trim(),
    status: params.requestType === 'DATA_EXPORT' ? 'COMPLETED' : 'HOLD_EXPLAINED',
    reason: params.reason.trim(),
    retentionNote,
    requestedBy: params.actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'tenants', params.tenantId, 'auditLogs', makeId('aud')),
    buildAuditDoc(
      params.tenantId,
      params.actor,
      `PRIVACY_${params.requestType}`,
      'privacyRequest',
      id,
      'SUCCESS',
      `${params.requestType} submitted (${params.targetRef || 'workspace'}).`,
    ),
  );
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// ---------------------------------------------------------------------------
// Lead Rescue & Personalised Customer Intake Agent
// ---------------------------------------------------------------------------
export function computeBaselineLeadPriority(params: {
  estimatedValuePaise: number;
  problemSummary: string;
  source: LeadSource;
}): { priority: LeadPriority; score: number; reason: string } {
  let score = 40;
  const text = params.problemSummary.toLowerCase();
  if (params.estimatedValuePaise >= 1000000) score += 28;
  else if (params.estimatedValuePaise >= 300000) score += 18;
  else if (params.estimatedValuePaise >= 100000) score += 10;

  if (/urgent|today|broken|leak|stuck|emergency|asap|immediately/.test(text)) {
    score += 22;
  } else if (text.trim().length > 25) {
    score += 10;
  }

  if (params.source === 'WALK_IN' || params.source === 'REFERRAL') {
    score += 8;
  }

  score = Math.max(10, Math.min(100, score));
  const priority: LeadPriority =
    score >= 80 ? 'URGENT' : score >= 62 ? 'HIGH' : score >= 40 ? 'MEDIUM' : 'LOW';

  const reason = `Baseline score (${score}/100) from estimated value, ${params.source.replace('_', ' ').toLowerCase()} channel, and problem clarity.`;
  return { priority, score, reason };
}

export async function listLeads(tenantId: string): Promise<Lead[]> {
  const path = `tenants/${tenantId}/leads`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(200)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Lead, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createLead(params: {
  tenantId: string;
  actor: ActorContext;
  existingLeadCount: number;
  customerId?: string;
  customerName: string;
  phone?: string;
  email?: string;
  source: LeadSource;
  problemSummary?: string;
  intakeQuestions?: string[];
  intakeStatus?: Lead['intakeStatus'];
  estimatedValueRupees: number;
  priority?: LeadPriority;
  priorityScore?: number;
  priorityReason?: string;
  nextFollowUpAt?: string;
  stage?: LeadStage;
  rescueOutreachDraft?: string;
  assigneeId?: string;
  assigneeName?: string;
}): Promise<string> {
  const leadId = makeId('lead');
  const suffix = Math.random().toString(36).slice(2, 5).toUpperCase();
  const leadRef = `LD-${String(params.existingLeadCount + 1).padStart(3, '0')}-${suffix}`;
  const estimatedValuePaise = rupeesToPaise(params.estimatedValueRupees || 0);
  const summary = (params.problemSummary || '').trim();
  const baseline = computeBaselineLeadPriority({
    estimatedValuePaise,
    problemSummary: summary,
    source: params.source,
  });

  const priority = params.priority || baseline.priority;
  const priorityScore =
    typeof params.priorityScore === 'number'
      ? Math.max(0, Math.min(100, Math.round(params.priorityScore)))
      : baseline.score;
  const priorityReason = (params.priorityReason || baseline.reason).slice(0, 500);
  const intakeStatus = params.intakeStatus || 'NOT_SENT';
  const intakeFormToken = makeId('frm');
  const nowIso = new Date().toISOString();
  const defaultFollowUp = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  const path = `tenants/${params.tenantId}/leads/${leadId}`;
  const batch = writeBatch(db);
  batch.set(doc(db, path), {
    tenantId: params.tenantId,
    leadRef,
    customerId: params.customerId || '',
    customerName: params.customerName.trim().slice(0, 160),
    phone: normalizeIndianPhone(params.phone || '').slice(0, 20),
    email: (params.email || '').trim().toLowerCase().slice(0, 254),
    source: params.source,
    problemSummary: summary.slice(0, 1000),
    intakeQuestions: (params.intakeQuestions || []).slice(0, 10),
    intakeResponses: '',
    intakeFormToken,
    intakeStatus,
    estimatedValuePaise,
    priority,
    priorityScore,
    priorityReason,
    nextFollowUpAt: (params.nextFollowUpAt || defaultFollowUp).slice(0, 40),
    lastContactedAt: intakeStatus === 'SENT' ? nowIso : '',
    stage: params.stage || (intakeStatus === 'SENT' ? 'INTAKE_SENT' : 'NEW'),
    rescueOutreachDraft: (params.rescueOutreachDraft || '').slice(0, 1500),
    assigneeId: params.assigneeId || params.actor.uid,
    assigneeName: (params.assigneeName || params.actor.displayName || params.actor.email).slice(0, 120),
    linkedSaleId: '',
    lostReason: '',
    createdBy: params.actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'tenants', params.tenantId, 'auditLogs', makeId('aud')),
    buildAuditDoc(
      params.tenantId,
      params.actor,
      'LEAD_CREATED',
      'lead',
      leadId,
      'SUCCESS',
      `Created lead ${leadRef} for ${params.customerName.trim()} (${priority} ${priorityScore}/100).`,
    ),
  );
  try {
    await batch.commit();
    return leadId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateLead(
  tenantId: string,
  leadId: string,
  updates: Partial<
    Pick<
      Lead,
      | 'customerId'
      | 'customerName'
      | 'phone'
      | 'email'
      | 'source'
      | 'problemSummary'
      | 'intakeQuestions'
      | 'intakeResponses'
      | 'intakeFormToken'
      | 'intakeStatus'
      | 'estimatedValuePaise'
      | 'priority'
      | 'priorityScore'
      | 'priorityReason'
      | 'nextFollowUpAt'
      | 'lastContactedAt'
      | 'stage'
      | 'rescueOutreachDraft'
      | 'assigneeId'
      | 'assigneeName'
      | 'linkedSaleId'
      | 'lostReason'
    >
  >,
): Promise<void> {
  const path = `tenants/${tenantId}/leads/${leadId}`;
  const cleanUpdates: Record<string, unknown> = { updatedAt: serverTimestamp() };
  Object.entries(updates).forEach(([k, v]) => {
    if (v !== undefined) {
      cleanUpdates[k] = v;
    }
  });
  if (typeof cleanUpdates.phone === 'string') {
    cleanUpdates.phone = normalizeIndianPhone(cleanUpdates.phone).slice(0, 20);
  }
  if (typeof cleanUpdates.priorityScore === 'number') {
    cleanUpdates.priorityScore = Math.max(0, Math.min(100, Math.round(cleanUpdates.priorityScore)));
  }
  try {
    await updateDoc(doc(db, path), cleanUpdates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createLeadRescueNotification(params: {
  tenantId: string;
  recipientId: string;
  title: string;
  message: string;
}): Promise<void> {
  const id = makeId('ntf');
  const path = `tenants/${params.tenantId}/notifications/${id}`;
  try {
    await setDoc(doc(db, path), {
      tenantId: params.tenantId,
      recipientId: params.recipientId,
      category: 'LEAD_RESCUE',
      title: params.title.slice(0, 160),
      message: params.message.slice(0, 500),
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

