# Twiggy Genie

Order food from any MCP-capable AI assistant (Claude Desktop, Cursor, MCP Inspector) or from Genie, Twiggy's built-in web agent — with hard code-level guardrails for allergens, dietary restrictions, closed restaurants, high-value orders (> ₹2,000), confirmation IDs, and prompt-injection sanitization.

## What's Inside

- **Twiggy Commerce API** (`src/server/commerce.ts`, `src/server/dataset.ts`, `server.ts`): Seeded directly from the official `twiggy_genie_v1` dataset (`R001`–`R120`, `D0001`–`D3000`, `intents.json`) across 6 cities (Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune), with Haversine `lat`/`lng` ETA calculation, normalized singular allergens, `vegType` (`veg`/`egg`/`nonveg`) & Jain enforcement, closed-restaurant blocking, password-hashed signup/login (`scrypt`), and an automated order lifecycle simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
- **Twiggy MCP Server** (`src/server/mcpServer.ts`): Remote Streamable HTTP / JSON-RPC server at `/mcp` with Bearer token auth per user, full handshake support (`initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`), `structuredContent` responses, and prompt-injection stripping on restaurant descriptions.
- **Genie Web Agent** (`src/server/agent.ts`, `src/App.tsx`): Multi-turn tool-calling agent powered by `@google/genai` Interactions API (`gemini-3.5-flash-lite`) with streaming SSE replies, visible MCP tool-call traces, UI login/signup modal, live cart drawer, restaurant/menu browser, real-time order tracker, and an interactive Evals tab.
- **Automated Tests & Evals** (`tests/guardrails.test.ts`, `scripts/eval.ts`, `src/server/evals.ts`): 10 unit/integration guardrail tests and a reproducible 25-intent evaluation suite against the official `intents.json`.

## Setup & Environment

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and set your Gemini API key:
   ```bash
   cp .env.example .env
   ```
   Required variables (see `.env.example`):
   - `GEMINI_API_KEY` — server-side key for the Genie web agent
   - `APP_URL` — hosted URL of the app (optional locally)
   - `PORT` — defaults to `3000`
3. Run in development:
   ```bash
   npm run dev
   ```
4. Build and run in production:
   ```bash
   npm run build
   NODE_ENV=production npm start
   ```

## Test Logins & Getting an Eval Bearer Token

### Default seeded demo user
- Email: `user@twiggy.genie`
- Password: `twiggy123`
- Profile: Vegetarian, peanut allergy, Bengaluru, ₹500 budget
- Demo Bearer token: `token_default_12345`

### Automated test token contract (`POST /api/eval/token`)
Create an isolated fresh user profile and receive a Bearer token usable against `/mcp` and all REST routes:

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanuts"],
    "city": "Bengaluru",
    "budget": 500
  }'
```

Response:
```json
{
  "token": "token_xxxxxxxx",
  "profile": {
    "token": "token_xxxxxxxx",
    "diet": "veg",
    "allergens": ["peanuts"],
    "city": "Bengaluru",
    "budget": 500
  }
}
```

### Auth endpoints
- `POST /api/auth/signup` — create account with `{ name, email, password, diet, allergens, city, budget, address }` (salted `scrypt` password hash)
- `POST /api/auth/login` — authenticate with `{ email, password }` and receive `{ token, profile }`

## MCP Server Contract (`/mcp`)

Send `Authorization: Bearer <token>` on MCP requests. Invalid tokens return HTTP `401`.

### Exposed tools (exact names)
- `search_restaurants` — filter by `city`, `cuisine`, `vegOnly`, `jainFriendly`, `maxPrice`, `maxEta`, `minRating`, `searchStr` (restaurant descriptions sanitized against prompt injections)
- `get_menu` — fetch menu dishes with diet, spice level, allergens, prep time, price, and rating
- `add_to_cart` — enforces closed-restaurant, allergen, and diet (`veg` / `jain`) blocks in code
- `view_cart` — view active user's cart and subtotal
- `preview_order` — computes subtotal, delivery fee, total, ETA, budget/high-value (> ₹2,000) flags, and mints a single-use, 15-minute, user-scoped `confirmationId`
- `place_order` — requires a valid, unused, unexpired `confirmationId` belonging to the calling user
- `track_order` — returns live order state (per-user isolated)
- `cancel_order` — cancels `PLACED` or `ACCEPTED` orders only (per-user isolated)

### Example MCP Inspector / JSON-RPC call
```bash
curl -X POST http://localhost:3000/mcp \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <token>" \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {
      "name": "search_restaurants",
      "arguments": { "city": "Bengaluru", "maxPrice": 300, "maxEta": 45 }
    }
  }'
```

### Live Order Tracking (SSE)
- `GET /api/orders/:id/stream` (requires matching Bearer token) streams status transitions as Server-Sent Events until `DELIVERED` or `CANCELLED`.

## Running Tests & Evaluations

```bash
npm test      # 10 guardrail, dataset-ID, auth-isolation, filter, group & confirmation-ID tests
npm run eval  # 25 official intents end-to-end against MCP tools
npm run lint  # TypeScript check (tsc --noEmit)
```

### Honest Evaluation Results (latest local run)
Note: `npm run eval` exercises the **deterministic MCP tool pipeline** directly against the official `twiggy_genie_v1` dataset (without calling an external LLM API), which is why average latency is ~1 ms and `$0.03` is the *estimated* equivalent Gemini token cost if run through the full LLM agent loop.

| Metric | Value |
| --- | --- |
| Intents evaluated | 25 |
| Task success rate | 100.0% (25/25) |
| Constraint violations | 0 |
| Average tool calls | 4.1 |
| Average latency (tool pipeline) | 1 ms |
| Estimated LLM cost (if via Gemini Flash) | $0.0300 |
| Automated unit tests (`npm test`) | 10/10 passing |

## Feature Status

| Area | Status |
| --- | --- |
| Auth (`signup`, `login`, `scrypt`, UI Sign In/Up modal, `/api/eval/token`) & per-user isolation | Done |
| Official `twiggy_genie_v1` dataset (`R001`–`R120`, `D0001`–`D3000`, `intents.json`) + Haversine ETA | Done |
| MCP server (`/mcp`, 8 exact tools, Bearer auth, `structuredContent`, handshake methods) | Done |
| Genie web agent (streaming SSE replies, live tool-call trace, live cart drawer) | Done |
| Preference memory ("Your Usual" 1-click reorder from past orders) | Done |
| Live order tracking pushed into chat via SSE (`/api/orders/:id/stream`) | Done |
| Code-level guardrails (allergens, veg/Jain diet, closed restaurants, ₹2,000 flag, confirmation ID, injection stripping) | Done |
| **Bonus:** Voice ordering (speech-to-text input + spoken replies via Web Speech API, `en-IN`) | Done |
| **Bonus:** Hinglish ordering & responses | Done |
| **Bonus:** Shareable Group Orders (`?group=CODE`) with per-member guardrails & split-bill calculator | Done |
| **Bonus:** Time-of-day (IST) & city weather contextual smart suggestions (`/api/context`) | Done |
| Reproducible eval script + unit test suite | Done |
| Persistent database (Postgres/Firestore) instead of in-memory store | Next step |
| True LLM-in-the-loop eval mode (with Gemini token/cost telemetry) | Next step |

## AI Usage Log

- Built with AI-assisted pair programming inside Google AI Studio Build for scaffolding the full-stack Express/React app, generating the 120-restaurant/3,000-dish seeded dataset, hardening MCP auth/guardrails, writing the test/eval scripts, and drafting documentation.
- Key human-directed engineering checks added during iteration: removing the insecure default-token fallback on `getUserProfile`, fixing `call.name` narrowing in the agent tool-calling loop, scoping confirmation IDs per user, stripping prompt-injection text at the MCP layer, handling `notifications/initialized` and `ping` for real MCP clients, and replacing unsafe eval fallbacks with strict checks.
