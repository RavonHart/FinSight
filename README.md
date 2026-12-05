# FinSight — AI-Powered Financial Research & Portfolio Intelligence Platform

[![FastAPI](https://img.shields.io/badge/FastAPI-0.109+-009688.svg?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
[![Next.js](https://img.shields.io/badge/Next.js-14_App_Router-black.svg?logo=next.js&logoColor=white)](https://nextjs.org)
[![LangGraph](https://img.shields.io/badge/LangGraph-Multi--Agent_Workflows-blue.svg)](https://langchain-ai.github.io/langgraph/)
[![TypeSafe AI](https://img.shields.io/badge/TypeSafe_AI-System_One-7928CA.svg)](https://typesafe.ai)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16_+_pgvector-336791.svg?logo=postgresql&logoColor=white)](https://www.postgresql.org)
[![Celery](https://img.shields.io/badge/Celery-5.3+-37814A.svg?logo=celery&logoColor=white)](https://docs.celeryq.dev)
[![Docker](https://img.shields.io/badge/Docker-Compose_Ready-2496ED.svg?logo=docker&logoColor=white)](https://www.docker.com)
[![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

> **FinSight** is an institutional-grade AI equity research, deterministic portfolio analytics, financial profiling, and investor education platform. It combines grounded multi-agent research with calibrated **TypeSafe System One (Jev)** evaluation, closed-form `Decimal` mathematics, live market and SEC EDGAR data feeds, and a unified Next.js 14 App Router interface.

**Live Demo:** [https://finsight-demo.duckdns.org](https://finsight-demo.duckdns.org)

---

## Table of Contents

- [Core System Philosophy](#core-system-philosophy)
- [System Architecture](#system-architecture)
- [Key Features & Capabilities](#key-features--capabilities)
- [Design System & Frontend Architecture](#design-system--frontend-architecture)
- [Monorepo Structure](#monorepo-structure)
- [Quickstart with Docker Compose](#quickstart-with-docker-compose)
- [Environment Configuration](#environment-configuration)
- [REST API Specification](#rest-api-specification)
- [Documentation & ADRs](#documentation--adrs)
- [Testing & Verification](#testing--verification)
- [Regulatory & Compliance Boundaries](#regulatory--compliance-boundaries)
- [License](#license)

---

## Core System Philosophy

Generative AI models should not compute financial math unverified or invent citations. FinSight enforces a strict separation of responsibilities:

> **LLMs Reason and Synthesize** ⟷ **Jev Evaluates and Validates** ⟷ **Deterministic Code Computes**

1. **LLMs Reason and Synthesize**: Structured planner and synthesizer nodes formulate research sub-tasks, invoke authoritative retrieval tools, and produce transparent investment memos.
2. **TypeSafe System One (Jev) Validates**: Calibrated evaluation endpoints assess claim support, evidence sufficiency, and cognitive biases (`Confirmation`, `Recency`, `Overconfidence`) before claims reach the user.
3. **Deterministic Code Computes**: Portfolio cost basis, realized/unrealized P&L, Time-Weighted Return (TWR), Money-Weighted Return (XIRR), Sharpe ratio, Maximum Drawdown, compound projections, and Monte Carlo pathways execute using Python `Decimal` (`ROUND_HALF_UP`).
4. **Grounded External Evidence**: Research reports trace material claims back to retrieved SEC EDGAR filings/XBRL metrics, Yahoo Finance market quotes, financial news tools, and `pgvector` embeddings, flagging bounded runs (`COMPLETED_PARTIAL`) and uncertainty explicitly.
5. **Strict Informational Boundary**: FinSight contains no brokerage execution endpoints and holds no custody of user funds.

---

## System Architecture

```mermaid
graph TD
    User([Investor / Learner]) -->|Next.js 14 App Router| WebApp[apps/web Frontend]
    WebApp -->|REST API & SSE Streams| API[apps/api FastAPI Gateway]

    subgraph Multi-Tenant Boundary [Defense-in-Depth Isolation]
        API -->|Local JWKS & RLS Tenant Claim| DB[(PostgreSQL 16 + pgvector)]
        API -->|Cache, Pub/Sub & Task Queue| Redis[(Redis 7)]
    end

    subgraph Asynchronous Orchestration [Worker Cluster]
        Redis --> Worker[Celery Worker]
        Redis --> Beat[Celery Beat Scheduler]
        Worker -->|LangGraph Research Flow| GraphEngine[LangGraph State Machine]
        Beat -->|Scheduled Price Sync & Scans| Worker
    end

    subgraph Intelligence & Evidence [External AI & Market Data]
        GraphEngine -->|Planning & Synthesis| LLM[OpenAI / LLM Provider]
        GraphEngine -->|Claim & Bias Evaluation| Jev[TypeSafe AI / System One]
        GraphEngine -->|Filings & Market Data| Data[SEC EDGAR / Yahoo Finance / News]
        GraphEngine -->|Observability Traces| LangSmith[LangSmith Tracing]
    end

    Worker -->|SSE Event Pipeline| Redis
    Redis -->|Live Progress Streaming| WebApp
```

---

## Key Features & Capabilities

### 1. Autonomous Multi-Agent Research Engine
- **LangGraph Cyclic Orchestration** ([`apps/api/app/agents/graph.py`](apps/api/app/agents/graph.py)): Executes structured research planning, tool execution, evidence retrieval, verification gates, and report synthesis.
- **Authoritative Data Tools**: Integrates live SEC EDGAR filings and XBRL metrics ([`sec_edgar.py`](apps/api/app/tools/sec_edgar.py)), market quotes, financial news ([`market_news.py`](apps/api/app/tools/market_news.py)), Redis/local response caching ([`cache.py`](apps/api/app/core/cache.py)), and `pgvector` semantic retrieval ([`embeddings.py`](apps/api/app/core/embeddings.py), [`vector_service.py`](apps/api/app/domains/research/vector_service.py)).
- **Live SSE Workspace & Provenance**: Streams real-time progress events (`/api/v1/research/runs/{run_id}/stream`) alongside interactive Sources, Evidence, Claims, and Jev audit tabs, surfacing bounded/partial completion (`COMPLETED_PARTIAL`) disclosures transparently.

### 2. TypeSafe System One (Jev) Judgment Layer
- **Calibrated Claim & Bias Auditing** ([`apps/api/app/jev/`](apps/api/app/jev/)): Validates factual assertions against retrieved evidence, scores evidence sufficiency, and flags cognitive biases.
- **Circuit-Breaker Resilience**: Uses defensive timeouts and deterministic fallback evaluators so external evaluation outages never produce silent failures.

### 3. Live Market Portfolio & Valuation Engine
- **Deterministic Ledger Engine** ([`apps/api/app/finance/engine.py`](apps/api/app/finance/engine.py)): Computes weighted-average cost basis, partial sells, realized/unrealized P&L, dividend cash flows, Time-Weighted Return (TWR), XIRR, Sharpe Ratio, and Maximum Drawdown using `Decimal` precision.
- **Live Price Sync & Freshness Transparency** ([`market_sync.py`](apps/api/app/domains/portfolios/market_sync.py)): Syncs real market quotes on demand and via scheduled Celery tasks while explicitly distinguishing `live`, `stale`, and `unavailable` price states with refresh timestamps — with zero hardcoded mock price fallbacks.
- **Portfolio Insights & Suitability**: Calculates sector allocation, concentration risk (`Highly Concentrated` / balanced breakdown), SPY benchmark comparison, and personalized suitability diagnostics tied to the user's Financial Profile.

### 4. Financial Profile & Guided Onboarding
- **Accessible Onboarding & Profile Studio** ([`/app/onboarding`](apps/web/app/app/onboarding/page.tsx), [`/app/profile`](apps/web/app/app/profile/page.tsx)): Collects monthly income, expenses, debt/liabilities, emergency reserve, investment experience, goals, investment horizon, risk tolerance, and risk capacity with clear language, inline validation, and logical sectioning.
- **Cross-Module Integration** ([`apps/api/app/domains/profiles/`](apps/api/app/domains/profiles/)): Automatically informs portfolio risk suitability checks and pre-fills forward simulation assumptions.

### 5. Deterministic Scenario & Monte Carlo Simulation
- **Wealth Accumulation Modeling** ([`/app/simulation`](apps/web/app/app/simulation/page.tsx)): Models nominal and inflation-adjusted growth across customizable horizons, contribution schedules, and fee-drag assumptions.
- **Monte Carlo Envelopes & Year-by-Year Schedule**: Visualizes percentile bands alongside a full yearly breakdown schedule, pre-seeded from the user's saved Financial Profile.

### 6. Financial Learning Academy & AI Tutor
- **Structured Curriculum & Quizzes** ([`apps/api/app/domains/learning/`](apps/api/app/domains/learning/)): Multi-category lessons covering core financial foundations, asset classes, valuation, macroeconomics, and portfolio risk, with interactive quizzes (`>= 70%` pass threshold) and completion tracking.
- **Fee Drag Sandbox & Socratic AI Tutor**: Interactive compounding/MER visualization paired with a module-grounded AI Tutor that stays within educational compliance boundaries.

### 7. Automated Watchlists & Alerts
- **Idempotent Background Scans** ([`apps/api/app/domains/watchlists/`](apps/api/app/domains/watchlists/)): Schedules Celery watchlist scans across tracked tickers with live quote hydration (rendering `"—"` when unavailable instead of synthetic prices) and user notification feeds.

### 8. Defense-in-Depth RLS & Compliance Audit Export
- **PostgreSQL Row-Level Security (RLS)**: Enforces tenant isolation inside the database engine via `SET LOCAL app.current_user_id`.
- **Compliance Export** (`/api/v1/compliance/export`): Exports structured JSON and HTML compliance bundles combining registered risk profiles, simulation outputs, research provenance trails with Jev evaluations, and advisory guardrail logs.

---

## Design System & Frontend Architecture

FinSight uses **"The Editorial Ledger"** design language documented in [`PRODUCT.md`](PRODUCT.md) and [`DESIGN.md`](DESIGN.md):

- **Unified Application Shell**: [`apps/web/components/app-shell.tsx`](apps/web/components/app-shell.tsx) provides persistent sticky top navigation across all authenticated workspaces (`Overview`, `Research`, `Portfolio`, `Watchlists`, `Simulations`, `Learning`, `Profile`), keyboard skip-to-content navigation, and an accessible mobile navigation drawer.
- **Dual Light & Dark Modes**: Semantic CSS variable tokens in [`apps/web/app/globals.css`](apps/web/app/globals.css) and [`apps/web/tailwind.config.ts`](apps/web/tailwind.config.ts), persisted via [`ThemeProvider`](apps/web/components/theme-provider.tsx) (`finsight-theme`).
- **Self-Hosted Institutional Typography**: Bundled variable `IBM Plex Sans` (`400–700`) and `IBM Plex Mono` (`400`, `500`, `600`) WOFF2 fonts in [`apps/web/public/fonts/`](apps/web/public/fonts/) with `tabular-nums` alignment for financial tables and KPIs.
- **WCAG 2.2 AA Polish**: High-contrast text, form `<label htmlFor>` bindings, accessible focus outlines, reduced-motion support, and clean empty/loading/error states ([`apps/web/components/ui/primitives.tsx`](apps/web/components/ui/primitives.tsx)).

---

## Monorepo Structure

```text
FinSight/
├── apps/
│   ├── api/                                # FastAPI Backend Service
│   │   ├── app/
│   │   │   ├── agents/                     # LangGraph research state machine, events & state
│   │   │   ├── api/                        # API router aggregation & auth dependencies
│   │   │   ├── core/                       # Config, logging, LLM factories, cache & embeddings
│   │   │   ├── db/                         # SQLAlchemy 2.0 models, RLS sessions & Alembic migrations
│   │   │   ├── domains/                    # Compliance, goals, learning, portfolios, profiles, research, simulations, users, watchlists
│   │   │   ├── finance/                    # Pure Decimal deterministic math engine
│   │   │   ├── jev/                        # TypeSafe AI / System One client & evaluators
│   │   │   ├── tools/                      # SEC EDGAR XBRL, market quotes, news & web tools
│   │   │   └── workers/                    # Celery worker & beat schedules
│   │   ├── tests/                          # Unit & integration pytest suite
│   │   ├── Dockerfile
│   │   └── requirements.txt
│   │
│   └── web/                                # Next.js 14 App Router Frontend
│       ├── app/
│       │   ├── app/                        # Authenticated dashboard, onboarding, profile, portfolio, research, watchlists, simulation, learning
│       │   ├── login/ & signup/            # Authentication routes
│       │   ├── not-found.tsx               # Custom 404 route
│       │   ├── layout.tsx                  # Root providers (ThemeProvider + AuthProvider)
│       │   └── globals.css                 # Light & Dark design tokens + font declarations
│       ├── components/                     # AppShell, BrandMark, ThemeProvider, UI primitives, research panels
│       ├── lib/                            # Typed REST & SSE API clients
│       ├── public/fonts/                   # Self-hosted IBM Plex Sans & Mono WOFF2 assets
│       ├── tailwind.config.ts
│       └── Dockerfile
│
├── docs/
│   ├── FINSIGHT_MASTER_GUIDE.md            # Complete technical & financial walkthrough
│   ├── architecture/                       # Backend, data, frontend & system specs
│   ├── decisions/                          # Architecture Decision Records (ADR-001 to ADR-008)
│   └── security/                           # Defense-in-depth & RLS security model
│
├── infrastructure/
│   ├── compose/                            # Production Docker Compose configuration
│   ├── deployment/                         # AWS EC2 & Caddy HTTPS deployment guide
│   └── docker/                             # PostgreSQL initialization scripts
│
├── PRODUCT.md                              # Product identity, personas & UX architecture
├── DESIGN.md                               # Editorial Ledger design tokens & rules
├── docker-compose.yml                      # 6-service local orchestration
├── .env.example                            # Environment variable template
└── README.md
```

---

## Quickstart with Docker Compose

Launch the full 6-service stack (`postgres`, `redis`, `api`, `worker`, `beat`, `web`):

```bash
# 1. Clone the repository
git clone https://github.com/RavonHart/FinSight.git
cd FinSight

# 2. Configure environment variables
cp .env.example .env
# Edit .env and add your LLM_API_KEY (or OPENAI_API_KEY) and JEV_API_KEY

# 3. Build and start all services
docker compose up --build -d
```

### Container Topology

| Service | Container Name | Host Port | Role |
| :--- | :--- | :--- | :--- |
| **Frontend** | `finsight-web` | `3000` | Next.js 14 App Router UI |
| **API Gateway** | `finsight-api` | `8000` | FastAPI Backend & SSE Engine |
| **Worker** | `finsight-worker` | — | Celery Worker (LangGraph, Market Sync & Scans) |
| **Scheduler** | `finsight-beat` | — | Celery Beat Periodic Scheduler |
| **Database** | `finsight-postgres` | `5432` | PostgreSQL 16 + `pgvector` |
| **Broker / Cache** | `finsight-redis` | `6379` | Redis 7 Broker, Cache & SSE Pub/Sub |

### Health & Access

```bash
curl http://localhost:8000/health/ready
```

Open **`http://localhost:3000`** in your browser to create an account and complete onboarding.

### Cloud Deployment (AWS EC2)

The public demo at [https://finsight-demo.duckdns.org](https://finsight-demo.duckdns.org) runs on AWS EC2 behind Caddy with automatic HTTPS. See [`infrastructure/deployment/aws-ec2.md`](infrastructure/deployment/aws-ec2.md) and [`infrastructure/compose/docker-compose.prod.yml`](infrastructure/compose/docker-compose.prod.yml) for production deployment steps.

---

## Environment Configuration

Copy `.env.example` to `.env` in the repository root:

```dotenv
# --- LLM Provider ---
LLM_PROVIDER=openai
LLM_MODEL=gpt-4o
LLM_API_KEY=your-openai-api-key-here
# Optional direct alias (either LLM_API_KEY or OPENAI_API_KEY is accepted):
OPENAI_API_KEY=your-openai-api-key-here

# --- TypeSafe AI / Jev System One ---
JEV_API_KEY=your-jev-api-key-here
JEV_MODEL=jev-latest
JEV_BASE_URL=https://api.typesafe.ai/v1

# --- Database & Redis (Docker network service names) ---
DATABASE_URL=postgresql+asyncpg://postgres:postgres@postgres:5432/finsight
DATABASE_URL_SYNC=postgresql://postgres:postgres@postgres:5432/finsight
REDIS_URL=redis://redis:6379/0

# --- Auth & Security ---
SUPABASE_URL=https://mock.supabase.co
SUPABASE_ANON_KEY=mock-anon-key
SUPABASE_JWT_SECRET=development-secret-for-jwt-signing-finsight-min-32-chars

# --- Frontend ---
NEXT_PUBLIC_API_URL=http://localhost:8000
NEXT_PUBLIC_SUPABASE_URL=https://mock.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=mock-anon-key
```

---

## REST API Specification

Interactive OpenAPI documentation is available at `http://localhost:8000/docs` when running locally. Key `/api/v1` and health endpoints include:

| Endpoint | Method | Description |
| :--- | :--- | :--- |
| **Health** | | |
| `/health` | `GET` | Basic liveness probe |
| `/health/live` | `GET` | Container process liveness check |
| `/health/ready` | `GET` | Deep readiness probe (DB, Redis, Celery, pool telemetry) |
| **Auth & Users** | | |
| `/api/v1/auth/signup` | `POST` | Register account and issue JWT session |
| `/api/v1/auth/login` | `POST` | Authenticate user and issue JWT tokens |
| `/api/v1/auth/me` | `GET` / `PUT` | Retrieve or update authenticated user profile |
| **Financial Profile & Goals** | | |
| `/api/v1/profile/questionnaire` | `GET` | Fetch structured financial profile questionnaire items |
| `/api/v1/profile/assessment` | `GET` / `POST` | Compute and retrieve risk tolerance & capacity assessment |
| `/api/v1/profile` | `GET` / `PUT` | Read or update financial profile metrics |
| `/api/v1/goals` | `GET` / `POST` | List or create user financial goals |
| **Autonomous Research & Jev** | | |
| `/api/v1/research/projects` | `GET` / `POST` | List or create equity research workspaces |
| `/api/v1/research/projects/{project_id}/runs` | `GET` / `POST` | List or create a research run |
| `/api/v1/research/runs/{run_id}/execute` | `POST` | Trigger LangGraph research run execution |
| `/api/v1/research/runs/{run_id}` | `GET` | Fetch research run status and synthesized report |
| `/api/v1/research/runs/{run_id}/stream` | `GET` | Server-Sent Events (SSE) stream of live run progress |
| `/api/v1/research/runs/{run_id}/evidence` | `GET` | Retrieved evidence items for a run |
| `/api/v1/research/runs/{run_id}/sources` | `GET` | Grounded source URLs and metadata for a run |
| `/api/v1/research/runs/{run_id}/claims` | `GET` | Extracted factual and analytical claims |
| `/api/v1/research/runs/{run_id}/jev-evaluations` | `GET` | TypeSafe System One (Jev) evaluations & bias scores |
| **Portfolios & Live Analytics** | | |
| `/api/v1/portfolios` | `GET` / `POST` | List or create portfolios |
| `/api/v1/portfolios/{portfolio_id}/holdings` | `GET` / `POST` | List or add portfolio holdings |
| `/api/v1/portfolios/{portfolio_id}/transactions` | `GET` / `POST` | Record buys, sells, and dividends |
| `/api/v1/portfolios/{portfolio_id}/refresh-prices` | `POST` | Refresh market quotes and update price freshness |
| `/api/v1/portfolios/{portfolio_id}/analytics` | `GET` | Fetch valuation, TWR, XIRR, Sharpe, MDD, concentration, and SPY benchmark |
| **Simulations** | | |
| `/api/v1/simulations` | `GET` / `POST` | Execute and list persisted compound & Monte Carlo simulations |
| `/api/v1/simulations/{simulation_id}` | `GET` | Fetch detailed yearly schedule and percentile results |
| **Learning Academy** | | |
| `/api/v1/learning` | `GET` | List curriculum modules with progress |
| `/api/v1/learning/{slug_or_id}` | `GET` | Retrieve lesson content and quiz questions |
| `/api/v1/learning/{slug_or_id}/quiz` | `POST` | Grade quiz answers and update mastery progress |
| `/api/v1/learning/{slug_or_id}/tutor` | `POST` | Query the compliance-guarded Socratic AI Tutor |
| **Watchlists & Compliance** | | |
| `/api/v1/watchlists` | `GET` / `POST` | Manage ticker watchlists and automated scan schedules |
| `/api/v1/watchlists/{watchlist_id}/scan` | `POST` | Trigger idempotent market scan |
| `/api/v1/compliance/export` | `GET` | Export JSON or HTML compliance audit bundle |

---

## Documentation & ADRs

- [**Master Platform Guide**](docs/FINSIGHT_MASTER_GUIDE.md) — End-to-end technical and financial reference across every FinSight domain.
- [**Product Specification (`PRODUCT.md`)**](PRODUCT.md) — Target users, product principles, and workflow cohesion.
- [**Design System (`DESIGN.md`)**](DESIGN.md) — Editorial Ledger tokens, color contrast standards, typography, and layout patterns.
- [**Architecture & Security Docs**](docs/architecture/) — System overviews and [defense-in-depth security model](docs/security/model.md).
- [**Architecture Decision Records (`docs/decisions/`)**](docs/decisions):
  - [ADR-001: Modular Monolith Architecture](docs/decisions/ADR-001-modular-monolith.md)
  - [ADR-002: PostgreSQL + pgvector](docs/decisions/ADR-002-postgres-pgvector.md)
  - [ADR-003: LangGraph for Agent Workflows](docs/decisions/ADR-003-langgraph.md)
  - [ADR-004: TypeSafe AI / Jev for Structured Judgment](docs/decisions/ADR-004-jev.md)
  - [ADR-005: Celery and Redis for Background Processing](docs/decisions/ADR-005-celery-redis.md)
  - [ADR-006: Explicit Product Boundary (No Real Money Execution)](docs/decisions/ADR-006-no-real-money-v1.md)
  - [ADR-007: Supabase Auth with Local JWKS Verification](docs/decisions/ADR-007-supabase-auth.md)
  - [ADR-008: Row-Level Security (RLS)](docs/decisions/ADR-008-row-level-security.md)

---

## Testing & Verification

Run backend tests inside the running API container and typecheck/build the Next.js frontend:

```bash
# Backend unit & integration tests (portfolio engine, profile flow, research pipeline)
docker compose exec -T api pytest tests/ -v

# Backend Python bytecode compilation check
python -m compileall apps/api/app

# Frontend TypeScript check & production build
cd apps/web
npx tsc --noEmit
npm run build
```

---

## Regulatory & Compliance Boundaries

> **Disclaimer**: FinSight is an educational, research, and simulation technology platform. It is **not** a registered investment advisor, broker-dealer, financial planner, or tax professional. FinSight does not provide personalized investment advice, offer securities for purchase, or execute financial transactions. All forward simulations, Monte Carlo models, portfolio analytics, and AI research reports are generated for educational and informational purposes only. Past performance and simulated projections do not guarantee future market results.

---

## License

This project is licensed under the [MIT License](LICENSE).
