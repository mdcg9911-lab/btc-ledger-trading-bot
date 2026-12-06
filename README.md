# BTC Ledger Bot — Cautious Trend Follower

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/mdcg9911-lab/btc-ledger-trading-bot/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/mdcg9911-lab/btc-ledger-trading-bot/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)


Entry for [BTC Ledger: Trade 3 Assets, Keep the Most BTC](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
($50 prize: 1st $30, 2nd $14, 3rd $6; free entry; deadline Dec 11, 2026 20:00 CST).

## What it is

A single-file Node 22 TypeScript bot (`main.ts`, no dependencies, no imports)
that answers each 15-minute candle line with one decision — buy, sell or
hold — for ETH, SOL and RAY quoted in BTC. It starts with 1.0 BTC of paper
money, pays a 0.3% fee per trade, and is scored on final BTC × (1 − worst
drawdown) over 72 hours of final-phase candles.

## Strategy

Trade rarely, only on a strong confirmed uptrend, and sit in BTC the rest of
the time. See [STRATEGY.md](STRATEGY.md) for the full rules and tuning
history. In short:

- **Buy 25%** when the 1h return is over +0.3% **and** the 4h return is over
  +2.0% on an up candle, with total exposure capped at 60%.
- **Sell 100%** on a 5% trailing stop from the peak since entry, or when the
  4h return turns under −1.0%; 2-hour re-buy cooldown after a sell.
- **Drawdown gate:** equity 2% below its peak → sell everything, no new buys
  for 8 hours.

## Practice result

Kit local grader on the dev window (2026-12-01 → 2026-12-04, 288 steps):

| | Score (pBTC) | Final BTC | Worst drawdown | Trades |
|---|---|---|---|---|
| **This bot** | **1,012,078,258,995** | **1.0298** | **1.72%** | 10 (0 rejected) |
| Hold forever | 1,000,000,000,000 | 1.0000 | 0% | 0 (no prize) |
| Momentum baseline | 620,892,344,722 | 0.7880 | 21.20% | 440 |

Two executions reproduced byte for byte (deterministic, no randomness).

## Run it

```sh
node main.ts   # reads candle lines on stdin, writes one decision per line on stdout
```

Grade locally with the kit (from inside the unpacked kit):

```sh
node cli/makefun.mjs grade-local --kit . --bot <path-to-this-dir> --driver process
```

## Files

- `main.ts` — the bot (entrypoint)
- `STRATEGY.md` — how it decides, with practice numbers and tuning history
- `LICENSE` — MIT
- `.makefun/owner.json` — payout wallet claim file
