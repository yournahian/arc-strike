# Arc Strike economy: contracts, flows and setup

Everything below runs in USDC on Arc. Nothing is deployed yet; Arc Studio deploys to Arc Testnet on request.
For mainnet you review, deploy and operate the contracts yourself.

## What each contract does

| Contract | Players | You earn |
| --- | --- | --- |
| `ArcStrikeShop` | Buy weapon skins, outfits and the season pass (ERC-1155). | Every sale goes straight to your treasury, plus resale royalties (ERC-2981). |
| `ArcStrikeWagers` | Stake USDC in a room; the top scorer takes the pot. A tie refunds everyone. | A rake (up to 10%) on each paid-out pot. |
| `ArcStrikeArena` | Season prize pool; best score wins. Sponsors can add to the prize. | An organizer fee (up to 10%) on each paid-out prize. |

## Constructor arguments

- Arena: `usdc, entryFee, seasonLength, referee, treasury, feeBps`
- Shop: `usdc, treasury, owner, baseUri, royaltyBps` (owner should be your own wallet; it lists items)
- Wagers: `usdc, referee, treasury, rakeBps, maxStake, joinWindow, settleWindow`

`referee` is the address of `REFEREE_PRIVATE_KEY`. `treasury` must be a wallet you control. USDC on Arc is the ERC-20 at the address in `src/onchain-facts.ts`.

## Setup after deploying

1. Put the addresses in `.env` (and in your host's settings): `VITE_ARENA_ADDRESS`, `VITE_SHOP_ADDRESS`, `VITE_WAGERS_ADDRESS`.
2. Keep `REFEREE_PRIVATE_KEY` secret on the server only. It signs scores and staked-room results.
3. Restart the dev server and `bun run multiplayer` / `bun run referee`.
4. Connect the shop owner wallet, open Shop, and press "List all items" once.

## Trust and safety

- The referee picks winners, so its key is a high-value secret.
- Hits are reported by players' browsers and only rate-limited by the server. Cheating is possible, so keep stakes small until matches are verified by the server.
- Wagering real money may be regulated where your players live. Get advice before opening it on mainnet.

## Test it locally

`bun run e2e:wager` starts a local chain, deploys the escrow, and plays two wallets through a deposit, a match, the signed result and settlement.
