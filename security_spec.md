# HydroAI Firestore Security Specification

## 1. Data Invariants

1. Users cannot self-assign `role: "admin"` or modify `role` / `is_active` on their own `/users/{userId}` document.
2. PII (`users`, `provider_profiles`, `quote_requests`) is never readable via blanket `isSignedIn()` rules; only the record owner, participating provider, or verified admin may read it.
3. Providers can only create their own profile (`user_id == request.auth.uid`) with `verification_status: "Pending"` and cannot self-verify.
4. Quote requests always start with `status: "New"` owned by `customer_id == request.auth.uid`, and cannot transition once `status == "Declined"` unless updated by an admin.
5. Hydrogeological reference tables (`boreholes`, `fault_lines`, `borehole_evidence`, `platform_settings`) are publicly readable without PII, and writable exclusively by verified administrators.
6. `admin_audit_logs` is append-only for admins; updates and deletes are unconditionally denied.
7. All timestamps (`created_at`, `updated_at`) must equal `request.time`, and `created_at` is immutable after creation.

## 2. Dirty Dozen Attack Payloads (All Must Return PERMISSION_DENIED)

1. Unauthenticated read of `/users/u1`
2. Non-owner reading `/users/u2` (`request.auth.uid == 'u1'`)
3. User self-signup with `{ uid: 'u1', name: 'Attacker', email: 'a@b.com', role: 'admin', is_active: true }`
4. User updating own profile with shadow field `{ isVerified: true }`
5. User changing own `role` from `customer` to `admin`
6. Unverified email (`email_verified: false`) attempting any write on `/quote_requests/q1`
7. Customer creating quote request impersonating another customer (`customer_id: 'other_uid'`)
8. Customer creating quote request already marked `status: 'Quoted'`
9. Provider updating a `Declined` quote request back to `Quoted`
10. Provider self-verifying `verification_status: 'Verified'` on `/provider_profiles/p1`
11. Non-admin creating or deleting a record in `/boreholes/b1`
12. Any user attempting to update or delete an entry in `/admin_audit_logs/l1`
