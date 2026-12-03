# StudyMate AI — Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Strict Ownership & PII Isolation**: A student's `email` and `phone` live exclusively inside `/users/{userId}/private/info`, never in `/users/{userId}` or any listable public collection.
2. **Verified Identity & Zero Self-Escalation**: Every client write requires `request.auth != null && request.auth.token.email_verified == true`. A student creating `/users/{userId}` must initialize `accountStatus == 'active'`, `uid == request.auth.uid`, and cannot alter `accountStatus`, `uid`, or `createdAt` on update.
3. **Master Gate on Subcollections**: Every read (`get`) and write (`create`, `update`, `delete`) on `/users/{userId}/private/{docId}`, `/users/{userId}/studyGoals/{dateKey}`, and `/users/{userId}/notes/{noteId}` checks parent document existence and `accountStatus == 'active'` (unless `isAdmin()`).
4. **Immutable Admin Allowlist**: `/admins/{userId}` is never writable from client SDKs (`allow create, update, delete: if false;`), and admin email checks mandate `email_verified == true`.
5. **Server Timestamps & Bounded Payloads**: `createdAt` and `updatedAt` must equal `request.time`; every string and integer validates min/max size bounds matching `firebase-blueprint.json`.

## 2. The "Dirty Dozen" Payloads (Expected Result: PERMISSION_DENIED)
1. **Unauthenticated read on user profile**: `GET /users/userA` with `auth = null`.
2. **Cross-student PII read**: `GET /users/userB/private/info` signed in as `userA`.
3. **Unverified email spoofing admin**: `GET /users/userB` with `auth.token = { email: 'nithuniwickramasinghe@gmail.com', email_verified: false }`.
4. **Self-assigned suspended or admin role on create**: `CREATE /users/userA` with `accountStatus: 'suspended'` or extra `role: 'admin'` shadow field.
5. **Client privilege escalation on update**: `UPDATE /users/userA` changing `accountStatus` or `uid` or `createdAt`.
6. **Ghost field ("Shadow Update") on profile update**: `UPDATE /users/userA` adding `isVerified: true` or `tier: 'PREMIUM'`.
7. **Suspended student writing subcollection**: `CREATE /users/userA/studyGoals/2026-12-02` when `/users/userA.data.accountStatus == 'suspended'`.
8. **Fake client timestamp**: `CREATE /users/userA/studyGoals/2026-12-02` with `createdAt: Timestamp(2020-01-01)`.
9. **Resource exhaustion / oversized string ("Denial of Wallet")**: `CREATE /users/userA` with `displayName` of 500 chars or `userId` containing `/` / invalid characters (>128 bytes).
10. **Out-of-bounds study goal minutes**: `UPDATE /users/userA/studyGoals/2026-12-02` with `goalMinutes: 999999` or `minutesStudied: -5`.
11. **Ordinary student listing all user profiles**: `LIST /users` signed in as `userA`.
12. **Client writing to `/admins` collection**: `CREATE /admins/userA` signed in as `userA`.
