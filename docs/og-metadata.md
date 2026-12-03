# Metadata and OG cards

## Where to edit

| Page | Metadata | Image |
| --- | --- | --- |
| Stock league (`/stocks`) | `packages/frontend/src/app/stocks/page.tsx` | `packages/frontend/public/stocks/image.png` |
| Stock fixture (`/stocks/match/:id`) | `packages/frontend/src/app/stocks/match/[id]/layout.tsx` | `/api/social/og/match/:id?league=stocks&v=3` |
| Crypto fixture (`/match/:id`) | `packages/frontend/src/app/match/[id]/layout.tsx` | `/api/social/og/match/:id?v=2` |
| Docs homepage | `packages/docs/src/app/layout.tsx` | `packages/docs/public/og/image.png` |
| Docs article | `packages/docs/src/app/[...slug]/page.tsx` | Same docs image |

The stock landing route is **`/stocks`**, plural. Files inside `public` are served from `/`: `public/stocks/image.png` becomes `/stocks/image.png`.

## Change a static card

1. Replace the relevant PNG. The supplied stocks and docs artwork is **1672 × 941**; update the metadata dimensions if the replacement has different dimensions. For new artwork, 1200 × 630 is a useful social-card canvas. Keep text and logos away from the edges because platforms crop differently.
2. Set a concise page title and description. Set both `openGraph.images` and `twitter.images`, with image dimensions, MIME type and meaningful alt text. A child page's Open Graph object replaces the parent's object; provide the complete object when overriding it.
3. Keep canonical URLs pointed at the page, never at the image endpoint. Use the configured production origin, not localhost or a preview deployment.
4. If an image changes without its path changing, change its filename or add a version query to its metadata URL, then request a fresh preview on the sharing platform.

Next's file-based `opengraph-image.*` metadata has priority over metadata objects. The old generated docs image was removed so it cannot override the supplied PNG. Avoid introducing a competing file unless that is intentional.

## Fix or extend fixture cards

The shared HTTP handler is `packages/frontend/src/app/api/social/og/match/[id]/route.tsx`. The stock artwork and its fallback are in `packages/frontend/src/app/api/social/og/_stock-match.tsx`; shared branding is in `_design.tsx`.

1. **Check the fixture data.** Stocks use `/api/stocks/fixtures/:id` and `/api/stocks/fixtures/:id/pool` on `BACKEND_API_URL`. Crypto uses `/api/fixtures/:id` and its pool endpoint. Stock final scores come from `homeGoals` and `awayGoals`; crypto final scores come from the league contract. Do not mix the leagues: team IDs overlap.
2. **Check the metadata layout.** `generateMetadata` builds the title, canonical, description and absolute image URL. Include `league=stocks` for a stock fixture. Keep `title` in the image query: it lets the renderer recover team names if the backend is temporarily unavailable. Use `title: { absolute: title }` when the title already contains TICKR, so the root template does not append TICKR again.
3. **Check the logos.** Stock OG cards embed files from `public/stock-logos`. The filename is the plain ticker (`NVDA.png`, not `NVDAc.png`); `MSTR` and `CRCL` use SVG. The roster supplies short company names and normalizes tickers. When adding a stock, add its genuine brand artwork and update the roster. Use PNG or a self-contained SVG: browser favicon ICO files cannot be drawn directly by the OG renderer. Convert them first, and check whether a URL ending in `.ico` actually returns PNG bytes. Missing artwork falls back to a readable ticker.
4. **Check the fonts.** Stock cards load local Tickr Sans Regular (400) and Bold (700), derived from Lato through `ImageResponse.fonts`. Keep the family name (`Tickr Sans`) identical in the card style and font options. A CSS name such as Arial or system-ui does not install a font on the image server. Use actual TTF, OTF or WOFF files; WOFF2 is unsupported. Preserve the bundled font license. The preparation script (`packages/frontend/tools/prepare-og-fonts.py`) creates compatible subsets; see `public/fonts/README.md`. Raw Lato files include a substitution table that Satori cannot parse.
5. **Check the layout.** Generated cards are 1200 × 630. Use Satori-supported flexbox, explicit image sizes, short company names and bounded text. Keep status, score and kickoff separate. Do not label an unsettled fixture's provisional score as final. Voided fixtures show a refund state.
6. **Check the fallback and cache.** Stop the backend or use an unreachable backend URL and render the same card with its `title` query. It should retain stock branding and known stock logos. Live, fallback and pending-result images use the short cache; only confirmed final results or settled voids use the immutable cache. Bump `v` in the metadata image URL after changing a renderer to avoid reusing old immutable cards.

## Preview and validate

Start the apps from the repository root:

```powershell
pnpm --filter @tickr/frontend dev
pnpm --filter @tickr/docs dev
```

Open these URLs, substituting an existing fixture ID:

```text
http://localhost:3000/stocks
http://localhost:3000/stocks/match/1
http://localhost:3000/api/social/og/match/1?league=stocks&v=3&title=NVIDIA%20Corporation%20vs%20Apple%20Inc.
http://localhost:3001/og/image.png
```

Check upcoming, settled, draw, voided and backend-unavailable cards. Confirm both logos, readable company names, status and score, and inspect the PNG at thumbnail size. Request the page as a crawler to check the server-rendered metadata:

```powershell
curl.exe -A "Twitterbot/1.0" http://localhost:3000/stocks/match/1
curl.exe -A "bingbot" http://localhost:3001/match-rules
```

Look for the expected title, canonical, `og:url`, `og:image`, image dimensions, `twitter:card=summary_large_image` and Twitter image URL. Fetch the image directly and confirm HTTP 200 with `Content-Type: image/png`. Metadata and image routes must work without signing in.

Before shipping:

```powershell
pnpm --filter @tickr/frontend exec tsc --noEmit
pnpm --filter @tickr/docs build
pnpm --filter @tickr/docs lint
```

After deploying, repeat the checks on the production URLs and use the [LinkedIn Post Inspector](https://www.linkedin.com/post-inspector/) or [Facebook Sharing Debugger](https://developers.facebook.com/tools/debug/) to request a recrawl. Social caches and search indexes update independently; a successful deployment does not instantly refresh old shares.

## Docs search metadata

`packages/docs/src/lib/seo.ts` centralizes the origin, default title, description, OG image and safe JSON-LD serialization. Every article supplies its own canonical, title and description, plus `TechArticle` and `BreadcrumbList` structured data. The root supplies linked `WebSite` and `Organization` entities. Keep this data truthful; do not invent ratings, dates or FAQs for search enrichment.

Set these environment variables on the **docs app** as needed:

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_DOCS_URL` | Public docs origin; defaults to `https://docs.tickrbase.top` |
| `GOOGLE_SITE_VERIFICATION` | Token from Google Search Console's HTML-tag ownership verification |
| `BING_SITE_VERIFICATION` | Token from Bing Webmaster Tools; renders `msvalidate.01` |

The frontend uses `NEXT_PUBLIC_SITE_URL` for public URLs and `BACKEND_API_URL` for server-side fixture reads. Configure the public origin before building.

The docs `robots.txt` allows crawling and advertises `/sitemap.xml`. The sitemap lists all documentation articles and the supplied image. Generic robots directives allow large image previews for supporting crawlers, with explicit Googlebot settings too. Submit the production sitemap in Google Search Console and Bing Webmaster Tools after ownership verification. Validate article URLs in [Google's Rich Results Test](https://search.google.com/test/rich-results) and [Schema.org's validator](https://validator.schema.org/). Valid metadata supports discovery and accurate previews; search engines decide rankings and whether to show rich results.

References: [Next.js metadata](https://nextjs.org/docs/app/getting-started/metadata-and-og-images), [ImageResponse](https://nextjs.org/docs/app/api-reference/functions/image-response), [Google breadcrumbs](https://developers.google.com/search/docs/appearance/structured-data/breadcrumb), [Google robots directives](https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag).
