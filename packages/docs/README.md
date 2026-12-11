# Tickr Docs

Standalone documentation app for Tickr. Built with Next.js and React. The pages are maintained in `src/lib/content.ts` so navigation, search and sitemap remain in sync.

## Current coverage

- **Stocks Maxxing:** `/stocks-maxxing` is the judges' entry point, linked from the home page. It connects the shipped stock league, price-target markets and Meme Arena to verification guides.
- **Public technical record:** `/contracts`, `/scoring`, `/price-sources-settlement`, `/how-to-verify`, `/markets-and-arena`, `/architecture` and `/tick-and-roadmap` cover deployments, rules, trust boundaries and plans.
- **Dated receipts:** `/metrics` uses the supplied December 11, 2026, 18:30 WAT snapshot. It separates picks from open-market creation seed. The December 10 active-tester figure is a combined account count including automated house accounts. It is not a human-user metric or a live API counter.
- **Internal proposal:** `internal/public-stats-spec.md` retains the Privy stats proposal outside the public route registry. No backend/frontend stats features or Privy calls are added by this upgrade.

- **Price sources:** Coinbase Exchange is primary; Binance is a fallback and cross-check, followed by CoinGecko. Source freshness, deviation checks and kickoff-source consistency are documented in `/price-sources`.
- **AI agentic Cup commentators:** `/ai-commentators` explains DEE and REKT, five-minute previews, live events, round awareness, post-match callbacks, news context and shareable cards.
- **Commentary operations:** `/commentary-setup` covers the Supabase SQL update, voice configuration, token budgets, template fallbacks, optional trusted news feed and read endpoints. Runtime settings are defined in `../backend/.env.example`; apply `../backend/sql/cup-commentary.sql` to support longer exchanges.
- **World Cup:** `/world-cup` covers the 64-team knockout format and TP leaderboard, which lists all registered profiles.

Adding a page to `src/lib/content.ts` automatically adds it to the sidebar, documentation search and sitemap.

Campaign content and its historical snapshot are maintained in `src/lib/content-maxxing.ts`. The shared document model in `src/lib/content-types.ts` supports resource links, ordered steps and accessible tables. Internal documents must never be added to the public content registry or `public/`.

## Validation

Use the repository's supported Node version (22.10 or newer, below 25):

```sh
pnpm --filter @tickr/docs typecheck
pnpm --filter @tickr/docs lint
pnpm --filter @tickr/docs build
pnpm --filter @tickr/docs test
```

Build before the route tests: they inspect the production prerender manifest to verify every guide is generated. Tests also check internal resource anchors, contract address shapes, search coverage, scoring and snapshot arithmetic. A production build does not verify that historical campaign figures are accurate; preserve their source and time scope when updating them.

The docs tooling uses ESLint 9 for compatibility with the installed Next/React plugins. The `@typescript/native` alias keeps the TypeScript 7 compiler available as `tsc`; the `typescript` alias supplies Microsoft's TypeScript 6 API package for ESLint and API-based tooling. See [Microsoft's side-by-side guidance](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#running-side-by-side-with-typescript-6-0).

## Local development

From the workspace root:

```sh
pnpm install
pnpm --filter @tickr/docs dev
```

Open `http://localhost:3001`.

## Deployment

Create a new Vercel project from this repository and set its **Root Directory** to `packages/docs`. The local `vercel.json` identifies this as a Next.js app. Do not group it into a Services project with the existing frontend or backend. Set `NEXT_PUBLIC_DOCS_URL=https://docs.tickrbase.top`, then add `docs.tickrbase.top` as the custom domain for this new project and configure the DNS record Vercel provides. The existing frontend and backend deployments are independent.

Content that depends on live configuration should be checked against the backend environment and deployed contracts before release. In particular, price freshness, deviation limits, fee settings and contract addresses can change between deployments.
