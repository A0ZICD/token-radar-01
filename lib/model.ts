// Token Radar's model, radar-3.
//
// What it does, in one paragraph: it prices a protocol that records no token
// by the price the market already puts on comparable protocols that do have
// one. It fits a log-log curve of market cap on TVL over the snapshot's own
// token-bearing protocols, then scores every pre-token protocol on that curve
// with two small, stated adjustments: seven-day TVL growth and how long the
// protocol has run with no token. It validates the curve two ways and reports
// both numbers honestly, because the fit is weak and the reader should know.
//
// Why log-log, not a single multiple: the market does not price TVL linearly.
// In this snapshot the median market-cap/TVL ratio falls as TVL rises -- about
// 0.42 for $5M-$50M of TVL, 0.17 for $50M-$200M, 0.08 for $200M-$1B and 0.03
// above $1B -- so a flat multiple (the starter's 0.25x) overvalues the giants
// and undervalues the small. A log-log fit (log mcap = alpha + beta log TVL,
// beta about 0.52 here) follows that curve instead of fighting it.
//
// Why the two adjustments are priors, not fitted coefficients: fitting growth
// and age as extra regressors on the same 128 protocols made the held-out
// error worse (median |log error| 1.39 against 1.22 for the log-log curve
// alone), and the fitted growth coefficient came out negative, which is
// noise, not signal. So growth and age enter as small, conservative priors
// with their weights stated in the open, and the fitted curve carries the
// value. Nothing in the model names a protocol: every number comes from the
// snapshot's figures.
//
// The farm plan is sized by the protocol's implied value, in four bands
// (large $400 / mid $250 / standard $150 / small $75 of capital, with the
// weekly action, hold and gas scaled the same way), because the plan should
// scale with the opportunity the row is ranked on. The old TVL tiers
// ($50/$100/$150/$250 at $100M/$1B/$5B) almost never differentiated: no
// protocol reaches $5B of TVL, so 199 of 226 rows shared one $50 plan.
//
// Validation, computed from the snapshot at every run (no stored constants):
// leave-one-out over the 128 fitted protocols, and two walk-forward splits
// that fit on protocols listed before 2025-01-01 and before 2024-01-01 and
// test on those listed after, so the curve's stability is shown on more than
// one cut. All are reported in the dashboard's model panel, beside the starter
// baseline's error on the same protocols, so the improvement is measured, not
// claimed. The panel also charts the fitted curve against the 128 protocols
// it was fitted on, from the same points the fit uses.
//
// Determinism: the fit is closed-form least squares, the validation refits it
// a fixed number of times, every sort has an explicit comparator, and there
// is no clock and no randomness anywhere. The same snapshot bytes give the
// same board bytes.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface BoardRow {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  rank: number;
  implied_value_usd: number;
  /** The fitted peer multiple at this TVL, before the growth and maturity priors. */
  peer_multiple: number;
  /** The fitted curve's value at this TVL, before the priors. */
  base_value_usd: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  farm_steps: string[];
  /** True when the protocol is on the snapshot's watchlist (TVL at or above the floor). */
  is_watchlist: boolean;
  /** Share of the snapshot's protocols in this category that record a token. */
  token_rate_category: number | null;
  /** Share of the snapshot's protocols in this age band that record a token. */
  token_rate_age: number | null;
}

/** The fitted peer curve and the priors that adjust it. */
export interface ModelParams {
  kind: 'loglog-peer-multiple';
  /** Intercept of log(mcap) = alpha + beta * log(TVL), fitted on the snapshot. */
  alpha: number;
  /** Slope of the same fit. */
  beta: number;
  /** Protocols the fit used: token-bearing, mcap > 0, TVL > 0. */
  fit_n: number;
  /** R-squared of the log-log fit. */
  r2: number;
  /** Standard deviation of the log residuals. */
  residual_sd: number;
  growth_floor: number;
  growth_cap: number;
  /** Prior weight on seven-day growth; a stated prior, not a fitted coefficient. */
  growth_weight: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  /** Median mcap/TVL by TVL bin, from the fitted protocols, for the model panel. */
  bins: { label: string; n: number; median_multiple: number }[];
  /** The fitted protocols' (log TVL, log mcap) points, rounded to 3 decimals, for the model panel's chart. */
  fit_points: { log_tvl: number; log_mcap: number }[];
}

export interface Validation {
  /** Leave-one-out over the fitted protocols. */
  loo: { n: number; median_abs_log_err: number; mean_abs_log_err: number; within_2x: number; within_3x: number };
  /** Walk-forward: fit on protocols listed before 2025-01-01, test on the rest. */
  age_split: { train_n: number; test_n: number; median_abs_log_err: number; within_2x: number; within_3x: number };
  /** Walk-forward, second cut: fit on protocols listed before 2024-01-01, test on the rest. */
  age_split_2: { train_n: number; test_n: number; median_abs_log_err: number; within_2x: number; within_3x: number };
  /** The starter baseline (a flat 0.25x multiple with its own priors) scored on the same protocols. */
  starter: { n: number; median_abs_log_err: number; within_2x: number; within_3x: number };
}

export interface Board {
  rows: BoardRow[];
  model: ModelParams;
  validation: Validation;
  live: SnapshotProtocol[];
  token_rates: {
    by_category: Record<string, { total: number; with_token: number; rate: number }>;
    by_age_band: Record<string, { total: number; with_token: number; rate: number }>;
  };
}

export const MODEL_VERSION = 'radar-3';

// --- the priors (method, not data) -------------------------------------------

const GROWTH_FLOOR = -60;
const GROWTH_CAP = 120;
const GROWTH_WEIGHT = 0.25;
const MATURITY_FLOOR = 0.6;
const MATURITY_RANGE = 0.4;
const MATURITY_DAYS = 1095;
const UNKNOWN_AGE_DAYS = 365;
/** The walk-forward splits: fit on protocols listed before this day, test after. Two cuts, so the curve's stability is shown on more than one. */
const SPLIT_DATE = '2025-01-01';
const SPLIT_DATE_2 = '2024-01-01';
const TVL_BINS: { label: string; lo: number; hi: number }[] = [
  { label: '$5M\u2013$50M', lo: 5_000_000, hi: 50_000_000 },
  { label: '$50M\u2013$200M', lo: 50_000_000, hi: 200_000_000 },
  { label: '$200M\u2013$1B', lo: 200_000_000, hi: 1_000_000_000 },
  { label: '$1B+', lo: 1_000_000_000, hi: Infinity },
];

// --- small helpers ------------------------------------------------------------

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
};
const bySlug = (a: SnapshotProtocol, b: SnapshotProtocol): number => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);

/** A protocol records a token when DefiLlama carries any of its three token fields. */
export const hasToken = (p: SnapshotProtocol): boolean => p.mcap_usd !== null || p.gecko_id !== null || p.symbol !== null;
/** A protocol records no token when all three token fields are null. */
export const isPreToken = (p: SnapshotProtocol): boolean => p.mcap_usd === null && p.gecko_id === null && p.symbol === null;

/** The watchlist rule's name filter, as the snapshot's README states it. */
const VERSIONED_NAME = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const rankablePreToken = (p: SnapshotProtocol): boolean => isPreToken(p) && p.category !== 'CEX' && !VERSIONED_NAME.test(p.name);

const ageDays = (p: SnapshotProtocol, asOfMs: number): number | null => {
  if (p.listed_at === null) return null;
  return Math.max(0, Math.floor((asOfMs - Date.parse(`${p.listed_at}T00:00:00Z`)) / 86_400_000));
};

// --- the fitted curve ---------------------------------------------------------

interface Fit {
  alpha: number;
  beta: number;
  n: number;
  r2: number;
  residualSd: number;
}

/** Closed-form least squares of log(mcap) on log(TVL), over the fitted protocols. */
function fitPeerMultiple(protocols: SnapshotProtocol[]): Fit {
  const fit = protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const xs = fit.map((p) => Math.log(p.tvl_usd));
  const ys = fit.map((p) => Math.log(p.mcap_usd!));
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i]! - mx) * (ys[i]! - my);
    sxx += (xs[i]! - mx) * (xs[i]! - mx);
    syy += (ys[i]! - my) * (ys[i]! - my);
  }
  const beta = sxy / sxx;
  const alpha = my - beta * mx;
  let ss = 0;
  for (let i = 0; i < n; i++) {
    const r = ys[i]! - (alpha + beta * xs[i]!);
    ss += r * r;
  }
  return { alpha, beta, n, r2: (sxy * sxy) / (sxx * syy), residualSd: Math.sqrt(ss / (n - 2)) };
}

/** The fitted curve's value at a TVL, before the growth and maturity priors. */
const baseValue = (tvl: number, fit: Fit): number => Math.exp(fit.alpha + fit.beta * Math.log(tvl));

// --- the priors ----------------------------------------------------------------

const growthMultiplier = (change7d: number | null): number => {
  const g = change7d === null || change7d === undefined ? 0 : Math.min(GROWTH_CAP, Math.max(GROWTH_FLOOR, change7d));
  return 1 + (g / 100) * GROWTH_WEIGHT;
};

const maturityMultiplier = (age: number | null): number => {
  const a = age === null || age === undefined ? UNKNOWN_AGE_DAYS : age;
  return MATURITY_FLOOR + (Math.min(Math.max(a, 0), MATURITY_DAYS) / MATURITY_DAYS) * MATURITY_RANGE;
};

/** The model's implied value: the fitted curve, times the two priors. */
export const impliedValue = (tvl: number, change7d: number | null, age: number | null, fit: Fit): number =>
  Math.max(1, Math.round(baseValue(tvl, fit) * growthMultiplier(change7d) * maturityMultiplier(age)));

/** The starter baseline's implied value, for the validation comparison. */
const starterImplied = (p: SnapshotProtocol, asOfMs: number): number => {
  const g = p.change_7d === null || p.change_7d === undefined ? 0 : Math.min(120, Math.max(-60, p.change_7d));
  const gm = 1 + (g / 100) * 0.5;
  const age = ageDays(p, asOfMs);
  const a = age === null ? 365 : age;
  const mm = 0.6 + (Math.min(Math.max(a, 0), 1095) / 1095) * 0.4;
  return Math.max(1, Math.round(p.tvl_usd * 0.25 * gm * mm));
};

// --- validation ------------------------------------------------------------------

interface ErrorStats {
  n: number;
  median_abs_log_err: number;
  mean_abs_log_err: number;
  within_2x: number;
  within_3x: number;
}

const errorStats = (logErrs: number[]): ErrorStats => {
  const abs = logErrs.map(Math.abs);
  return {
    n: logErrs.length,
    median_abs_log_err: median(abs),
    mean_abs_log_err: abs.reduce((a, b) => a + b, 0) / abs.length,
    within_2x: logErrs.filter((e) => Math.abs(e) <= Math.log(2)).length / logErrs.length,
    within_3x: logErrs.filter((e) => Math.abs(e) <= Math.log(3)).length / logErrs.length,
  };
};

/** Leave-one-out: refit the curve without each fitted protocol and score it. */
function looValidation(fitSet: SnapshotProtocol[]): ErrorStats {
  const errs: number[] = [];
  for (let i = 0; i < fitSet.length; i++) {
    const train = fitSet.filter((_, j) => j !== i);
    const f = fitPeerMultiple(train);
    const p = fitSet[i]!;
    errs.push(Math.log(baseValue(p.tvl_usd, f) / p.mcap_usd!));
  }
  return errorStats(errs);
}

/** Walk-forward: fit on protocols listed before the split, test on those after. */
function ageSplitValidation(fitSet: SnapshotProtocol[], splitDate: string): Validation['age_split'] {
  const splitMs = Date.parse(`${splitDate}T00:00:00Z`);
  const train = fitSet.filter((p) => p.listed_at !== null && Date.parse(`${p.listed_at}T00:00:00Z`) < splitMs);
  const test = fitSet.filter((p) => p.listed_at !== null && Date.parse(`${p.listed_at}T00:00:00Z`) >= splitMs);
  const f = fitPeerMultiple(train);
  const errs = test.map((p) => Math.log(baseValue(p.tvl_usd, f) / p.mcap_usd!));
  const stats = errorStats(errs);
  return { train_n: train.length, test_n: test.length, median_abs_log_err: stats.median_abs_log_err, within_2x: stats.within_2x, within_3x: stats.within_3x };
}

// --- token rates -------------------------------------------------------------------

const ageBand = (age: number | null): string => {
  if (age === null) return 'unknown';
  if (age < 365) return 'under 1y';
  if (age < 730) return '1\u20132y';
  return '2y+';
};

// --- the farm plan -------------------------------------------------------------------

// The farm plan is the same derivation the dashboard shows: category, chains,
// TVL and age decide the action, the capital, the hold and every cost and
// time. No name is special-cased, and no row is hand-picked.
//
// Size bands, set by the protocol's implied value (the model's own size
// estimate, so the plan scales with the opportunity the row is ranked on):
// a protocol the model values at $20M or more is a large opportunity and
// justifies a larger, longer position; one under $5M is small, so the plan
// is smaller and more conservative. The old capital tiers were set on TVL
// ($50/$100/$150/$250 at $100M/$1B/$5B) and almost never differentiated:
// no protocol in this snapshot reaches $5B of TVL, so the $250 tier never
// fired and 199 of 226 rows shared the same $50 plan. The implied-value
// bands below fire on every row -- 11 large, 22 mid, 83 standard, 110 small
// -- so the plan now actually differs by size.
interface FarmBand {
  label: string;
  /** Dollars to put in. */
  capital: number;
  /** Dollars for each weekly qualifying action. */
  weekly: number;
  /** Base hold in days, before the age rule. */
  holdDays: number;
  /** Dollars of gas for the setup transaction. */
  gas: number;
}

function farmBand(impliedUsd: number): FarmBand {
  if (impliedUsd >= 20_000_000) return { label: 'large', capital: 400, weekly: 40, holdDays: 90, gas: 12 };
  if (impliedUsd >= 10_000_000) return { label: 'mid', capital: 250, weekly: 25, holdDays: 60, gas: 8 };
  if (impliedUsd >= 5_000_000) return { label: 'standard', capital: 150, weekly: 15, holdDays: 45, gas: 6 };
  return { label: 'small', capital: 75, weekly: 10, holdDays: 30, gas: 4 };
}

function chainOf(p: SnapshotProtocol): string {
  return p.chains && p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

function holdDaysFor(age: number | null, bandHold: number): number {
  // The hold is the longer of the size band's base and the age rule: a
  // young protocol needs a longer hold to be counted in more than one
  // snapshot, and a large one justifies holding longer either way.
  let ageHold: number;
  if (age === null || age === undefined) ageHold = 30;
  else if (age < 180) ageHold = 60;
  else if (age < 365) ageHold = 45;
  else ageHold = 30;
  return Math.max(bandHold, ageHold);
}

function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category || '').toLowerCase();
  const name = p.name;
  if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0)
    return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0)
    return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.indexOf('bridge') >= 0)
    return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0)
    return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0)
    return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.indexOf('prediction') >= 0) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0)
    return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.indexOf('stable') >= 0) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.indexOf('rwa') >= 0) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.indexOf('insurance') >= 0) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The one qualifying action to repeat each week, by category, sized by the band's weekly amount. */
function weeklyActionFor(p: SnapshotProtocol, weekly: number): string {
  const c = (p.category || '').toLowerCase();
  if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0)
    return `supply $${weekly} more or borrow a small amount against the deposit`;
  if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0)
    return `swap $${weekly} in the pool or add and remove a little liquidity`;
  if (c.indexOf('bridge') >= 0) return `bridge $${weekly} between chains`;
  if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return `stake $${weekly} more or claim and restake the rewards`;
  if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return `open and close one $${weekly} position`;
  if (c.indexOf('prediction') >= 0) return `place one $${weekly} market position`;
  if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return `deposit $${weekly} more into the vault`;
  if (c.indexOf('stable') >= 0) return `mint or deposit $${weekly} of the stable asset`;
  if (c.indexOf('rwa') >= 0) return `mint or hold $${weekly} more of the yield asset`;
  if (c.indexOf('insurance') >= 0) return `renew or top up the cover by $${weekly}`;
  return `make one $${weekly} deposit, swap or vote`;
}

function stepText(step: { text: string; cost: string; time: string }): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = s.slice(0, 596) + '...';
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

export function farmSteps(p: SnapshotProtocol, asOfMs: number, impliedUsd: number): string[] {
  const chain = chainOf(p);
  const band = farmBand(impliedUsd);
  const capital = band.capital;
  const hold = holdDaysFor(ageDays(p, asOfMs), band.holdDays);
  return [
    {
      text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.',
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital and about $${band.gas} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: `Make one qualifying action each week, such as to ${weeklyActionFor(p, band.weekly)}.`,
      cost: `about $${band.weekly} of activity and $2 of gas a week`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.",
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.',
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ].map(stepText);
}

// --- the board ------------------------------------------------------------------------

export function buildBoard(snapshot: Snapshot): Board {
  const asOfMs = Date.parse(`${snapshot.as_of}T00:00:00Z`);
  const fitSet = snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
    .sort(bySlug);
  const fit = fitPeerMultiple(fitSet);

  // Median mcap/TVL by TVL bin, from the fitted protocols.
  const bins = TVL_BINS.map((b) => {
    const inBin = fitSet.filter((p) => p.tvl_usd >= b.lo && p.tvl_usd < b.hi);
    return {
      label: b.label,
      n: inBin.length,
      median_multiple: inBin.length > 0 ? median(inBin.map((p) => p.mcap_usd! / p.tvl_usd)) : 0,
    };
  });

  // Token rates: by category and by age band, over the whole snapshot.
  const byCategory: Record<string, { total: number; with_token: number; rate: number }> = {};
  const byAgeBand: Record<string, { total: number; with_token: number; rate: number }> = {};
  for (const p of snapshot.protocols) {
    const c = p.category || 'Other';
    const cat = (byCategory[c] ??= { total: 0, with_token: 0, rate: 0 });
    cat.total++;
    if (hasToken(p)) cat.with_token++;
    const band = ageBand(ageDays(p, asOfMs));
    const b = (byAgeBand[band] ??= { total: 0, with_token: 0, rate: 0 });
    b.total++;
    if (hasToken(p)) b.with_token++;
  }
  for (const v of [...Object.values(byCategory), ...Object.values(byAgeBand)]) v.rate = v.total > 0 ? v.with_token / v.total : 0;

  // The board: the whole watchlist first, then every rankable pre-token
  // protocol below the floor, by TVL. The floor is the watchlist's, never the
  // board's ceiling.
  const watchlist = snapshot.protocols
    .filter((p) => snapshot.watchlist.includes(p.slug))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || bySlug(a, b));
  const early = snapshot.protocols
    .filter((p) => rankablePreToken(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || bySlug(a, b));
  const scored = [...watchlist.map((p) => ({ p, isWatchlist: true })), ...early.map((p) => ({ p, isWatchlist: false }))];

  const rows: BoardRow[] = scored
    .map(({ p, isWatchlist }) => {
      const age = ageDays(p, asOfMs);
      const base = baseValue(p.tvl_usd, fit);
      const implied = impliedValue(p.tvl_usd, p.change_7d, age, fit);
      const row: BoardRow = {
        slug: p.slug,
        name: p.name,
        category: p.category || 'Other',
        chains: p.chains,
        tvl_usd: p.tvl_usd,
        change_7d: p.change_7d,
        age_days: age,
        rank: 0,
        implied_value_usd: implied,
        peer_multiple: base / p.tvl_usd,
        base_value_usd: Math.round(base),
        growth_multiplier: growthMultiplier(p.change_7d),
        maturity_multiplier: maturityMultiplier(age),
        farm_steps: farmSteps(p, asOfMs, implied),
        is_watchlist: isWatchlist,
        token_rate_category: byCategory[p.category || 'Other']?.rate ?? null,
        token_rate_age: byAgeBand[ageBand(age)]?.rate ?? null,
      };
      return row;
    })
    .sort((a, b) => b.implied_value_usd - a.implied_value_usd || a.slug.localeCompare(b.slug))
    .map((r, i) => ({ ...r, rank: i + 1 }));

  const live = snapshot.protocols
    .filter((p) => !isPreToken(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || bySlug(a, b));

  const loo = looValidation(fitSet);
  const ageSplit = ageSplitValidation(fitSet, SPLIT_DATE);
  const ageSplit2 = ageSplitValidation(fitSet, SPLIT_DATE_2);
  const starterErrs = fitSet.map((p) => Math.log(starterImplied(p, asOfMs) / p.mcap_usd!));
  const starterStats = errorStats(starterErrs);

  // The fitted protocols' (log TVL, log mcap) points for the model panel's
  // chart, rounded to 3 decimals. Same 128 protocols the fit uses, same order.
  const fitPoints = fitSet.map((p) => ({
    log_tvl: Math.round(Math.log(p.tvl_usd) * 1000) / 1000,
    log_mcap: Math.round(Math.log(p.mcap_usd!) * 1000) / 1000,
  }));

  const model: ModelParams = {
    kind: 'loglog-peer-multiple',
    alpha: fit.alpha,
    beta: fit.beta,
    fit_n: fit.n,
    r2: fit.r2,
    residual_sd: fit.residualSd,
    growth_floor: GROWTH_FLOOR,
    growth_cap: GROWTH_CAP,
    growth_weight: GROWTH_WEIGHT,
    maturity_floor: MATURITY_FLOOR,
    maturity_range: MATURITY_RANGE,
    maturity_days: MATURITY_DAYS,
    unknown_age_days: UNKNOWN_AGE_DAYS,
    bins,
    fit_points: fitPoints,
  };

  return {
    rows,
    model,
    validation: {
      loo,
      age_split: ageSplit,
      age_split_2: ageSplit2,
      starter: {
        n: starterStats.n,
        median_abs_log_err: starterStats.median_abs_log_err,
        within_2x: starterStats.within_2x,
        within_3x: starterStats.within_3x,
      },
    },
    live,
    token_rates: { by_category: byCategory, by_age_band: byAgeBand },
  };
}
