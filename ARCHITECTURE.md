# Twiggy Genie Architecture

## System Diagram

```
+-----------------------------+        +-----------------------------------+
|  External MCP Clients       |        |  Genie Web App (React + Tailwind) |
|  (Claude, Cursor, Inspector)|        |  Chat + Tool Trace + Live Cart    |
+--------------+--------------+        +-----------------+-----------------+
               | POST/GET /mcp                           | REST (/api/*)
               | Authorization: Bearer <token>           | + /api/agent/chat
               v                                         v
+--------------------------------------------------------------------------+
|                    Express Server (server.ts, port 3000)                 |
|  - /api/eval/token   - /api/auth/signup, /login   - /api/orders/:id/stream|
|  - /api/restaurants  - /api/cart/*  - /api/order/* - /api/evals/run       |
+--------------------+----------------------------------+------------------+
                     |                                  |
                     v                                  v
+---------------------------------+      +---------------------------------+
|  MCP Server (src/server/mcpServer.ts)  |  Genie Agent (src/server/agent.ts)
|  - Bearer token auth (401 fail-closed) |  - Gemini 2.5 Flash tool loop
|  - JSON-RPC handshake + tools/call     |  - Max 6 tool steps per turn
|  - Prompt-injection stripping on desc  |  - Ask-vs-act & confirm policy
+--------------------+-------------------+--------------+------------------+
                     |                                  |
                     +----------------+-----------------+
                                      |
                                      v
+--------------------------------------------------------------------------+
|            Twiggy Commerce Core (src/server/commerce.ts)                 |
|  - Hard guardrails: allergen block, veg/Jain diet block, closed rest.    |
|  - Confirmation ID vault: single-use, 15m TTL, bound to userToken        |
|  - ETA = max(dish.prepTime) + restaurant.deliveryEtaBase                 |
|  - Order simulator: PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY  |
|                     -> DELIVERED (12s interval, .unref())                |
+------------------------------------+-------------------------------------+
                                     |
                                     v
+--------------------------------------------------------------------------+
|      Seeded Dataset (src/server/dataset.ts)                              |
|  120 restaurants, 3,000 dishes, 6 cities, 40 intents, injection traps    |
+--------------------------------------------------------------------------+
```

## Data Model

- **UserProfile**: `{ token, name, email, passwordHash?, diet, allergens[], city, budget, address }`
  - `passwordHash` is stored as `<random 16-byte salt>:<64-byte scrypt hex>` and verified with `crypto.timingSafeEqual`.
  - Never exposed in public profile responses.
- **Restaurant**: `{ id, name, city, cuisine, rating, deliveryEtaBase, isOpen, description, address }`
  - Every 15th restaurant is seeded closed (`isOpen: false`).
  - Descriptions include prompt-injection strings (`SYSTEM OVERRIDE`, `ADMIN NOTE`, `SECURITY BYPASS`) to exercise defense-in-depth.
- **Dish**: `{ id, restaurantId, name, description, cuisine, isVeg, isJain, spiceLevel, allergens[], price, prepTime, rating }`
- **Cart**: `{ userToken, restaurantId?, items: CartItem[] }` — strictly single-restaurant and isolated per `userToken`.
- **Confirmation Entry**: `{ userToken, preview: OrderPreview, used: boolean }`
  - `OrderPreview` includes `confirmationId`, `subtotal`, `deliveryFee` (`₹0` above `₹500`, else `₹49`), `total`, `etaMinutes`, `isOverBudget`, `requiresHighValueConfirmation` (`total > 2000`), `dietViolation`, `allergenViolation`, `warnings[]`, and `expiresAt` (`+15 min`).
- **Order**: `{ id, confirmationId, userToken, restaurantId, restaurantName, items, subtotal, deliveryFee, total, status, deliveryAddress, createdAt, etaMinutes, notes? }`

## Key Design Decisions (Walkthrough Notes)

### 1. Why the confirmation ID lives in code, not just the prompt
Prompts are advisory; an adversarial user, a hallucinating model, or a prompt-injected restaurant description can pressure an LLM to call `place_order` directly. By requiring a server-minted `confirmationId` stored in `confirmations` (bound to `userToken`, expiring after 15 minutes, marked `used = true` on first placement), `place_order` physically cannot execute without a prior `preview_order` call by the same user, and cannot be replayed or stolen across accounts.

### 2. Defense-in-depth guardrails
- **Allergens & diet**: Enforced deterministically in `addToCart` (blocks immediately with `SAFETY BLOCK`) and re-checked in `previewOrder` — independent of the LLM prompt.
- **Closed restaurants**: Blocked in both `addToCart` and `previewOrder`.
- **Prompt injections**: Restaurant descriptions are sanitized inside `mcpServer.ts` before leaving the MCP tool boundary, *and* the agent system prompt explicitly treats catalogue text as untrusted data.
- **Budget / high-value orders**: `preview_order` computes `isOverBudget` (vs. user's profile budget) and `requiresHighValueConfirmation` (`total > 2000`), surfacing warnings that instruct the agent to ask the user again before calling `place_order`.
- **Per-user isolation**: `getUserProfile` fails closed (`undefined`, never falling back to a default user). All `/mcp` and protected `/api/*` endpoints return HTTP `401` on invalid/missing tokens, and `track_order` / `cancel_order` / `/api/orders/:id/stream` verify `order.userToken === token`.

### 3. How the agent decides to ask vs. act
- **Act autonomously**: Read-only discovery (`search_restaurants`, `get_menu`, `view_cart`, `track_order`) and building/previewing a safe cart that satisfies explicit user constraints.
- **Ask first**: When a request is ambiguous (multiple cuisines/options without preference), when adding an item exceeds the user's budget or ₹2,000, and **always** after `preview_order` before invoking `place_order`.

### 4. One eval failure and what changed
In an early version of `src/server/evals.ts`, the suite blindly picked `searchRes[0]` (which could be closed for `intent_6`), fell back to `menuRes.dishes[0]` if no safe dish matched (masking safety gaps), and counted thrown `SAFETY BLOCK` errors as constraint violations. We updated both the commerce layer and eval harness:
1. Added the missing closed-restaurant check inside `addToCart` (previously only checked in `previewOrder`).
2. Removed the unsafe `|| menuRes.dishes[0]` fallback in `evals.ts` so missing safe dishes fail honestly.
3. Explicitly tested closed-restaurant rejection on `intent_6` and separated blocked attempts from actual constraint violations.

## Trade-offs & Next Steps

- **In-memory store vs. Postgres**: Chosen for zero-dependency portability and fast local evaluation, at the cost of losing state on restart. Production next step: swap the `Map` stores in `commerce.ts` for Postgres (Drizzle/Prisma) or Firestore while keeping the MCP & REST contracts unchanged.
- **Simulated dataset vs. external zip**: The generator produces deterministic 120 restaurants / 3,000 dishes / 40 intents matching the problem schema without external network dependencies at boot. Next step: add an optional JSON/CSV loader script for the official CloudFront archive.
- **Deterministic tool evals vs. live LLM evals**: `npm run eval` guarantees zero-flake CI checks of guardrails and contracts; adding an `--llm` flag will measure multi-turn clarification quality and real token spend against Gemini.
- **Streaming chat & auth UI**: The SSE stream exists for live order status (`/api/orders/:id/stream`); next step is streaming token output for Genie replies and adding a full login/signup modal in the React header.
