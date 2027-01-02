# Pareto AI Models

A small Next.js app for finding the language models that dominate on
intelligence and cost.

Model data comes from the public OpenRouter `/api/v1/models` endpoint. The app
plots comparable models on an intelligence-versus-cost chart and draws the
Pareto frontier: the models nothing else beats on both intelligence and price.

## Behavior

- **Intelligence (Q):** `benchmarks.artificial_analysis.intelligence_index`
  from OpenRouter's model entry.
- **Cost (C):** USD per 1M tokens, weighted from `pricing.prompt` and
  `pricing.completion` by the user-controlled input:output mix. The default is
  `75:25`; percentages can be adjusted from `0:100` to `100:0` with up to two
  decimal places. Eligibility does not change with the mix.
- **Dominance:** model B dominates model A when `Q_B >= Q_A`, `C_B <= C_A`,
  and at least one inequality is strict. Equal quality and cost are
  equivalents, not dominance.
- **Scope:** entries whose IDs end in `:batch`, `:tee`, or `:free`, start with
  `~`, or have a non-null `alias_target` are excluded before eligibility checks.
- **Missing data:** remaining entries without usable Q, both prompt and
  completion prices, or both are excluded from the chart and listed in the
  **Not compared** section at the bottom of the page. The grouped list is
  collapsed by default and can be shown or hidden with its disclosure button.
- **Chart and tables:** all comparable models are plotted. Positive costs use a
  logarithmic scale; zero-cost models use a separate Free lane. Equivalent
  models share a coordinate marker with a count and are listed individually in
  the tables and detail panel. The frontier is drawn as a step-after line.
- **Controls:** changing the input:output weighting or searching the tables is
  client-side and never re-fetches the snapshot. Search filters the tables and
  highlights chart matches without changing frontier membership.

All prices and costs are compared with exact decimal arithmetic. Cost is
calculated from token prices only; cache discounts, per-request fees, and
modality-specific pricing are not included.

## Data loading and caching

- The page is server-rendered. The browser never calls OpenRouter directly.
- The OpenRouter payload is fetched and validated in `fetchModelsSnapshot()`.
- `getModelsSnapshot()` wraps that loader in Next.js 16's `use cache` with
  `cacheLife({ stale: 300, revalidate: 3600, expire: 86400 })`, so snapshot
  generation is shared and refreshes about once per hour. The snapshot,
  including its `fetchedAt` timestamp, is cached as one object.
- The page uses Partial Prerendering: a static shell and loading fallback are
  produced at build time, and the snapshot is read inside a request-time
  Suspense boundary (`connection()`). A production build does not call
  OpenRouter.
- Upstream failures, non-OK statuses, malformed payloads, and a 10-second
  fetch timeout produce a clear in-page error with a retry action. Unexpected
  render errors are handled by `src/app/error.tsx`. A stale cache entry may be
  served by Next.js when revalidation fails.
- No API key or environment variables are required.

The default Next.js cache handler is in-memory/per-instance. On a long-running
server, all requests share the hourly snapshot. On a serverless or multi-instance
deployment where every instance must share one upstream refresh, configure a
shared Next.js cache handler (for example `use cache: remote` on a platform that
provides one) or accept one refresh per instance per hour.

## Analytics

The root layout mounts Vercel Web Analytics (`<Analytics />` from
`@vercel/analytics/next`) for every page. It is client-side only, adds no
visible UI, and does not send tracking data in development. To collect
production data, enable Web Analytics for the project in the Vercel dashboard;
no application environment variables or API keys are required.

## Stack

- [Next.js](https://nextjs.org) 16 (App Router, Cache Components, Turbopack)
- React 19 and TypeScript
- Tailwind CSS 4
- `decimal.js` for exact price and cost arithmetic
- `@vercel/analytics` for Vercel Web Analytics
- Vitest and React Testing Library for behavior tests

## Getting started

Requires Node.js 20.9 or newer.

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

```bash
npm run build       # production build (does not call OpenRouter)
npm run start       # serve the production build
npm run lint        # ESLint
npm test            # unit and UI behavior tests (mocked fetch, no live network)
npm run test:e2e    # production build + cache regression (mocked OpenRouter)
```

`npm run test:e2e` builds the production app with a mock OpenRouter injected
via a Node preload, asserts the build made no upstream calls, then starts the
production server, requests the page twice, and asserts the mocked models
render and only one upstream call was made. It uses an ephemeral port and
cleans up after itself.

## Project layout

```text
src/
  app/
    layout.tsx              root layout with metadata and Vercel Analytics
    page.tsx                server page, Suspense/connection, loading shell
    error.tsx               route error boundary with retry
    globals.css             Tailwind import and chart focus styles
  components/
    pareto-explorer.tsx     client dashboard: controls, tables, methods
    pareto-chart.tsx        accessible SVG chart with roving keyboard focus
    format.ts               cost, price, date, and label formatting
    snapshot-boundary.tsx   error boundary and fetch-failure UI
  lib/
    pareto.ts               pure domain logic: classification, cost, frontier
  server/
    models.ts               OpenRouter fetch, validation, Next cache wrapper
e2e/
  cache.e2e.test.mjs        black-box production cache/build test
  fixtures.mjs              mock OpenRouter fixture builder
  mock-openrouter-preload.cjs
```

## Method notes

- **Q source:** `benchmarks.artificial_analysis.intelligence_index` exposed on
  OpenRouter model entries. Only models with this score can be compared; no
  substitute metric is used.
- **Scope exclusions:** applied before eligibility checks and counted as
  `excluded`, not as missing data.
- **Cost:** `C = (input% × promptPrice + output% × completionPrice) / 100`,
  where prices are USD per 1M tokens. Percentages always total 100.
- **Equivalents:** models with identical Q and exact C share a coordinate.
  They are mutually nondominated and are not treated as dominating each other.
- **Counts:** total entries = compared + not compared + excluded by scope.
- **Attribution:** model catalog data from
  [OpenRouter](https://openrouter.ai); intelligence scores from
  [Artificial Analysis](https://artificialanalysis.ai).
