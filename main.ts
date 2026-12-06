// BTC Ledger bot: cautious multi-timeframe trend follower with a drawdown gate.
//
// Idea: the 1-candle momentum baseline whipsaws itself to death (440 trades,
// ~23% of the starting BTC paid in fees on the practice window), so this bot
// trades rarely and only on a confirmed trend, and it would rather sit in BTC
// than ride a falling asset. Score = final BTC x (1 - worst drawdown), so
// avoiding drawdown matters as much as gaining.
//
// Rules, per asset (ETH, SOL, RAY, each quoted in BTC):
//   - BUY 25% of total holdings when the 1h return is over +0.3% AND the 4h
//     return is over +2.0% AND the last candle closed up, the asset is not
//     already held, no order is pending for it, the drawdown gate is not shut
//     and total exposure would stay under 60% of holdings. The 4h bar is
//     deliberately high: on the practice window weaker entries churned
//     through the 0.6% round-trip fee without ever catching a real trend.
//   - SELL 100% when the close falls 5% below the highest close since entry
//     (trailing stop), or the 4h return turns under -1.0%. No exit on a 1h
//     dip: on the practice window that fired on noise and churned the bot
//     straight back into the same trend. After a sell fills, the asset is
//     not re-bought for 8 steps (2 hours).
//   - DRAWDOWN GATE: the bot tracks its own estimated equity (BTC balance +
//     positions marked at latest closes). If equity falls more than 2% below
//     its peak, it sells every position and refuses new buys for the next 32
//     steps (8 hours).
//
// Bookkeeping mirrors the harness exactly: an order decided on a line fills
// at the open of that asset's next candle (0.3% fee each way), a buy is only
// sent when its spend fits the BTC balance less other pending spends, and a
// pending order whose next line is not the very next step was rejected
// (no_candle) and changes nothing. All prices are compared as floats taken
// from the exact integer strings; the decisions are deterministic, so the two
// graded runs agree line for line.
//
// Protocol (agent-fun/btc-ledger/v1): one JSON candle per line on stdin,
// exactly one JSON decision per line on stdout, nothing else either way.
//   In:  {"asset":"ETH","t":<close ms>,"open":"…","high":"…","low":"…","close":"…","volume":"0"}
//   Out: {"action":"hold"} | {"action":"buy","pct":N} | {"action":"sell","pct":N} (N whole, 20..100)

const STEP_MS = 15 * 60_000;
const ASSETS = ['ETH', 'SOL', 'RAY'] as const;
type Asset = (typeof ASSETS)[number];

const BUY_PCT = 25;
const SELL_PCT = 100;
const FEE = 0.997; // 0.3% fee: keep 99.7% of the notional on each fill
const BUY_R1H = 0.003; // 1h return must beat +0.3%
const BUY_R4H = 0.02; // 4h return must beat +2.0%: only strong, confirmed trends
const SELL_R4H = -0.01; // exit when the 4h return turns under -1.0%
const TRAIL_STOP = 0.05; // exit 5% below the peak close since entry
const MAX_EXPOSURE = 0.6; // never hold more than 60% of equity in assets
const GATE_DD = 0.02; // equity 2% below its peak: exit everything, pause buys
const GATE_PAUSE_STEPS = 32; // 8 hours of no new buys after the gate trips
const REBUY_COOLDOWN_STEPS = 8; // 2 hours before re-buying an asset just sold

const HOLD = { action: 'hold' } as const;

interface AssetState {
  closes: number[]; // close prices, pBTC per whole unit, in arrival order
  lastClose: number; // latest close seen (0 until the first line)
  qty: number; // whole units held (0 when flat)
  pending: { side: 'buy' | 'sell'; spend: number; t: number } | null;
  entryPeak: number; // highest close since the position was opened
  rebuyAfterStep: number; // no new buy before this step (cooldown after a sell)
}

const state = new Map<Asset, AssetState>();
for (const a of ASSETS) {
  state.set(a, { closes: [], lastClose: 0, qty: 0, pending: null, entryPeak: 0, rebuyAfterStep: -1 });
}

let balance = 1.0; // BTC held as cash
let peakEquity = 1.0; // highest estimated equity seen
let stepIndex = 0; // counts 15-minute steps (advances when a new t arrives)
let lastStepT = 0;
let pauseUntilStep = -1; // no new buys while stepIndex < this

/** Estimated total holdings E: cash plus every position at its latest close.
 * lastClose is already in BTC per whole unit, so no further scaling. */
function equity(): number {
  let e = balance;
  for (const s of state.values()) e += s.qty * s.lastClose;
  return e;
}

/** Current exposure: position value over equity. */
function exposure(e: number): number {
  let pos = 0;
  for (const s of state.values()) pos += s.qty * s.lastClose;
  return e > 0 ? pos / e : 0;
}

/** BTC already promised to buys that have been decided but not yet filled. */
function pendingSpend(): number {
  let p = 0;
  for (const s of state.values()) {
    if (s.pending !== null && s.pending.side === 'buy') p += s.pending.spend;
  }
  return p;
}

function ret(closes: number[], n: number): number | null {
  if (closes.length <= n) return null;
  const now = closes[closes.length - 1];
  const then = closes[closes.length - 1 - n];
  if (then <= 0) return null;
  return now / then - 1;
}

function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !(ASSETS as readonly string[]).includes(asset) ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD;
  }
  const a = asset as Asset;
  const s = state.get(a)!;
  const openBtc = Number(open) / 1e12; // pBTC per unit -> BTC per unit
  const closeBtc = Number(close) / 1e12;

  if (t !== lastStepT) {
    lastStepT = t as number;
    stepIndex += 1;
  }

  // Settle the order decided on this asset's previous line: it filled at
  // this candle's open, but only when this is the very next step. A later
  // line means the order was rejected (no candle at the next step).
  if (s.pending !== null) {
    if ((t as number) === s.pending.t + STEP_MS) {
      if (s.pending.side === 'buy') {
        s.qty += (s.pending.spend * FEE) / openBtc;
        balance -= s.pending.spend;
        s.entryPeak = openBtc;
      } else {
        balance += s.qty * openBtc * FEE;
        s.qty = 0;
        s.entryPeak = 0;
        s.rebuyAfterStep = stepIndex + REBUY_COOLDOWN_STEPS;
      }
    }
    s.pending = null;
  }

  s.closes.push(closeBtc);
  s.lastClose = closeBtc;
  if (s.qty > 0 && closeBtc > s.entryPeak) s.entryPeak = closeBtc;

  const e = equity();

  // Drawdown gate: equity more than 2% below its peak -> sell everything
  // (as each asset's line arrives) and pause new buys for 8 hours.
  if (e > peakEquity) peakEquity = e;
  const drawdown = peakEquity > 0 ? (peakEquity - e) / peakEquity : 0;
  if (drawdown > GATE_DD) {
    pauseUntilStep = stepIndex + GATE_PAUSE_STEPS;
    peakEquity = e; // re-anchor: the gate must not re-trip on the same fall
  }
  const gated = stepIndex < pauseUntilStep;

  if (s.pending === null && s.qty > 0) {
    // Exit: trailing stop, 4h momentum reversal, or the drawdown gate.
    // (The 1h reversal exit was dropped: on the practice window it fired on
    // noise and churned the position straight back into the same trend.)
    const r4h = ret(s.closes, 16);
    const stoppedOut = s.entryPeak > 0 && closeBtc < s.entryPeak * (1 - TRAIL_STOP);
    const reversed = r4h !== null && r4h < SELL_R4H;
    if (stoppedOut || reversed || gated) {
      s.pending = { side: 'sell', spend: 0, t: t as number };
      return { action: 'sell', pct: SELL_PCT };
    }
    return HOLD;
  }

  if (s.pending === null && s.qty === 0 && !gated && stepIndex >= s.rebuyAfterStep) {
    // Enter: confirmed multi-timeframe uptrend on an up candle, with room
    // in the balance (spend must fit cash less other pending buys) and
    // total exposure kept under the cap.
    const r1h = ret(s.closes, 4);
    const r4h = ret(s.closes, 16);
    const openNum = Number(open);
    const closeNum = Number(close);
    if (
      r1h !== null && r1h > BUY_R1H &&
      r4h !== null && r4h > BUY_R4H &&
      closeNum > openNum
    ) {
      const spend = (e * BUY_PCT) / 100;
      const room = balance - pendingSpend();
      const afterExposure = exposure(e) + spend / e;
      if (spend > 0 && spend <= room && afterExposure <= MAX_EXPOSURE) {
        s.pending = { side: 'buy', spend, t: t as number };
        return { action: 'buy', pct: BUY_PCT };
      }
    }
  }

  return HOLD;
}

async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
