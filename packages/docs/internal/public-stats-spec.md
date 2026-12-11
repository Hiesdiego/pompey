# Public stats proposal — internal reference

This summarizes `09-public-stats-privy.md` from the supplied Stocks Maxxing
archive. It is reference material, not a published docs page or authorization
to change the main application. On December 11, 2026 the user confirmed that
this upgrade is limited to `packages/docs`.

No `/public-stats` page, backend endpoint, Privy request or main-app stats strip
is implemented by this docs upgrade. This file is outside `public/` and is not
registered in documentation content, navigation, search or the sitemap.

The archive proposes:

- A backend-only `GET /api/stats/public` route returning aggregate total accounts,
  active accounts over seven days and a source timestamp.
- A weekly cache refreshed on Monday rather than Privy requests on page visits.
- A static JSON snapshot for stock markets, fixtures, TICK and campaign figures.
- A main-app stats strip merging that snapshot with cached account aggregates.
- Excluding mock seed accounts from published user metrics.

Before implementing this separately, verify which activity fields the installed
Privy API actually exposes and choose a documented fallback if necessary.
Define the seven-day interval, Monday timezone, cache persistence, refresh
failure handling and initial refresh behavior. Never expose user records,
wallet lists, app secrets or dashboard credentials in a public response.

The user confirmed that the supplied 128 “active testers” are a combined
account count including automated house accounts. It can be published with
that scope; it does not establish human DAU, WAU or MAU. Keep the account metric's
source and definition visible. The November example values in the archive
must not be used as current December values.
