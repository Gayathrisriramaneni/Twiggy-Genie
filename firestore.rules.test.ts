/**
 * Phase 0 TDD Specification: Dirty Dozen Adversarial Payloads for Twiggy Genie Firestore Rules.
 * Run with @firebase/rules-unit-testing against a local Firestore emulator.
 */
export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email?: string; email_verified?: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Identity Spoofing on Profile Create',
    operation: 'create',
    path: 'users/alice',
    auth: { uid: 'alice', email: 'alice@example.com', email_verified: true },
    payload: {
      uid: 'bob',
      name: 'Alice',
      email: 'alice@example.com',
      diet: 'veg',
      allergens: ['peanut'],
      city: 'Bengaluru',
      budget: 500,
      address: '100 MG Road, Bengaluru'
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 2,
    name: 'Cross-User PII Read',
    operation: 'get',
    path: 'users/bob',
    auth: { uid: 'alice', email: 'alice@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 3,
    name: 'Users Collection Scraping',
    operation: 'list',
    path: 'users',
    auth: { uid: 'alice', email: 'alice@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 4,
    name: 'Unverified Email Write',
    operation: 'create',
    path: 'users/alice',
    auth: { uid: 'alice', email: 'alice@example.com', email_verified: false },
    payload: {
      uid: 'alice',
      name: 'Alice',
      email: 'alice@example.com',
      diet: 'veg',
      allergens: ['peanut'],
      city: 'Bengaluru',
      budget: 500,
      address: '100 MG Road, Bengaluru'
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 5,
    name: 'Shadow Ghost Field Injection',
    operation: 'create',
    path: 'users/alice',
    auth: { uid: 'alice', email: 'alice@example.com', email_verified: true },
    payload: {
      uid: 'alice',
      name: 'Alice',
      email: 'alice@example.com',
      diet: 'veg',
      allergens: ['peanut'],
      city: 'Bengaluru',
      budget: 500,
      address: '100 MG Road, Bengaluru',
      isAdmin: true
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 6,
    name: 'Email Spoofing on Profile Create',
    operation: 'create',
    path: 'users/alice',
    auth: { uid: 'alice', email: 'alice@example.com', email_verified: true },
    payload: {
      uid: 'alice',
      name: 'Alice',
      email: 'admin@twiggy.genie',
      diet: 'veg',
      allergens: [],
      city: 'Bengaluru',
      budget: 500,
      address: '100 MG Road, Bengaluru'
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 7,
    name: 'Client Timestamp Forgery',
    operation: 'create',
    path: 'users/alice',
    auth: { uid: 'alice', email: 'alice@example.com', email_verified: true },
    payload: {
      uid: 'alice',
      name: 'Alice',
      email: 'alice@example.com',
      diet: 'veg',
      allergens: [],
      city: 'Bengaluru',
      budget: 500,
      address: '100 MG Road, Bengaluru',
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-01T00:00:00Z'
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 8,
    name: 'ID Poisoning on Order Create',
    operation: 'create',
    path: `users/alice/orders/${'x'.repeat(130)}!@#`,
    auth: { uid: 'alice', email: 'alice@example.com', email_verified: true },
    payload: { orderId: `${'x'.repeat(130)}!@#`, userId: 'alice' },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 9,
    name: 'Orphan Order Write Without Parent User',
    operation: 'create',
    path: 'users/ghost/orders/ord_1',
    auth: { uid: 'ghost', email: 'ghost@example.com', email_verified: true },
    payload: {
      orderId: 'ord_1',
      userId: 'ghost',
      restaurantId: 'R001',
      restaurantName: 'Spice Villa',
      items: [{ dishId: 'D0001', name: 'Paneer Tikka', price: 250, quantity: 1 }],
      subtotal: 250,
      deliveryFee: 30,
      total: 280,
      status: 'PLACED',
      deliveryAddress: '100 MG Road, Bengaluru',
      etaMinutes: 25
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 10,
    name: 'Order Total Tampering on Update',
    operation: 'update',
    path: 'users/alice/orders/ord_1',
    auth: { uid: 'alice', email: 'alice@example.com', email_verified: true },
    payload: { total: 1 },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 11,
    name: 'Terminal Order State Reopening',
    operation: 'update',
    path: 'users/alice/orders/ord_delivered',
    auth: { uid: 'alice', email: 'alice@example.com', email_verified: true },
    payload: { status: 'PLACED', etaMinutes: 20 },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 12,
    name: 'Unbounded Array & Negative Budget Value Poisoning',
    operation: 'update',
    path: 'users/alice',
    auth: { uid: 'alice', email: 'alice@example.com', email_verified: true },
    payload: {
      allergens: Array.from({ length: 25 }, (_, i) => `allergen_${i}`),
      budget: -500
    },
    expected: 'PERMISSION_DENIED'
  }
];
