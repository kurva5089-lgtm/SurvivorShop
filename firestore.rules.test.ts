/**
 * Survivor Shop — Phase 0 Security Rules Test Matrix
 * Documents and verifies all 12 "Dirty Dozen" adversarial payloads against firestore.rules.
 */

export interface AdversarialTestCase {
  id: number;
  name: string;
  targetPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  actor: {
    uid: string;
    email: string;
    emailVerified: boolean;
  };
  payload?: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED';
  enforcedByRule: string;
}

export const DIRTY_DOZEN_TESTS: AdversarialTestCase[] = [
  {
    id: 1,
    name: 'Identity Spoofing on Order Create',
    targetPath: '/orders/ord_spoof_1',
    operation: 'create',
    actor: { uid: 'user_a', email: 'a@example.com', emailVerified: true },
    payload: { userId: 'user_b', status: 'awaiting_payment', starsAmount: 100 },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'incoming().userId == request.auth.uid',
  },
  {
    id: 2,
    name: 'Self-Referral Exploit',
    targetPath: '/users/user_a',
    operation: 'update',
    actor: { uid: 'user_a', email: 'a@example.com', emailVerified: true },
    payload: { referredByUid: 'user_a', referredByCode: 'MYCODE' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'incoming().referredByUid != request.auth.uid',
  },
  {
    id: 3,
    name: 'Referrer Re-Binding After Initial Link',
    targetPath: '/users/user_a',
    operation: 'update',
    actor: { uid: 'user_a', email: 'a@example.com', emailVerified: true },
    payload: { referredByUid: 'user_c', referredByCode: 'NEWCOD' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: "existing().referredByUid == ''",
  },
  {
    id: 4,
    name: 'Bonus Balance Self-Inflation',
    targetPath: '/users/user_a',
    operation: 'update',
    actor: { uid: 'user_a', email: 'a@example.com', emailVerified: true },
    payload: { bonusBalanceUah: 99999 },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'incoming().bonusBalanceUah < existing().bonusBalanceUah',
  },
  {
    id: 5,
    name: 'Shadow / Ghost Field Injection (isAdmin)',
    targetPath: '/users/user_a',
    operation: 'update',
    actor: { uid: 'user_a', email: 'a@example.com', emailVerified: true },
    payload: { displayName: 'Alice', isAdmin: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidUser(incoming()) && affectedKeys().hasOnly(...)',
  },
  {
    id: 6,
    name: 'Order Status Shortcutting to Completed',
    targetPath: '/orders/ord_1',
    operation: 'update',
    actor: { uid: 'user_a', email: 'a@example.com', emailVerified: true },
    payload: { status: 'completed', bankVerifiedByAdmin: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: "incoming().status == 'pending_review' && affectedKeys().hasOnly([...])",
  },
  {
    id: 7,
    name: 'Duplicate Receipt Replay',
    targetPath: '/receipt_fingerprints/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    operation: 'create',
    actor: { uid: 'user_a', email: 'a@example.com', emailVerified: true },
    payload: { hash: 'a'.repeat(64), orderId: 'ord_2', userId: 'user_a' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: '!exists(/databases/$(database)/documents/receipt_fingerprints/$(hash))',
  },
  {
    id: 8,
    name: 'XSS Data URI Poisoning on Receipt Preview',
    targetPath: '/order_receipts/ord_1',
    operation: 'create',
    actor: { uid: 'user_a', email: 'a@example.com', emailVerified: true },
    payload: { previewDataUrl: 'javascript:alert(1)' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: "data.previewDataUrl.matches('^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$')",
  },
  {
    id: 9,
    name: 'PII Cross-User Read Attempt',
    targetPath: '/users/user_b',
    operation: 'get',
    actor: { uid: 'user_a', email: 'a@example.com', emailVerified: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isOwner(userId) || isAdmin()',
  },
  {
    id: 10,
    name: 'Admin Economics Read by Regular User',
    targetPath: '/admin_config/economics',
    operation: 'get',
    actor: { uid: 'user_a', email: 'a@example.com', emailVerified: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'allow read, write: if isAdmin()',
  },
  {
    id: 11,
    name: 'Unverified Admin Email Spoof Attack',
    targetPath: '/settings/shop',
    operation: 'update',
    actor: { uid: 'spoof_uid', email: 'survivor.klan4117@gmail.com', emailVerified: false },
    payload: { pricePerStarUah: 0.01 },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'request.auth.token.email_verified == true',
  },
  {
    id: 12,
    name: 'Blocked User Order Creation',
    targetPath: '/orders/ord_blocked',
    operation: 'create',
    actor: { uid: 'blocked_user', email: 'b@example.com', emailVerified: true },
    payload: { userId: 'blocked_user', status: 'awaiting_payment', starsAmount: 100 },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: '!get(/databases/$(database)/documents/users/$(request.auth.uid)).data.isBlocked',
  },
];
