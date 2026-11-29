# token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/A0ZICD/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/A0ZICD/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar: it ranks the 40 pre-token protocols on DefiLlama's watchlist — plus every rankable pre-token protocol below the $50M floor — by an implied value fitted from the market itself. The model is a log-log curve of market cap on TVL (log mcap = α + β·log TVL) fitted on the snapshot's 128 token-bearing protocols, adjusted by two small stated priors for seven-day growth and age with no token, and validated two ways (leave-one-out and a walk-forward age split) with the numbers reported honestly in the dashboard. Every row carries a costed farm plan, a detail view with the model's own inputs and its peers' token rates, and the dashboard is a static page that renders with no network.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
```

Requires Node.js 22.18 or later. The run writes `out/board.json`, `out/data.js`, `out/dashboard/`, `out/screenshots/` and `out/dossier.json`, and is deterministic: two runs write identical bytes.

---

<sub>Entered on [make.fun](https://make.fun/?ref=f7yjgfmm&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
