import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import { handleFirestoreError, OperationType } from '../firestoreErrors';

// Validation constants synchronized verbatim with firebase-blueprint.json & firestore.rules
export const ID_PATTERN = /^[a-zA-Z0-9_\-]+$/;
export const ALLOWED_DIETS = ['veg', 'jain', 'eggetarian', 'nonveg'] as const;
export const ALLOWED_CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'] as const;
export const ALLOWED_ORDER_STATUSES = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
] as const;

export type DietType = (typeof ALLOWED_DIETS)[number];
export type CityType = (typeof ALLOWED_CITIES)[number];
export type OrderStatus = (typeof ALLOWED_ORDER_STATUSES)[number];

const MAX_NAME = 120;
const MAX_EMAIL = 254;
const MAX_ADDRESS = 300;
const MAX_RESTAURANT_NAME = 160;
const MAX_ALLERGENS = 20;
const MAX_ALLERGEN_LEN = 64;
const MAX_ITEMS = 50;

export interface FirestoreUserProfile {
  uid: string;
  name: string;
  email: string;
  diet: DietType;
  allergens: string[];
  city: CityType;
  budget: number;
  address: string;
}

function sanitizeDiet(val: unknown): DietType {
  return ALLOWED_DIETS.includes(val as DietType) ? (val as DietType) : 'veg';
}

function sanitizeCity(val: unknown): CityType {
  return ALLOWED_CITIES.includes(val as CityType) ? (val as CityType) : 'Bengaluru';
}

function sanitizeAllergens(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .map((a) => String(a || '').trim().toLowerCase().slice(0, MAX_ALLERGEN_LEN))
    .filter((a) => a.length > 0)
    .slice(0, MAX_ALLERGENS);
}

function sanitizeBudget(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 500;
  return Math.min(50000, Math.max(50, Math.round(n)));
}

function clampStr(val: unknown, fallback: string, maxLen: number): string {
  const s = String(val ?? '').trim();
  const out = s.length > 0 ? s : fallback;
  return out.slice(0, maxLen);
}

function isValidDocId(id: string): boolean {
  return id.length >= 1 && id.length <= 128 && ID_PATTERN.test(id);
}

export function isTerminalStatus(status: string): boolean {
  return status === 'DELIVERED' || status === 'CANCELLED';
}

function canTransitionStatus(prevStatus: string, nextStatus: string): boolean {
  if (prevStatus === 'PLACED') {
    return ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'].includes(nextStatus);
  }
  if (prevStatus === 'ACCEPTED') {
    return ['ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'].includes(nextStatus);
  }
  if (prevStatus === 'PREPARING') {
    return ['PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(nextStatus);
  }
  if (prevStatus === 'OUT_FOR_DELIVERY') {
    return ['OUT_FOR_DELIVERY', 'DELIVERED'].includes(nextStatus);
  }
  return false;
}

export async function ensureUserProfile(
  user: User,
  defaults?: Partial<{
    diet: string;
    allergens: string[];
    city: string;
    budget: number;
    address: string;
  }>
): Promise<FirestoreUserProfile> {
  if (!isValidDocId(user.uid)) {
    throw new Error('Invalid user UID format.');
  }
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);

  let existingSnap;
  try {
    existingSnap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (existingSnap.exists()) {
    const data = existingSnap.data();
    return {
      uid: user.uid,
      name: clampStr(data.name, user.displayName || 'Twiggy User', MAX_NAME),
      email: clampStr(data.email, user.email || '', MAX_EMAIL),
      diet: sanitizeDiet(data.diet),
      allergens: sanitizeAllergens(data.allergens),
      city: sanitizeCity(data.city),
      budget: sanitizeBudget(data.budget),
      address: clampStr(data.address, `100 MG Road, ${sanitizeCity(data.city)}`, MAX_ADDRESS),
    };
  }

  const city = sanitizeCity(defaults?.city);
  const profile: FirestoreUserProfile = {
    uid: user.uid,
    name: clampStr(user.displayName || user.email?.split('@')[0], 'Twiggy User', MAX_NAME),
    email: clampStr(user.email, '', MAX_EMAIL),
    diet: sanitizeDiet(defaults?.diet),
    allergens: sanitizeAllergens(defaults?.allergens ?? ['peanut']),
    city,
    budget: sanitizeBudget(defaults?.budget ?? 500),
    address: clampStr(defaults?.address, `100 MG Road, ${city}`, MAX_ADDRESS),
  };

  try {
    await setDoc(ref, {
      ...profile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return profile;
}

export async function updateUserProfileInFirestore(
  uid: string,
  updates: Partial<Pick<FirestoreUserProfile, 'name' | 'diet' | 'allergens' | 'city' | 'budget' | 'address'>>
): Promise<void> {
  if (!isValidDocId(uid)) return;
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (updates.name !== undefined) payload.name = clampStr(updates.name, 'Twiggy User', MAX_NAME);
  if (updates.diet !== undefined) payload.diet = sanitizeDiet(updates.diet);
  if (updates.allergens !== undefined) payload.allergens = sanitizeAllergens(updates.allergens);
  if (updates.city !== undefined) payload.city = sanitizeCity(updates.city);
  if (updates.budget !== undefined) payload.budget = sanitizeBudget(updates.budget);
  if (updates.address !== undefined) payload.address = clampStr(updates.address, '100 MG Road, Bengaluru', MAX_ADDRESS);

  try {
    await updateDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveOrderToFirestore(uid: string, order: any): Promise<string | null> {
  const orderId = String(order?.id || '').trim();
  if (!isValidDocId(uid) || !isValidDocId(orderId)) return null;

  const rawItems = Array.isArray(order?.items) ? order.items : [];
  if (rawItems.length === 0) return null;

  const items = rawItems.slice(0, MAX_ITEMS).map((item: any) => ({
    dishId: clampStr(item?.dish?.id || item?.dishId, 'D0001', 64),
    name: clampStr(item?.dish?.name || item?.name, 'Dish', 160),
    price: Math.max(0, Math.min(100000, Number(item?.dish?.price ?? item?.price ?? 0) || 0)),
    quantity: Math.max(1, Math.min(99, Math.round(Number(item?.quantity ?? 1) || 1))),
  }));

  const subtotal = Math.max(0, Math.min(100000, Number(order?.subtotal ?? items.reduce((s: number, i: any) => s + i.price * i.quantity, 0)) || 0));
  const deliveryFee = Math.max(0, Math.min(1000, Number(order?.deliveryFee ?? 0) || 0));
  const total = Math.max(subtotal, Math.min(101000, Number(order?.total ?? subtotal + deliveryFee) || subtotal + deliveryFee));
  const restaurantId = clampStr(order?.restaurantId, 'R001', 64).replace(/[^a-zA-Z0-9_\-]/g, '') || 'R001';
  const restaurantName = clampStr(order?.restaurantName, 'Restaurant', MAX_RESTAURANT_NAME);
  const deliveryAddress = clampStr(order?.deliveryAddress, '100 MG Road, Bengaluru', MAX_ADDRESS);
  const etaMinutes = Math.max(0, Math.min(180, Math.round(Number(order?.etaMinutes ?? 30) || 30)));

  const path = `users/${uid}/orders/${orderId}`;
  const ref = doc(db, 'users', uid, 'orders', orderId);

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const existingStatus = existingSnap.data()?.status;
      return typeof existingStatus === 'string' ? existingStatus : 'PLACED';
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  try {
    await setDoc(ref, {
      orderId,
      userId: uid,
      restaurantId,
      restaurantName,
      items,
      subtotal,
      deliveryFee,
      total,
      status: 'PLACED',
      deliveryAddress,
      etaMinutes,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return 'PLACED';
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateOrderStatusInFirestore(
  uid: string,
  orderId: string,
  prevStatus: string,
  nextStatus: string,
  etaMinutes: number
): Promise<void> {
  if (!isValidDocId(uid) || !isValidDocId(orderId)) return;
  if (isTerminalStatus(prevStatus)) return;
  if (prevStatus === nextStatus) return;
  if (!ALLOWED_ORDER_STATUSES.includes(nextStatus as OrderStatus)) return;
  if (!canTransitionStatus(prevStatus, nextStatus)) return;

  const path = `users/${uid}/orders/${orderId}`;
  const ref = doc(db, 'users', uid, 'orders', orderId);
  const clampedEta = Math.max(0, Math.min(180, Math.round(Number(etaMinutes ?? 0) || 0)));

  try {
    await updateDoc(ref, {
      status: nextStatus,
      etaMinutes: clampedEta,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function loadUserOrdersFromFirestore(uid: string): Promise<any[]> {
  if (!isValidDocId(uid)) return [];
  const path = `users/${uid}/orders`;
  try {
    const q = query(
      collection(db, 'users', uid, 'orders'),
      where('userId', '==', uid),
      limit(50)
    );
    const snap = await getDocs(q);
    const rows = snap.docs.map((d) => {
      const data = d.data();
      const createdAtMs =
        typeof data.createdAt?.toMillis === 'function'
          ? data.createdAt.toMillis()
          : Date.now();
      return {
        id: data.orderId || d.id,
        restaurantId: data.restaurantId,
        restaurantName: data.restaurantName,
        items: Array.isArray(data.items)
          ? data.items.map((item: any) => ({
              dish: {
                id: item.dishId,
                name: item.name,
                price: item.price,
              },
              quantity: item.quantity,
            }))
          : [],
        subtotal: data.subtotal,
        deliveryFee: data.deliveryFee,
        total: data.total,
        status: data.status,
        deliveryAddress: data.deliveryAddress,
        etaMinutes: data.etaMinutes,
        createdAt: createdAtMs,
        source: 'firestore',
      };
    });
    return rows.sort((a, b) => Number(b.createdAt) - Number(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCartToFirestore(uid: string, cart: any): Promise<void> {
  if (!isValidDocId(uid)) return;
  const path = `users/${uid}/cart/active`;
  const ref = doc(db, 'users', uid, 'cart', 'active');
  const rawItems = Array.isArray(cart?.items) ? cart.items : [];

  if (rawItems.length === 0) {
    try {
      await deleteDoc(ref);
    } catch {
      // ignore missing cart doc on delete
    }
    return;
  }

  const items = rawItems.slice(0, MAX_ITEMS).map((item: any) => ({
    dishId: clampStr(item?.dish?.id || item?.dishId, 'D0001', 64),
    name: clampStr(item?.dish?.name || item?.name, 'Dish', 160),
    price: Math.max(0, Math.min(100000, Number(item?.dish?.price ?? item?.price ?? 0) || 0)),
    quantity: Math.max(1, Math.min(99, Math.round(Number(item?.quantity ?? 1) || 1))),
  }));
  const restaurantId = clampStr(cart?.restaurantId || rawItems[0]?.dish?.restaurantId, '', 64)
    .replace(/[^a-zA-Z0-9_\-]/g, '');

  try {
    await setDoc(ref, {
      userId: uid,
      restaurantId,
      items,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadCartFromFirestore(uid: string): Promise<any | null> {
  if (!isValidDocId(uid)) return null;
  const path = `users/${uid}/cart/active`;
  const ref = doc(db, 'users', uid, 'cart', 'active');
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const data = snap.data();
    const items = Array.isArray(data.items)
      ? data.items.map((item: any) => ({
          dish: {
            id: item.dishId,
            name: item.name,
            price: item.price,
            restaurantId: data.restaurantId,
          },
          quantity: item.quantity,
        }))
      : [];
    return {
      restaurantId: data.restaurantId || '',
      items,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}
