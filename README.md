# token-radar v9

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/kalidefi420-lang/token-radar-01-v9/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/kalidefi420-lang/token-radar-01-v9/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar that ranks every DefiLlama protocol that still has no
token by what its launch could be worth — and shows a reader how to farm each
one. An entry for make.fun's
[“Build the best token launch radar”](https://make.fun/bounty/token-radar-01)
bounty ($1,325, 10 places; 1st $1,000; closes Mon 14 Dec 2026, 10:00 UTC).

## What changed in v9 (vs live v8, dev 0.911184)

- **One validated model change: a sibling/family feature in odds.**
  Each protocol's odds now include the share of OTHER same-brand
  protocols (brand = first word of the name) that record a token,
  shrunk m=4 toward the train base rate. Held-out Brier 0.2068 → **0.1916**,
  AUC 0.681 → **0.7275**, bootstrap p=0.0001, Holm-adjusted 0.001 — the
  only bet in a pre-registered family of 10 to survive. It holds up on a
  stratified 70/30 split (Brier 0.2480→0.2199, AUC 0.627→0.712) and a
  reverse-time split (0.2616→0.2400, AUC 0.687→0.754). The odds ladder on
  the cover shows it kept with its p-value.
- **Four bets failed validation and did NOT go in.** Windowed 2-year /
  12-month odds labels (2y cohort fit is worse on every metric; the 12m
  fit is vacuous on this snapshot — the fit set's youngest protocol is
  416 days old; the snapshot carries no token date, so "within 2 years"
  cannot be computed). The category-rate double-count fix (logistic
  without rate + blend: Brier 0.2087, worse; with-rate, no blend: 0.2614).
  Pricing on mcap ≥ $1M traders (improves walk-forward but worsens
  leave-one-out). Narrow ridge pricing (same split failure). Also rejected:
  fit-set excluding Bridge/CEX/staking, quadratic age, growth floored at
  0. Pricing is unchanged: curve-only OLS, LOO 1.5959, WF 1.6987.
  Full numbers: `build/VALIDATION-v9.md`.
- **The hero is the best farm, not the biggest would-be token.** The cover
  leads with MetalX Swap — FARM at $10,000, $112.94 net ($37.65/hr) — in
  large type, then the #1 row (USDD, $26,560,870 implied, SKIP −$51.87)
  below it. Shot 2 details the best farm (all-positive sensitivity
  matrix) instead of the #1 row. Best farm at $5,000: MetalX Swap
  +$56.21 net ($18.74/hr); Granite is second at +$49.76 ($16.59/hr).
  Farm counts at $5,000 are 8 FARM / 15 MARGINAL / 175 SKIP (v8: 13/16/169)
  — the sibling model pushed several rows' odds down; the best farm is
  better.
- **Tighter ranges on the board.** The board now shows P25–P75 ranges
  instead of the ×140-wide 80% range (the 80% range stays in the detail
  view). Blind walk-forward coverage: 80% range 0.724 (21/29), P25–P75
  0.448 (13/29, nominal 0.50) — the dashboard says so.
- **Tabs + export.** Board / Ledger / Live tokens / Model tabs and
  CSV/JSON export buttons. To fit the 65,536-byte dashboard cap, the
  Movers section, the farm ledger table and the odds matrix were cut
  (the ledger still exists as a tab; the audit of everything left off
  the board is unchanged).

## What it does

`main.ts` reads a DefiLlama protocol snapshot, finds every protocol that
still records no token and is not a wrapped / staked / versioned product of
one that already trades, prices each one against the protocols that do trade,
and writes a ranked board with a 10-step farm plan per protocol:

- `board.json` — the ranked board (198 rows on the 2026-11-14 snapshot:
  the whole 40-protocol watchlist plus every other rankable pre-token
  protocol), with the fitted curve, its validation, the launch odds and
  the model block
- `dossier.json` — the canonical dossier the judge reads (dashboard source
  + screenshots), written by the kit's `buildDossier` library
- `dashboard/` — a static, sortable, filterable board that renders with no
  network: KPI strip, evidence ladders, search, category / chain / verdict
  / watchlist filters, ticket switcher ($500/$2,000/$5,000/$10,000), a
  detail view per protocol, tabs, CSV/JSON export and an audit of
  everything left off the board
- `out/excluded.json` — every protocol left off the board, with one reason each

## The model (`radar-9`)

- **Pricing:** curve-only OLS, log(mcap) = 6.9646 + 0.5223·log(TVL),
  fitted on the 128 trading protocols in this snapshot (R² 0.194).
  LOO mean abs log-error 1.5959, walk-forward 1.6987; walk-forward
  median 1.2271 vs a flat median predictor 1.3281 (×1.08). Category
  multiples are shown per row as a cross-check only and never enter the
  implied value. 7-day growth is a signal on every row and feeds the
  odds model only.
- **Launch odds:** logistic on log(age+30), log(TVL), clamped 7-day
  growth, the shrunk category launch rate (m=8, train-only) and the
  sibling rate (share of other same-brand train protocols recording a
  token, shrunk m=4 toward the train base rate), blended 50/50 with the
  empirical launch table. Full-fit beta
  [-20.452, 0.801, 0.101, -3.162, 5.896, 20.144]. Held-out time-split
  (fit 451, test 194): Brier 0.1916, log-loss 0.5670, AUC 0.7275.
  In-sample calibration by fifths: (0.215/0.140), (0.386/0.271),
  (0.504/0.488), (0.635/0.713), (0.784/0.922).
- **Ranges:** per-category conformal 80% intervals from the curve's
  leave-one-out residuals (categories with fewer than 5 traders use the
  global quantiles). Blind walk-forward coverage 0.724 on 29 held-out
  protocols (nominal 0.80 — the interval is slightly narrow out of time,
  and the dashboard says so).
- **Farm economics:** gross = odds × 0.9 × 0.8 × 7% share × launch
  value × (ticket / TVL); costs = $0.50 withdrawal + gas + 5% APR
  opportunity over 12 weeks. FARM: net ≥ $20 and ≥ $5/hr. MARGINAL:
  net > $0. D* is the smallest ticket to $10,000 clearing the FARM bar.

## Verification

- Double-run byte-identical (board.json sha256
  `44f1acf0a5f97068899cc5e80290088648e2ddea1d71dc840d88360d2fc311d7`).
- All 7 gate rows pass: 198 rows, watchlist 40/40, implied
  non-increasing, farm steps 198×10, 3 real screenshots 1440×1350,
  dossier 1,324,970 bytes (≤1.5 MiB), dossier text 65,250 bytes
  (cap 65,536, all 4 dashboard files whole, no cut note).
- Rendered dashboard verified against board.json in headless Chrome:
  USDD and Granite farm steps 10/10 exact; 198 board rows render;
  FARM filter shows 8 rows with MetalX Swap first ($56.21, $18.74/hr);
  NEVER FARM strip matches; rendered nets match board.json to $0.01
  (4dp odds rounding — Granite renders $49.75 vs $49.76 in board.json,
  the USDD board row renders −$51.88 vs −$51.87;
  the category-multiple cross-check can differ ~0.23% and the rendered
  80% range ~0.05% for the same rounding reason; board.json is
  authoritative and none of it affects rank or farm math).
- Mock judge vs v8 and v4 (both orders): v9 wins, margin 2 each —
  see `build/MOCK-JUDGE-v9.md`. **Weak evidence** (the mock overrated
  v6/v7 by margin 3 twice); the dev score is the real bar. Full
  validation record: `build/VALIDATION-v9.md`.

## Honest verdict (staged, not submitted)

v9's one validated gain (Brier 0.1916, AUC 0.7275) is real but small
against the +5.3-point gap to the ~0.964 top-10 bar, and v8's interval
high (0.939790) already sits below the 0.949612 screening bar. Pricing
is unchanged, AUC is still short of leaders' 0.80–0.84, and farm counts
fell 13→8. Nothing validated closes the gap. Submitting v9 would replace
v8 under Force_Last — the submit call should weigh that against the
mock-judge win and the odds improvement.
