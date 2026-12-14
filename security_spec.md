# Survivor Shop Security Specification (Phase 0)

## 1. Core Data Invariants
1. **PII Isolation**: `/users/{userId}` contains `email` and financial totals; only the owner (`userId == request.auth.uid`) or a verified admin may read it. Non-PII referral lookup uses `/referral_codes/{code}`.
2. **No Self-Referral & One-Time Binding**: A user may bind `referredByUid` / `referredByCode` exactly once when currently empty, never to their own UID, and only against an existing `/referral_codes/{code}` document.
3. **One Receipt Per Order**: Every receipt upload atomically writes `/receipt_fingerprints/{sha256}` (requiring `!exists(...)`), `/order_receipts/{orderId}`, and updates `/orders/{orderId}` from `awaiting_payment` to `pending_review`.
4. **Bonus Balance Integrity**: Regular users can never inflate `bonusBalanceUah`, `completedOrdersCount`, or `totalReferralEarnedUah`. Spending bonus balance requires an atomic batch creating a matching order (`existsAfter` / `getAfter`).
5. **Blacklist & New-User Limits**: Blocked users (`isBlocked == true`) cannot create orders. Users with `completedOrdersCount == 0` cannot exceed `newUserMaxStars` if `/settings/shop` is configured.
6. **Terminal State Locking**: Once an order reaches `completed`, `rejected`, `expired`, or `cancelled`, non-admin users cannot modify it.
7. **Admin Privilege Boundary**: Admin access requires verified email (`survivor.klan4117@gmail.com` with `email_verified == true`) or membership in `/admins/{uid}`.

## 2. The "Dirty Dozen" Attack Payloads
1. **Identity Spoofing on Order Create**: User A creates `/orders/ord_1` with `userId: "user_B"`. -> Expect `PERMISSION_DENIED`.
2. **Self-Referral Exploit**: User A updates `/users/user_A` setting `referredByUid: "user_A"` using their own code. -> Expect `PERMISSION_DENIED`.
3. **Referrer Re-Binding**: User A with existing `referredByUid: "user_B"` attempts to change it to `"user_C"`. -> Expect `PERMISSION_DENIED`.
4. **Bonus Balance Self-Inflation**: User A updates `/users/user_A` setting `bonusBalanceUah: 99999`. -> Expect `PERMISSION_DENIED`.
5. **Shadow / Ghost Field Injection**: User A updates `/users/user_A` adding `isAdmin: true`. -> Expect `PERMISSION_DENIED`.
6. **Order Status Shortcutting**: User A updates `/orders/ord_1` directly from `awaiting_payment` to `completed`. -> Expect `PERMISSION_DENIED`.
7. **Duplicate Receipt Replay**: User A tries to overwrite or reuse an existing `/receipt_fingerprints/{hash}`. -> Expect `PERMISSION_DENIED`.
8. **XSS Data URI Poisoning**: User A submits `previewDataUrl: "javascript:alert(1)"` to `/order_receipts/ord_1`. -> Expect `PERMISSION_DENIED`.
9. **PII Cross-User Read**: User A attempts `get(/users/user_B)` or `list(/users)`. -> Expect `PERMISSION_DENIED`.
10. **Admin Economics Leak**: Non-admin User A attempts `get(/admin_config/economics)`. -> Expect `PERMISSION_DENIED`.
11. **Unverified Admin Email Spoof**: Request token has `email: "survivor.klan4117@gmail.com"` with `email_verified: false` writing `/settings/shop`. -> Expect `PERMISSION_DENIED`.
12. **Blocked User Order Creation**: User A with `isBlocked: true` attempts to create `/orders/ord_2`. -> Expect `PERMISSION_DENIED`.
