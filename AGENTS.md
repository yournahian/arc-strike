# [App Name]

> Built with Arc Studio - money-powered apps in minutes

This is the **project memory** - what Arc Studio remembers about building this app. It helps future agents (or humans) understand and extend the project.

---

## What This App Does

[Brief description of what the app does and its primary use case]

## Tech Stack

- Frontend: React 18, Vite, TypeScript, Tailwind CSS
- Web3: wagmi v2, viem v2, ConnectKit
- Contracts: Solidity 0.8.28 + Foundry. Sources in `contracts/`, unit tests in `contracts/test/*.t.sol`. Build with `bun run contracts:build` (`forge build`), test with `bun run contracts:test` (`forge test`).
- Wallet: injected (MetaMask, etc.)
- Chain: Arc Testnet (Chain ID: 5042002, imported from `viem/chains`)
- Token: USDC (6 decimals) (Address: 0x3600000000000000000000000000000000000000, Chain: Arc Testnet)
- Toasts: Sonner

## Key Files

- `src/App.tsx` - Main application logic
- `src/components/` - UI components
- `src/config.ts` - wagmi config (chains, connectors, transports)

## Share links

- Starter apps already ship `getShareBase`, `buildShareLink` and `installShareSync` in `src/lib/share.ts`; import them instead of rewriting them.
- Keep shareable state in the URL path or query, not in the `#fragment`.
- Never put a secret (private key, claim secret, seed phrase, session token, API key) in the URL path or query, encoded or not: every in-app path and query is mirrored to the visitor's studio.arc.io address bar and browser history and reaches servers. A bearer claim secret goes only in the `#fragment` appended to the share link (`` `${await buildShareLink('/claim')}#${secret}` ``) and is read from `location.hash` on load. A link to the app's own share URL shown inside the app must be copy-only or open in a new tab with `target="_blank" rel="noopener noreferrer"`.
- Build every link a user copies or sends with `buildShareLink()` from `src/lib/share.ts`.
- Keep the `installShareSync()` call in `src/main.tsx` when editing it; it keeps the Studio address bar in step with in-app navigation.
- Navigate inside the app with relative links.

## To Run

```bash
bun install
bun run dev
```

## Arc Strike notes
- Game engine: `src/game/` (engine.ts drives rounds, economy and weapons; bots.ts is the AI; world.ts builds the arena; renderSetup.ts holds lighting and post-processing).
- Score formula and referee plausibility rules live in `src/game/scoring.ts`, shared by the client and `server/referee.ts`.
- Contract: `contracts/ArcStrikeArena.sol` (reviewed, not yet deployed). Constructor: (USDC ERC-20, entryFee in base units, seasonLength seconds, referee address). Planned args: USDC 0x3600000000000000000000000000000000000000, fee 1000000, season 3600, referee = address derived from `REFEREE_PRIVATE_KEY` (public copy in `VITE_REFEREE_ADDRESS`).
- After deploying: append `VITE_ARENA_ADDRESS=<address>` to `.env`, restart Vite and `bun run referee`, regenerate `src/contracts/arenaAbi.ts` if the contract changes.
- Scores are attested by the referee service (trusted role). It checks the onchain entry, validates the match report and signs once per match.
- Multiplayer: `server/multiplayer.ts` (Bun WebSocket server, rooms + global queue, server-owned HP/kills/respawns). Protocol and rules in `src/game/mpShared.ts`. Client: `src/net/client.ts`, `src/game/pvp.ts`, `src/game/remotes.ts`; engine entry points `startPvp` / `leavePvp`. Dev: `bun run multiplayer`; Vite proxies `/mp` to :3002. Production needs a WebSocket-capable host and `VITE_MP_URL`.
- Known limits: hit reports come from the shooter's client (server checks fire rate, range and damage but not walls), so a determined cheater could abuse it. Prize-pool scores are not tied to online matches.

## Economy contracts (not deployed yet)
- `contracts/ArcStrikeShop.sol`, `ArcStrikeWagers.sol`, `ArcStrikeArena.sol` (v2 with sponsors and organizer fee). 113 Foundry tests pass; independent review found no open issues.
- Front-end config: `VITE_ARENA_ADDRESS`, `VITE_SHOP_ADDRESS`, `VITE_WAGERS_ADDRESS`. Server: `REFEREE_PRIVATE_KEY` signs scores and staked-room results.
- Treasury and shop owner addresses must come from the user (never the shared platform deployer wallet). See docs/economy.md.
