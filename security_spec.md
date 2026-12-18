# Security Specification — Unified Small Business OS (UBOS)

## 1. Data Invariants
1. **Tenant Isolation**: Every business record under `/tenants/{tenantId}/...` must carry `tenantId == tenantId` and is readable/writable only by active members of `/tenants/{tenantId}/members/{request.auth.uid}`.
2. **Identity Integrity**: User profiles (`/users/{userId}`) and user-tenant indexes (`/userTenants/{key}`) are strictly isolated to the authenticated user unless created atomically during tenant onboarding or owner-authorised employee invitation acceptance.
3. **No Privilege Escalation**: Only the tenant `owner` can create/update member roles or change plan/module settings. Invited employees can only accept a `pending` invitation matching their verified `request.auth.token.email` and exact invited `role`.
4. **Financial Immutability**: Finalised sales cannot be overwritten or deleted; corrections require status transitions (`VOIDED` / `PARTIALLY_RETURNED`) with linked credit notes or reversal events. Ledger entries, stock movements, and audit logs are strictly append-only.
5. **Server-Enforced Plan Limits**: On the Free plan (`planCode == 'free'`), customer creation is blocked at `customerCount >= 100`, catalogue creation at `catalogueCount >= 100`, and staff creation at `staffCount >= 2` (1 owner + 1 staff). Existing records remain readable and exportable.
6. **Temporal Integrity**: Creation and update timestamps (`createdAt`, `updatedAt`, `joinedAt`, `postedAt`, `receivedAt`, `timestamp`) must equal `request.time` (`serverTimestamp()`).

## 2. Dirty Dozen Payloads (Adversarial Checks)
1. **Cross-Tenant Read**: Member of Tenant A requests `GET /tenants/tenantB/customers/cust1` -> `PERMISSION_DENIED`.
2. **Cross-Tenant Write Injection**: Member of Tenant A creates doc at `/tenants/tenantA/customers/c1` with `tenantId: "tenantB"` -> `PERMISSION_DENIED`.
3. **Privilege Escalation (Self-Promote)**: Cashier updates `/tenants/tenantA/members/{uid}` setting `role: "owner"` -> `PERMISSION_DENIED`.
4. **Unverified Email Spoofing**: User with `email_verified == false` attempts to accept an invitation or create a tenant -> `PERMISSION_DENIED`.
5. **Shadow / Ghost Field Injection**: User creates a customer with extra field `isAdminOverride: true` -> `PERMISSION_DENIED` (`hasOnly` check).
6. **Resource Exhaustion ID**: User attempts to write document with 1,500-char document ID -> `PERMISSION_DENIED` (`isValidId` check).
7. **Silent Finalised Invoice Edit**: Cashier updates `grandTotalPaise` on a `FINALISED` sale -> `PERMISSION_DENIED`.
8. **Ledger Tampering**: Manager attempts `update` or `delete` on `/tenants/tenantA/ledgerEntries/e1` -> `PERMISSION_DENIED`.
9. **Audit Log Deletion**: Owner attempts `delete` on `/tenants/tenantA/auditLogs/a1` -> `PERMISSION_DENIED`.
10. **Free Plan Bypass**: Owner on `free` plan with `customerCount == 100` attempts direct `create` on `/tenants/tenantA/customers/c101` -> `PERMISSION_DENIED`.
11. **Blanket List Scraping**: Signed-in non-member calls `list` on `/invitations` without matching `email` -> `PERMISSION_DENIED`.
12. **Client Timestamp Backdating**: User submits `createdAt: "2020-01-01T00:00:00Z"` instead of server `request.time` -> `PERMISSION_DENIED`.
