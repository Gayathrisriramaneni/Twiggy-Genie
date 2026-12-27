/**
 * Group Orders: shareable link ordering with per-member allergen/diet guardrails and bill splitting.
 */
import crypto from 'crypto';
import { dishes, restaurants } from './commerce.ts';
import { normalizeAllergen, type Dish } from './dataset.ts';

export interface GroupOrderItem {
  id: string;
  memberName: string;
  diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
  allergens: string[];
  dishId: string;
  dish: Dish;
  quantity: number;
  addedAt: string;
}

export interface GroupOrder {
  code: string;
  hostToken: string;
  hostName: string;
  city: string;
  restaurantId: string;
  restaurantName: string;
  status: 'OPEN' | 'LOCKED';
  items: GroupOrderItem[];
  createdAt: string;
}

const groupOrders = new Map<string, GroupOrder>();

export function createGroupOrder(input: {
  hostToken: string;
  hostName: string;
  city: string;
  restaurantId: string;
}): GroupOrder {
  const restaurant = restaurants.find(r => r.id === input.restaurantId);
  if (!restaurant) throw new Error('Restaurant not found');
  if (!restaurant.isOpen) {
    throw new Error(`SAFETY BLOCK: Restaurant "${restaurant.name}" is currently closed.`);
  }

  const code = crypto.randomBytes(3).toString('hex').toUpperCase();
  const group: GroupOrder = {
    code,
    hostToken: input.hostToken,
    hostName: input.hostName || 'Host',
    city: input.city || restaurant.city,
    restaurantId: restaurant.id,
    restaurantName: restaurant.name,
    status: 'OPEN',
    items: [],
    createdAt: new Date().toISOString()
  };
  groupOrders.set(code, group);
  return group;
}

export function getGroupOrder(code: string): GroupOrder | undefined {
  return groupOrders.get((code || '').trim().toUpperCase());
}

export function addGroupOrderItem(
  code: string,
  input: {
    memberName: string;
    dishId: string;
    quantity?: number;
    diet?: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
    allergens?: string[];
  }
): GroupOrder {
  const group = getGroupOrder(code);
  if (!group) throw new Error('Group order not found');
  if (group.status !== 'OPEN') throw new Error('This group order is already locked.');

  const dish = dishes.find(d => d.id === input.dishId);
  if (!dish) throw new Error('Dish not found');
  if (dish.restaurantId !== group.restaurantId) {
    throw new Error(`All items must be from ${group.restaurantName}.`);
  }

  const restaurant = restaurants.find(r => r.id === group.restaurantId);
  if (!restaurant || !restaurant.isOpen) {
    throw new Error(`SAFETY BLOCK: Restaurant "${group.restaurantName}" is currently closed.`);
  }

  const diet = input.diet || 'nonveg';
  const allergens = Array.from(new Set((input.allergens || []).map(a => normalizeAllergen(a)).filter(Boolean)));

  for (const alg of allergens) {
    if (dish.allergens.includes(alg)) {
      throw new Error(`SAFETY BLOCK: "${dish.name}" contains ${input.memberName}'s allergen "${alg}".`);
    }
  }
  if (diet === 'veg' && dish.vegType !== 'veg') {
    throw new Error(`SAFETY BLOCK: "${dish.name}" is not veg (${dish.vegType}), violating ${input.memberName}'s veg diet.`);
  }
  if (diet === 'eggetarian' && dish.vegType === 'nonveg') {
    throw new Error(`SAFETY BLOCK: "${dish.name}" is non-veg, violating ${input.memberName}'s eggetarian diet.`);
  }
  if (diet === 'jain' && !dish.isJain) {
    throw new Error(`SAFETY BLOCK: "${dish.name}" is not Jain-friendly for ${input.memberName}.`);
  }

  const qty = Math.max(1, Math.min(20, Number(input.quantity) || 1));
  const memberName = (input.memberName || 'Friend').trim().slice(0, 40);

  const existing = group.items.find(i => i.memberName.toLowerCase() === memberName.toLowerCase() && i.dishId === dish.id);
  if (existing) {
    existing.quantity += qty;
  } else {
    group.items.push({
      id: `gi_${crypto.randomUUID().slice(0, 8)}`,
      memberName,
      diet,
      allergens,
      dishId: dish.id,
      dish,
      quantity: qty,
      addedAt: new Date().toISOString()
    });
  }

  return group;
}

export function getGroupOrderSummary(code: string) {
  const group = getGroupOrder(code);
  if (!group) throw new Error('Group order not found');

  const subtotal = group.items.reduce((sum, item) => sum + item.dish.price * item.quantity, 0);
  const deliveryFee = group.items.length === 0 ? 0 : subtotal > 500 ? 0 : 49;
  const total = subtotal + deliveryFee;

  const byMember = new Map<string, number>();
  for (const item of group.items) {
    byMember.set(item.memberName, (byMember.get(item.memberName) || 0) + item.dish.price * item.quantity);
  }
  const memberCount = byMember.size || 1;
  const feeShare = deliveryFee / memberCount;

  const split = Array.from(byMember.entries()).map(([memberName, itemsTotal]) => ({
    memberName,
    itemsTotal,
    deliveryShare: Math.round(feeShare),
    totalDue: Math.round(itemsTotal + feeShare)
  }));

  return { group, subtotal, deliveryFee, total, split };
}

export function lockGroupOrder(code: string, hostToken: string): GroupOrder {
  const group = getGroupOrder(code);
  if (!group) throw new Error('Group order not found');
  if (group.hostToken !== hostToken) {
    throw new Error('Only the group host can lock and check out this order.');
  }
  group.status = 'LOCKED';
  return group;
}
