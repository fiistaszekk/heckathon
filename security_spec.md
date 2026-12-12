# GFI India Smart Protein Tracker — Security Specification

## 1. Data Invariants
1. **Identity & Role Integrity**: No user may self-assign `lead_analyst` role on `/users/{uid}` unless they match the bootstrapped verified admin email (`purnima4.lakkoju@gmail.com`). Users cannot mutate their own `role` or `uid` after creation.
2. **Verified Status Gate**: Only a verified `lead_analyst` (Admin) may transition a SKU into `verified_available` or `confirmed_withdrawn`, or delete a SKU. Researchers may create drafts and edit non-withdrawn records into `needs_review` or `broader_candidate`.
3. **Terminal State Lock**: Once a SKU reaches `confirmed_withdrawn`, non-admin researchers cannot modify or reopen it.
4. **Immutable Audit Trail**: Entries in `/skus/{skuId}/auditLogs/{logId}` must bind `skuId`, `actorUid == request.auth.uid`, and `timestamp == request.time`, and may never be updated or deleted.
5. **Temporal & Schema Integrity**: Every document enforces strict `keys().hasAll(...)` and `keys().hasOnly(...)`, bounded string lengths and array sizes, and server-enforced `request.time` timestamps.

## 2. Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Read/Write**: Unauthenticated `get` or `list` on `/skus` or `/users`.
2. **Self-Assigned Admin Escalation**: Non-admin creating `/users/{uid}` with `{ role: "lead_analyst" }`.
3. **Role Mutation Attack**: Researcher updating `/users/{uid}` with `{ role: "lead_analyst" }`.
4. **Shadow Field Injection on SKU**: Creating `/skus/{id}` with an undocumented `"ghostAdminFlag": true` key.
5. **Identity Spoofing on SKU Create**: Creating `/skus/{id}` with `createdBy` set to another user's UID.
6. **Researcher Bypassing Verification**: Researcher creating or updating `/skus/{id}` directly to `verificationStatus: "verified_available"`.
7. **Terminal Withdrawal Tampering**: Researcher attempting to update a `confirmed_withdrawn` SKU back to `needs_review`.
8. **Timestamp Forgery**: Creating a SKU with a backdated client `createdAt` instead of `request.time`.
9. **ID Poisoning**: Creating `/skus/invalid$id!with/slashes` or >128 char ID.
10. **Array Exhaustion ("Denial of Wallet")**: Submitting 50+ strings in `claims` or `channels`.
11. **PII / Profile Cross-Read**: Non-admin user reading another user's `/users/{otherUid}` document.
12. **Audit Log Tampering**: Any user attempting to `update` or `delete` `/skus/{skuId}/auditLogs/{logId}`.
