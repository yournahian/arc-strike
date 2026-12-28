/**
 * End-to-end test of staked rooms on a local chain: starts anvil, deploys a mock USDC and the escrow,
 * starts the game server, and plays two wallets through deposit, a match, the signed result and settlement.
 * Usage: forge build && bun run scripts/e2e-wager.ts   (needs anvil and ports 8545 and 3010 free)
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createPublicClient, createWalletClient, getAddress, http, keccak256, toHex, type Address, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { foundry } from 'viem/chains'
import { wagersAbi } from '../src/contracts/wagersAbi'
import { wagerAuthMessage, type ClientMsg, type ServerMsg } from '../src/game/mpShared'

const RPC = 'http://127.0.0.1:8545'
const PORT = 3010
const keys = {
  deployer: '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
  a: '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d',
  b: '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a',
  referee: '0x2a871d0798f97d79848a013d4936a73bf4cc922c825d33c1cf7073dff6d409c6',
  treasury: '0x4bbbf85ce3377467afe5d46f804f221813b2bb87f24d81f60f1fcdbf7cbf4356',
} as const satisfies Record<string, Hex>

const kids: ChildProcess[] = []
const results: [string, boolean][] = []
const check = (name: string, ok: boolean) => {
  results.push([name, ok])
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`)
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const pub = createPublicClient({ chain: foundry, transport: http(RPC) })
const wallet = (k: Hex) => createWalletClient({ account: privateKeyToAccount(k), chain: foundry, transport: http(RPC) })

function artifact(name: string): { abi: never; bytecode: { object: Hex } } {
  return JSON.parse(readFileSync(`contracts/out/${name}.sol/${name}.json`, 'utf8')) as { abi: never; bytecode: { object: Hex } }
}

async function deploy(k: Hex, name: string, args: unknown[]): Promise<Address> {
  const art = artifact(name)
  const w = wallet(k)
  const hash = await w.deployContract({ abi: art.abi, bytecode: art.bytecode.object, args: args })
  const rc = await pub.waitForTransactionReceipt({ hash })
  if (!rc.contractAddress) throw new Error(`deploy failed: ${name}`)
  return rc.contractAddress
}

class Client {
  ws: WebSocket
  inbox: ServerMsg[] = []
  constructor(readonly label: string) {
    this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/mp`)
  }
  open() {
    return new Promise<void>((resolve, reject) => {
      this.ws.onopen = () => resolve()
      this.ws.onerror = () => reject(new Error('ws error'))
      this.ws.onmessage = (e) => this.inbox.push(JSON.parse(String(e.data)) as ServerMsg)
    })
  }
  send(m: ClientMsg) {
    this.ws.send(JSON.stringify(m))
  }
  async wait<T extends ServerMsg['t']>(t: T, timeout = 20000, from = 0): Promise<Extract<ServerMsg, { t: T }>> {
    const end = Date.now() + timeout
    for (;;) {
      const i = this.inbox.findIndex((m, idx) => idx >= from && m.t === t)
      if (i >= 0) return this.inbox.splice(i, 1)[0] as Extract<ServerMsg, { t: T }>
      if (Date.now() > end) throw new Error(`${this.label}: timed out waiting for ${t}`)
      await sleep(50)
    }
  }
}

async function auth(k: Hex) {
  const acct = privateKeyToAccount(k)
  const ts = Date.now()
  return { address: acct.address, ts, signature: await acct.signMessage({ message: wagerAuthMessage(acct.address, ts) }) }
}

const state = (x: number) => ({ x, y: 0, z: 0, yaw: 0, pitch: 0, w: 'longarc' as const, mv: 0, ads: false })

async function main() {
  const anvil = spawn('anvil', ['--port', '8545', '--silent'], { stdio: 'ignore' })
  kids.push(anvil)
  for (let i = 0; i < 50; i++) {
    try {
      await pub.getChainId()
      break
    } catch {
      await sleep(200)
    }
  }
  const treasury = privateKeyToAccount(keys.treasury).address
  const refereeAddr = privateKeyToAccount(keys.referee).address
  const usdc = await deploy(keys.deployer, 'MockUSDC', [])
  const wagers = await deploy(keys.deployer, 'ArcStrikeWagers', [usdc, refereeAddr, treasury, 500, 100_000_000n, 600n, 3600n])
  console.log('usdc', usdc, 'wagers', wagers)

  const server = spawn('bun', ['run', 'server/multiplayer.ts'], {
    env: { ...process.env, PORT: String(PORT), WAGER_RPC_URL: RPC, VITE_WAGERS_ADDRESS: wagers, REFEREE_PRIVATE_KEY: keys.referee, MP_MATCH_SECONDS: '14', MP_KILL_LIMIT: '2' },
    stdio: 'inherit',
  })
  kids.push(server)
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${PORT}/health`)).ok) break
    } catch {
      await sleep(200)
    }
  }

  const A = wallet(keys.a)
  const B = wallet(keys.b)
  const abiUsdc = artifact('MockUSDC').abi
  const balance = async (who: Address) => (await pub.readContract({ address: usdc, abi: abiUsdc, functionName: 'balanceOf', args: [who] })) as bigint
  const tx = async (w: ReturnType<typeof wallet>, address: Address, abi: never, functionName: string, args: unknown[]) =>
    pub.waitForTransactionReceipt({ hash: await w.writeContract({ address, abi, functionName, args }) })
  for (const w of [A, B]) await tx(w, usdc, abiUsdc, 'mint', [w.account.address, 10_000_000n])
  for (const w of [A, B]) await tx(w, usdc, abiUsdc, 'approve', [wagers, 10_000_000n])

  // ---------- match 1: A beats B ----------
  const salt = keccak256(toHex('e2e-1'))
  await tx(A, wagers, wagersAbi as never, 'createRoom', [salt, 1_000_000n, 2])
  const roomId = (await pub.readContract({ address: wagers, abi: wagersAbi, functionName: 'roomIdFor', args: [A.account.address, salt] }))

  const ca = new Client('A')
  await ca.open()
  ca.send({ t: 'create', name: 'Alpha', wager: { auth: await auth(keys.a), salt, stake: '1000000', maxPlayers: 2 } })
  const welcomeA = await ca.wait('welcome')
  check('creator is let in with a confirmed stake', welcomeA.wager?.you === true && welcomeA.wager.roomId === roomId)

  const cb = new Client('B')
  await cb.open()
  cb.send({ t: 'join', name: 'Bravo', code: welcomeA.code })
  const needAuth = await cb.wait('error')
  check('joiner is asked to sign in', needAuth.needAuth === true)
  cb.send({ t: 'join', name: 'Bravo', code: welcomeA.code, auth: await auth(keys.b) })
  const welcomeB = await cb.wait('welcome')
  check('joiner waits for their deposit', welcomeB.wager?.you === false)

  await tx(B, wagers, wagersAbi as never, 'join', [roomId])
  cb.send({ t: 'funded' })
  const startA = await ca.wait('wagerStatus', 15000, 0)
  let started = startA.started
  while (!started) started = (await ca.wait('wagerStatus', 15000)).started
  check('match starts once both stakes are in', started)
  await sleep(300)

  ca.send({ t: 'state', s: state(0) })
  cb.send({ t: 'state', s: state(6) })
  await sleep(300)
  ca.send({ t: 'hit', target: welcomeB.id, head: false, w: 'longarc' })
  const kill1 = await ca.wait('kill')
  check('a hit is applied by the server', kill1.killer === welcomeA.id && kill1.victim === welcomeB.id)
  await cb.wait('respawn', 8000)
  await sleep(1200)
  cb.send({ t: 'state', s: state(6) })
  await sleep(300)
  ca.send({ t: 'hit', target: welcomeB.id, head: true, w: 'longarc' })
  const result = await ca.wait('wagerResult', 20000)
  check('server names A the winner', getAddress(result.winner) === A.account.address && !result.draw)

  const aBefore = await balance(A.account.address)
  await tx(B, wagers, wagersAbi as never, 'settle', [roomId, result.winner, result.signature])
  const aAfter = await balance(A.account.address)
  check('winner receives pot minus 5% rake', aAfter - aBefore === 1_900_000n)
  check('rake accrues for the treasury', ((await pub.readContract({ address: wagers, abi: wagersAbi, functionName: 'accruedRake' }))) === 100_000n)
  ca.ws.close()
  cb.ws.close()

  // ---------- match 2: nobody scores, so it is a draw ----------
  const salt2 = keccak256(toHex('e2e-2'))
  await tx(A, wagers, wagersAbi as never, 'createRoom', [salt2, 1_000_000n, 2])
  const room2 = (await pub.readContract({ address: wagers, abi: wagersAbi, functionName: 'roomIdFor', args: [A.account.address, salt2] }))
  const da = new Client('A2')
  await da.open()
  da.send({ t: 'create', name: 'Alpha', wager: { auth: await auth(keys.a), salt: salt2, stake: '1000000', maxPlayers: 2 } })
  const w2 = await da.wait('welcome')
  const db = new Client('B2')
  await db.open()
  db.send({ t: 'join', name: 'Bravo', code: w2.code, auth: await auth(keys.b) })
  await db.wait('welcome')
  await tx(B, wagers, wagersAbi as never, 'join', [room2])
  db.send({ t: 'funded' })
  const draw = await da.wait('wagerResult', 40000)
  check('a scoreless match is a draw', draw.draw === true)
  const before = await balance(A.account.address)
  await tx(B, wagers, wagersAbi as never, 'settle', [room2, draw.winner, draw.signature])
  await tx(A, wagers, wagersAbi as never, 'claimRefund', [room2])
  await tx(B, wagers, wagersAbi as never, 'claimRefund', [room2])
  check('draw refunds the full stake with no rake', (await balance(A.account.address)) - before === 1_000_000n)
  da.ws.close()
  db.ws.close()
}

main()
  .catch((err) => {
    console.error(err)
    results.push(['unexpected error', false])
  })
  .finally(() => {
    kids.forEach((k) => k.kill())
    const failed = results.filter(([, ok]) => !ok).length
    console.log(failed === 0 ? `\nALL ${results.length} CHECKS PASSED` : `\n${failed} CHECK(S) FAILED`)
    process.exit(failed === 0 ? 0 : 1)
  })
