# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary users:** Everyday retail investors and self-directed learners ranging from beginners to financially experienced individuals.
- **Secondary / advanced workflows:** Analytical individual investors who evaluate equity fundamentals, track multi-asset portfolios, monitor watchlists, and model long-term wealth projections.
- **Core jobs-to-be-done:**
  - Understand personal risk tolerance versus objective cash-flow risk capacity without financial jargon barriers.
  - Inspect true portfolio valuation, cost basis, unrealized/realized P&L, TWR, XIRR, concentration, and suitability against personal goals.
  - Run evidence-backed equity research powered by verified financial filings, live market quotes, and explicit claim provenance.
  - Model multi-scenario forward projections and build durable financial literacy through interactive modules and deterministic sandboxes.

## Product Purpose

FinSight is an AI-powered financial intelligence and learning platform combining institutional-grade research, deterministic portfolio analytics, and plain-English financial clarity. Success means users can inspect numbers they can trust, trace every AI conclusion back to cited primary evidence, and make calmer, better-informed personal decisions without feeling overwhelmed or misled.

## Positioning

Unlike opaque AI chatbots or noisy trading terminals:
- **Deterministic math separation:** Python `Decimal` engines compute every portfolio return, weighted-average cost basis, TWR, XIRR, concentration metric, and simulation curve—LLMs never perform arithmetic.
- **Calibrated judgment + explicit uncertainty:** Every equity thesis and financial assessment separates confidence-weighted signals (`Jev System One`), surface gaps honestly (`Completed Partial` / `Unverified`), and traces claims back to primary filings and market quotes.
- **Educational & diagnostic boundary:** FinSight explains trade-offs and portfolio alignment clearly without giving personalized buy/sell financial advice.

## Operating Context

- Responsive multi-device web application (`apps/web`, Next.js 14 App Router) paired with FastAPI (`apps/api`), PostgreSQL/pgvector, and Redis/Celery background workers.
- Multi-tenant Row-Level Security (`user_id` isolation) across profiles, portfolios, watchlists, notifications, research runs, and simulation runs.
- Live market data and SEC EDGAR XBRL fundamentals feed portfolio valuation, benchmark comparisons, research synthesis, and scheduled watchlist scans.

## Capabilities and Constraints

- **Core routes:** Public overview (`/`), Authentication (`/login`, `/signup`), Executive Overview (`/app/dashboard`), Research Workspaces (`/app/research`), Portfolio Analysis (`/app/portfolio`), Financial Profile & Goals (`/app/profile`), Guided Onboarding (`/app/onboarding`), Simulation & Projections (`/app/simulation`), Watchlists & Scans (`/app/watchlists`), Learning Hub & Interactive Lessons (`/app/learning`, `/app/learning/[slug]`).
- **Regulatory transparency:** Must surface methodological notes, price freshness (`live`, `cached`, `stale`, `manual`, `unavailable`), partial-run verification notices, and non-advisory disclosures clearly in plain language.
- **Constraints:** Preserve existing FastAPI endpoints, deterministic `financial-engine-v1` math, RLS isolation, and client/server validation contracts while elevating UX cohesion across both light and dark modes.

## Brand Commitments

- **Voice & tone:** Calm, plain-English, analytical, candid about uncertainty, and respectful of the user's intelligence. Explain technical terms inline rather than hiding behind acronyms or oversimplifying real financial concepts.
- **Honesty over hype:** Never fabricate confidence, disguise stale prices as live, or imply predictive market certainty.

## Evidence on Hand

- Live SEC EDGAR XBRL company facts, Yahoo Finance chart market quotes, Jev System One structured confidence breakdowns, SEC/financial news provenance links, deterministic portfolio analytics, and curated 8-module investment curriculum.
- Zero fabricated testimonials, fake metrics, or mock market quotes when upstream data is unavailable—unavailability and gaps are disclosed explicitly.

## Product Principles

1. **Clarity without dumbing down:** Present real metrics (XIRR, HHI, TWR, Debt-to-Income, Margin) alongside plain-English context and progressive disclosure.
2. **Evidence before assertion:** Always pair research summaries and confidence scores with inspectable sources, extracted evidence, and claim corroboration.
3. **One cohesive workspace:** Navigation, terminology, state indicators, and forms behave predictably across every module.
4. **Honest states everywhere:** Loading, empty, partial completion, stale pricing, and validation errors clearly state what happened and the next concrete action.
5. **Respectful accessibility & comfort:** Meet WCAG 2.2 AA contrast, support keyboard navigation cleanly, keep tabular numerals aligned, and provide polished Light and Dark modes.

## Accessibility & Inclusion

- Target **WCAG 2.2 AA** compliance across light and dark modes (`>= 4.5:1` body contrast, `>= 3:1` large text/UI controls, visible keyboard focus rings, logical headings and landmark structure, minimum `12px` functional UI text floor, responsive layouts from `375px` mobile through wide desktop displays, and reduced-motion support).
