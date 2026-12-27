# Twiggy Genie Security Specification (Phase 0)

## 1. Data Invariants
1. **Owner-Only PII Isolation**: User profiles (`users/{userId}` containing `email` and `address`), orders (`users/{userId}/orders/{orderId}` containing `deliveryAddress`), and carts (`users/{userId}/cart/{cartId}`) are strictly readable and writable only by the authenticated owner (`request.auth.uid == userId`). No blanket `isSignedIn()` reads or `/users` list queries are permitted.
2. **Verified Write Gate**: All write operations (`create`, `update`, `delete`) require a signed-in user with `request.auth.token.email_verified == true`.
3. **Master Gate Relationship**: Subcollection writes under `users/{userId}/orders/{orderId}` and `users/{userId}/cart/{cartId}` require that the parent profile document `/users/{userId}` exists (`exists(...)`).
4. **Immutable Identity & Audit Fields**: `uid`, `email`, `userId`, `orderId`, `restaurantId`, `restaurantName`, `items`, `subtotal`, `deliveryFee`, `total`, `deliveryAddress`, and `createdAt` cannot be modified after creation.
5. **Server Timestamps**: `createdAt` on create and `updatedAt` on create/update must equal `request.time`.
6. **Terminal Order Locking**: Once an order reaches `DELIVERED` or `CANCELLED`, no further client updates are permitted.
7. **Strict Schema & Bounds**: Every write validates exact keys (`hasAll` + `hasOnly`), field types, enums, numeric ranges, string `.size()` bounds, ID regex (`^[a-zA-Z0-9_\-]+$`), and list bounds (`allergens <= 20`, `items <= 50`) with first-element type checks.
8. **No Delete of Order History**: Users cannot delete persisted orders (audit trail preserved). Users can clear/delete their own `cart/active` document.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Identity Spoofing on Profile Create**: User `alice` writes `users/alice` with `{ "uid": "bob", ... }`. Expected: `PERMISSION_DENIED`.
2. **Cross-User PII Read**: User `alice` attempts `get` on `users/bob`. Expected: `PERMISSION_DENIED`.
3. **Users Collection Scraping**: User `alice` attempts `list` on `/users`. Expected: `PERMISSION_DENIED`.
4. **Unverified Email Write**: User with `email_verified: false` writes `users/alice`. Expected: `PERMISSION_DENIED`.
5. **Shadow / Ghost Field Injection**: User `alice` creates `users/alice` with extra field `{ "isAdmin": true }`. Expected: `PERMISSION_DENIED`.
6. **Email Spoofing on Profile Create**: User `alice@example.com` creates `users/alice` with `{ "email": "admin@twiggy.genie" }`. Expected: `PERMISSION_DENIED`.
7. **Client Timestamp Forgery**: User `alice` creates `users/alice` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`. Expected: `PERMISSION_DENIED`.
8. **ID Poisoning**: User `alice` creates `users/alice/orders/<200-char-invalid-id!@#>` with invalid characters/length. Expected: `PERMISSION_DENIED`.
9. **Orphan Order Write**: User `alice` creates an order when `users/alice` does not exist. Expected: `PERMISSION_DENIED`.
10. **Order Total Tampering (Update)**: User `alice` updates an existing order to change `total` from `450` to `1`. Expected: `PERMISSION_DENIED`.
11. **Terminal State Reopening**: User `alice` updates an order whose status is `DELIVERED` back to `PLACED`. Expected: `PERMISSION_DENIED`.
12. **Unbounded Array / Value Poisoning**: User `alice` updates `users/alice` with `allergens` containing 25 entries or `budget: -500`. Expected: `PERMISSION_DENIED`.
