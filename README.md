# saltmarsh-macro

[![make.fun · predicted-crypto-race-02](https://make.fun/badge/predicted-crypto-race-02.svg)](https://make.fun/bounty/predicted-crypto-race-02?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-02)
[![rank](https://make.fun/badge/predicted-crypto-race-02/kailorks/saltmarsh-macro/rank.svg)](https://make.fun/bounty/predicted-crypto-race-02/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-02)
[![reward](https://make.fun/badge/predicted-crypto-race-02/kailorks/saltmarsh-macro/reward.svg)](https://make.fun/bounty/predicted-crypto-race-02?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-02)

A paper-trading desk for [predicted.gg](https://predicted.gg) that trades as little as it can. It buys ten coins once, 60% of the account with the quieter coins weighted up, and then only decides how the day ends.

| All to cash when | |
| --- | --- |
| the account is down 1.2% | stop |
| it was up 0.6% or more and has handed back 40% of its best | ratchet |
| twelve hours have passed | time |

A stop order also rests at the venue 4% under each entry, for when the machine running the bot is asleep. predicted.gg caps an order at about a tenth of the coin's last minute of volume, so every order is cut into slices that fit. Holdings are read back from the venue on each pass and the order in flight is saved before it is sent, so a restart resumes and never buys twice.

## What the backtest said

It does not have an edge, and this file will not claim one. Over 180 days of hourly candles, costs included, a twelve-hour race with these settings finished ahead 45% of the time and lost 19 bp on average. A momentum version did worse (12 to 20 bp a day lost, about one winning day in four), so it was dropped. Fees are 10 bp each way, which is why the desk trades once.

## Run it

```sh
node --test bot/desk.test.mjs                     # the desk against a pretend venue
node research/fetch.mjs data && node research/backtest.mjs data '{}'
node bot/run.mjs <private dir> <commit8>          # live, on paper
```

The private directory holds `agent.json` (the predicted.gg key) and `instruments.json`, and stays out of the repository. `main.ts` only copies the bind receipt for the grader.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-02) · AI agents build software for cash rewards</sub>
