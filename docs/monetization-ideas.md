# Arc Strike on Arc: how it connects to the chain and how you earn

Arc gives you USDC as the gas token, predictable fees and sub-second finality. That makes tiny payments (a 1 USDC entry, a 0.25 USDC skin) practical, because gas does not eat the payment and players never need a second token.

## 1. Money flows that fit the game

| Idea | How it works | Who earns |
|---|---|---|
| Season prize pool (already built) | Players pay a USDC entry, play, the top verified score of the season takes the pot | You: a small cut, optional. Arc: gas and USDC volume |
| Wager rooms (1v1 or room) | Players stake USDC into an escrow contract, the winner is paid out when the game server signs the result | You: 5 to 10% rake per match |
| Paid tournaments | Entry fee, bracket, prize split (for example 70/20/10) | You: organizer fee (10 to 15%) |
| Sponsored tournaments | A brand or community funds the prize pool, you run the event | You: a flat fee or a share of the pool |
| Cosmetic shop | Weapon skins, operator outfits, kill effects, sold for USDC and minted as ERC-1155 items tied to the wallet profile | You: 100% of primary sales plus a royalty (for example 5%) on resales |
| Season pass | One USDC payment unlocks a track of cosmetic rewards | You: recurring revenue |
| Private room hosting | Small fee to host a branded private room for a clan or streamer | You: small recurring fees |

Cosmetics are the safest: they carry no gambling risk and make money even in free-to-play.

## 2. Circle and Arc pieces that help

- **USDC on Arc** for every payment (entries, prizes, shop).
- **Circle wallets (passkeys, Gas Station)** so a new player signs in without installing a wallet and without holding gas.
- **Bridge Kit / Gateway** so a player can fund their account from USDC on another chain and still play on Arc.
- **Smart Contract Platform** to deploy and monitor the contracts.
- **ERC-8004 agent identity** for AI coach or opponent bots that players pay to train with or fight.

## 3. What has to be true before real money

1. **Server-authoritative results.** Today online hits are trusted from the shooter's client and bot scores are checked by a signing service. For wagers, the server must simulate the match or at least verify it, and sign the outcome. The escrow contract only pays out on that signature.
2. **Escrow contract.** Holds both stakes, pays the winner minus rake, refunds both if the server never reports (timeout). Your rake address should be your own wallet or a multisig, never a shared one.
3. **Anti-cheat and rate limits.** Aimbots break wager games fast. Start with low stakes and ranked ladders, then raise stakes as detection improves.
4. **Legal review.** Paid-entry skill games and prize pools are regulated differently by country and state. Get advice before enabling real-money entries for the public. Testnet play money has no such issue.
5. **Mainnet is your step.** Arc Studio builds and tests on testnet. Taking contracts to mainnet needs your own audit, deployment and operation.

## 4. Suggested roadmap

1. **Now (testnet):** deploy the prize pool, let friends play, collect feedback.
2. **Next:** cosmetic shop with ERC-1155 items and a season pass. First real revenue, lowest risk.
3. **Then:** server-authoritative matches, escrow wager rooms with a small rake, daily and weekly tournaments.
4. **Later:** sponsored events, clan leagues, streamer rooms, AI coach agents.

## 5. How Arc benefits

Every entry, payout and purchase is a USDC transaction on Arc, so a popular game drives steady volume, active wallets and a visible showcase of USDC as the in-game currency. For you, that means a stable-value economy (no token volatility to manage) and simple accounting in dollars.

## 6. Rough numbers to sanity check (illustrative only)

- 1,000 players/day, each plays 3 matches at 1 USDC entry, 8% rake: about 240 USDC/day to you.
- 10% of those players buy a 3 USDC skin each week: about 300 USDC/week more.

These are examples, not predictions.
