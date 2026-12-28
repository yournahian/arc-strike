/**
 * Arc Strike referee service.
 *
 * Verifies that a match entry exists onchain, sanity-checks the match report the game
 * sends, recomputes the score itself, and signs it for ArcStrikeArena.submitScore.
 * Run with: bun run referee   (the Vite dev server proxies /api to this process)
 */
import { createPublicClient, encodeAbiParameters, getAddress, http, isAddress, keccak256, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { arenaAbi } from '../src/contracts/arenaAbi'
import { getChain } from '../src/onchain-facts'
import { computeScore, validateReport } from '../src/game/scoring'
import type { MatchReport } from '../src/game/types'

// Minimal typing for the Bun runtime APIs used here (this service runs under `bun run referee`).
declare const Bun: {
  file: (path: string) => { text: () => Promise<string> }
  write: (path: string, data: string) => Promise<number>
  serve: (opts: { port: number; fetch: (req: Request) => Promise<Response> | Response }) => unknown
}

const CHAIN_ID = 5042002
const PORT = 3001
const STATE_FILE = new URL('./.signed.json', import.meta.url).pathname

const key = process.env.REFEREE_PRIVATE_KEY as Hex | undefined
const arenaEnv = process.env.VITE_ARENA_ADDRESS
if (!key) throw new Error('REFEREE_PRIVATE_KEY is not set')
const account = privateKeyToAccount(key)

function rpcUrl(): string {
  const chains = (process.env.RPC_PROXY_CHAINS || '').split(',')
  if (process.env.RPC_PROXY_BASE_URL && chains.includes('Arc_Testnet')) {
    return `${process.env.RPC_PROXY_BASE_URL}/api/rpc/Arc_Testnet?_rpc_token=${process.env.RPC_PROXY_TOKEN}`
  }
  const chain = getChain(CHAIN_ID)
  if (!chain) throw new Error('Arc Testnet missing from onchain facts')
  return chain.rpcUrls[0]
}

const client = createPublicClient({ transport: http(rpcUrl()) })

const started = new Map<string, number>()
let signed = new Set<string>()
try {
  signed = new Set<string>(JSON.parse(await Bun.file(STATE_FILE).text()) as string[])
} catch {
  signed = new Set()
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

async function readMatch(arena: `0x${string}`, matchId: bigint) {
  const [player, season, scored] = (await client.readContract({
    address: arena, abi: arenaAbi, functionName: 'matches', args: [matchId],
  })) as readonly [`0x${string}`, bigint, boolean, boolean]
  return { player, season, scored }
}

/** The referee only ever signs for the arena configured in .env, never one a client names. */
function arenaFrom(): `0x${string}` | null {
  return arenaEnv && isAddress(arenaEnv) ? getAddress(arenaEnv) : null
}

async function handleStart(body: { matchId?: string }) {
  const arena = arenaFrom()
  if (!arena || !body.matchId) return json({ error: 'bad request' }, 400)
  const matchId = BigInt(body.matchId)
  const m = await readMatch(arena, matchId)
  if (m.player === '0x0000000000000000000000000000000000000000') return json({ error: 'match not found' }, 404)
  if (m.scored) return json({ error: 'match already scored' }, 409)
  const k = `${arena}:${matchId}`
  if (!started.has(k)) started.set(k, Date.now())
  return json({ ok: true, referee: account.address })
}

async function handleSign(body: { matchId?: string; report?: MatchReport }) {
  const arena = arenaFrom()
  if (!arena || !body.matchId || !body.report) return json({ error: 'bad request' }, 400)
  const matchId = BigInt(body.matchId)
  const k = `${arena}:${matchId}`
  if (signed.has(k)) return json({ error: 'this match was already signed' }, 409)
  const t0 = started.get(k)
  if (!t0) return json({ error: 'match was never started with the referee' }, 400)

  const check = validateReport(body.report)
  if (!check.ok) return json({ error: `report rejected: ${check.reason}` }, 422)
  const liveMs = body.report.rounds.reduce((s, r) => s + r.durMs, 0)
  if (Date.now() - t0 + 1500 < liveMs) return json({ error: 'report is longer than the real elapsed time' }, 422)

  const m = await readMatch(arena, matchId)
  if (m.player === '0x0000000000000000000000000000000000000000') return json({ error: 'match not found' }, 404)
  if (m.scored) return json({ error: 'match already scored' }, 409)

  const score = computeScore(body.report)
  const digest = keccak256(
    encodeAbiParameters(
      [{ type: 'uint256' }, { type: 'address' }, { type: 'uint256' }, { type: 'address' }, { type: 'uint256' }, { type: 'uint32' }],
      [BigInt(CHAIN_ID), arena, matchId, m.player, m.season, score],
    ),
  )
  const signature = await account.signMessage({ message: { raw: digest } })
  signed.add(k)
  await Bun.write(STATE_FILE, JSON.stringify([...signed]))
  return json({ score, signature })
}

Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url)
    try {
      if (req.method === 'GET' && url.pathname === '/health') return json({ ok: true, referee: account.address })
      if (req.method === 'POST' && url.pathname === '/start') return await handleStart(await req.json())
      if (req.method === 'POST' && url.pathname === '/sign') return await handleSign(await req.json())
      return json({ error: 'not found' }, 404)
    } catch (err) {
      console.error(err)
      return json({ error: 'referee error' }, 500)
    }
  },
})

console.log(`Arc Strike referee ${account.address} listening on :${PORT}`)
