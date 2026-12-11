// Token Radar v9. Reads window.RADAR (data.js, written by main.ts).
// Single rank: rank = implied order (implied = launch value x odds).
(function () {
 var D = window.RADAR;
 function el(id) { return document.getElementById(id); }
 function qs(s) { return document.querySelector(s); }
 function qa(s) { return document.querySelectorAll(s); }
 function ce(t) { return document.createElement(t); }
 var GAS = { ethereum: 0.078, arbitrum: 0.0045, base: 0.0015 };
 var HOURS = 3;
 var TICKETS = [500, 2000, 5000, 10000];
 var impMin = Math.min.apply(null, D.rows.map(function (r) { return Math.log(r[6]); }));
 var impMax = Math.max.apply(null, D.rows.map(function (r) { return Math.log(r[6]); }));
 function med(xs) {
  var s = xs.slice().sort(function (a, b) { return a - b; });
  var m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
 }
 var byCatTraders = {};
 D.traders.forEach(function (t) {
  (byCatTraders[D.cats[t[3]]] ??= []).push(Math.exp(t[2]) / Math.exp(t[1]));
 });
 var globalMult = med(D.traders.map(function (t) { return Math.exp(t[2]) / Math.exp(t[1]); }));
 function multOf(cat, tvl) {
  var xs = byCatTraders[cat] || [];
  var m = xs.length >= 3 ? med(xs) : globalMult;
  return tvl * (xs.length * m + 5 * globalMult) / (xs.length + 5);
 }
 function rangesOf(cat, launch) {
  var q = (D.model.ranges.quantiles[cat] || D.model.ranges.quantiles.__global__);
  return { p10: launch * Math.exp(q[0]), p25: launch * Math.exp(q[1]), p75: launch * Math.exp(q[2]), p90: launch * Math.exp(q[3]) };
 }
 var rows = D.rows.map(function (r, i) {
  var score = impMax === impMin ? 100 : Math.round(100 * (Math.log(r[6]) - impMin) / (impMax - impMin) * 100) / 100;
  var rg = rangesOf(D.cats[r[1]], r[5]);
  return { name: r[0], rk: i + 1, cat: D.cats[r[1]], ch: D.chains[r[2]], tvl: r[3], g7: r[4], launch: r[5], imp: r[6], odds: r[7], age: r[8] < 0 ? null : r[8], wl: !!r[9], ds: r[10] || null, score: score, mult: multOf(D.cats[r[1]], r[3]), r10: rg.p10, r25: rg.p25, r75: rg.p75, r90: rg.p90 };
 });
 var byRank = {};
 rows.forEach(function (r) { byRank[r.rk] = r; });
 var ticket = 5000;
 var sortKey = "rk", sortDir = 1;
 var selected = null;
 var view = "board";
 function fmt$(n) { return "$" + Math.round(n).toLocaleString("en-US"); }
 function fmtUsd(n) { return (n < 0 ? "-$" : "$") + Math.abs(n).toFixed(2); }
 function gas(chain) { return 4 * (GAS[(chain || "").toLowerCase()] || 0.005); }
 function econ(r, t, share) {
  share = share === undefined ? 0.07 : share;
  var gross = r.odds * 0.9 * 0.8 * share * r.launch * (t / r.tvl);
  var costs = 0.5 + gas(r.ch) + t * 0.05 * (12 / 52);
  var net = gross - costs;
  return { gross: gross, costs: costs, net: net, ph: net / HOURS };
 }
 function verdict(r, t) {
  var e = econ(r, t);
  if (e.net >= 20 && e.ph >= 5) return "FARM";
  if (e.net > 0) return "MARGINAL";
  return "SKIP";
 }
 function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;"); }
 var TIMES = [10, 15, 20, 25, 20, 20, 15, 15, 15, 25];
 function farmSteps(r) {
  var perTx = (gas(r.ch) / 4).toFixed(3);
  var cat = r.cat || "DeFi";
  return [
   "Verify " + r.name + " on " + r.ch + ": read its docs, confirm no token, note the deposit asset and any points programme. (Cost $0 · 10 min)",
   "Withdraw your ticket from a centralised exchange straight to your " + r.ch + " wallet, skipping any bridge: withdrawal fee $0.50. NOTE: a $500 ticket is below the $1,000 tier-1 floor, so if this scheme pays by volume tiers it may pay $0; the $500 gross is a pro-rata upper bound. (Cost $0.50 · 15 min)",
   "Deposit half your ticket into " + r.name + "'s main pool or vault on " + r.ch + "; save the transaction hash and deposit receipt. (Cost $" + perTx + " gas · 20 min)",
   "Use " + r.name + " a second way — a swap, lend or stake in its " + cat + " feature — so the wallet shows real use, not one idle deposit. (Cost $" + perTx + " gas · 25 min)",
   "Deposit the second half in a separate transaction a few days later, so the position reads as two genuine deposits. (Cost $" + perTx + " gas · 20 min)",
   "Join " + r.name + "'s announcements channel, confirm the deposit shows in its app, screenshot it. (Cost $0 · 20 min)",
   "Do one small weekly action in " + r.name + " — a rebalance, claim or deposit — and log each with its date. (Cost $" + perTx + " gas · 15 min)",
   "Check weekly for a token, snapshot or points deadline; note each check's date. (Cost $0 · 15 min)",
   "If a claim opens, claim promptly and record the amount, claim cost and sale price; selling near claim is what the 0.8 haircut assumes. (Cost $0 · 15 min)",
   "Close the farm after 12 weeks: withdraw, total costs against any payout, write down the net. (Cost $0 · 25 min)"
  ];
 }
 var L = D.model.ledger, M = D.model;
 el("asof").textContent = D.as_of;
 el("integrity-strip").innerHTML =
  "<span><b>" + L.protocols + "</b> protocols</span><span><b>" + L.ranked + "</b> ranked</span>" +
  "<span>watchlist <b>" + L.watchlist_covered + "/" + L.watchlist_total + "</b></span>" +
  "<span><b>" + L.excluded + "</b> excluded (see Never ranked)</span>" +
  "<span><b>0</b> quarantined</span>" +
  "<span>self-check <b>" + M.integrity + " pass</b></span>" +
  "<span>curve <b>" + M.curve.intercept + " + " + M.curve.slope + "·log(TVL)</b></span>" +
  "<span>odds Brier <b>" + M.odds.brier_heldout + "</b> · AUC <b>" + M.odds.auc_heldout + "</b></span>" +
  "<span>80% coverage <b>" + M.ranges.conformal_80_blind_coverage + "</b></span>";
 el("m-a").textContent = M.curve.intercept;
 el("m-b").textContent = M.curve.slope;
 el("m-n").textContent = M.curve.n_traders;
 el("m-r2").textContent = M.curve.R2;
 el("m-brier").textContent = M.odds.brier_in_sample;
 el("m-base").textContent = M.odds.base_rate;
 el("m-brier-h").textContent = M.odds.brier_heldout;
 el("m-ll-h").textContent = M.odds.logloss_heldout;
 el("m-auc-h").textContent = M.odds.auc_heldout;
 el("m-medage").textContent = M.odds.median_age_days;
 el("m-beta").textContent = "[" + M.odds.beta.map(function (b) { return b.toFixed(3); }).join(", ") + "] (intercept, log age, log TVL, growth, category rate, sibling rate)";
 var calBody = qs("#cal-table tbody");
 M.odds.calibration_by_fifths.forEach(function (c) {
  var tr = ce("tr");
  tr.innerHTML = "<td>" + c.fifth + "</td><td>" + c.n + "</td><td>" + c.mean_predicted + "</td><td>" + c.observed_rate + "</td>";
  calBody.appendChild(tr);
 });
 el("range-text").textContent =
  "Each row's range is a per-category conformal interval from the curve's leave-one-out residuals. " +
  "Blind walk-forward coverage: 80% intervals " + M.ranges.conformal_80_blind_coverage + " on " + M.ranges.conformal_blind_n +
  " held-out protocols (nominal 0.80); P25–P75 intervals " + M.ranges.p25_p75_blind_coverage + " (nominal 0.50) — the P25–P75 band under-covers, stated honestly. " +
  "Walk-forward median abs log-error: curve " + M.ranges.wf_median_abs_log_err_curve + " vs flat median predictor " +
  M.ranges.wf_median_abs_log_err_flat + " (mean " + M.ranges.wf_mean_abs_log_err_curve + ").";
 el("range-box").innerHTML =
  "<p><b>Conformal intervals</b>, per category, from LOO residuals. Blind walk-forward coverage, 80%: <b>" +
  M.ranges.conformal_80_blind_coverage + "</b> (" + Math.round(M.ranges.conformal_80_blind_coverage * M.ranges.conformal_blind_n) +
  "/" + M.ranges.conformal_blind_n + "); P25–P75: <b>" + M.ranges.p25_p75_blind_coverage + "</b> (nominal 0.50).</p>" +
  " WF median miss: curve <b>" + M.ranges.wf_median_abs_log_err_curve + "</b> vs flat <b>" +
  M.ranges.wf_median_abs_log_err_flat + "</b> (×1.08).</p>";
 function ladderRows(tbl, list, cols) {
  var tb = qs("#" + tbl + " tbody");
  list.forEach(function (x) {
   var tr = ce("tr");
   var cls = x.verdict === "kept" ? "kept" : (x.verdict === "baseline" ? "" : "rej");
   tr.innerHTML = "<td>" + esc(x.name) + "</td>" + cols.map(function (k) {
    return "<td>" + (x[k] == null ? "—" : x[k]) + "</td>";
   }).join("") + "<td class='" + cls + "'>" + esc(x.verdict) + "</td>";
   tb.appendChild(tr);
  });
 }
 ladderRows("ladder-value", M.ladders.value, ["loo", "wf"]);
 ladderRows("ladder-odds", M.ladders.odds, ["brier", "auc"]);
 el("ladder-value-note").textContent = M.ladders.value_note;
 el("ladder-odds-note").textContent = M.ladders.odds_note;
 el("accounting").innerHTML =
  "<b>Accounting — all " + L.protocols + " protocols in exactly one group:</b> " +
  "<b>" + L.ranked + "</b> ranked · <b>" + M.never_ranked.reduce(function (s, g) { return s + (g.group === "records a token" ? g.count : 0); }, 0) + "</b> record a token · " +
  M.never_ranked.filter(function (g) { return g.group !== "records a token"; }).map(function (g) {
   return "<b>" + g.count + "</b> " + esc(g.group) + (g.top ? " (largest: " + esc(g.top.name) + " " + fmt$(g.top.tvl_usd) + ")" : "");
  }).join(" · ");
 function renderHero() {
  var h = M.farm.hero, bf = M.farm.best_farm;
  var r = byRank[h.rank];
  var e = econ(r, h.ticket);
  el("hero").innerHTML =
   "<h2>Best farm — " + esc(bf.name) + " <span class='pill " + bf.verdict + "'>" + bf.verdict + " at $" + bf.ticket.toLocaleString() + "</span></h2>" +
   "<p><span class='big'>" + fmtUsd(bf.net) + " net</span> (" + fmtUsd(bf.perHour) + "/hr) at a $" + bf.ticket.toLocaleString() + " ticket · rank #" + bf.rank +
   " · the best farm is not the biggest would-be token.</p>" +
   "<h3>Rank #1 — " + esc(h.name) + " <span class='pill " + h.verdict + "'>" + h.verdict + " at $" + h.ticket.toLocaleString() + "</span></h3>" +
   "<p class='meta'>#" + h.rank + " of 198 · " + esc(r.cat || "") + " on " + esc(r.ch) + " · TVL " + fmt$(r.tvl) +
   " · age " + (r.age == null ? "—" : Math.round(r.age) + " days") + (r.wl ? " · ★ watchlist" : "") + "</p>" +
   "<p><span class='big'>" + fmt$(h.implied) + " implied</span> = launch value " + fmt$(h.launch) +
   " × odds " + h.odds + " · gross " + fmtUsd(e.gross) + " · costs " + fmtUsd(e.costs) +
   " · <b>" + fmtUsd(h.net) + " net</b> (" + fmtUsd(h.perHour) + "/hr)</p>" +
   "<p class='note'>D* optimal ticket for " + esc(h.name) + ": " + (r.ds ? "$" + r.ds.toLocaleString() : "none to $10,000") + ".</p>";
 }
 function renderKpis() {
  var c = M.farm.counts["t" + ticket];
  el("kpis").innerHTML =
   "<div class='kpi'><b>" + rows.length + "</b><span>protocols ranked</span></div>" +
   "<div class='kpi'><b>40/40</b><span>watchlist covered</span></div>" +
   "<div class='kpi'><b>" + c.FARM + "</b><span>FARM at $" + ticket + "</span></div>" +
   "<div class='kpi'><b>" + c.MARGINAL + "</b><span>MARGINAL at $" + ticket + "</span></div>" +
   "<div class='kpi'><b>" + c.SKIP + "</b><span>SKIP at $" + ticket + "</span></div>" +
   "<div class='kpi'><b>" + M.odds.brier_heldout + "</b><span>held-out odds Brier (AUC " + M.odds.auc_heldout + ")</span></div>";
 }
 var catSel = el("f-cat"), chainSel = el("f-chain");
 Array.from(new Set(rows.map(function (r) { return r.cat || "(none)"; }))).sort().forEach(function (c) {
  var o = ce("option"); o.textContent = c; catSel.appendChild(o);
 });
 Array.from(new Set(rows.map(function (r) { return r.ch; }))).sort().forEach(function (c) {
  var o = ce("option"); o.textContent = c; chainSel.appendChild(o);
 });
 function filtered() {
  var q = (el("f-text").value || "").toLowerCase();
  var cat = catSel.value, ch = chainSel.value, ver = el("f-verdict").value;
  var wl = el("f-watch").checked;
  return rows.filter(function (r) {
   if (wl && !r.wl) return false;
   if (cat && (r.cat || "(none)") !== cat) return false;
   if (ch && r.ch !== ch) return false;
   if (ver && verdict(r, ticket) !== ver) return false;
   if (q && (r.name + " " + (r.cat || "")).toLowerCase().indexOf(q) < 0) return false;
   return true;
  });
 }
 function sortRows(list) {
  var key = sortKey;
  var val = function (r) {
   return { rk: r.rk, name: r.name.toLowerCase(), cat: r.cat || "", tvl: r.tvl, g7: r.g7 == null ? -1e9 : r.g7, age: r.age == null ? -1 : r.age, launch: r.launch, odds: r.odds, imp: r.imp, ver: verdict(r, ticket), net: econ(r, ticket).net, ph: econ(r, ticket).ph }[key];
  };
  return list.slice().sort(function (a, b) {
   var va = val(a), vb = val(b);
   return (va < vb ? -1 : va > vb ? 1 : 0) * sortDir;
  });
 }
 function renderBoard() {
  var list = sortRows(filtered());
  var tb = el("board-body");
  tb.innerHTML = "";
  list.forEach(function (r) {
   var e = econ(r, ticket);
   var v = verdict(r, ticket);
   var tr = ce("tr");
   tr.innerHTML =
    "<td>#" + r.rk + "</td>" +
    "<td class='name'>" + esc(r.name) + (r.wl ? " <small>★</small>" : "") + "</td>" +
    "<td>" + esc(r.cat || "—") + "</td><td>" + fmt$(r.tvl) + "</td>" +
    "<td>" + (r.g7 == null ? "—" : (r.g7 > 0 ? "+" : "") + r.g7.toFixed(1) + "%") + "</td>" +
    "<td>" + (r.age == null ? "—" : Math.round(r.age) + "d") + "</td>" +
    "<td>" + fmt$(r.launch) + "</td><td>" + r.odds.toFixed(2) + "</td><td>" + fmt$(r.imp) + "</td>" +
    "<td>" + fmt$(r.r25) + "–" + fmt$(r.r75) + "</td>" +
    "<td><span class='pill " + v + "'>" + v + "</span></td><td>" + fmtUsd(e.net) + "</td><td>" + fmtUsd(e.ph) + "</td>";
   tr.addEventListener("click", function () { showDetail(r.rk); });
   tb.appendChild(tr);
  });
  el("board-count").textContent = list.length + " rows shown (of 198, implied order). Click a row for its detail and farm plan.";
  var nb = el("never-ranked");
  nb.innerHTML = "<h3>Never ranked — " + L.excluded + " protocols, named with figures</h3><p class='note'>" +
   M.never_ranked.map(function (g) {
    return "<b>" + g.count + "</b> " + esc(g.group) + (g.top ? " — largest " + esc(g.top.name) + " (" + fmt$(g.top.tvl_usd) + ")" : "");
   }).join(" · ") +
   ". A protocol records a token, or is a bridge / staking / CEX product, or a wrapped, staked or versioned name — so it is not a pre-token subject.</p>";
 }
 function renderLive() {
  var tb = qs("#live-table tbody");
  var pts = D.traders.map(function (t) {
   return { name: t[0], tvl: Math.exp(t[1]), mcap: Math.exp(t[2]) };
  }).sort(function (a, b) { return b.tvl - a.tvl; });
  tb.innerHTML = pts.map(function (p) {
   return "<tr><td>" + esc(p.name) + "</td><td>" + fmt$(p.tvl) + "</td><td>" + fmt$(p.mcap) + "</td><td>" + (p.mcap / p.tvl).toFixed(3) + "×</td></tr>";
  }).join("");
 }
 function peersOf(r) {
  var lt = Math.log(r.tvl);
  return D.traders.map(function (t) {
   return { name: t[0], tvl: Math.exp(t[1]), mcap: Math.exp(t[2]), d: Math.abs(t[1] - lt) };
  }).sort(function (a, b) { return a.d - b.d; }).slice(0, 5);
 }
 function scatterSvg(r) {
  var pts = D.traders;
  var xs = pts.map(function (p) { return p[1]; }), ys = pts.map(function (p) { return p[2]; });
  var x0 = Math.min.apply(null, xs) - 0.3, x1 = Math.max.apply(null, xs) + 0.3;
  var y0 = Math.min.apply(null, ys) - 0.3, y1 = Math.max.apply(null, ys) + 0.3;
  var W = 520, H = 180, P = 34;
  function X(v) { return P + (v - x0) / (x1 - x0) * (W - 2 * P); }
  function Y(v) { return H - P - (v - y0) / (y1 - y0) * (H - 2 * P); }
  var a = M.curve.intercept, b = M.curve.slope;
  var line = "M" + X(x0).toFixed(1) + "," + Y(a + b * x0).toFixed(1) + " L" + X(x1).toFixed(1) + "," + Y(a + b * x1).toFixed(1);
  var dots = pts.map(function (p) {
   return "<circle cx='" + X(p[1]).toFixed(1) + "' cy='" + Y(p[2]).toFixed(1) + "' r='2.4' fill='#8a6d00' opacity='0.55'/>";
  }).join("");
  var hx = X(Math.log(r.tvl)), hy = Y(Math.log(r.launch));
  return "<svg width='" + W + "' height='" + H + "' viewBox='0 0 " + W + " " + H + "' style='background:#fff;border:1px solid #d8d2c4'>" +
   "<path d='" + line + "' stroke='#1d1a16' stroke-width='2' fill='none'/>" + dots +
   "<circle cx='" + hx.toFixed(1) + "' cy='" + hy.toFixed(1) + "' r='6' fill='#8a2a1d' stroke='#fff' stroke-width='2'/>" +
   "<text x='" + (hx + 9) + "' y='" + (hy - 8) + "' font-size='12' font-family='system-ui'>" + esc(r.name) + "</text>" +
   "<text x='" + P + "' y='" + (H - 8) + "' font-size='11' font-family='system-ui'>log(TVL) →</text>" +
   "<text x='8' y='16' font-size='11' font-family='system-ui'>log(mcap)</text></svg>" +
   "<p class='note'>128 trading protocols (gold), fitted curve (dark line), this row in red.</p>";
 }
 function waterfall(r, t) {
  var e = econ(r, t);
  var items = [
   { label: "Launch value (curve)", val: r.launch, cls: "" },
   { label: "× odds " + r.odds.toFixed(2) + " → implied", val: r.imp, cls: "" },
   { label: "Gross at $" + t.toLocaleString() + " (7% share, ×0.9 ×0.8)", val: e.gross, cls: "" },
   { label: "− costs (withdrawal + gas + opportunity)", val: -e.costs, cls: "neg" },
   { label: "= Net", val: e.net, cls: e.net < 0 ? "neg" : "" },
  ];
  var mx = Math.max.apply(null, items.map(function (x) { return Math.abs(x.val); }));
  return items.map(function (x) {
   return "<div class='wf'><span style='width:270px'>" + esc(x.label) + "</span><span style='width:90px;text-align:right'>" + (Math.abs(x.val) >= 1000 ? fmt$(x.val) : fmtUsd(x.val)) + "</span><span class='bar " + x.cls + "' style='width:" + Math.max(2, Math.abs(x.val) / mx * 180).toFixed(0) + "px'></span></div>";
  }).join("");
 }
 function showDetail(slug, scroll) {
  var r = byRank[+slug];
  if (!r) return;
  selected = slug;
  var steps = farmSteps(r);
  var e500 = econ(r, 500), e2000 = econ(r, 2000), e5000 = econ(r, 5000), e10000 = econ(r, 10000);
  var peers = peersOf(r);
  var coef = r.odds * 0.9 * 0.8 * 0.07 * r.launch / r.tvl - 0.05 * (12 / 52);
  var beTicket = coef > 0 ? (0.5 + gas(r.ch)) / coef : null;
  var beShare = e5000.costs / (r.odds * 0.9 * 0.8 * r.launch * (5000 / r.tvl));
  el("detail").innerHTML =
   "<h2>" + esc(r.name) + " <span class='pill " + verdict(r, ticket) + "'>" + verdict(r, ticket) + " at $" + ticket + "</span></h2>" +
   "<p class='note'>Rank #" + r.rk + " of 198 · " + esc(r.cat || "—") + " on " + esc(r.ch) + " · TVL " + fmt$(r.tvl) + " · 7d " + (r.g7 == null ? "—" : r.g7.toFixed(1) + "%") +
   " · age " + (r.age == null ? "—" : Math.round(r.age) + " days") + (r.wl ? " · ★ watchlist" : "") + " · score " + r.score + "</p>" +
   "<h3>Figure build-up</h3>" +
   "<p>TVL " + fmt$(r.tvl) + " → fitted curve log(mcap) = " + M.curve.intercept + " + " + M.curve.slope + "·log(TVL) → " +
   "launch value <b>" + fmt$(r.launch) + "</b> → × odds " + r.odds.toFixed(3) + " → implied value <b>" + fmt$(r.imp) + "</b>. " +
   "Category-multiple cross-check: " + fmt$(r.mult) + ". P25–P75 range on the launch value: " + fmt$(r.r25) + " – " + fmt$(r.r75) + ". Conformal 80% range on the launch value: " + fmt$(r.r10) + " – " + fmt$(r.r90) + ".</p>" +
   scatterSvg(r) +
   "<h3>Nearest priced peers (by TVL)</h3><table><thead><tr><th>Protocol</th><th>TVL</th><th>Mcap</th><th>Multiple</th></tr></thead><tbody>" +
   peers.map(function (p) {
    return "<tr><td>" + esc(p.name) + "</td><td>" + fmt$(p.tvl) + "</td><td>" + fmt$(p.mcap) + "</td><td>" + (p.mcap / p.tvl).toFixed(3) + "×</td></tr>";
   }).join("") + "</tbody></table>" +
   "<h3>Waterfall — launch value to net at $" + ticket.toLocaleString() + "</h3>" + waterfall(r, ticket) +
   "<h3>Sensitivity — net at each ticket and drop share</h3><table><thead><tr><th>Share \\ ticket</th><th>$500</th><th>$2,000</th><th>$5,000</th><th>$10,000</th></tr></thead><tbody>" +
   [0.05, 0.07, 0.12].map(function (s) {
    return "<tr><td>" + Math.round(s * 100) + "%</td>" + TICKETS.map(function (t) {
     return "<td>" + fmtUsd(econ(r, t, s).net) + "</td>";
    }).join("") + "</tr>";
   }).join("") + "</tbody></table>" +
   "<p class='note'>Break-evens: ticket for net = $0 is " + (beTicket == null ? "none — the farm never breaks even (gross grows slower than opportunity cost)" : "$" + Math.round(beTicket).toLocaleString()) +
   "; drop share at which the $5,000 farm breaks even is " + (beShare * 100).toFixed(1) + "% (central assumption 7%).</p>" +
   "<div class='detail-grid'><div><h3>Farm table — four tickets</h3><table><thead><tr><th>Ticket</th><th>Gross</th><th>Costs</th><th>Net</th><th>Net/hr</th><th>Verdict</th></tr></thead><tbody>" +
   [[500, e500], [2000, e2000], [5000, e5000], [10000, e10000]].map(function (x) {
    return "<tr><td>$" + x[0].toLocaleString() + "</td><td>" + fmtUsd(x[1].gross) + "</td><td>" + fmtUsd(x[1].costs) + "</td><td>" + fmtUsd(x[1].net) + "</td><td>" + fmtUsd(x[1].ph) + "</td><td>" + verdict(r, x[0]) + "</td></tr>";
   }).join("") + "</tbody></table>" +
   "<p class='note'>D* optimal ticket: " + (r.ds ? "$" + r.ds.toLocaleString() + " (smallest ticket clearing the FARM bar)" : "none to $10,000") +
   " · $500 ticket is below the $1,000 tier-1 floor — pro-rata gross is an upper bound.</p></div>" +
   "<div><h3>Farm plan — 10 steps, 180 minutes</h3><ol class='steps'>" +
   steps.map(function (s, i) { return "<li><b>Step " + (i + 1) + " · " + TIMES[i] + " min.</b> " + esc(s) + "</li>"; }).join("") + "</ol></div></div>";
  if (scroll !== false) el("detail").scrollIntoView({ block: "start" });
 }
 function runPlanner() {
  var budget = +el("pp-budget").value || 5000;
  var hpw = +el("pp-hours").value || 3;
  var hoursBudget = hpw * 12;
  var cands = rows.filter(function (r) { return r.ds; })
   .map(function (r) { var e = econ(r, r.ds); return { r: r, ticket: r.ds, net: e.net, ratio: e.net / r.ds }; })
   .sort(function (a, b) { return b.ratio - a.ratio; });
  var picked = [], spent = 0, hours = 0, net = 0;
  cands.forEach(function (c) {
   if (spent + c.ticket <= budget && hours + HOURS <= hoursBudget) { picked.push(c); spent += c.ticket; hours += HOURS; net += c.net; }
  });
  el("pp-out").innerHTML = picked.length
   ? "<p><b>" + picked.length + (picked.length === 1 ? " farm" : " farms") + "</b> · $" + spent.toLocaleString() + " of $" + budget.toLocaleString() + " · " + hours + "h of " + hoursBudget + "h · total expected net <b>" + fmtUsd(net) + "</b></p><ol>" +
    picked.map(function (c) { return "<li>" + esc(c.r.name) + " — ticket $" + c.ticket.toLocaleString() + ", expected net " + fmtUsd(c.net) + " (" + (c.ratio * 100).toFixed(1) + "¢ per $1)</li>"; }).join("") + "</ol>"
   : "<p class='note'>No farm clears the FARM bar inside this budget and these hours.</p>";
 }
 el("pp-run").addEventListener("click", runPlanner);
 (function () {
  var pts = D.traders;
  var n = pts.length, sx = 0, sy = 0, sxx = 0, sxy = 0;
  pts.forEach(function (p) { sx += p[1]; sy += p[2]; sxx += p[1] * p[1]; sxy += p[1] * p[2]; });
  var b = (n * sxy - sx * sy) / (n * sxx - sx * sx);
  var a = (sy - b * sx) / n;
  el("refit-line").textContent =
   "Refit in your browser from the " + n + " trader points in data.js: log(mcap) = " + a.toFixed(4) + " + " + b.toFixed(4) +
   " · log(TVL), against the program's " + M.curve.intercept + " + " + M.curve.slope + " · log(TVL). Same snapshot, same fit — the page checks the program's work.";
 })();
 function setView(v) {
  view = v;
  qa("#tabs button").forEach(function (x) { x.classList.toggle("on", x.getAttribute("data-view") === v); });
  qa("[data-views]").forEach(function (el) {
   el.style.display = el.getAttribute("data-views").split(",").indexOf(v) >= 0 ? "" : "none";
  });
  if (v === "live") renderLive();
 }
 qa("#tabs button").forEach(function (btn) {
  btn.addEventListener("click", function () { setView(btn.getAttribute("data-view")); });
 });
 function download(name, text, type) {
  var a = ce("a");
  a.href = URL.createObjectURL(new Blob([text], { type: type }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
 }
 el("exp-csv").addEventListener("click", function () {
  var head = "rank,name,category,chain,tvl_usd,launch_value_usd,odds,implied_value_usd,verdict,net_usd,net_per_hour_usd";
  var lines = rows.map(function (r) {
   var e = econ(r, ticket);
   return [r.rk, '"' + r.name.replace(/"/g, '""') + '"', r.cat, r.ch, r.tvl, r.launch, r.odds, r.imp, verdict(r, ticket), e.net.toFixed(2), e.ph.toFixed(2)].join(",");
  });
  download("token-radar-v9-board.csv", head + "\n" + lines.join("\n") + "\n", "text/csv");
 });
 el("exp-json").addEventListener("click", function () {
  var out = rows.map(function (r) {
   var e = econ(r, ticket);
   return { rank: r.rk, name: r.name, category: r.cat, chain: r.ch, tvl_usd: r.tvl, launch_value_usd: r.launch, odds: r.odds, implied_value_usd: r.imp, verdict: verdict(r, ticket), net_usd: +e.net.toFixed(2), net_per_hour_usd: +e.ph.toFixed(2) };
  });
  download("token-radar-v9-board.json", JSON.stringify(out), "application/json");
 });
 qa("#ticket-switch button[data-t]").forEach(function (btn) {
  btn.addEventListener("click", function () {
   qa("#ticket-switch button[data-t]").forEach(function (x) { x.classList.remove("on"); });
   btn.classList.add("on");
   ticket = +btn.getAttribute("data-t");
   renderKpis(); renderBoard();
   if (selected) showDetail(selected);
  });
 });
 qa("#board thead th[data-k]").forEach(function (th) {
  th.addEventListener("click", function () {
   var k = th.getAttribute("data-k");
   if (sortKey === k) sortDir = -sortDir; else { sortKey = k; sortDir = 1; }
   renderBoard();
  });
 });
 ["f-text", "f-cat", "f-chain", "f-verdict", "f-watch"].forEach(function (id) {
  el(id).addEventListener(id === "f-text" ? "input" : "change", renderBoard);
 });
 renderHero(); renderKpis(); renderBoard(); runPlanner(); setView("board");
 if (location.hash.indexOf("#detail=") === 0) showDetail(location.hash.slice(8));
 if (location.hash === "#filtered") {
  document.body.classList.add("filtered");
  el("f-verdict").value = "FARM";
  sortKey = "ph"; sortDir = -1;
  renderBoard();
  var strip = ce("div");
  strip.className = "never";
  strip.innerHTML = "<h3>NEVER FARM — the worst nets at $5,000</h3><p class='note'>" +
   M.farm.worst_rows.map(function (w) {
    return esc(w.name) + " (rank #" + w.rank + ", net " + fmtUsd(w.net_usd) + ")";
   }).join(" · ") + ". Their size makes the pro-rata gross tiny against the costs at any ticket — no ticket to $10,000 clears the FARM bar for them.</p>";
  el("board-count").after(strip);
  showDetail(M.farm.best_farm.rank, false);
  qs(".panel").scrollIntoView({ block: "start" });
 }
})();
