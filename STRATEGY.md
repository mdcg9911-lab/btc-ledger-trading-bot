# Strategy: Cautious Multi-Timeframe Trend Follower with a Drawdown Gate

## The idea in one line

Trade rarely, only on a strong confirmed uptrend, and sit in BTC the rest of
the time — because the score is final BTC × (1 − worst drawdown), avoiding
drawdown matters as much as gaining.

## Why this shape

The kit's 1-candle momentum baseline answers every candle's direction: 440
trades on the practice window, ~23% of the starting BTC paid in fees, final
0.788 BTC with a 21.2% drawdown (score 0.621). Each round trip costs 0.6% in
fees, so a signal that is right barely more often than chance still loses.
The practice window itself rose (ETH +9.5%, SOL +7.1%, RAY +9.9% vs BTC),
yet the baseline lost 21% — the loss is churn, not the market. This bot does
the opposite: few trades, wide exits, and a hard preference for cash.

## Rules (per asset: ETH, SOL, RAY, each quoted in BTC)

- **Buy 25% of total holdings** when all of these hold: the 1-hour return
  (close vs 4 candles ago) is over +0.3%, the 4-hour return (close vs 16
  candles ago) is over +2.0%, the last candle closed up, the asset is not
  already held, no order is pending for it, the drawdown gate is open, and
  total exposure would stay under 60% of holdings. The 4-hour bar is
  deliberately high: weaker entries churned through the 0.6% round-trip fee
  without ever catching a real trend.
- **Sell 100%** when the close falls 5% below the highest close since entry
  (trailing stop), or the 4-hour return turns under −1.0%. There is no exit
  on a 1-hour dip: on the practice window that fired on noise and churned
  the position straight back into the same trend. After a sell fills, the
  asset is not re-bought for 8 steps (2 hours).
- **Drawdown gate.** The bot tracks its own estimated equity (BTC balance +
  positions marked at latest closes). If equity falls more than 2% below its
  peak, it sells every position and refuses new buys for the next 32 steps
  (8 hours).

## Bookkeeping

The bot mirrors the harness exactly: an order decided on a line fills at the
open of that asset's next candle with a 0.3% fee; a buy is only sent when its
spend fits the BTC balance less other pending buys; a pending order whose
next line is not the very next step was rejected (no candle) and changes
nothing. Decisions are deterministic — no randomness, no clock, no network —
so the two graded runs agree line for line.

## Practice result (kit `grade-local`, dev window 2026-12-01 → 2026-12-04)

- Score: **1,012,078,258,995 pBTC (1.0121 BTC)**
- Final BTC: **1.0298 BTC** — worst drawdown: **1.72%**
- Trades: **10** (ETH 1, SOL 1, RAY 8), 0 rejected, fees 0.0090 BTC
- Two executions reproduced byte for byte.

For comparison on the same window: hold-forever scores exactly 1.0000 but
takes no prize (no trade); the momentum baseline scores 0.6209.

## Tuning history

- v1: 1h > +0.3%, 4h > +1.0% entries; 1.5% trailing stop; exits on 1h/4h
  reversals. Scored 0.9620 — and a bug made it worse: `equity()` divided the
  position value by 10^12 a second time, so positions counted as ~zero, the
  drawdown gate tripped on every buy, and each position was sold on the very
  next line (18 one-candle round trips).
- v2: fixed the equity bug; dropped the 1h reversal exit; 3% trailing stop;
  8-step re-buy cooldown. Scored 0.9571 — the wider stop alone did not help
  while entries stayed loose.
- v3 (this version): 4h entry bar raised to +2.0%, trailing stop widened to
  5%, 4h exit at −1.0%. Scored 1.0121. A sweep of nearby parameters (144
  combinations) all scored above 1.00, so the result is a broad plateau, not
  a point tuned to this one window — but the final window is a different
  three days, and no practice result predicts it.
