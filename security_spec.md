# Security Specification — ABI-KeyGen Firestore Rules

## 1. Data Invariants
1. Only authenticated users with `email_verified == true` and an allowlisted admin identity (`AdliAbi30@gmail.com` / `adliabi30@gmail.com` or an existing `/admins/{uid}` document) may read or write `apiKeys` and `auditLogs`.
2. Every `apiKeys` and `auditLogs` document must bind `ownerUid == request.auth.uid` on creation and preserve `ownerUid` immutably on update.
3. No raw API key secret is ever permitted; `keyHash` must be a 64-character lowercase SHA-256 hex digest (`^[a-f0-9]{64}$`).
4. `serverCreatedAt` and `serverUpdatedAt` must equal `request.time`; `serverCreatedAt` is immutable after creation.
5. `auditLogs` are strictly append-only (`update` and `delete` are denied).
6. Revoked keys (`revokedAt != null`) are locked against policy edits, rotations, or re-activation; active keys cannot be deleted until revoked.

## 2. Adversarial Test Payloads ("Dirty Dozen")
1. Unauthenticated read on `/apiKeys/key_123` -> PERMISSION_DENIED
2. Non-admin authenticated user with `email_verified: true` reading `/apiKeys` -> PERMISSION_DENIED
3. Spoofed admin email with `email_verified: false` creating `/apiKeys/key_123` -> PERMISSION_DENIED
4. Creating `/apiKeys/key_123` with `ownerUid` belonging to another UID -> PERMISSION_DENIED
5. Shadow field injection (`isAdminOverride: true`) in `/apiKeys/key_123` -> PERMISSION_DENIED
6. Oversized document ID (`'a'.repeat(300)`) -> PERMISSION_DENIED
7. Invalid `keyHash` (raw secret instead of 64-char hex) -> PERMISSION_DENIED
8. Client-spoofed `serverCreatedAt` not equal to `request.time` -> PERMISSION_DENIED
9. Invalid scope (`'super:root'`) in `scopes` array -> PERMISSION_DENIED
10. Modifying immutable `environment` or `ownerUid` during update -> PERMISSION_DENIED
11. Updating policy fields after `revokedAt` is already set -> PERMISSION_DENIED
12. Updating or deleting an `/auditLogs/{eventId}` record -> PERMISSION_DENIED
