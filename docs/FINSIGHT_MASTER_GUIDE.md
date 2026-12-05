# FinSight — Complete Technical & Financial Master Guide

> **How to use this document (for Humans & LLMs like ChatGPT / Claude / Gemini):**
> This file is a complete, ground-truth reference for **FinSight**—covering its **financial domain logic**, **software architecture**, **AI/agent design**, **AWS deployment**, **real production issues & fixes**, and **known limitations / hardening roadmap**.
>
> **Instructions if you are an LLM reading this as context:**
> - Treat this document as the canonical description of FinSight's actual implementation as verified in the repository.
> - Do **not** invent features, live integrations, or metrics not described here. Clearly distinguish between:
>   1. **Implemented & live** components (FastAPI, Next.js 14, PostgreSQL + `pgvector`, Redis, LangGraph, `Decimal` math engines, Caddy HTTPS on AWS EC2),
>   2. **Graceful fallback / reference adapters** (LLM template synthesis when no LLM key is set, calibrated local Jev evaluator when `JEV_API_KEY` is mocked, reference financial/market datasets in `research_tools.py`, `Asset.metadata_json` prices for watchlist scans), and
>   3. **Pending hardening backlog** (JWT token-type separation/revocation, least-privilege DB roles across all routers, non-root backend containers, rate limits, live market/SEC feeds, backups/CI-CD).
> - Adapt explanations to what the user asks: plain-language intuition, financial math proofs, backend/distributed systems deep-dives, or recruiter/interview practice.

---

## 1. Executive Summary & Core Philosophy

**FinSight** is an AI-powered financial research, deterministic portfolio analytics, scenario simulation, and investment education platform.

### The Two Core Problems FinSight Solves
1. **Financial Hallucination in Generative AI:** Standard LLMs predict text tokens rather than executing exact arithmetic. If asked to compute IRR, compound interest, or portfolio weights, LLMs frequently produce plausible-looking but mathematically wrong numbers.
2. **Regulatory & Advisory Liability:** In regulated finance, crossing from *"educational explanation"* into *"personalized actionable investment advice"* (e.g., *"Buy 60% NVDA and sell your bonds"*) creates legal and compliance risk.

### Architectural Mantra
> **LLMs Reason and Synthesize ⟷ Jev Evaluates and Validates ⟷ Deterministic Code Computes ⟷ Humans Decide**

| Layer | Responsibility | Technology / Module |
| :--- | :--- | :--- |
| **Reasoning & Narrative Synthesis** | Formulates research summaries and explains financial concepts | OpenAI / Gemini via `httpx` ([`core/llm.py`](../apps/api/app/core/llm.py)), with deterministic Markdown fallback |
| **Structured Judgment (System One)** | Classifies discrete risk, evidence, and advisory-intent states with calibrated confidence & probabilities | TypeSafe AI / Jev ([`jev/client.py`](../apps/api/app/jev/client.py), [`jev/evaluators.py`](../apps/api/app/jev/evaluators.py)) |
| **Deterministic Financial Math** | Computes valuations, allocations, HHI, XIRR, fee drag, and inflation-adjusted compounding | Python `Decimal` engine ([`finance/engine.py`](../apps/api/app/finance/engine.py), [`finance/simulation.py`](../apps/api/app/finance/simulation.py)) |
| **Orchestration & Guardrails** | Enforces bounded loops, timeouts, tool budgets, and durable state transitions | LangGraph `StateGraph` ([`agents/graph.py`](../apps/api/app/agents/graph.py)) |
| **Regulatory Boundary (V1)** | Informational & educational only — no broker execution, no asset custody, no real-money transfers | Compliance Audit Packager ([`domains/compliance/service.py`](../apps/api/app/domains/compliance/service.py)) |

---

## 2. System Architecture & Tech Stack

```mermaid
graph TD
    User([Investor / Learner]) -->|HTTPS 443| Caddy[Caddy Reverse Proxy]
    Caddy -->|/*| Web[Next.js 14 Frontend :3000]
    Caddy -->|/api/*, /health*, /docs| API[FastAPI Backend :8000]

    API -->|SQLAlchemy Async| PG[(PostgreSQL 16 + pgvector :5432)]
    API -->|Pub/Sub + Broker| Redis[(Redis 7 :6379)]
    API -->|SSE Replay-Then-Subscribe| Caddy

    Redis --> Worker[Celery Worker]
    Redis -.->|Scheduled - paused on EC2| Beat[Celery Beat]
    Worker -->|SQLAlchemy Sync / NullPool| PG

    API -->|In-process BackgroundTasks| Graph[LangGraph Research Engine]
    Graph -->|Synthesis| LLM[OpenAI / Gemini API or Template Fallback]
    Graph -->|Typed Judgments| Jev[TypeSafe Jev System One or Calibrated Fallback]
    Graph -->|Events| Redis
```

### Stack Summary
- **Frontend (`apps/web`)**: Next.js `14.2.5` (App Router, `output: "standalone"`), React 18, TypeScript, Tailwind CSS `3.4.4`, TanStack React Query `5.51.1`, Lucide Icons.
- **Backend (`apps/api`)**: Python `3.12`, FastAPI `0.111+`, Uvicorn, Pydantic v2 / `pydantic-settings`, SQLAlchemy `2.0` (`asyncpg` for FastAPI async requests, `psycopg` / `psycopg2` for Alembic & Celery), Alembic migrations (`0001`–`0004`).
- **Database**: PostgreSQL `16` with `pgvector`, `uuid-ossp`, and `pgcrypto` extensions (27 public tables including `alembic_version`).
- **Cache, Messaging & Workers**: Redis `7-alpine`, Celery `5.4+`.
- **Reverse Proxy & Hosting**: Caddy `2-alpine` on AWS EC2 (`t3.small`, Ubuntu 24.04 LTS, `ap-southeast-2`), public domain `https://finsight-demo.duckdns.org` with automatic Let's Encrypt TLS.

### Repository Layout
```text
FinSight/
├── apps/
│   ├── api/
│   │   ├── Dockerfile                 # Python 3.12-slim; runs `alembic upgrade head && uvicorn ...`
│   │   ├── requirements.txt
│   │   └── app/
│   │       ├── agents/                # LangGraph StateGraph, state guardrails, Redis event publisher
│   │       ├── api/                   # Central /api/v1 router & auth/health dependencies
│   │       ├── core/                  # Settings, logging, LLM client (OpenAI/Gemini), JWT & PBKDF2
│   │       ├── db/                    # SQLAlchemy models, async/sync sessions, Alembic migrations 0001-0004
│   │       ├── domains/               # Modular monolith domains (users, profiles, goals, portfolios, research, simulations, learning, watchlists, compliance)
│   │       ├── finance/               # Pure Decimal financial math, rounding, and multi-scenario simulator
│   │       ├── jev/                   # Question registry, System One HTTP client + fallback, confidence routing
│   │       ├── tools/                 # Research tools (currently reference financial/market/news adapters)
│   │       └── workers/               # Celery app, Beat schedules, and async-safe worker tasks
│   └── web/
│       ├── Dockerfile                 # Multi-stage Next.js standalone build with NEXT_PUBLIC_* build args
│       ├── app/                       # Landing page, /login, /signup, and /app/* authenticated workspaces
│       ├── components/                # AuthContext, Three-panel Research UI (Plan, Report, Evidence)
│       └── lib/                       # Typed API client helpers & getApiBase()
├── infrastructure/
│   ├── compose/
│   │   ├── docker-compose.prod.yml    # 7-service production Compose (incl. Caddy)
│   │   └── docker-compose.ec2.yml     # EC2 override (worker concurrency=1, web env reset, Caddy ports)
│   ├── deployment/                    # Caddyfile, ec2-setup.sh, .env.prod.example, aws-ec2.md
│   └── docker/init-db.sql             # DB extensions + finsight_app role (NOLOGIN)
└── docs/                              # Architecture docs, ADRs 001–008, security model, and this guide
```

### Database Schema Overview (26 Domain Tables + `alembic_version`)
- **Users & Profiles**: `users`, `financial_profiles`, `financial_profile_assessments`, `goals`
- **Portfolios**: `assets`, `portfolios`, `holdings`, `transactions`
- **Research & Provenance**: `research_projects`, `research_runs`, `research_tasks`, `sources`, `document_chunks` (`vector`), `evidence`, `claims`, `claim_sources`
- **Simulations & Jev & Audit**: `simulation_runs`, `jev_evaluations`, `audit_logs`
- **Academy**: `learning_modules` (seeded with 8 modules in migration `0003`), `learning_progress`, `quiz_attempts`
- **Watchlists**: `watchlists`, `watchlist_items`, `watchlist_scans`, `notifications`

---

## 3. Deep Dive: Financial & Technical Perspectives by Module

### 3.1 Authentication, Sessions & Row-Level Security (RLS)

**Files:** [`core/security.py`](../apps/api/app/core/security.py), [`api/dependencies.py`](../apps/api/app/api/dependencies.py), [`db/session.py`](../apps/api/app/db/session.py), [`domains/users/service.py`](../apps/api/app/domains/users/service.py)

- **Password Hashing:** Uses `PBKDF2-HMAC-SHA256` with a random 32-byte salt and `600,000` iterations, verified via constant-time `secrets.compare_digest`.
- **JWT Flow:** Local signup/login creates an HS256 `access_token` (`exp = +3600s`) and `refresh_token` (`exp = +30 days`) signed with `SUPABASE_JWT_SECRET`. `verify_supabase_jwt()` supports both symmetric HS256 (local auth) and asymmetric RS/ES JWKS verification (`SUPABASE_URL/auth/v1/.well-known/jwks.json`) without per-request remote auth lookups.
- **Defense-in-Depth RLS Design:**
  - Migration `0002_auth_and_rls.py` (plus `0003` and `0004`) enables `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` on user-owned tables, filtering rows by `current_setting('app.current_user_id', true)::uuid`, `app.is_admin`, or `app.bypass_rls`.
  - `db/session.py` provides two session factories:
    - `get_db()`: sets `app.bypass_rls = 'true'` (intended for unauthenticated/system routes like login/signup).
    - `get_user_db(user_id, is_admin)`: sets `app.current_user_id`, `app.is_admin`, and `app.bypass_rls = 'false'`.
  - **Current Reality (Important for Security Context):** Currently, only [`compliance/router.py`](../apps/api/app/domains/compliance/router.py) uses `get_user_db`; the other domain routers still use `get_db` (filtering by `user_id` in SQLAlchemy queries) and the API connects as the `postgres` superuser (which bypasses RLS). Switching to a non-superuser runtime role + `get_user_db` across all routers is queued in the hardening backlog.

---

### 3.2 Financial Profile & Jev System One

**Files:** [`domains/profiles/service.py`](../apps/api/app/domains/profiles/service.py), [`jev/questions.py`](../apps/api/app/jev/questions.py), [`jev/evaluators.py`](../apps/api/app/jev/evaluators.py), [`jev/client.py`](../apps/api/app/jev/client.py), [`jev/routing.py`](../apps/api/app/jev/routing.py)

#### Financial Perspective
Good wealth management separates two concepts investors often confuse:
1. **Risk Tolerance (Psychological):** How calmly an investor reacts when markets drop 20% (panic sell vs. hold steady vs. buy more).
2. **Risk Capacity (Objective Financial Ability):** Whether their real-world finances—emergency fund (`<3`, `3–6`, `>6` months), income stability, liquidity needs, and time horizon (`<2 yrs`, `3–7 yrs`, `>7 yrs`)—can survive a downturn without forced selling.

#### Technical Flow
1. **Onboarding (`GET /api/v1/profiles/questionnaire`):** Returns 9 structured questions (2 numeric: `investable_capital`, `monthly_contribution`; 7 categorical).
2. **Typed Batch Evaluation (`POST /api/v1/profiles/assessment`):** `evaluate_financial_profile()` batches 5 registered Jev questions (`risk_tolerance`, `risk_capacity`, `liquidity_requirement`, `growth_orientation`, `equity_compatibility`) to `JevClient.batch_evaluate()` (`POST https://api.typesafe.ai/v1/systemone`).
   - If `JEV_API_KEY` starts with `"mock"` or the API fails, `_evaluate_locally()` produces calibrated probabilities and confidence scores deterministically.
3. **Confidence Aggregation & Routing:**
   - Weakest-link rule: `aggregate_confidence = min(confidences)` if `min_confidence < 0.50`, else `avg(confidences)`.
   - `route_confidence()` thresholds: `>= 0.80` → `CONTINUE`, `0.50–0.79` → `GATHER_MORE_EVIDENCE`, `< 0.50` → `REQUEST_CLARIFICATION` (profile context) or `MARK_INSUFFICIENT` (research context).
4. **Immutable Versioning & Explainability:**
   - Updates/creates `FinancialProfile` and increments `profile_version`.
   - Inserts 5 `JevEvaluation` records, 1 `FinancialProfileAssessment` snapshot (`answers_json`, `jev_results_json`, `confidence`), and 1 `AuditLog` (`financial_profile_assessed`).
   - Powers the UI's *"How was this determined?"* breakdown showing exact probability bars per dimension.

---

### 3.3 Portfolio Analysis & Pure-Decimal Financial Engine

**Files:** [`domains/portfolios/service.py`](../apps/api/app/domains/portfolios/service.py), [`finance/engine.py`](../apps/api/app/finance/engine.py), [`finance/rounding.py`](../apps/api/app/finance/rounding.py)

#### Financial Perspective
- **Market Value & Cost Basis:** Tracks holdings (`quantity * current_price` vs. `quantity * average_cost`) and unrealized P&L (`$ gain` and `% return`).
- **Weighted-Average Cost Basis:** On every `buy` transaction, cost basis updates deterministically:
  $$\text{Avg Cost}_{\text{new}} = \frac{(Q_{\text{old}} \times C_{\text{old}}) + (Q_{\text{buy}} \times P_{\text{buy}})}{Q_{\text{old}} + Q_{\text{buy}}}$$
- **Concentration Risk (HHI — Herfindahl-Hirschman Index):** Measures whether a portfolio is secretly dominated by 1–2 positions:
  $$\text{HHI} = \sum_{i=1}^{n} (w_i \times 100)^2 \in [0,\; 10{,}000]$$
  - `HHI > 2500` → `highly_concentrated` (e.g., 1 stock at 100% has HHI = $100^2 = 10{,}000$)
  - `1500 < HHI <= 2500` → `moderately_concentrated`
  - `HHI <= 1500` → `diversified`
  Also reports `top_1_weight`, `top_3_weight`, and `top_5_weight`.
- **XIRR (Extended Internal Rate of Return):** Unlike simple return, XIRR accounts for the **exact timing and size** of every cash inflow/outflow (buys as negative outflows including fees, sells as positive inflows minus fees, dividends as positive inflows, and current total portfolio value as today's terminal inflow).

#### Technical Choices & Nuances
- **Precision & Rounding:** `getcontext().prec = 28` in `engine.py`; [`rounding.py`](../apps/api/app/finance/rounding.py) uses `ROUND_HALF_EVEN` (banker's rounding: 2dp currency, 4dp percent, 6dp ratio, 8dp quantity) to avoid floating-point binary drift and upward bias.
- **Bounded Newton-Raphson for XIRR:** `calculate_xirr()` solves $\text{NPV}(r) = 0$ with `max_iterations=100`, `tolerance=1e-6`, clamped derivative checks, and returns `None` instead of garbage if cash flows lack both positive and negative signs or fail to converge. *(Note: `calculate_cagr`, `calculate_xirr`, and `calculate_inflation_adjusted_value` convert intermediate values to `float` for fractional exponents/Newton-Raphson and convert the final result back to `Decimal`.)*
- **Transaction Idempotency:** `record_transaction()` requires/checks an `idempotency_key` so retried network requests never double-buy or double-sell a position.

---

### 3.4 Autonomous Research Workspaces

**Files:** [`domains/research/router.py`](../apps/api/app/domains/research/router.py), [`domains/research/service.py`](../apps/api/app/domains/research/service.py), [`agents/graph.py`](../apps/api/app/agents/graph.py), [`agents/state.py`](../apps/api/app/agents/state.py), [`agents/events.py`](../apps/api/app/agents/events.py), [`tools/research_tools.py`](../apps/api/app/tools/research_tools.py), [`domains/research/vector_service.py`](../apps/api/app/domains/research/vector_service.py)

#### Technical & AI Workflow
1. **Race-Safe Idempotent Run Creation:** `create_research_run()` checks `(idempotency_key, user_id)` up front and also catches PostgreSQL `IntegrityError` on the unique index so concurrent duplicate submissions return the same `ResearchRun`.
2. **Execution Trigger:** `POST /api/v1/research/projects/{id}/runs` enqueues `execute_and_persist_research_run()` via FastAPI `BackgroundTasks` (with a synchronous `POST /runs/{id}/execute` endpoint for deterministic testing).
3. **9-Node Bounded Cyclic LangGraph (`create_research_graph`):**
   - `load_context`: resolves ticker (e.g., `"nvidia"` → `"NVDA"`), initializes `run_deadline_at`.
   - `generate_plan`: creates 6 tracked tasks (`financial_analysis`, `market_analysis`, `news_analysis`, `evidence_validation`, `jev_analysis`, `synthesis`) and emits `plan_generated`.
   - `financial_research` → `market_research` → `news_research`: execute tools with per-tool timeout and wall-clock deadline checks (`should_exit_early`).
   - `evidence_extraction`: converts findings into `sources`, `evidence`, and `claims`.
   - `jev_analysis`: runs 6 Jev questions (`evidence_sufficiency`, `financial_strength`, `growth_outlook`, `competitive_pressure`, `concentration_risk`, `risk_level`) and scores claims as `supported`, `contested`, or `unverified` (`>= 0.80` supported, `< 0.50` unverified).
   - `quality_check` + conditional edge `route_after_quality_check`:
     - Loops back to `financial_research` (incrementing `research_iterations`) only if quality checks fail **and** all limits remain unreached.
     - Hard ceilings from `config.py`: `MAX_RESEARCH_ITERATIONS = 2`, `MAX_TOOL_CALLS = 25`, `RUN_TIMEOUT_SECONDS = 300`.
     - If limits trip or `evidence_sufficiency` confidence `< 0.80`, marks status `completed_partial` ("UX Honesty": the frontend displays an amber *Partial Verification Notice* banner).
   - `synthesize_report`: if `settings.is_live_llm` is true (OpenAI or Gemini), prompts the LLM strictly with the gathered metrics, moat, news, Jev evaluations, and verified URLs; otherwise builds a deterministic Markdown report template.
4. **Replay-Then-Subscribe SSE (`GET /api/v1/research/runs/{id}/stream`):**
   - **Why Subscribe-Before-Replay matters:** If you queried Postgres first and subscribed to Redis second, events emitted in that millisecond gap would be lost forever. FinSight subscribes to Redis Pub/Sub (`research_run:{run_id}`) **first**, sends the current Postgres `snapshot` event, and then streams live events until `run_completed` / `run_completed_partial` / `run_failed` (with `X-Accel-Buffering: no` so Caddy doesn't buffer SSE).
5. **Vector Retrieval Readiness (`vector_service.py`):** `DocumentChunk` stores `pgvector` embeddings tagged with `embedding_model` (`text-embedding-3-small`) and `embedding_version` (`1`) for cosine-distance search, though live document chunking/embedding workers are currently placeholders.
6. **Current Data Source Status:** `research_tools.py` currently serves curated `REFERENCE_FINANCIALS`, `REFERENCE_MARKETS`, and `REFERENCE_NEWS` datasets (for `NVDA`, `AAPL`, `MSFT`, plus a generic fallback dict for any ticker) rather than calling live SEC EDGAR or web search APIs.

---

### 3.5 Multi-Scenario Simulation Engine

**Files:** [`finance/simulation.py`](../apps/api/app/finance/simulation.py), [`domains/simulations/service.py`](../apps/api/app/domains/simulations/service.py)

#### Financial Perspective
Demonstrates three compounding laws over 1–40 year horizons:
1. **Exponential Compounding:** Monthly contributions + reinvested returns dominate long horizons.
2. **Fee Drag:** Even a `1%` annual management fee compounds destructively over decades because it reduces the base on which future returns compound.
3. **Purchasing Power (Real vs. Nominal Value):** Nominal ending balances overstate future lifestyle value; discounting by $(1 + \text{inflation})^t$ reveals real purchasing power.
4. **Decumulation / Depletion Risk:** Optional annual withdrawals test whether portfolio growth outpaces withdrawals or depletes (`is_depleted`, `depletion_year`).

#### Technical Flow & Design Choice
- **Optional Portfolio Seeding:** If `portfolio_id` is supplied and `initial_capital <= 0`, `execute_and_persist_simulation` queries the portfolio's holdings and seeds `initial_capital = calculate_portfolio_value(...)`.
- **3 Honest Deterministic Trajectories (`run_multi_scenario_simulation`):**
  - **Bear:** `return = max(1.0%, base_return - 3.0%)`, `inflation = base_inflation + 1.5%`
  - **Base:** user inputs (`base_annual_return`, `base_inflation`)
  - **Bull:** `return = base_return + 3.0%`, `inflation = max(1.0%, base_inflation - 0.5%)`
  - *Why not shaded Monte Carlo fans?* Without calibrated asset-class covariance/volatility inputs, shaded fans create false statistical precision. FinSight renders 3 distinct solid curves with pinned `engine_version = "financial-engine-v1"` and saves `input_json` + `result_json` in `SimulationRun` for compliance reproducibility.
- **Monthly `Decimal` Loop:** Each month adds `monthly_contribution`, computes `growth_step` (gross) and `fee_step` separately, applies net growth, deducts `min(current_nominal, annual_withdrawal / 12)`, and records annual nominal + inflation-adjusted snapshots.

---

### 3.6 Financial Learning Hub, AI Tutor & Advisory Guardrails

**Files:** [`domains/learning/service.py`](../apps/api/app/domains/learning/service.py), [`db/migrations/versions/0003_learning_rls_and_seed.py`](../apps/api/app/db/migrations/versions/0003_learning_rls_and_seed.py)

- **8 Seeded Curriculum Modules:** `compounding-and-horizon`, `risk-return-and-volatility`, `asset-allocation-and-mpt`, `equity-fundamentals`, `funds-etfs-and-fee-drag`, `three-statement-analysis`, `valuation-dcf-and-multiples`, and `interest-rates-and-macro-cycles`.
- **3 Pedagogical Lenses + Interactive Visualizer:** Standard Concept, ELI5 Analogy, and Quantitative Rigor, plus a client-side Compound Growth & Expense Drag sandbox.
- **Deterministic Quiz Grading:** Correct answers are stripped from `GET` module responses so users can't inspect answers in network JSON. `submit_quiz_attempt()` grades with `Decimal` (`ROUND_HALF_EVEN`), requiring `>= 70.00%` to mark `completed=True`.
- **Dual-Layer Regulatory Safety Guardrails on AI Tutor:**
  1. **Input Guardrail:** Fast keyword/regex detector (`detect_advisory_intent`) **plus** Jev System One `advisory_intent_check` (catches subtle phrasing like *"what's a diversified mix for my profile?"*). Note: both `ADVISORY_ACTIONABLE` and `AMBIGUOUS_GUIDANCE` safely pivot to refusal (`REFUSE_ADVISORY`), logging a `JevEvaluation` record for auditability.
  2. **Output Guardrail:** Lexical sanitizer (`enforce_tutor_output_safety`) **plus** a second Jev `advisory_intent_check(context_type="output")` to catch prescriptive leaks before reaching the browser.

---

### 3.7 Watchlists, Background Scans & Celery Workers

**Files:** [`workers/celery_app.py`](../apps/api/app/workers/celery_app.py), [`workers/tasks.py`](../apps/api/app/workers/tasks.py), [`domains/watchlists/service.py`](../apps/api/app/domains/watchlists/service.py)

#### Where Celery & Beat Fit In
1. **On-Demand Scans (`trigger_watchlist_scan`):**
   - Checks `idempotency_key` and enforces an **in-flight concurrency lock** (`WatchlistScan.status IN ('queued', 'running')`) so rapid requests never queue duplicate scans.
   - Creates `WatchlistScan(status="queued")` and dispatches `execute_watchlist_scan_task.delay(str(scan_id))` via Redis.
   - **Graceful Degradation:** If the Celery broker is offline (`try/except`), it falls back to running `process_watchlist_scan()` synchronously in-process.
2. **Recurring Celery Beat Schedules (`celery_app.conf.beat_schedule`):**
   - `refresh-holding-prices-hourly` (`crontab(minute=0)`): updates `Holding.current_price` and `current_value`.
   - `scheduled-watchlist-scan-daily` (`crontab(hour=6, minute=0)` UTC): loops over `Watchlist` rows where `scan_enabled=True` with a date-scoped idempotency key `scheduled_scan:{wl.id}:{YYYY-MM-DD}`.
   - *(On EC2, Beat is intentionally stopped until live market feeds, API rate-limit caching, and worker RLS/auth patterns are implemented.)*
3. **Sync-to-Async Bridge in Workers (`tasks.py`):** Celery tasks execute synchronously, so `tasks.py` uses `_run_coroutine_safely()` and `get_task_session()` with SQLAlchemy **`NullPool`** to prevent asyncio event-loop pool errors across worker threads.
4. **Signal Rules & Anti-Spam Aggregation (`process_watchlist_scan`):**
   - Evaluates `price`, `pe_ratio`, and `rsi_14` from `asset.metadata_json` (defaulting to `180.00`, `25.0`, `50.0`):
     - `rsi < 35.0` → `drawdown_alert` (`high` if `< 30`, else `medium`)
     - `pe_ratio > 40.0` or `< 15.0` → `valuation_compression`
     - `rsi > 70.0` → `momentum_shift`
   - Creates **one aggregated `Notification`** per scan (summarizing up to 4 findings) to prevent notification bell fatigue.

---

### 3.8 Compliance & Tamper-Evident Audit Packager

**Files:** [`domains/compliance/router.py`](../apps/api/app/domains/compliance/router.py), [`domains/compliance/service.py`](../apps/api/app/domains/compliance/service.py)

- Queries user data inside a strict `get_user_db` RLS session.
- Aggregates `FinancialProfile`, up to 20 `SimulationRun` records (`financial-engine-v1`), up to 10 `ResearchRun` records (with sources, citations, claims), and up to 50 `advisory_intent_check` `JevEvaluation` logs.
- Computes a deterministic **SHA-256 canonical digest** (`json.dumps(..., sort_keys=True, separators=(",", ":"))`) over the substantive payload (excluding transient `audit_id` and `export_timestamp` so re-exports produce identical verifiable digests).
- Exposes `POST /api/v1/compliance/verify` to detect post-export tampering, plus print-ready HTML/PDF export.

---

## 4. Frontend Design & Concentric UI System

**Files:** [`apps/web/lib/auth.ts`](../apps/web/lib/auth.ts), [`apps/web/app/globals.css`](../apps/web/app/globals.css), [`apps/web/app/**`](../apps/web/app), [`apps/web/components/**`](../apps/web/components)

- **API URL Resolution (`getApiBase()`):** Reads `NEXT_PUBLIC_API_URL` (embedded into the client bundle at `next build` time via Docker `ARG`s in [`apps/web/Dockerfile`](../apps/web/Dockerfile)). In production behind Caddy, `NEXT_PUBLIC_API_URL=https://finsight-demo.duckdns.org` routes same-origin `/api/*` and `/health` requests cleanly over HTTPS.
- **Concentric (Nested) Border Radius Geometry:** All nested cards, modals, drawers, and segmented tab switchers follow:
  $$R_{\text{inner}} = \max(0,\; R_{\text{outer}} - \text{border} - \text{padding})$$
  - Spacious cards/modals (`p-5` = `20px`, `1px` border): `rounded-[32px]` → `rounded-[11px]` inner, or `rounded-[30px]` → `rounded-[9px]` inner.
  - Action bars/compact panels (`p-4` = `16px`, `1px` border): `rounded-[28px]` → `rounded-[11px]` inner, `rounded-[26px]` → `rounded-[9px]` inner, or `rounded-3xl` (`24px`) → `rounded-[7px]` inner.
  - Segmented tab bars (`p-1` = `4px`, `1px` border): `rounded-xl` (`12px`) → `rounded-[7px]` tab buttons.
  - 3-level nested wells (e.g., Profile Header & Pedagogical Lens bar): `rounded-[34px]` (`p-4`) → `rounded-[17px]` (`p-2.5`) → `rounded-md` (`6px`), and `rounded-[25px]` (`p-3`) → `rounded-xl` (`p-1`) → `rounded-[7px]`.

---

## 5. Cloud Infrastructure, Cost Strategy & Production War Stories

### AWS EC2 Cost-Optimized Architecture (~$14–17/month)
Managed AWS services (RDS + ElastiCache + ALB + NAT Gateway + ECS Fargate) cost ~$80–150/month and exhaust $100 in credits rapidly. Instead, FinSight runs all active containers on a single **`t3.small` (2 vCPU, 2 GiB RAM)** Ubuntu 24.04 EC2 instance behind **Caddy + DuckDNS**:
- Postgres (`pgvector/pgvector:pg16`) and Redis (`redis:7-alpine`) bind **only to the internal Docker network** (no host port exposure).
- Caddy binds `80:80` and `443:443`, provisions automatic Let's Encrypt TLS certificates for `finsight-demo.duckdns.org`, and proxies `/api/*` (with `flush_interval -1` for SSE), `/health*`, and `/docs*` to `api:8000` and `/*` to `web:3000`.
- Host tuning: `2 GiB` persistent `/swapfile` + `vm.overcommit_memory=1` for Redis + `DB_POOL_SIZE=5`, `DB_MAX_OVERFLOW=2`.

### Real Production Issues Encountered & Solved
1. **Missing `/app/public` Failed Next.js Docker Builds:** Git doesn't track empty folders, so `COPY --from=builder /app/public ./public` failed on EC2. Fixed by adding `RUN mkdir -p /app/public` before `npm run build` in [`apps/web/Dockerfile`](../apps/web/Dockerfile).
2. **Build-Time `NEXT_PUBLIC_*` Baking:** Next.js embeds `NEXT_PUBLIC_API_URL` during `npm run build`, not at container runtime. Added `ARG`/`ENV` build arguments to [`apps/web/Dockerfile`](../apps/web/Dockerfile) and `build.args` in [`docker-compose.prod.yml`](../infrastructure/compose/docker-compose.prod.yml).
3. **Frontend Container Secret Exposure & Tight RAM:** Passing `.env` via `env_file` to `web` injected backend secrets (`POSTGRES_PASSWORD`, `OPENAI_API_KEY`, `SUPABASE_JWT_SECRET`) into the Next.js container. Neutralized via `env_file: !reset []` in [`docker-compose.ec2.yml`](../infrastructure/compose/docker-compose.ec2.yml), alongside `--concurrency=1` on Celery Worker to stay comfortably within 2 GiB RAM (~368 MiB container footprint at idle).
4. **Hardcoded Role Password & Server-EC2 Git Drift:** Switched `finsight_app` to `NOLOGIN` in [`init-db.sql`](../infrastructure/docker/init-db.sql) and reconciled EC2 commits cleanly via `git bundle` into `deployment/ec2-live` and `main`.

---

## 6. Honest Engineering Audit: Current Gaps & Hardening Roadmap

FinSight is functional for authenticated demos and architectural evaluation, and intentionally separates these **known hardening items** for a dedicated hardening branch:

1. **Authentication Hardening:**
   - Enforce `type: "access"` vs. `type: "refresh"` JWT claims in `create_access_token` / `verify_supabase_jwt` / `refresh_user_token`.
   - Enable JWT audience (`aud`) validation and Redis-backed token revocation on `logout` and refresh rotation.
   - Implement real password reset email delivery and endpoint rate limiting (login, signup, LLM tutor/research).
2. **Database Least-Privilege & True RLS Enforcement:**
   - Replace superuser `postgres` runtime connections with least-privilege roles (`finsight_migrator`, `finsight_app`, `finsight_worker`).
   - Switch domain routers from `get_db` (`app.bypass_rls = 'true'`) to `get_user_db` with transaction-safe RLS context and cross-tenant integration tests.
   - Add a forward migration (`0005_*`) rather than mutating already-applied `0002_auth_and_rls.py` (which still contains a legacy role password and omits `learning_progress`/`quiz_attempts` in `downgrade()`).
3. **Live External Adapters (Optional Upgrade from Reference Data):**
   - Supply a free Google Gemini or OpenAI key in `.env` (`LLM_PROVIDER=gemini`, `LLM_MODEL=gemini-2.5-flash`) for live report synthesis.
   - Wire SEC EDGAR + Finnhub/FMP/Yahoo quotes into `research_tools.py`, `refresh_holding_prices`, and `process_watchlist_scan` (with Redis caching) before enabling Celery Beat.
4. **Application & Ops Polish:**
   - Fix the landing page `catch` block in [`apps/web/app/page.tsx`](../apps/web/app/page.tsx#L47-L50) so a failed `/health` call reports `unavailable` instead of `{ status: "ok" }`.
   - Run `api` and `worker` containers as non-root users, audit dependencies, set up automated `pg_dump` backups + restore drills, monitoring/alerts, and GitHub Actions CI/CD.

---

## 7. Ready-to-Use Prompts for Other LLMs (ChatGPT / Claude / Gemini)

Paste this file into any LLM along with one of these prompts:

- **Learn from scratch:** *"Using this FinSight guide, explain how the Risk Profile, Portfolio HHI/XIRR, and LangGraph Research Workspace work together in simple terms, then quiz me with 5 questions."*
- **Finance interview prep:** *"Explain the financial engineering behind FinSight's Risk Tolerance vs. Risk Capacity, HHI, XIRR, and Fee Drag + Inflation simulation, including exact formulas."*
- **System design & DevOps prep:** *"Grill me like a senior backend/DevOps interviewer on FinSight's Replay-Then-Subscribe SSE, PostgreSQL RLS, Celery idempotency, and AWS EC2 deployment trade-offs."*
- **3-minute recruiter pitch:** *"Turn Sections 1, 3, and 5 of this document into a crisp 2.5-minute walkthrough script highlighting both system design and real EC2 bugs I resolved."*
