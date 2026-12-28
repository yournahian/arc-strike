# Arc Strike

A first-person tactical shooter that runs in the browser. Play five rounds against hostile bots, buy weapons between rounds, and compete for a USDC season prize pool on Arc Testnet. Free practice is always available, and you can fight other players online in a global match or a private room.

Built with [Arc Studio](https://studio.arc.io)

## Tech stack

- React, TypeScript, Vite, Tailwind CSS
- three.js for the 3D arena, with bloom, shadows and image-based lighting
- wagmi, viem and ConnectKit for wallet and contract access
- Solidity (Foundry) for the prize-pool contract
- Bun for the match referee service

## Development

Prerequisites: Bun, and Foundry for contract work.

```bash
bun install
bun run dev        # game on http://localhost:5173
bun run referee    # match referee on :3001 (proxied at /api), needed for prize matches
bun run multiplayer # online matches on :3002 (proxied at /mp)
bun run build      # production build into dist/
bun run start      # serves dist/ and online matches together (what Render runs)
bun run check      # lint and typecheck
bun run contracts:build
bun run contracts:test   # contract unit tests
bun run abis        # regenerate the typed contract ABIs after contract changes
bun run e2e:wager   # local end-to-end test of staked rooms
```

### Environment variables

- `VITE_ARENA_ADDRESS`: address of the deployed prize-pool contract. Leave unset for free practice only.
- `VITE_SHOP_ADDRESS`: address of the deployed shop contract. Leave unset and the shop shows items as try-on only.
- `VITE_WAGERS_ADDRESS`: address of the deployed staked-room escrow. Leave unset and staked rooms show as opening soon.
- `WAGER_RPC_URL`: optional RPC address the game server uses to check deposits (testing only).
- `MP_MATCH_SECONDS`, `MP_KILL_LIMIT`: optional, shorten matches for testing.
- `VITE_MP_URL`: address of the hosted multiplayer server, for example `wss://your-server.example.com`. Leave unset in development, where the dev server proxies `/mp`.
- `PORT`: port for the multiplayer server (defaults to 3002).
- `REFEREE_PRIVATE_KEY`: key the referee service uses to sign match scores. Keep it secret.
- `RPC_PROXY_BASE_URL`, `RPC_PROXY_TOKEN`, `RPC_PROXY_CHAINS`: optional outside Arc Studio. When absent the referee uses the public Arc Testnet RPC.

## Controls

WASD to move, mouse to aim, click to fire, R to reload, 1-4 or the mouse wheel to switch weapons, right click to aim down sights (holographic sight on the MPZ-9 and AR-47, scope on the Longarc), Space to jump. Tap the opposite movement key to counter-strafe and stop instantly.


## Shop, staked rooms and prize pools

- **Shop:** weapon skins, operator outfits and a season pass bought with USDC. Equipped skins show on your weapon and on the lobby operator.
- **Staked rooms:** create a room, everyone stakes USDC, and the top scorer takes the pot minus a platform fee. A tie refunds everyone.
- **Prize pool:** season prize with an organizer fee; anyone can sponsor the prize and is refunded if nobody scores.

These switch on when the contract addresses are configured. See `docs/economy.md` for setup, constructor arguments and trust notes.

## Lobby

The lobby and gallery operator is a realistic CC0 rigged soldier model (`public/models/soldier.glb`, decoded with the Draco files in `public/draco`). Bots use the same soldier (in warm enemy fatigues) once the model has loaded; online players and the blocky fallback stay low-poly.

The main menu shows a live 3D hangar with sunlight beams and a breathing CT operator. The left side has a FIND MATCH button (global online match) and four tabs: Play (practice, online rooms, prize pool status), Weapons (stats), Agents (your wallet profile and the two sides) and Settings (sensitivity, music, graphics, controls). Drag on the right to turn the operator. The Gallery also has a front/side/back T-pose model sheet, a color palette guide and an idle-pose test of the operator.

## Feedback effects and music

Shots leave neon-cyan tracers and a bright impact flash. Hits on enemies spray dark red cubes in a tight cone and leave blocky marks on the ground, and wall hits throw angular debris. Defeated soldiers collapse under physics: knees buckle, arms flail, and the body topples away from the shot and kicks up dust. Alerted enemies drop into a wide, hunched stance and snap their heads toward you.

A 130 BPM combat soundtrack builds as the fight tightens (fewer enemies, low health, last seconds online) and ducks under gunfire. Set its volume in the controls panel.

## Online play

From the lobby, join a global match or create a private room and share its four-letter code. Matches are free-for-all deathmatch for up to 8 players: first to 15 eliminations or the best score after five minutes wins, then a new match starts. Hold Tab for the full scoreboard.

The multiplayer server keeps a live connection per player, so it needs a host that supports WebSockets (a static or serverless host will not work).

### Deploying everything on Render

One Render web service can host both the game and the multiplayer server:

1. Push the project to GitHub.
2. In Render, choose New, then Blueprint (or Web Service with the Docker runtime) and select the repo. `render.yaml` and `Dockerfile` are already set up.
3. Deploy. The service builds the game with `bun run build` and serves it together with online matches using `bun run start`.

No `VITE_MP_URL` is needed in this setup, because the game and server share one address. If you host the game somewhere else, set `VITE_MP_URL` to the server's `wss://` address before building.

## Profile

Connect a wallet and your address becomes your username, in the lobby and in online matches. Your match count, kills, best score and online wins are saved in the browser for that wallet. Players can only play online with a wallet connected; free practice works without one.

## USDC prize pool

The prize pool is still under development, so the lobby shows a coming-soon notice and paid matches are closed. The contract and score-signing service in this repo are the groundwork for it.

## Settings

The sliders button in the lobby (or Sensitivity on the pause screen) sets mouse sensitivity and zoom sensitivity, with live readouts for fine adjustments and a 180-degree turn. Settings are saved in the browser.

## Gallery

The lobby Gallery shows presentation shots of the rifle on a gunsmith bench, the operator, a counter-strafe on sunlit pavement, a hostile leaning out from cover, and gunfire sound rings in a concrete corridor. Drag to rotate.
