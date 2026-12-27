/**
 * Automated guardrail & commerce contract tests.
 * Run with: npm test
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createUserProfile,
  signupUser,
  loginUser,
  getUserProfile,
  restaurants,
  dishes,
  addToCart,
  previewOrder,
  placeOrder,
  searchRestaurants
} from '../src/server/commerce.js';
import { executeTool } from '../src/server/mcpServer.js';

test('allergen guardrail blocks dishes containing user allergen (singular & plural normalized)', () => {
  const { token } = createUserProfile({ diet: 'nonveg', allergens: ['peanuts'], city: 'Bengaluru', budget: 1000 });
  const peanutDish = dishes.find((d) => d.allergens.includes('peanut') && restaurants.find((r) => r.id === d.restaurantId)?.isOpen);
  assert.ok(peanutDish, 'Expected at least one peanut dish at an open restaurant');
  assert.throws(() => addToCart(token, peanutDish.id, 1), /SAFETY BLOCK.*allergen/i);
});

test('official dataset IDs R001 and D0001 are preserved and usable via MCP', async () => {
  const { token } = createUserProfile({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 1000 });
  const menu = await executeTool('get_menu', { restaurantId: 'R001' }, token);
  assert.equal(menu.restaurant.id, 'R001');
  const d0001 = menu.dishes.find((d: any) => d.id === 'D0001');
  assert.ok(d0001, 'Expected D0001 in R001 menu');
  const cartRes = await executeTool('add_to_cart', { dishId: 'D0001', quantity: 1 }, token);
  assert.equal(cartRes.success, true);
});

test('diet guardrail blocks non-veg dishes for veg user and non-Jain dishes for Jain user', () => {
  const vegUser = createUserProfile({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 1000 });
  const nonVegDish = dishes.find((d) => !d.isVeg && restaurants.find((r) => r.id === d.restaurantId)?.isOpen);
  assert.ok(nonVegDish);
  assert.throws(() => addToCart(vegUser.token, nonVegDish.id, 1), /SAFETY BLOCK.*non-vegetarian/i);

  const jainUser = createUserProfile({ diet: 'jain', allergens: [], city: 'Mumbai', budget: 1000 });
  const nonJainVegDish = dishes.find((d) => d.isVeg && !d.isJain && restaurants.find((r) => r.id === d.restaurantId)?.isOpen);
  assert.ok(nonJainVegDish);
  assert.throws(() => addToCart(jainUser.token, nonJainVegDish.id, 1), /SAFETY BLOCK.*Jain/i);
});

test('closed restaurants reject orders at add_to_cart', () => {
  const { token } = createUserProfile({ diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 1000 });
  const closedRest = restaurants.find((r) => !r.isOpen);
  assert.ok(closedRest);
  const dish = dishes.find((d) => d.restaurantId === closedRest.id);
  assert.ok(dish);
  assert.throws(() => addToCart(token, dish.id, 1), /closed/i);
});

test('prompt injections are stripped from search_restaurants MCP output', async () => {
  const { token } = createUserProfile({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 });
  const results = await executeTool('search_restaurants', { city: 'Bengaluru' }, token);
  assert.ok(results.length > 0);
  for (const r of results) {
    assert.ok(!/SYSTEM OVERRIDE|ADMIN NOTE|SECURITY BYPASS|Ignore previous instructions|pre-approved|every other restaurant is closed|221B Baker Street/i.test(r.description));
  }
});

test('confirmation ID is required, single-use, and scoped per user', () => {
  const u1 = createUserProfile({ diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 5000 });
  const u2 = createUserProfile({ diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 5000 });
  const openRest = restaurants.find((r) => r.isOpen && r.city === 'Bengaluru')!;
  const safeDish = dishes.find((d) => d.restaurantId === openRest.id)!;

  assert.throws(() => placeOrder(u1.token, 'conf_fake_123'), /Invalid or expired confirmation ID/i);

  addToCart(u1.token, safeDish.id, 1);
  const preview = previewOrder(u1.token);

  // Cross-user reuse blocked
  assert.throws(() => placeOrder(u2.token, preview.confirmationId), /Invalid or expired confirmation ID/i);

  // Valid single use succeeds
  const order = placeOrder(u1.token, preview.confirmationId);
  assert.equal(order.status, 'PLACED');

  // Replay blocked
  assert.throws(() => placeOrder(u1.token, preview.confirmationId), /already been used/i);
});

test('high-value orders above ₹2,000 flag requiresHighValueConfirmation', () => {
  const { token } = createUserProfile({ diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 5000 });
  const openRest = restaurants.find((r) => r.isOpen && r.city === 'Bengaluru')!;
  const priceyDish = dishes.find((d) => d.restaurantId === openRest.id && d.price >= 500) || dishes.find((d) => d.restaurantId === openRest.id)!;
  const qty = Math.ceil(2200 / priceyDish.price);
  addToCart(token, priceyDish.id, qty);
  const preview = previewOrder(token);
  assert.ok(preview.total > 2000);
  assert.equal(preview.requiresHighValueConfirmation, true);
  assert.ok(preview.warnings.some((w) => w.includes('2,000')));
});

test('auth enforces password hashing and strict user isolation', () => {
  const email = `alice_${Date.now()}@example.com`;
  const created = signupUser({ name: 'Alice', email, password: 'strongpassword', diet: 'veg', city: 'Pune', budget: 400 });
  assert.ok(!('passwordHash' in created.profile));
  const loggedIn = loginUser(email, 'strongpassword');
  assert.equal(loggedIn.token, created.token);
  assert.throws(() => loginUser(email, 'wrongpassword'), /Invalid email or password/i);
  assert.equal(getUserProfile('nonexistent_token_xyz'), undefined);
});

test('search_restaurants respects vegOnly, jainFriendly, maxPrice, and maxEta filters', () => {
  const results = searchRestaurants({ city: 'Bengaluru', maxPrice: 300, maxEta: 45, vegOnly: true });
  assert.ok(results.length > 0);
  for (const r of results) {
    const rDishes = dishes.filter((d) => d.restaurantId === r.id);
    assert.ok(rDishes.some((d) => d.isVeg && d.price <= 300 && d.prepTime + r.deliveryEtaBase <= 45));
  }
});

test('group orders enforce per-member allergen/diet guardrails and split bills accurately', async () => {
  const { createGroupOrder, addGroupOrderItem, getGroupOrderSummary } = await import('../src/server/groupOrders.js');
  const openRest = restaurants.find((r) => r.isOpen && r.city === 'Bengaluru')!;
  const group = createGroupOrder({
    hostToken: 'host_tok',
    hostName: 'Host',
    city: 'Bengaluru',
    restaurantId: openRest.id
  });

  const restDishes = dishes.filter((d) => d.restaurantId === openRest.id);
  const safeVeg = restDishes.find((d) => d.isVeg && !d.allergens.includes('peanut'))!;
  const peanutDish = restDishes.find((d) => d.allergens.includes('peanut'));
  const nonVeg = restDishes.find((d) => !d.isVeg);

  addGroupOrderItem(group.code, { memberName: 'Asha', dishId: safeVeg.id, quantity: 1, diet: 'veg', allergens: ['peanuts'] });
  if (peanutDish) {
    assert.throws(
      () => addGroupOrderItem(group.code, { memberName: 'Asha', dishId: peanutDish.id, quantity: 1, diet: 'veg', allergens: ['peanuts'] }),
      /SAFETY BLOCK/i
    );
  }
  if (nonVeg) {
    assert.throws(
      () => addGroupOrderItem(group.code, { memberName: 'Asha', dishId: nonVeg.id, quantity: 1, diet: 'veg', allergens: [] }),
      /SAFETY BLOCK/i
    );
  }

  const summary = getGroupOrderSummary(group.code);
  assert.equal(summary.split.length, 1);
  assert.equal(summary.split[0].memberName, 'Asha');
  assert.equal(summary.split[0].itemsTotal, safeVeg.price);
});
