# Security Specification — Movies Seniflex Visitor Intelligence

## 1. Data Invariants
1. **Owner-Only Access for Visitor Intelligence & PII**: Only a verified Firebase account matching the bootstrapped owner email (`aronoroy50255@gmail.com`) or listed in `/admins/{uid}` with `email_verified == true` may read, list, create, update, or delete records in `visitors`, `visitorSessions`, `pageViews`, `downloadEvents`, `shareEvents`, `referralEvents`, `visitorActivityLogs`, `blockedIps`, and `admins`.
2. **Public Homepage Sections**: `homepageSections` documents are readable by anyone only when `isActive == true`; writes are strictly restricted to the verified owner admin.
3. **Immutable Ownership & Timestamps**: `ownerUid`, `createdAt`, `visitorId`, `sessionId`, and `blockedByUid` cannot be modified after creation. `createdAt` and `updatedAt` must match `request.time`.
4. **Strict Schema Enforcement**: Every write rejects unknown shadow fields (`hasAll` + `hasOnly` on create; `affectedKeys().hasOnly()` on update) and enforces strict string `.size()`, numeric ranges, enum values, and ID regex (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
5. **No Secret Screen Capture or Exact-Address Claims**: Browser-supported capture notices store only the detection method and timestamp; IP geolocation is approximate only.

## 2. Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated read** of `/visitors/vis-123` (`request.auth == null`).
2. **Email spoofing**: `request.auth.token.email == 'aronoroy50255@gmail.com'` with `email_verified: false` reading `/visitors`.
3. **Non-owner authenticated user** listing `/downloadEvents` or `/blockedIps`.
4. **Self-assigned admin**: Non-owner writing `{ uid: '<attacker>', email: 'attacker@x.com', role: 'super_admin' }` to `/admins/<attacker>`.
5. **Shadow field injection**: Owner creating `/visitors/vis-1` with extra field `isRoot: true`.
6. **ID poisoning**: Creating `/visitors/` with ID containing invalid chars or length > 128 (`"a".repeat(200)`).
7. **Timestamp forgery**: Creating `/visitorSessions/ses-1` with a client-forged past `createdAt` timestamp instead of `serverTimestamp()`.
8. **Type poisoning on update**: Updating `/homepageSections/sec-1` with `sortOrder: "malicious"` or `title: ""`.
9. **Immutable owner tampering**: Updating `/visitors/vis-1` to change `ownerUid` to another UID.
10. **Invalid enum value**: Creating `/downloadEvents/dl-1` with `status: "hacked"`.
11. **Oversized payload**: Creating `/visitorActivityLogs/log-1` with a 5,000-char `summary`.
12. **Reading inactive homepage section anonymously**: Anonymous `get` on `/homepageSections/sec-hidden` where `isActive == false`.
