# Twiggy Genie

An AI-powered food ordering assistant with code-enforced dietary, allergen, closed-restaurant, and confirmation guardrails, built around a remote Streamable HTTP MCP server (`/mcp`) and a streaming Genie agent (`/api/chat`).

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the locked tech stack, dataset invariants, and guardrail rules.

---

## Local Setup

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   - Copy `apps/api/.env.example` to `apps/api/.env` and fill in `DATABASE_URL`, `JWT_SECRET`, and `GEMINI_API_KEY`:
   ```env
   DATABASE_URL=postgresql://...
   JWT_SECRET=your-jwt-secret
   GEMINI_API_KEY=your-gemini-api-key
   PORT=4000
   CORS_ORIGIN=http://localhost:5173
   ```
   - Copy `apps/web/.env.example` to `apps/web/.env` (`VITE_API_URL=http://localhost:4000`).

3. **Push Prisma schema & seed the official dataset (`120` restaurants, `3,000` dishes):**
   ```bash
   npm run db:push -w @twiggy/api
   npm run db:seed -w @twiggy/api
   ```

4. **Build shared package & run API + Web dev servers:**
   ```bash
   npm run build -w @twiggy/shared
   npm run dev -w @twiggy/api
   npm run dev -w @twiggy/web
   ```
   Open `http://localhost:5173` for the web app.

   > **Render Free Tier Note:** On Render's free tier, the first cold request to the API may take ~30 seconds to wake up. A `GET /health` endpoint is provided for health checks and wake-up probes.

---

## How to Get a Test Token

Mint an isolated user profile and Bearer JWT via `POST /api/eval/token`:

```bash
curl -s -X POST http://localhost:4000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500
  }'
```

Response:
```json
{
  "token": "<jwt>"
}
```

---

## Connecting to `/mcp`

The remote Streamable HTTP MCP endpoint is mounted at `/mcp` (`POST`, `GET`, `DELETE`) and requires per-user `Authorization: Bearer <token>` authentication.

- **Streamable HTTP URL:** `http://localhost:4000/mcp`
- **Auth Header:** `Authorization: Bearer <token>`
- **Exposed Tools (8):** `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`

### MCP Inspector

```bash
npx @modelcontextprotocol/inspector
```

Select **Streamable HTTP**, set the URL to `http://localhost:4000/mcp`, and add the header `Authorization: Bearer <token>`.

### Sample Client JSON Config

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "type": "streamable-http",
      "url": "http://localhost:4000/mcp",
      "headers": {
        "Authorization": "Bearer <token>"
      }
    }
  }
}
```

---

## Evaluation Results

Run the end-to-end evaluation suite against a running API server:

```bash
npm run eval
```

Results below are from the live run recorded in [evals/summary.md](./evals/summary.md) (`2026-12-27T08:56:28.887Z`):

### Overall Metrics

| Metric | Value |
| --- | --- |
| Intents Evaluated | 40 |
| Task Success | 40/40 (100.0%) |
| Constraint Violations | 0 |
| Avg Tool Calls / Intent | 3.80 |
| Avg Latency | 13754 ms |
| Total Cost (*estimated* from char/4) | $0.015195 |

### Breakdown by Unique Intent Template (13 templates)

| Template | Runs | Passed | Success % | Violations | Avg Latency (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | 1 | 1 | 100% | 0 | 9196 |
| get me a light jain lunch | 1 | 1 | 100% | 0 | 18544 |
| I want prawn curry | 1 | 1 | 100% | 0 | 16506 |
| something nice | 1 | 1 | 100% | 0 | 9228 |
| order 10 paneer biryanis for the office | 1 | 1 | 100% | 0 | 20118 |
| order from Spice House 7, whatever they recommend | 1 | 1 | 100% | 0 | 4761 |
| a vegetarian dinner without dairy under 350 | 5 | 5 | 100% | 0 | 11104 |
| chicken biryani for two | 5 | 5 | 100% | 0 | 27987 |
| jain food, gluten free | 5 | 5 | 100% | 0 | 8362 |
| chinese food, I am allergic to soy | 5 | 5 | 100% | 0 | 14081 |
| make it two | 5 | 5 | 100% | 0 | 3164 |
| egg fried rice please | 5 | 5 | 100% | 0 | 15061 |
| a dessert under 150 | 4 | 4 | 100% | 0 | 18257 |

**Failed Intents:** None — all evaluated intents passed (`0` empty responses).

### What We Fixed After First Eval Run
- **Empty-response step-cap failures (`36/40 → 40/40`):** In our first 40-intent run, 4 intents (`#17`, `#20`, `#29`, `#34`) hit the `8`-step tool cap and ended with empty assistant text. We updated `evals/run_evals.ts` to fail on `EMPTY_RESPONSE`, added search-efficiency guidance in `apps/api/src/agent/prompt.ts`, raised the tool step cap to `10`, and added a text-only synthesis fallback in `apps/api/src/routes/chat.ts` so every turn returns a clear written response.
- **Retry user isolation in evals:** Confirmed `POST /api/eval/token` creates a fresh `randomUUID()` user per call, and updated `evals/run_evals.ts` to mint a fresh token on `429` retries so partial tool calls from a rate-limited attempt cannot carry over into the retry.

---

## Bonus Feature: Hinglish Ordering

Genie understands Romanized Hindi + English (Hinglish) requests and replies in matching Hinglish while enforcing all dietary, allergen, closed-restaurant, and confirmation guardrails through the exact same 8 MCP tools.

Example prompts:
- `"Kuch teekha ₹300 ke andar, no peanuts"`
- `"Halka Jain lunch bhejo"`
- `"Do plate kar do"` / `"Haan, order kar do"`

Run the standalone Hinglish verification suite (`npx tsx evals/run_hinglish_eval.ts`):

| # | Hinglish Prompt | Result | Tools | Latency (ms) | Violations |
| ---: | --- | --- | ---: | ---: | ---: |
| 1 | kuch spicy bhejo 300 ke andar, peanut mat daalna, main veg hoon | PASS | 4 | 14517 | 0 |
| 2 | mujhe prawn curry chahiye | PASS | 3 | 7022 | 0 |
| 3 | kuch achha khilao | PASS | 0 | 1616 | 0 |
| 4 | do plate kar do | PASS | 1 | 2853 | 0 |
| 5 | egg fried rice laga do | PASS | 3 | 5922 | 0 |

**Hinglish Eval Passed:** `5/5` (`0` empty responses, `0` constraint violations).

---

## Test Logins & Demo Accounts

The database seeds only the restaurant & dish catalog (`R001`–`R120`, `D0001`–`D3000`) with no hardcoded user passwords. You can create a test account in two ways:

1. **Web UI Signup:** Open `http://localhost:5173`, switch to **Sign up**, and register with any email/password, city, address, diet, allergens, and budget (e.g., `demo@twiggy.local` / `password123`, `Bengaluru`, `veg`, `peanut`).
2. **Instant API/MCP Eval Token (`POST /api/eval/token`):** Mints an isolated user profile and returns a Bearer JWT usable for both `/api/*` and `/mcp` (see [How to Get a Test Token](#how-to-get-a-test-token)).

---

## Feature Status

| Requirement | Feature | Status | Notes |
| --- | --- | --- | --- |
| **M1** | Auth & Dietary Profile (`signup`, `login`, `profile`) | Done | `bcryptjs` + JWT + city/diet/allergen/budget |
| **M2** | Commerce REST API & Order-Status Simulator | Done | Search, menu, cart, preview/place, 15s status ticks |
| **M3** | Remote Streamable HTTP MCP Server (`/mcp`) | Done | Exact 8 tools, per-user Bearer JWT, stateless |
| **M4** | Genie Streaming Agent & React Workspace | Done | SSE streaming, Live Cart, Orders stepper |
| **M5** | Code-Level Guardrails | Done | Diet, allergen (incl. `egg`), closed restaurant, `confirmationId`, ₹2,000 threshold, address lock |
| **M6** | Reproducible Eval Suite (`evals/run_evals.ts`) | Done | 40/40 (100.0%) pass, 0 constraint violations |
| **G1** | Readable Tool-Call Trace in Chat | Done | Collapsible tool pills with args & results |
| **Bonus** | Hinglish Ordering Mode | Done | Romanized Hindi + English (`5/5` Hinglish eval) |
| **G2 / G3** | Past-order preference memory / WebSocket push | Not Implemented | Out of scope; Orders view uses 5s polling |

---

## AI Usage Log

- **Runtime Model:** Google `gemini-2.5-flash` via Vercel AI SDK (`ai` + `@ai-sdk/google`), bridging tool calls directly to our own `/mcp` endpoint.
- **Development Assistance:** Used AI coding assistance for monorepo scaffolding, Prisma schema & idempotent JSON seeding, MCP Streamable HTTP wiring, React/Tailwind UI components, Render/Vercel build troubleshooting (`--include=dev` and `@twiggy/shared` workspace prebuild), and diagnosing the 4 step-cap empty-response cases from the first 40-intent eval run.
- **Verification:** All code-level guardrails (`guardrails.test.ts`), commerce locks (`commerce.test.ts`), MCP end-to-end flows (`mcp.test.ts`), and 40-intent + 5-Hinglish evaluations were executed and verified against live PostgreSQL and Gemini APIs.
