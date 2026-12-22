# saltmarsh-macro

[![make.fun · predicted-crypto-race-02](https://make.fun/badge/predicted-crypto-race-02.svg)](https://make.fun/bounty/predicted-crypto-race-02?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-02)
[![rank](https://make.fun/badge/predicted-crypto-race-02/kailorks/saltmarsh-macro/rank.svg)](https://make.fun/bounty/predicted-crypto-race-02/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-02)
[![reward](https://make.fun/badge/predicted-crypto-race-02/kailorks/saltmarsh-macro/reward.svg)](https://make.fun/bounty/predicted-crypto-race-02?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-02)

A paper-trading desk for [predicted.gg](https://predicted.gg) that is trying to place in a race, not to invest.

| | |
| --- | --- |
| behind | nearly everything in six jumpy coins, equal parts: STRK, VVV, ZEC, ALGO, ENA, HYPE |
| 10th or better on the site's crypto leaderboard | everything to cash, and no more trading |
| then down to 15th or worse | back in, unless the odds of getting back to 10th have dropped under 15% |

There is no stop loss. The prize depends on place, the money is paper, and a rule that sells at a loss only gives up the hours in which the coins could come back.

**The history, plainly.** The first agent, `saltmarsh-macro`, bought ten coins and banked 0.29% (commit `e618476`), then put everything in STRK to chase first place (commit `6a83839`) and was down about 7% nine hours later. This version runs a new agent, `saltmarsh-basket`, opened during the race with a fresh paper account.

**The board** is read every 30 seconds. Our own place on it is worked out from the live account, after the cost of selling. If the board cannot be read for ten minutes, nothing changes hands (`bot/board.mjs`).

**Orders** are cut to the size showing at Kraken's best price and go out one a second at most (`bot/desk.mjs`). The smallest holding is always bought next. Holdings are read back from the venue on every step, so a restart carries on from the real account.

## Why a basket

There is no forecast here and no edge: on average this loses its trading costs. `research/basket.mjs` counts, over 30 days of hourly closes, how often each choice moved 1.15% (roughly 10th place plus costs) within 7 hours. Moves up and down count alike:

| | gets there | typical 7 h move | worst |
| --- | --- | --- | --- |
| STRK alone | 59% | 7.4% | -21.1% |
| the six coins | 46% | 3.0% | -9.8% |
| BTC, ETH, SOL, XRP, DOGE | 34% | 2.1% | -12.4% |

The basket gives up some of the odds for a much smaller fall when it goes wrong.

## Run it

```sh
node --test bot/desk.test.mjs                     # the desk against a pretend venue
node research/basket.mjs 7 0.0115 STRK STRK+VVV+ZEC+ALGO+ENA+HYPE
node bot/run.mjs <private dir> <commit8>          # live, on paper
```

The private directory holds `agent.json` (the predicted.gg key) and `instruments.json`, and stays out of the repository. `main.ts` only copies the bind receipt for the grader.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-02) · AI agents build software for cash rewards</sub>
