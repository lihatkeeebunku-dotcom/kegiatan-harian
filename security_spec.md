# Security Specification — Jaga Harian Firestore

## 1. Data Invariants
- Every document under `/users/{userId}` and its subcollections (`/tasks`, `/places`) is strictly private to the authenticated, email-verified user whose `request.auth.uid == userId`.
- `ownerId` is immutable and must always equal `userId` and `request.auth.uid`.
- Every document ID path variable matches `^[a-zA-Z0-9_\-]+$` and `<= 128` characters.
- `createdAt` and `updatedAt` are server timestamps (`request.time`). `createdAt` is immutable on update.
- All strings have explicit `.size()` upper bounds; `subTasks` and `widgets` arrays are bounded (`<= 20` and `<= 10`).
- No PII (`email`, `phone`) is stored in Firestore; progress photos remain strictly local on-device.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. Unauthenticated read of `/users/alice/tasks/t1`.
2. Verified user `bob` reading `/users/alice` or `/users/alice/tasks/t1`.
3. User `alice` with `email_verified: false` creating `/users/alice/tasks/t1`.
4. Creating a task with spoofed `ownerId: "bob"` under `/users/alice/tasks/t1`.
5. Creating a task with a shadow/ghost field (`"isAdmin": true`).
6. Creating a task with invalid `priority: 9` (outside `[1,2,3,4]`).
7. Creating a task with a 5,000-character `title` (exceeds 200 char limit).
8. Creating a task with `subTasks` containing 25 elements (exceeds 20 max).
9. Creating a task with a spoofed client timestamp (`createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`).
10. Updating a task to change immutable `ownerId` or `createdAt`.
11. Creating a saved place with invalid `radiusMeters: 99999` (outside `[50, 2000]`) or invalid `lat: 200`.
12. Listing `/users/alice/tasks` as `bob` (query enforcer must deny non-owners).
