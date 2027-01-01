# Pareto AI Models

A small Next.js app for finding the language models that dominate on
intelligence and cost.

> **Status:** project scaffold. The data pipeline and interactive chart are not
> implemented yet.

## Planned behavior

- Fetch model data from the public OpenRouter `/api/v1/models` endpoint on the
  server and cache the snapshot for one hour.
- Plot every comparable model by:
  - **Intelligence (Q):** `benchmarks.artificial_analysis.intelligence_index`
  - **Cost (C):** `pricing.prompt` and `pricing.completion`, weighted by a
    user-controlled input:output mix (default `75:25`)
- Draw the Pareto frontier using the rule: model A is dominated by model B when
  `Q_B >= Q_A` and `C_B <= C_A`, with at least one strict inequality. Equal
  quality and equal cost are equivalents, not dominance.
- Exclude `:batch`, `:tee`, and `:free` variants, plus `~` aliases.
- List in-scope models that cannot be compared because of missing or unusable
  data at the bottom of the page.

## Stack

- [Next.js](https://nextjs.org) (App Router, Cache Components)
- React and TypeScript
- Tailwind CSS

## Getting started

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

```bash
npm run build   # production build
npm run start   # serve the production build
npm run lint    # run ESLint
```

No environment variables are required.
