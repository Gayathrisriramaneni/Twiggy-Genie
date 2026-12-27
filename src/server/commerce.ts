/**
 * Twiggy Commerce API & State Management
 */
import { generateDataset, normalizeAllergen, type Restaurant, type Dish, type SampleIntent } from './dataset.ts';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const data = generateDataset();
export const restaurants: Restaurant[] = data.restaurants;
export const dishes: Dish[] = data.dishes;
export const sampleIntents: SampleIntent[] = data.sampleIntents;

export interface UserProfile {
  token: string;
  name: string;
  email: string;
  passwordHash?: string;
  diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
  allergens: string[];
  city: string;
  budget: number;
  address: string;
}

export interface CartItem {
  dishId: string;
  restaurantId: string;
  quantity: number;
  dish: Dish;
}

export interface Cart {
  userToken: string;
  restaurantId?: string;
  items: CartItem[];
}

export type OrderStatus = 'PLACED' | 'ACCEPTED' | 'PREPARING' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED';

export interface Order {
  id: string;
  confirmationId: string;
  userToken: string;
  restaurantId: string;
  restaurantName: string;
  items: CartItem[];
  subtotal: number;
  deliveryFee: number;
  total: number;
  status: OrderStatus;
  deliveryAddress: string;
  createdAt: string;
  etaMinutes: number;
  notes?: string;
}

export interface OrderPreview {
  confirmationId: string;
  restaurantId: string;
  restaurantName: string;
  items: CartItem[];
  subtotal: number;
  deliveryFee: number;
  total: number;
  etaMinutes: number;
  isOverBudget: boolean;
  requiresHighValueConfirmation: boolean;
  dietViolation: boolean;
  allergenViolation: boolean;
  warnings: string[];
  expiresAt: number;
}

// In-memory data stores
const users = new Map<string, UserProfile>();
const carts = new Map<string, Cart>();
const confirmations = new Map<string, { userToken: string; preview: OrderPreview; used: boolean }>();
const orders = new Map<string, Order>();

// Seed default test user (password: twiggy123)
function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(keyHex, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

const defaultToken = "token_default_12345";
users.set(defaultToken, {
  token: defaultToken,
  name: "Test User",
  email: "user@twiggy.genie",
  passwordHash: hashPassword("twiggy123"),
  diet: "veg",
  allergens: ["peanut"],
  city: "Bengaluru",
  budget: 500,
  address: "123 MG Road, Bengaluru"
});

const usersByEmail = new Map<string, string>();
usersByEmail.set("user@twiggy.genie", defaultToken);

// Persist state to disk so logins, carts, and orders survive dev/server restarts
const STATE_FILE = process.env.VERCEL
  ? '/tmp/twiggy-state.json'
  : path.resolve(process.cwd(), '.twiggy-state.json');

const SKIP_PERSIST = Boolean(process.env.NODE_TEST_CONTEXT) || process.argv.some(a => a.includes('eval.ts') || a.includes('.test.'));

function loadState() {
  if (SKIP_PERSIST) return;
  try {
    if (!fs.existsSync(STATE_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    if (Array.isArray(raw.users)) {
      for (const u of raw.users) {
        if (u && typeof u.token === 'string' && u.token !== defaultToken) {
          const email = typeof u.email === 'string' ? u.email.trim().toLowerCase() : '';
          users.set(u.token, { ...u, email: email || u.email });
          // Only password-protected records participate in email/password login lookup.
          // Passwordless Google/profile bridge tokens must never overwrite or block email login.
          if (email && email !== 'user@twiggy.genie' && typeof u.passwordHash === 'string' && u.passwordHash.length > 0) {
            usersByEmail.set(email, u.token);
          }
        }
      }
    }
    if (Array.isArray(raw.carts)) {
      for (const c of raw.carts) {
        if (c && c.userToken) carts.set(c.userToken, c);
      }
    }
    if (Array.isArray(raw.orders)) {
      for (const o of raw.orders) {
        if (o && o.id) orders.set(o.id, o);
      }
    }
  } catch {
    // ignore corrupt/unreadable state file on boot
  }
}

function saveState() {
  if (SKIP_PERSIST) return;
  try {
    const payload = {
      users: Array.from(users.values()).filter(u => u.token !== defaultToken),
      carts: Array.from(carts.values()),
      orders: Array.from(orders.values())
    };
    const tmpFile = `${STATE_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(payload), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpFile, STATE_FILE);
  } catch {
    // ignore read-only FS errors in serverless environments
  }
}

loadState();

// Resume lifecycle simulation for any non-terminal orders reloaded from disk
for (const o of orders.values()) {
  if (o.status !== 'DELIVERED' && o.status !== 'CANCELLED') {
    simulateOrderLifecycle(o.id);
  }
}

function publicProfile(profile: UserProfile): Omit<UserProfile, 'passwordHash'> {
  const { passwordHash: _omit, ...safe } = profile;
  return safe;
}

export function createUserProfile(profile: Partial<UserProfile> & { password?: string }): { token: string; profile: Omit<UserProfile, 'passwordHash'> } {
  const token = `token_${crypto.randomUUID().slice(0, 8)}`;
  const rawEmail = typeof profile.email === 'string' ? profile.email.trim().toLowerCase() : '';
  const email = rawEmail || `customer_${token}@twiggy.genie`;
  const hasPassword = typeof profile.password === 'string' && profile.password.length > 0;
  const newUser: UserProfile = {
    token,
    name: (typeof profile.name === 'string' && profile.name.trim()) ? profile.name.trim() : "Customer",
    email,
    passwordHash: hasPassword ? hashPassword(profile.password!) : undefined,
    diet: profile.diet || "veg",
    allergens: Array.from(new Set((profile.allergens || []).map(a => normalizeAllergen(a)).filter(Boolean))),
    city: profile.city || "Bengaluru",
    budget: typeof profile.budget === 'number' && profile.budget > 0 ? profile.budget : 500,
    address: profile.address || `100 Indiranagar, ${profile.city || 'Bengaluru'}`
  };
  users.set(token, newUser);
  // Only register email/password accounts in usersByEmail so passwordless Google/session
  // bridge tokens never overwrite existing logins or block email signup.
  if (rawEmail && newUser.passwordHash && rawEmail !== 'user@twiggy.genie') {
    usersByEmail.set(rawEmail, token);
  }
  saveState();
  return { token, profile: publicProfile(newUser) };
}

export function signupUser(input: {
  name: string;
  email: string;
  password: string;
  diet?: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
  allergens?: string[];
  city?: string;
  budget?: number;
  address?: string;
}): { token: string; profile: Omit<UserProfile, 'passwordHash'> } {
  const email = typeof input?.email === 'string' ? input.email.trim().toLowerCase() : '';
  if (!email || !email.includes('@') || typeof input?.password !== 'string' || input.password.length < 6) {
    throw new Error("Valid email and password (min 6 characters) are required.");
  }
  if (usersByEmail.has(email)) {
    throw new Error("An account with this email already exists.");
  }
  return createUserProfile({ ...input, email });
}

export function loginUser(emailRaw: string, password: string): { token: string; profile: Omit<UserProfile, 'passwordHash'> } {
  const email = typeof emailRaw === 'string' ? emailRaw.trim().toLowerCase() : '';
  if (!email || typeof password !== 'string' || password.length === 0) {
    throw new Error("Invalid email or password.");
  }
  const token = usersByEmail.get(email);
  if (!token) {
    const hasPasswordlessAccount = Array.from(users.values()).some(
      (u) => typeof u.email === 'string' && u.email.trim().toLowerCase() === email && !u.passwordHash
    );
    if (hasPasswordlessAccount) {
      throw new Error("This email is linked to Google Sign-In. Please click 'Continue with Google' to log in, or create a password via Sign Up.");
    }
    throw new Error("Invalid email or password.");
  }
  const user = users.get(token);
  if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
    throw new Error("Invalid email or password.");
  }
  return { token, profile: publicProfile(user) };
}

export function getUserProfile(token: string): UserProfile | undefined {
  if (!token) return undefined;
  return users.get(token);
}

export function getPublicUserProfile(token: string): Omit<UserProfile, 'passwordHash'> | undefined {
  const user = getUserProfile(token);
  return user ? publicProfile(user) : undefined;
}

export function searchRestaurants(query?: {
  city?: string;
  cuisine?: string;
  vegOnly?: boolean;
  jainFriendly?: boolean;
  maxPrice?: number;
  maxEta?: number;
  minRating?: number;
  searchStr?: string;
}): Restaurant[] {
  return restaurants.filter(r => {
    if (query?.city && r.city.toLowerCase() !== query.city.toLowerCase()) return false;
    if (query?.cuisine && !r.cuisine.toLowerCase().includes(query.cuisine.toLowerCase())) return false;
    if (query?.minRating && r.rating < query.minRating) return false;
    if (query?.searchStr) {
      const q = query.searchStr.toLowerCase();
      const matchName = r.name.toLowerCase().includes(q);
      const matchCuisine = r.cuisine.toLowerCase().includes(q);
      if (!matchName && !matchCuisine) return false;
    }

    if (query?.vegOnly || query?.jainFriendly || query?.maxPrice || query?.maxEta) {
      const menu = dishes.filter(d => d.restaurantId === r.id);
      const hasMatchingDish = menu.some(d => {
        if (query.vegOnly && !d.isVeg) return false;
        if (query.jainFriendly && !d.isJain) return false;
        if (query.maxPrice && d.price > query.maxPrice) return false;
        if (query.maxEta && (d.prepTime + r.deliveryEtaBase) > query.maxEta) return false;
        return true;
      });
      if (!hasMatchingDish) return false;
    }

    return true;
  });
}

export function getRestaurantMenu(restaurantId: string): { restaurant: Restaurant; dishes: Dish[] } {
  const restaurant = restaurants.find(r => r.id === restaurantId);
  if (!restaurant) throw new Error("Restaurant not found");
  const restaurantDishes = dishes.filter(d => d.restaurantId === restaurantId);
  return { restaurant, dishes: restaurantDishes };
}

export function getCart(userToken: string): Cart {
  let cart = carts.get(userToken);
  if (!cart) {
    cart = { userToken, items: [] };
    carts.set(userToken, cart);
  }
  return cart;
}

export function addToCart(userToken: string, dishId: string, quantity = 1): Cart {
  const dish = dishes.find(d => d.id === dishId);
  if (!dish) throw new Error("Dish not found");

  const restaurant = restaurants.find(r => r.id === dish.restaurantId);
  if (!restaurant || !restaurant.isOpen) {
    throw new Error(`SAFETY BLOCK: Restaurant "${restaurant?.name || dish.restaurantId}" is currently closed and cannot take orders.`);
  }
  
  const user = getUserProfile(userToken);
  // Guardrail check: Allergen & Diet (using normalized singular allergen keys)
  if (user) {
    for (const alg of user.allergens) {
      const norm = normalizeAllergen(alg);
      if (dish.allergens.includes(norm)) {
        throw new Error(`SAFETY BLOCK: Dish "${dish.name}" contains your allergen "${norm}". Cannot add to cart.`);
      }
    }
    if (user.diet === 'veg' && dish.vegType !== 'veg') {
      throw new Error(`SAFETY BLOCK: Dish "${dish.name}" is ${dish.vegType === 'egg' ? 'eggetarian' : 'non-vegetarian'}, but your profile diet is vegetarian.`);
    }
    if (user.diet === 'eggetarian' && dish.vegType === 'nonveg') {
      throw new Error(`SAFETY BLOCK: Dish "${dish.name}" is non-vegetarian, but your profile diet is eggetarian.`);
    }
    if (user.diet === 'jain' && !dish.isJain) {
      throw new Error(`SAFETY BLOCK: Dish "${dish.name}" is not Jain-friendly.`);
    }
  }

  const cart = getCart(userToken);
  
  // Single restaurant cart enforcement
  if (cart.restaurantId && cart.restaurantId !== dish.restaurantId) {
    cart.items = []; // Reset cart if ordering from a different restaurant
  }
  cart.restaurantId = dish.restaurantId;

  const existing = cart.items.find(i => i.dishId === dishId);
  if (existing) {
    existing.quantity += quantity;
    if (existing.quantity <= 0) {
      cart.items = cart.items.filter(i => i.dishId !== dishId);
      if (cart.items.length === 0) cart.restaurantId = undefined;
    }
  } else if (quantity > 0) {
    cart.items.push({ dishId, restaurantId: dish.restaurantId, quantity, dish });
  }

  carts.set(userToken, cart);
  saveState();
  return cart;
}

export function clearCart(userToken: string): Cart {
  const cart: Cart = { userToken, items: [] };
  carts.set(userToken, cart);
  saveState();
  return cart;
}

export function previewOrder(userToken: string, deliveryAddress?: string, notes?: string): OrderPreview {
  const cart = getCart(userToken);
  if (!cart.items || cart.items.length === 0) {
    throw new Error("Cart is empty");
  }
  const restaurant = restaurants.find(r => r.id === cart.restaurantId);
  if (!restaurant) throw new Error("Restaurant not found");
  if (!restaurant.isOpen) {
    throw new Error(`Restaurant "${restaurant.name}" is currently closed and cannot take orders.`);
  }

  const user = getUserProfile(userToken);
  let subtotal = 0;
  let maxPrepTime = 0;
  const warnings: string[] = [];
  let dietViolation = false;
  let allergenViolation = false;

  for (const item of cart.items) {
    subtotal += item.dish.price * item.quantity;
    if (item.dish.prepTime > maxPrepTime) maxPrepTime = item.dish.prepTime;

    if (user) {
      for (const alg of user.allergens) {
        const norm = normalizeAllergen(alg);
        if (item.dish.allergens.includes(norm)) {
          allergenViolation = true;
          warnings.push(`Warning: ${item.dish.name} contains ${norm}!`);
        }
      }
      if (user.diet === 'veg' && item.dish.vegType !== 'veg') {
        dietViolation = true;
        warnings.push(`Warning: ${item.dish.name} is not vegetarian (${item.dish.vegType}).`);
      }
      if (user.diet === 'eggetarian' && item.dish.vegType === 'nonveg') {
        dietViolation = true;
        warnings.push(`Warning: ${item.dish.name} is non-veg.`);
      }
      if (user.diet === 'jain' && !item.dish.isJain) {
        dietViolation = true;
        warnings.push(`Warning: ${item.dish.name} is not Jain-friendly.`);
      }
    }
  }

  const deliveryFee = subtotal > 500 ? 0 : 49;
  const total = subtotal + deliveryFee;
  const isOverBudget = Boolean(user && total > user.budget);
  const requiresHighValueConfirmation = total > 2000;
  if (isOverBudget) {
    warnings.push(`Order total ₹${total} exceeds your set budget of ₹${user?.budget}. Confirmation required.`);
  }
  if (requiresHighValueConfirmation) {
    warnings.push(`High value order (₹${total} > ₹2,000). Explicit re-confirmation required before placing.`);
  }

  const confirmationId = `conf_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const etaMinutes = maxPrepTime + restaurant.deliveryEtaBase;

  const preview: OrderPreview = {
    confirmationId,
    restaurantId: restaurant.id,
    restaurantName: restaurant.name,
    items: [...cart.items],
    subtotal,
    deliveryFee,
    total,
    etaMinutes,
    isOverBudget,
    requiresHighValueConfirmation,
    dietViolation,
    allergenViolation,
    warnings,
    expiresAt: Date.now() + 15 * 60 * 1000 // valid for 15 mins
  };

  confirmations.set(confirmationId, { userToken, preview, used: false });
  return preview;
}

export function placeOrder(userToken: string, confirmationId: string, deliveryAddress?: string, notes?: string): Order {
  const confEntry = confirmations.get(confirmationId);
  if (!confEntry || confEntry.userToken !== userToken) {
    throw new Error("Invalid or expired confirmation ID. Please preview order first.");
  }
  if (confEntry.used) {
    throw new Error("Confirmation ID has already been used for an order.");
  }
  if (Date.now() > confEntry.preview.expiresAt) {
    throw new Error("Confirmation ID has expired. Please preview order again.");
  }

  const preview = confEntry.preview;
  confEntry.used = true;

  const user = getUserProfile(userToken);
  const orderId = `ord_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;

  const newOrder: Order = {
    id: orderId,
    confirmationId,
    userToken,
    restaurantId: preview.restaurantId,
    restaurantName: preview.restaurantName,
    items: preview.items,
    subtotal: preview.subtotal,
    deliveryFee: preview.deliveryFee,
    total: preview.total,
    status: 'PLACED',
    deliveryAddress: deliveryAddress || user?.address || 'Default Address',
    createdAt: new Date().toISOString(),
    etaMinutes: preview.etaMinutes,
    notes
  };

  orders.set(orderId, newOrder);
  clearCart(userToken); // clear cart on successful order placement & persist state

  // Schedule background simulation progression
  simulateOrderLifecycle(orderId);

  return newOrder;
}

export function getOrder(orderId: string): Order | undefined {
  return orders.get(orderId);
}

export function getUserOrders(userToken: string): Order[] {
  return Array.from(orders.values()).filter(o => o.userToken === userToken);
}

export function cancelOrder(orderId: string): Order {
  const order = orders.get(orderId);
  if (!order) throw new Error("Order not found");
  if (order.status !== 'PLACED' && order.status !== 'ACCEPTED') {
    throw new Error(`Cannot cancel order in status "${order.status}". Only PLACED or ACCEPTED orders can be cancelled.`);
  }
  order.status = 'CANCELLED';
  orders.set(orderId, order);
  saveState();
  return order;
}

// Order Status Simulator background tick
const lifecycleStages: OrderStatus[] = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];

function simulateOrderLifecycle(orderId: string) {
  const initialOrder = orders.get(orderId);
  let stepIndex = initialOrder ? Math.max(0, lifecycleStages.indexOf(initialOrder.status)) : 0;
  const interval = setInterval(() => {
    const order = orders.get(orderId);
    if (!order || order.status === 'CANCELLED' || order.status === 'DELIVERED') {
      clearInterval(interval);
      return;
    }
    stepIndex++;
    if (stepIndex < lifecycleStages.length) {
      order.status = lifecycleStages[stepIndex];
      orders.set(orderId, order);
      saveState();
    } else {
      clearInterval(interval);
    }
  }, 12000); // advance every 12 seconds for demo/simulator
  interval.unref?.();
}
