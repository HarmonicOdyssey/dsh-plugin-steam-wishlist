# Changelog

## 1.0.2 — 2026-12-31

- Declare compatibility with DSH 0.4.0-rc.2 while retaining the 0.3.0-rc.4 range; the Host tool registration API used by this bundle is unchanged.
- Tolerate null developer, publisher, genre or feature entries returned by Steam Store for DLC.
- Label trend comparisons that span missing ISO weeks as cumulative cross-week changes instead of strict week-over-week changes.

## 1.0.1 — 2026-12-20

- Maintenance release to exercise the GitHub Actions → npm Trusted Publishing (OIDC) update channel.
- No runtime behavior changes from 1.0.0.

## 1.0.0 — 2026-12-20

- First public release.
- Added `steam_wishlist_refresh`, `steam_wishlist_import`, `steam_wishlist_report`, `steam_wishlist_trends`, and `steam_wishlist_profile` tools.
- Parses the SteamDB Most Wishlisted top 100 from direct HTML or browser-saved HTML/compact capture JSON.
- Enriches products with public Steam Store `appdetails` metadata (no API key).
- Added transparent 12-category taxonomy, small-team scope heuristic, resource-fit scoring, reports and CSV export.
- Records one snapshot per ISO week and computes week-over-week category structure, interest proxies and screening deltas.
- Tracks whether all seven skill self-ratings were confirmed; partial profiles keep a visible placeholder warning.
