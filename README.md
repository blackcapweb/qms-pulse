# QMS Pulse

A live, dependency-free dashboard for **QMS Testnet 2** that makes block rewards and difficulty easy to follow.

**Live:** https://blackcapweb.github.io/qms-pulse/

## Why

Testnet 2 introduced block rewards, proof rewards, a burnt finalization share and a difficulty adjustment. The explorer shows these numbers one block at a time, which makes it hard to see trends or to tell whether a reward is "normal" compared with the previous block. Many testers raised the same point in `#testnet-feedback`. QMS Pulse puts the whole picture on one page.

## What it shows

- **KPIs:** finalized height, current difficulty and its change over the window, average block time vs the 10 s target, latest miner reward, share of blocks carrying a finalization proof, total finalization share burnt.
- **Difficulty chart** per block.
- **Block time chart** with the 10 s target line.
- **Reward split per block** (stacked): miner reward, proof reward, burnt finalization share. Blocks without a proof are visible as gaps, and the carry-over (double proof/burn on the next proof block) is visible too.
- **Who mines:** share of blocks per miner address in the window.
- **Latest finalized blocks** with the reward change (Δ) vs the previous block.

Window: 100 / 200 / 400 finalized blocks. Auto-refreshes every 60 s.

## How it works

- Static site: `index.html`, `style.css`, `app.js`. No framework, no build step, no backend, no tracking.
- Data comes from the public Blockscout API at `https://testnet.qmsscan.io/api/v2` (`/blocks` and `/stats`), which serves `difficulty` and `reward_breakdown` (`miner`, `finalization_proof`, `burnt`, `finalization`) for finalized blocks.
- Charts are hand-rolled SVG.

## Run locally

```bash
python -m http.server 8000
# open http://localhost:8000
```

## Network

| | |
|---|---|
| Chain ID | 19480 |
| RPC | https://rpc.testnet.qms.finance |
| Explorer | https://testnet.qmsscan.io |

## Also on QMS Testnet 2

`QMSTestToken` (ERC-20, verified): [`0x1db0a4dc2239a52b492fd5ea2a9496225dacc3d0`](https://testnet.qmsscan.io/address/0x1db0a4dc2239a52b492fd5ea2a9496225dacc3d0)

## Roadmap (next 90 days)

1. Difficulty retarget analysis: how fast difficulty reacts when hashpower joins or leaves, with alerts on long block-time gaps.
2. Longer history (daily aggregates) and CSV export for researchers.
3. Wallet view: connect a wallet to see its testnet activity and contracts.
4. When QMS v2 ships the useful-work marketplace: show problems posted, solutions and solution rewards per block.

## Disclaimer

Testnet reward amounts come from parameters chosen for testing; they are not proposed token economics. Community project, not affiliated with QMS Network.

## License

MIT
