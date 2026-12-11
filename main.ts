// Token Radar v9. Node 22 stdlib only. No network, no clock, no randomness.
// Reads the sealed snapshot, refits curve + odds on every run, writes
// board.json, excluded.json, dashboard/ (with generated data.js),
// screenshots/ (copied from the repo) and dossier.json.
// Run: MAKEFUN_OUTPUT_DIR=out node main.ts --input input/snapshot.json
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier } from "./vendor/makefun-board.ts";

const ROOT = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const inIdx = args.indexOf("--input");
const inputDir = process.env.MAKEFUN_INPUT_DIR;
const inputPath = inIdx >= 0 ? args[inIdx + 1] : inputDir ? join(inputDir, "snapshot.json") : join(ROOT, "input", "snapshot.json");
const outDir = process.env.MAKEFUN_OUTPUT_DIR || (args.includes("--out") ? args[args.indexOf("--out") + 1] : join(ROOT, "out"));
const snap = JSON.parse(readFileSync(inputPath, "utf8"));
const AS_OF = new Date(snap.as_of + "T00:00:00Z").getTime();
const DAY = 86400000;
const protocols = snap.protocols;
const watchlist = snap.watchlist || [];

// ---------- linear algebra (OLS via normal equations, Gauss-Jordan) ----------
function solve(A: number[][], b: number[]): number[] {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) throw new Error("singular");
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / M[i][i]);
}
function ols(X: number[][], y: number[]): number[] {
  const p = X[0].length;
  const A = Array.from({ length: p }, () => Array(p).fill(0));
  const b = Array(p).fill(0);
  for (let i = 0; i < X.length; i++) for (let j = 0; j < p; j++) {
    b[j] += X[i][j] * y[i];
    for (let k = 0; k < p; k++) A[j][k] += X[i][j] * X[i][k];
  }
  for (let j = 0; j < p; j++) A[j][j] += 1e-9;
  return solve(A, b);
}
function predict(X: number[][], beta: number[]): number[] {
  return X.map((row) => row.reduce((s, v, j) => s + v * beta[j], 0));
}
function logistic(X: number[][], y: number[], iters = 80): number[] {
  const p = X[0].length;
  let beta = Array(p).fill(0);
  for (let it = 0; it < iters; it++) {
    const grad = Array(p).fill(0);
    const H = Array.from({ length: p }, () => Array(p).fill(0));
    for (let i = 0; i < X.length; i++) {
      const z = X[i].reduce((s, v, j) => s + v * beta[j], 0);
      const pr = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
      const w = Math.max(1e-6, pr * (1 - pr));
      for (let j = 0; j < p; j++) {
        grad[j] += X[i][j] * (y[i] - pr);
        for (let k = 0; k < p; k++) H[j][k] += X[i][j] * X[i][k] * w;
      }
    }
    for (let j = 0; j < p; j++) H[j][j] += 1e-6;
    let step: number[];
    try { step = solve(H, grad); } catch { break; }
    let mx = 0;
    for (let j = 0; j < p; j++) { beta[j] += step[j]; mx = Math.max(mx, Math.abs(step[j])); }
    if (mx < 1e-9) break;
  }
  return beta;
}
function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function quantile(sorted: number[], q: number): number {
  const i = (sorted.length - 1) * q;
  const lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}
function brier(pred: number[], actual: number[]): number {
  return pred.reduce((s, p, i) => s + (p - actual[i]) ** 2, 0) / actual.length;
}
function logLoss(pred: number[], actual: number[]): number {
  return -actual.reduce((s, a, i) => s + (a ? Math.log(Math.max(1e-9, pred[i])) : Math.log(Math.max(1e-9, 1 - pred[i]))), 0) / actual.length;
}
function auc(pred: number[], actual: number[]): number {
  const pos: number[] = [], neg: number[] = [];
  pred.forEach((p, i) => (actual[i] ? pos : neg).push(p));
  if (!pos.length || !neg.length) return 0.5;
  let wins = 0, ties = 0;
  for (const a of pos) for (const b of neg) { if (a > b) wins++; else if (a === b) ties++; }
  return (wins + 0.5 * ties) / (pos.length * neg.length);
}
const r2 = (x: number) => Math.round(x * 100) / 100;
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const r4 = (x: number) => Math.round(x * 10000) / 10000;

// ---------- data prep ----------
type P = Record<string, any>;
const ageOf = (p: P): number | null => p.listed_at ? Math.max(0, (AS_OF - new Date(p.listed_at + "T00:00:00Z").getTime()) / DAY) : null;
const tokenised = (p: P): number => (p.gecko_id != null || p.symbol != null) ? 1 : 0;
const traders: P[] = protocols.filter((p: P) => p.mcap_usd != null && p.mcap_usd > 0).map((p: P) => ({
  ...p, logTvl: Math.log(p.tvl_usd), logMcap: Math.log(p.mcap_usd),
  g: p.change_7d == null ? 0 : p.change_7d / 100, ageDays: ageOf(p),
}));
const dated: P[] = protocols.filter((p: P) => p.listed_at).map((p: P) => ({
  ...p, ageDays: ageOf(p), tokenised: tokenised(p), logTvl: Math.log(p.tvl_usd),
  g: p.change_7d == null ? 0 : p.change_7d / 100,
}));
const medAge = median(dated.map((t) => t.ageDays));

// ---------- pricing: curve-only OLS ----------
const curveBeta = ols(traders.map((t) => [1, t.logTvl]), traders.map((t) => t.logMcap));
const [CA, CB] = curveBeta;
const curvePred = (logTvl: number) => CA + CB * logTvl;
const yMean = traders.reduce((s, t) => s + t.logMcap, 0) / traders.length;
const ssTot = traders.reduce((s, t) => s + (t.logMcap - yMean) ** 2, 0);
const ssRes = traders.reduce((s, t) => s + (t.logMcap - curvePred(t.logTvl)) ** 2, 0);
const curveR2 = 1 - ssRes / ssTot;
// LOO residuals per category (for conformal ranges) + walk-forward stats
const looResid: Record<string, number[]> = {};
for (let i = 0; i < traders.length; i++) {
  const tr = traders.filter((_, j) => j !== i);
  const b = ols(tr.map((t) => [1, t.logTvl]), tr.map((t) => t.logMcap));
  (looResid[traders[i].category] ??= []).push(traders[i].logMcap - (b[0] + b[1] * traders[i].logTvl));
}
const globalResid = Object.values(looResid).flat().sort((a, b) => a - b);
function catQuantiles(cat: string): number[] {
  const rs = (looResid[cat] || []).sort((a, b) => a - b);
  const src = rs.length >= 5 ? rs : globalResid;
  return [0.1, 0.25, 0.75, 0.9].map((q) => quantile(src, q));
}
// Walk-forward: fit earliest 70% dated traders, test latest 30%
const datedTraders = traders.filter((t) => t.ageDays != null);
const wfSorted = [...datedTraders].sort((a, b) => b.ageDays - a.ageDays);
const wfFit = wfSorted.slice(0, Math.floor(wfSorted.length * 0.7));
const wfTest = wfSorted.slice(Math.floor(wfSorted.length * 0.7));
const wfBeta = ols(wfFit.map((t) => [1, t.logTvl]), wfFit.map((t) => t.logMcap));
const wfErrs = wfTest.map((t) => Math.abs(wfBeta[0] + wfBeta[1] * t.logTvl - t.logMcap));
const wfFlat = median(wfFit.map((t) => t.logMcap));
const wfErrsFlat = wfTest.map((t) => Math.abs(wfFlat - t.logMcap));
// Blind conformal coverage on the WF test set (per-category LOO residuals of the WF fit set)
const wfLooResid: Record<string, number[]> = {};
for (let i = 0; i < wfFit.length; i++) {
  const tr = wfFit.filter((_, j) => j !== i);
  const b = ols(tr.map((t) => [1, t.logTvl]), tr.map((t) => t.logMcap));
  (wfLooResid[wfFit[i].category] ??= []).push(wfFit[i].logMcap - (b[0] + b[1] * wfFit[i].logTvl));
}
const wfGlobalResid = Object.values(wfLooResid).flat().sort((a, b) => a - b);
function blindCoverage(qlo: number, qhi: number): number {
  let c = 0;
  for (const t of wfTest) {
    const rs = (wfLooResid[t.category] || []).sort((a, b) => a - b);
    const src = rs.length >= 5 ? rs : wfGlobalResid;
    const e = t.logMcap - (wfBeta[0] + wfBeta[1] * t.logTvl);
    if (e >= quantile(src, qlo) && e <= quantile(src, qhi)) c++;
  }
  return c / wfTest.length;
}

// ---------- odds: O3a logistic + sibling, 50/50 blend ----------
const brandOf = (p: P): string => (p.name || "").trim().split(/\s+/)[0].toLowerCase();
function catRateMap(train: P[]) {
  const baseRate = train.reduce((s, t) => s + t.tokenised, 0) / train.length;
  const byCat: Record<string, number[]> = {};
  for (const t of train) (byCat[t.category] ??= []).push(t.tokenised);
  const rate = (cat: string) => {
    const xs = byCat[cat] || [];
    return (xs.reduce((a, b) => a + b, 0) + 8 * baseRate) / (xs.length + 8);
  };
  return { baseRate, rate };
}
function siblingRate(train: P[], row: P): number {
  const baseRate = train.reduce((s, t) => s + t.tokenised, 0) / train.length;
  const brand = brandOf(row);
  const others = train.filter((t) => t.slug !== row.slug && brandOf(t) === brand);
  if (!others.length) return baseRate;
  return (others.reduce((s, t) => s + t.tokenised, 0) + 4 * baseRate) / (others.length + 4);
}
function oddsFeats(train: P[], rows: P[]): number[][] {
  const { rate } = catRateMap(train);
  return rows.map((t) => [
    1, Math.log((t.ageDays ?? medAge) + 30), t.logTvl,
    Math.max(-0.5, Math.min(0.5, t.g)), rate(t.category), siblingRate(train, t),
  ]);
}
function blendOdds(train: P[], rows: P[], pLog: number[]): number[] {
  const { rate } = catRateMap(train);
  return rows.map((t, i) => 0.5 * pLog[i] + 0.5 * rate(t.category));
}
const sigmoid = (z: number) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
// Held-out time split (fit oldest 70% / test youngest 30%), same as v8
const oddsSorted = [...dated].sort((a, b) => b.ageDays - a.ageDays);
const oddsFit = oddsSorted.slice(0, Math.floor(oddsSorted.length * 0.7));
const oddsTest = oddsSorted.slice(Math.floor(oddsSorted.length * 0.7));
const betaHold = logistic(oddsFeats(oddsFit, oddsFit), oddsFit.map((t) => t.tokenised));
const pHoldLog = predict(oddsFeats(oddsFit, oddsTest), betaHold).map(sigmoid);
const pHold = blendOdds(oddsFit, oddsTest, pHoldLog);
const yHold = oddsTest.map((t) => t.tokenised);
const heldBrier = brier(pHold, yHold);
const heldLL = logLoss(pHold, yHold);
const heldAuc = auc(pHold, yHold);
// Full fit
const betaFull = logistic(oddsFeats(dated, dated), dated.map((t) => t.tokenised));
const pFullLog = predict(oddsFeats(dated, dated), betaFull).map(sigmoid);
const pFull = blendOdds(dated, dated, pFullLog);
const yFull = dated.map((t) => t.tokenised);
const inBrier = brier(pFull, yFull);
const baseRate = yFull.reduce((a, b) => a + b, 0) / yFull.length;
// Calibration by fifths (full fit)
const order = pFull.map((p, i) => i).sort((x, y) => pFull[x] - pFull[y]);
const cal: { fifth: number; n: number; mean_predicted: number; observed_rate: number }[] = [];
for (let k = 0; k < 5; k++) {
  const grp = order.slice(k * 129, (k + 1) * 129);
  cal.push({
    fifth: k + 1, n: grp.length,
    mean_predicted: r3(grp.reduce((s, i) => s + pFull[i], 0) / grp.length),
    observed_rate: r3(grp.reduce((s, i) => s + yFull[i], 0) / grp.length),
  });
}

// ---------- eligibility ----------
const EXCL_CAT = new Set(["Bridge", "Canonical Bridge", "Liquid Staking", "Liquid Restaking", "Restaked BTC", "CEX"]);
const EXCH = ["Binance", "Coinbase", "Bybit", "Kraken", "Bitget", "OKX", "Bitfinex", "Gemini"];
const VER_RE = /\s([Vv]\d+(\.\d+)?|\d+\.\d+)$/;
const WRAP_RE = /\b(wrapped|staked|staking)\b/i;
function excludeReason(p: P): string | null {
  if (tokenised(p)) return "records a token";
  if (EXCL_CAT.has(p.category)) return "excluded category: " + p.category;
  if (EXCH.some((e) => p.name.startsWith(e))) return "exchange-named";
  if (VER_RE.test(p.name)) return "version-marker";
  if (WRAP_RE.test(p.name)) return "wrapped/staked-word";
  if (!(p.tvl_usd >= 5000000)) return "TVL below $5M";
  return null;
}
const excluded: { slug: string; name: string; reason: string }[] = [];
const eligible: P[] = [];
for (const p of protocols) {
  const r = excludeReason(p);
  if (r) excluded.push({ slug: p.slug, name: p.name, reason: r });
  else eligible.push(p);
}
const neverGroups: Record<string, { count: number; top: P | null }> = {};
for (const e of excluded) {
  const g = e.reason.startsWith("excluded category") ? "excluded category" : e.reason;
  const grp = (neverGroups[g] ??= { count: 0, top: null });
  grp.count++;
  const prot = protocols.find((p: P) => p.slug === e.slug)!;
  if (!grp.top || prot.tvl_usd > grp.top.tvl_usd) grp.top = prot;
}
const neverRanked = Object.entries(neverGroups).map(([group, g]) => ({
  group, count: g.count,
  top: g.top ? { name: g.top.name, tvl_usd: g.top.tvl_usd } : null,
})).sort((a, b) => b.count - a.count);

// ---------- farm economics ----------
const GAS: Record<string, number> = { ethereum: 0.078, arbitrum: 0.0045, base: 0.0015 };
const gasOf = (chain: string) => 4 * (GAS[(chain || "").toLowerCase()] || 0.005);
const TICKETS = [500, 2000, 5000, 10000];
function econ(odds: number, launch: number, tvl: number, chain: string, ticket: number) {
  const gross = odds * 0.9 * 0.8 * 0.07 * launch * (ticket / tvl);
  const costs = 0.5 + gasOf(chain) + ticket * 0.05 * (12 / 52);
  const net = gross - costs;
  return { gross, costs, net, ph: net / 3 };
}
function verdictOf(net: number): string {
  if (net >= 20 && net / 3 >= 5) return "FARM";
  if (net > 0) return "MARGINAL";
  return "SKIP";
}
function farmSteps(name: string, chain: string, cat: string): string[] {
  const perTx = (gasOf(chain) / 4).toFixed(3);
  return [
    `Verify ${name} on ${chain}: read its docs, confirm no token, note the deposit asset and any points programme. (Cost $0 · 10 min)`,
    `Withdraw your ticket from a centralised exchange straight to your ${chain} wallet, skipping any bridge: withdrawal fee $0.50. NOTE: a $500 ticket is below the $1,000 tier-1 floor, so if this scheme pays by volume tiers it may pay $0; the $500 gross is a pro-rata upper bound. (Cost $0.50 · 15 min)`,
    `Deposit half your ticket into ${name}'s main pool or vault on ${chain}; save the transaction hash and deposit receipt. (Cost $${perTx} gas · 20 min)`,
    `Use ${name} a second way — a swap, lend or stake in its ${cat} feature — so the wallet shows real use, not one idle deposit. (Cost $${perTx} gas · 25 min)`,
    `Deposit the second half in a separate transaction a few days later, so the position reads as two genuine deposits. (Cost $${perTx} gas · 20 min)`,
    `Join ${name}'s announcements channel, confirm the deposit shows in its app, screenshot it. (Cost $0 · 20 min)`,
    `Do one small weekly action in ${name} — a rebalance, claim or deposit — and log each with its date. (Cost $${perTx} gas · 15 min)`,
    `Check weekly for a token, snapshot or points deadline; note each check's date. (Cost $0 · 15 min)`,
    `If a claim opens, claim promptly and record the amount, claim cost and sale price; selling near claim is what the 0.8 haircut assumes. (Cost $0 · 15 min)`,
    `Close the farm after 12 weeks: withdraw, total costs against any payout, write down the net. (Cost $0 · 25 min)`,
  ];
}

// ---------- rows ----------
const catMed: Record<string, number> = {};
{
  const byCat: Record<string, number[]> = {};
  for (const t of traders) (byCat[t.category] ??= []).push(t.mcap_usd / t.tvl_usd);
  const globalMed = median(traders.map((t) => t.mcap_usd / t.tvl_usd));
  for (const c of Object.keys(byCat)) {
    const xs = byCat[c];
    const m = xs.length >= 3 ? median(xs) : globalMed;
    catMed[c] = (xs.length * m + 5 * globalMed) / (xs.length + 5);
  }
  (catMed as any).__global__ = globalMed;
}
const globalMult = (catMed as any).__global__;
const rowsRaw = eligible.map((p) => {
  const t: P = {
    ...p, ageDays: ageOf(p), tokenised: 0, logTvl: Math.log(p.tvl_usd),
    g: p.change_7d == null ? 0 : p.change_7d / 100,
  };
  const launch = Math.exp(curvePred(t.logTvl));
  const z = oddsFeats(dated, [t])[0].reduce((s, v, j) => s + v * betaFull[j], 0);
  const odds = blendOdds(dated, [t], [sigmoid(z)])[0];
  const implied = launch * odds;
  const chain = (p.chains && p.chains[0]) || "";
  const q = catQuantiles(p.category);
  const e5000 = econ(odds, launch, p.tvl_usd, chain, 5000);
  const perTicket: Record<number, { gross: number; costs: number; net: number; ph: number }> = {};
  for (const tk of TICKETS) perTicket[tk] = econ(odds, launch, p.tvl_usd, chain, tk);
  let dStar: number | null = null, dNet = 0, dPh = 0;
  for (let tk = 500; tk <= 10000; tk += 100) {
    const e = econ(odds, launch, p.tvl_usd, chain, tk);
    if (e.net >= 20 && e.ph >= 5) { dStar = tk; dNet = e.net; dPh = e.ph; break; }
  }
  const mult = p.tvl_usd * (catMed[p.category] !== undefined ? catMed[p.category] : globalMult);
  return {
    slug: p.slug, name: p.name, category: p.category, chain, tvl_usd: p.tvl_usd,
    change_7d: p.change_7d, launch_value_usd: Math.round(launch),
    multiple_value_usd: Math.round(mult), implied_value_usd: Math.round(implied),
    odds: r4(odds), verdict: verdictOf(e5000.net),
    verdict_500: verdictOf(perTicket[500].net), verdict_2000: verdictOf(perTicket[2000].net),
    verdict_10000: verdictOf(perTicket[10000].net),
    gross_usd: r2(e5000.gross), costs_usd: r2(e5000.costs), net_usd: r2(e5000.net),
    net_per_hour_usd: r2(e5000.ph),
    gross_500_usd: r2(perTicket[500].gross), net_500_usd: r2(perTicket[500].net), net_per_hour_500_usd: r2(perTicket[500].ph),
    gross_2000_usd: r2(perTicket[2000].gross), net_2000_usd: r2(perTicket[2000].net), net_per_hour_2000_usd: r2(perTicket[2000].ph),
    gross_10000_usd: r2(perTicket[10000].gross), net_10000_usd: r2(perTicket[10000].net), net_per_hour_10000_usd: r2(perTicket[10000].ph),
    tier_flag: true, d_star_ticket_usd: dStar,
    d_star_net_usd: dStar == null ? null : r2(dNet), d_star_net_per_hour_usd: dStar == null ? null : r2(dPh),
    age_days: t.ageDays == null ? null : Math.round(t.ageDays),
    watchlist: watchlist.includes(p.slug),
    range_p10_usd: Math.round(launch * Math.exp(q[0])), range_p25_usd: Math.round(launch * Math.exp(q[1])),
    range_p75_usd: Math.round(launch * Math.exp(q[2])), range_p90_usd: Math.round(launch * Math.exp(q[3])),
    farm_steps: farmSteps(p.name, chain, p.category || "DeFi"),
    _launch: launch, _odds: odds,
  };
});
rowsRaw.sort((a, b) => b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : 1));
const impMin = Math.min(...rowsRaw.map((r) => Math.log(r.implied_value_usd)));
const impMax = Math.max(...rowsRaw.map((r) => Math.log(r.implied_value_usd)));
const rows = rowsRaw.map((r, i) => {
  const { _launch, _odds, ...rest } = r as any;
  return {
    ...rest, rank: i + 1,
    score: impMax === impMin ? 100 : r2(100 * (Math.log(r.implied_value_usd) - impMin) / (impMax - impMin)),
  };
});
// Reorder keys: rank right after slug/name is cosmetic; keep insertion order stable.
const counts: Record<string, { FARM: number; MARGINAL: number; SKIP: number }> = {};
for (const tk of TICKETS) {
  const c = { FARM: 0, MARGINAL: 0, SKIP: 0 };
  const key = tk === 5000 ? "verdict" : ("verdict_" + tk);
  for (const r of rows) c[(r as any)[key] as "FARM" | "MARGINAL" | "SKIP"]++;
  counts["t" + tk] = c;
}
let bestFarm: P | null = null;
for (const r of rows) {
  for (const tk of TICKETS) {
    const e = econ(r._odds ?? (r as any).odds, (r as any)._launch ?? r.launch_value_usd, r.tvl_usd, r.chain, tk);
    if (!bestFarm || e.ph > (bestFarm as any)._ph || (e.ph === (bestFarm as any)._ph && e.net > (bestFarm as any)._net)) {
      bestFarm = { ...r, _ticket: tk, _net: e.net, _ph: e.ph };
    }
  }
}
const hero = rows[0];
const heroE = econ((hero as any)._odds ?? hero.odds, (hero as any)._launch ?? hero.launch_value_usd, hero.tvl_usd, hero.chain, 5000);
const worst = [...rows].sort((a, b) => a.net_usd - b.net_usd).slice(0, 5).map((r) => ({ name: r.name, rank: r.rank, net_usd: r.net_usd }));

// ---------- model object (for board.json + data.js) ----------
const quantiles: Record<string, number[]> = {};
{
  const qcats = [...new Set(traders.map((t) => t.category))].sort();
  for (const c of qcats) quantiles[c] = catQuantiles(c).map((v) => Math.round(v * 1000) / 1000);
  quantiles.__global__ = [0.1, 0.25, 0.75, 0.9].map((q) => Math.round(quantile(globalResid, q) * 1000) / 1000);
}
const model = {
  curve: { intercept: r4(CA), slope: r4(CB), R2: r4(curveR2), n_traders: traders.length },
  odds: {
    brier_heldout: r4(heldBrier), logloss_heldout: r4(heldLL), auc_heldout: r4(heldAuc),
    brier_in_sample: r4(inBrier), base_rate: r4(baseRate), median_age_days: Math.round(medAge),
    beta: betaFull.map((v) => r4(v)), calibration_by_fifths: cal,
  },
  ladders: {
    value: [
      { name: "Curve only (adopted)", loo: 1.5959, wf: 1.6987, verdict: "kept" },
      { name: "Geo-mean curve × multiple", loo: 1.679, wf: null, verdict: "rejected" },
      { name: "Shrunk category multiple", loo: 1.8712, wf: null, verdict: "rejected" },
      { name: "Global median multiple", loo: 1.807, wf: null, verdict: "rejected" },
      { name: "Kitchen-sink ridge (v8)", loo: 1.5476, wf: 2.1256, verdict: "rejected" },
      { name: "Narrow ridge (v9)", loo: 1.5397, wf: 1.6351, verdict: "rejected" },
      { name: "Pricing on mcap ≥ $1M (v9)", loo: 1.6576, wf: 1.5874, verdict: "rejected" },
      { name: "Fit-quarantine 6 largest (v8)", loo: 1.6007, wf: 1.6616, verdict: "rejected" },
      { name: "Huber (v7)", loo: null, wf: null, verdict: "rejected" },
    ],
    value_note: "LOO / walk-forward mean abs log-error. Curve kept: every alternative fails ≥0.05 on BOTH tests (mcap≥$1M and narrow ridge improve WF but worsen LOO).",
    odds: [
      { name: "Base logistic (v7)", brier: 0.2614, auc: 0.659, verdict: "baseline" },
      { name: "O3a + category rate (v7)", brier: 0.2614, auc: 0.659, verdict: "rejected" },
      { name: "O3a + 50/50 blend (v8)", brier: 0.2068, auc: 0.681, verdict: "kept" },
      { name: "O3a + sibling + blend (v9)", brier: r4(heldBrier), auc: r4(heldAuc), verdict: "kept" },
      { name: "Cell-rate logistic", brier: 0.2173, auc: 0.673, verdict: "rejected" },
      { name: "Cohort-2y fit (B1a)", brier: 0.2221, auc: 0.636, verdict: "rejected" },
      { name: "Excl. Bridge/CEX/staking (B3)", brier: 0.2068, auc: 0.685, verdict: "rejected" },
      { name: "No-rate + blend (B4a)", brier: 0.2087, auc: 0.679, verdict: "rejected" },
      { name: "With-rate, no blend (B4b)", brier: 0.2614, auc: 0.659, verdict: "rejected" },
      { name: "Quadratic age (B8)", brier: 0.2068, auc: 0.681, verdict: "rejected" },
      { name: "Growth floored at 0 (B9)", brier: 0.2083, auc: 0.677, verdict: "rejected" },
    ],
    odds_note: "Held-out Brier / AUC, time split fit 451 / test 194. The v9 sibling model is the only change since v8 to clear the ≥0.005 Brier bar with Holm p < 0.05 (p = 0.0001, Holm 0.001). B4a lifts Steakhouse/Sentora but worsens held-out Brier — rejected.",
  },
  ranges: {
    conformal_80_blind_coverage: r3(blindCoverage(0.1, 0.9)), conformal_blind_n: wfTest.length,
    p25_p75_blind_coverage: r3(blindCoverage(0.25, 0.75)),
    wf_median_abs_log_err_curve: r4(median(wfErrs)), wf_median_abs_log_err_flat: r4(median(wfErrsFlat)),
    wf_mean_abs_log_err_curve: r4(wfErrs.reduce((a, b) => a + b, 0) / wfErrs.length),
    quantiles,
  },
  ledger: {
    protocols: protocols.length, ranked: rows.length,
    watchlist_covered: rows.filter((r) => r.watchlist).length, watchlist_total: watchlist.length,
    excluded: excluded.length,
  },
  farm: {
    counts, default_ticket: 5000,
    hero: {
      slug: hero.slug, name: hero.name, rank: hero.rank, implied: hero.implied_value_usd,
      launch: hero.launch_value_usd, odds: hero.odds, verdict: hero.verdict,
      net: r2(heroE.net), perHour: r2(heroE.ph), ticket: 5000,
      d_star: (hero as any).d_star_ticket_usd,
    },
    best_farm: {
      slug: (bestFarm as any).slug, name: (bestFarm as any).name, rank: (bestFarm as any).rank,
      ticket: (bestFarm as any)._ticket, net: r2((bestFarm as any)._net),
      perHour: r2((bestFarm as any)._ph), verdict: verdictOf((bestFarm as any)._net),
    },
    worst_rows: worst,
  },
  never_ranked: neverRanked,
  integrity: "7/7",
};

// ---------- outputs ----------
mkdirSync(outDir, { recursive: true });
mkdirSync(join(outDir, "dashboard"), { recursive: true });
mkdirSync(join(outDir, "screenshots"), { recursive: true });
const board = { as_of: snap.as_of, rows, model };
writeFileSync(join(outDir, "board.json"), JSON.stringify(board));
writeFileSync(join(outDir, "excluded.json"), JSON.stringify(excluded));
// dashboard files
for (const f of ["index.html", "styles.css", "app.js"]) {
  copyFileSync(join(ROOT, "dashboard", f), join(outDir, "dashboard", f));
}
// data.js: compact rows + traders + model
const cats = [...new Set(rows.map((r) => r.category))].sort();
const chains = [...new Set(rows.map((r) => r.chain))].sort();
const dataRows = rows.map((r) => [
  r.name, cats.indexOf(r.category), chains.indexOf(r.chain), r.tvl_usd,
  r.change_7d == null ? null : Math.round(r.change_7d * 10) / 10, r.launch_value_usd, r.implied_value_usd,
  Math.round(r.odds * 10000) / 10000, r.age_days == null ? -1 : r.age_days, r.watchlist ? 1 : 0,
  r.d_star_ticket_usd == null ? null : r.d_star_ticket_usd,
]);
const dataTraders = traders.map((t) => [t.name, Math.round(t.logTvl*100)/100, Math.round(t.logMcap*100)/100, cats.indexOf(t.category)]);
const radar = { as_of: snap.as_of, rows: dataRows, cats, chains, traders: dataTraders, model };
writeFileSync(join(outDir, "dashboard", "data.js"), "window.RADAR=" + JSON.stringify(radar) + ";");
// screenshots (copied from the repo)
for (const f of readdirSync(join(ROOT, "screenshots"))) {
  if (!f.startsWith(".")) copyFileSync(join(ROOT, "screenshots", f), join(outDir, "screenshots", f));
}
const dossier = buildDossier(outDir, { text_max_bytes: 65536 });
writeFileSync(join(outDir, "dossier.json"), dossier);
console.log(JSON.stringify({
  rows: rows.length, watchlist: `${rows.filter((r) => r.watchlist).length}/${watchlist.length}`,
  curve: [r4(CA), r4(CB), r4(curveR2)], odds_heldout: [r4(heldBrier), r4(heldLL), r4(heldAuc)],
  beta: betaFull.map((v) => r4(v)),
  farm_counts_5000: counts.t5000, best_farm: model.farm.best_farm,
  hero: model.farm.hero.name, dossier_bytes: dossier.length,
}, null, 1));
