/**
 * Arc Strike multiplayer server: global matchmaking and private rooms for free-for-all deathmatch.
 * The server owns health, kills, respawns and the match clock. Clients report where they shot;
 * the server checks the weapon's fire rate, range and damage before it applies anything.
 * Run with: bun run multiplayer   (set PORT to change the port; the dev server proxies /mp to it)
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import { MP, SPAWNS, cleanName, type ClientMsg, type PlayerState, type ScoreRow, type ServerMsg } from '../src/game/mpShared'
import { WEAPONS, type WeaponId } from '../src/game/types'
import { deriveRoomId, hasDeposited, readRoom, signResult, verifyAuth, wagersEnabled } from './wager'
import type { Address, Hex } from 'viem'

interface Conn {
  id: string
  room: Room | null
  msgs: number
  windowStart: number
  busy: boolean
}

interface BunSocket {
  data: Conn
  send: (data: string) => void
  close: (code?: number, reason?: string) => void
}

// Minimal typing for the Bun runtime APIs used here (this service runs under `bun run multiplayer`).
declare const Bun: {
  serve: (opts: {
    port: number
    fetch: (req: Request, server: { upgrade: (req: Request, o: { data: Conn }) => boolean }) => Response | Promise<Response> | undefined
    websocket: {
      open: (ws: BunSocket) => void
      message: (ws: BunSocket, message: string | Uint8Array) => void
      close: (ws: BunSocket) => void
      idleTimeout?: number
      maxPayloadLength?: number
    }
  }) => unknown
}

interface P {
  id: string
  name: string
  ws: BunSocket
  hp: number
  alive: boolean
  kills: number
  deaths: number
  state: PlayerState | null
  respawnAt: number
  lastHit: Map<WeaponId, number>
  /** Wallet that signed in for a staked room. */
  address?: Address
  /** Announced to the room and allowed to play. Always true outside staked rooms; true once a deposit is confirmed. */
  active: boolean
}

interface WagerRoom {
  roomId: Hex
  stake: bigint
  maxPlayers: number
  started: boolean
  resolved: boolean
  lastFundCheck: number
}

interface Room {
  code: string
  global: boolean
  players: Map<string, P>
  endsAt: number
  ended: boolean
  nextAt: number
  lastScores: number
  wager?: WagerRoom
}

const PORT = Number(process.env.PORT) || 3002
// Test aids: shorten matches so integration tests finish quickly. Leave unset in production.
const MATCH_MS = (Number(process.env.MP_MATCH_SECONDS) || MP.matchSeconds) * 1000
const KILL_LIMIT = Number(process.env.MP_KILL_LIMIT) || MP.killLimit

// In production one service hosts the built game and the game server together.
const DIST = join(process.cwd(), 'dist')
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.txt': 'text/plain',
}

function serveStatic(pathname: string): Response | undefined {
  if (!existsSync(DIST)) return undefined
  let file = normalize(join(DIST, decodeURIComponent(pathname)))
  if (!file.startsWith(DIST)) return new Response('Forbidden', { status: 403 })
  if (!existsSync(file) || !statSync(file).isFile()) file = join(DIST, 'index.html')
  if (!existsSync(file)) return undefined
  const immutable = pathname.startsWith('/assets/')
  return new Response(readFileSync(file), {
    headers: {
      'content-type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    },
  })
}
const rooms = new Map<string, Room>()
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'

const send = (ws: BunSocket, msg: ServerMsg) => {
  try {
    ws.send(JSON.stringify(msg))
  } catch {
    // socket already closing
  }
}

const broadcast = (room: Room, msg: ServerMsg, except?: string) => {
  const raw = JSON.stringify(msg)
  for (const p of room.players.values()) {
    if (p.id === except) continue
    try {
      p.ws.send(raw)
    } catch {
      // ignore closing sockets
    }
  }
}

const scoresOf = (room: Room): ScoreRow[] =>
  [...room.players.values()]
    .filter((p) => p.active)
    .map((p) => ({ id: p.id, name: p.name, kills: p.kills, deaths: p.deaths }))
    .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)

const randomSpawn = (): [number, number] => SPAWNS[Math.floor(Math.random() * SPAWNS.length)]

function newCode(): string {
  for (;;) {
    const code = Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('')
    if (!rooms.has(code)) return code
  }
}

function makeRoom(global: boolean, wager?: WagerRoom): Room {
  const room: Room = {
    code: newCode(), global, players: new Map(), endsAt: wager ? 0 : Date.now() + MATCH_MS, ended: false, nextAt: 0, lastScores: 0, wager,
  }
  rooms.set(room.code, room)
  return room
}

function wagerInfo(room: Room, p: P) {
  const w = room.wager
  if (!w) return undefined
  const funded = [...room.players.values()].filter((o) => o.active).length
  return { roomId: w.roomId, stake: w.stake.toString(), maxPlayers: w.maxPlayers, funded, started: w.started, you: p.active }
}

function addPlayer(room: Room, conn: Conn, ws: BunSocket, name: string, opts: { address?: Address; active?: boolean } = {}) {
  const p: P = {
    id: conn.id, name, ws, hp: 100, alive: true, kills: 0, deaths: 0, state: null, respawnAt: 0, lastHit: new Map(),
    address: opts.address, active: opts.active ?? true,
  }
  room.players.set(p.id, p)
  conn.room = room
  send(ws, {
    t: 'welcome',
    id: p.id,
    code: room.code,
    global: room.global,
    players: [...room.players.values()].filter((o) => o.id !== p.id && o.active).map((o) => ({ id: o.id, name: o.name, s: o.state, alive: o.alive })),
    scores: scoresOf(room),
    endsAt: room.endsAt,
    spawn: randomSpawn(),
    wager: wagerInfo(room, p),
  })
  if (p.active) broadcast(room, { t: 'joined', id: p.id, name }, p.id)
  announceWager(room)
}

/** Tells everyone in a staked room how many deposits are confirmed. */
function announceWager(room: Room) {
  const w = room.wager
  if (!w) return
  const funded = [...room.players.values()].filter((o) => o.active).length
  broadcast(room, { t: 'wagerStatus', funded, maxPlayers: w.maxPlayers, started: w.started, endsAt: room.endsAt })
}

function removePlayer(conn: Conn) {
  const room = conn.room
  if (!room) return
  const gone = room.players.get(conn.id)
  room.players.delete(conn.id)
  conn.room = null
  if (gone?.active) broadcast(room, { t: 'left', id: conn.id })
  if (room.players.size === 0) rooms.delete(room.code)
}

function findGlobalRoom(): Room {
  for (const r of rooms.values()) {
    if (r.global && r.players.size < MP.maxPlayers) return r
  }
  return makeRoom(true)
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isVec = (v: unknown): v is [number, number, number] => Array.isArray(v) && v.length === 3 && v.every(isNum)
const isWeapon = (v: unknown): v is WeaponId => typeof v === 'string' && v in WEAPONS

function validState(s: unknown): s is PlayerState {
  if (!s || typeof s !== 'object') return false
  const o = s as Record<string, unknown>
  return isNum(o.x) && isNum(o.y) && isNum(o.z) && isNum(o.yaw) && isNum(o.pitch) && isNum(o.mv) && isWeapon(o.w) && typeof o.ads === 'boolean'
}

function handleHit(room: Room, shooter: P, msg: Extract<ClientMsg, { t: 'hit' }>) {
  const target = room.players.get(msg.target)
  if (room.ended || !target || target === shooter || !shooter.alive || !target.alive) return
  if (!shooter.active || !target.active || (room.wager && !room.wager.started)) return
  if (!isWeapon(msg.w) || !shooter.state || !target.state) return
  const def = WEAPONS[msg.w]
  const now = Date.now()
  const minGap = (60000 / def.rpm) * 0.7
  if (now - (shooter.lastHit.get(msg.w) ?? 0) < minGap) return
  const dx = shooter.state.x - target.state.x
  const dz = shooter.state.z - target.state.z
  if (Math.hypot(dx, dz) > MP.maxHitRange) return
  shooter.lastHit.set(msg.w, now)
  const dmg = Math.round(def.damage * (msg.head === true ? def.headMul : 1))
  target.hp = Math.max(0, target.hp - dmg)
  send(target.ws, { t: 'hp', hp: target.hp, from: shooter.id })
  if (target.hp > 0) return
  target.alive = false
  target.deaths += 1
  target.respawnAt = now + MP.respawnMs
  shooter.kills += 1
  broadcast(room, { t: 'kill', killer: shooter.id, victim: target.id, head: msg.head === true, w: msg.w })
  broadcast(room, { t: 'scores', scores: scoresOf(room), endsAt: room.endsAt })
  if (shooter.kills >= KILL_LIMIT) endMatch(room)
}

function endMatch(room: Room) {
  if (room.ended) return
  room.ended = true
  room.nextAt = room.wager ? Number.POSITIVE_INFINITY : Date.now() + MP.intermissionMs
  const scores = scoresOf(room)
  broadcast(room, { t: 'matchEnd', scores, winner: scores[0]?.id ?? '', nextAt: room.nextAt })
  if (room.wager) void resolveWager(room, scores)
}

/** Picks the winner of a staked room (a draw if the top score is shared) and sends the signed result. */
async function resolveWager(room: Room, scores: ScoreRow[]) {
  const w = room.wager
  if (!w || w.resolved) return
  w.resolved = true
  const top = scores[0]
  const tied = scores.length > 1 && scores[1].kills === top?.kills
  const winnerP = !top || top.kills === 0 || tied ? undefined : room.players.get(top.id)
  try {
    const signature = await signResult(w.roomId, winnerP?.address ?? null)
    broadcast(room, { t: 'wagerResult', roomId: w.roomId, winner: winnerP?.address ?? '0x0000000000000000000000000000000000000000', draw: !winnerP, signature })
  } catch (err) {
    console.error('could not sign wager result', err)
    w.resolved = false
  }
}

function startMatch(room: Room) {
  room.ended = false
  room.endsAt = Date.now() + MATCH_MS
  for (const p of room.players.values()) {
    if (!p.active) continue
    p.kills = 0
    p.deaths = 0
    p.hp = 100
    p.alive = true
    const spawn = randomSpawn()
    broadcast(room, { t: 'respawn', id: p.id, spawn })
  }
  broadcast(room, { t: 'matchStart', scores: scoresOf(room), endsAt: room.endsAt })
}

function startWager(room: Room) {
  const w = room.wager
  if (!w || w.started) return
  w.started = true
  startMatch(room)
  announceWager(room)
}

/** Confirms deposits for players who have joined a staked room but not yet been announced. */
async function checkFunding(room: Room) {
  const w = room.wager
  if (!w || w.started) return
  for (const p of room.players.values()) {
    if (p.active || !p.address) continue
    if (await hasDeposited(w.roomId, p.address)) {
      p.active = true
      broadcast(room, { t: 'joined', id: p.id, name: p.name }, p.id)
    }
  }
  announceWager(room)
  if ([...room.players.values()].filter((p) => p.active).length >= w.maxPlayers) startWager(room)
}

setInterval(() => {
  const now = Date.now()
  for (const room of rooms.values()) {
    if (room.wager && !room.wager.started) {
      if (now - room.wager.lastFundCheck > 3000) {
        room.wager.lastFundCheck = now
        checkFunding(room).catch((err) => console.error('funding check failed', err))
      }
      continue
    }
    if (room.ended) {
      if (now >= room.nextAt) startMatch(room)
      continue
    }
    if (now >= room.endsAt) {
      endMatch(room)
      continue
    }
    for (const p of room.players.values()) {
      if (p.active && !p.alive && now >= p.respawnAt) {
        p.alive = true
        p.hp = 100
        broadcast(room, { t: 'respawn', id: p.id, spawn: randomSpawn() })
      }
    }
    if (now - room.lastScores > 2000) {
      room.lastScores = now
      broadcast(room, { t: 'scores', scores: scoresOf(room), endsAt: room.endsAt })
    }
  }
}, 100)

function onMessage(ws: BunSocket, raw: string | Uint8Array) {
  const conn = ws.data
  const now = Date.now()
  if (now - conn.windowStart > 1000) {
    conn.windowStart = now
    conn.msgs = 0
  }
  if (++conn.msgs > 150) return
  let msg: ClientMsg
  try {
    msg = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw)) as ClientMsg
  } catch {
    return
  }
  if (!msg || typeof msg !== 'object') return

  if (!conn.room) {
    if (conn.busy) return
    if (msg.t === 'global') addPlayer(findGlobalRoom(), conn, ws, cleanName(msg.name))
    else if (msg.t === 'create' && msg.wager) {
      conn.busy = true
      createWagerRoom(ws, msg)
        .catch((err) => {
          console.error('wager create failed', err)
          send(ws, { t: 'error', message: 'Could not verify your stake onchain.' })
        })
        .finally(() => {
          conn.busy = false
        })
    } else if (msg.t === 'create') addPlayer(makeRoom(false), conn, ws, cleanName(msg.name))
    else if (msg.t === 'join') {
      const room = typeof msg.code === 'string' ? rooms.get(msg.code.toUpperCase().trim()) : undefined
      if (!room) send(ws, { t: 'error', message: 'No room with that code.' })
      else if (room.players.size >= MP.maxPlayers + 4) send(ws, { t: 'error', message: 'That room is full.' })
      else if (room.wager) {
        conn.busy = true
        joinWagerRoom(ws, room, msg)
          .catch((err) => {
            console.error('wager join failed', err)
            send(ws, { t: 'error', message: 'Could not verify your wallet.' })
          })
          .finally(() => {
            conn.busy = false
          })
      } else if (room.players.size >= MP.maxPlayers) send(ws, { t: 'error', message: 'That room is full.' })
      else addPlayer(room, conn, ws, cleanName(msg.name))
    }
    return
  }

  const room = conn.room
  const me = room.players.get(conn.id)
  if (!me) return
  if (msg.t === 'funded') {
    if (room.wager) checkFunding(room).catch((err) => console.error('funding check failed', err))
    return
  }
  const playing = me.active && (!room.wager || room.wager.started)
  switch (msg.t) {
    case 'state':
      if (playing && validState(msg.s) && me.alive) {
        me.state = msg.s
        broadcast(room, { t: 'state', id: me.id, s: msg.s }, me.id)
      }
      break
    case 'shot':
      if (playing && me.alive && isWeapon(msg.w) && isVec(msg.from) && isVec(msg.to)) broadcast(room, { t: 'shot', id: me.id, w: msg.w, from: msg.from, to: msg.to }, me.id)
      break
    case 'hit':
      if (playing && typeof msg.target === 'string') handleHit(room, me, msg)
      break
  }
}

/** Opens a staked room after checking the creator's signature and that their deposit is onchain. */
async function createWagerRoom(ws: BunSocket, msg: Extract<ClientMsg, { t: 'create' }>) {
  const wager = msg.wager
  if (!wager) return
  if (!wagersEnabled) {
    send(ws, { t: 'error', message: 'Wager rooms are not enabled on this server.' })
    return
  }
  const address = await verifyAuth(wager.auth)
  if (!address) {
    send(ws, { t: 'error', message: 'Wallet sign-in failed or expired. Try again.' })
    return
  }
  if (typeof wager.salt !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(wager.salt)) return
  const roomId = deriveRoomId(address, wager.salt as Hex)
  const chain = await readRoom(roomId)
  if (!chain || chain.state !== 1 || chain.stake.toString() !== String(wager.stake) || chain.maxPlayers !== wager.maxPlayers || !(await hasDeposited(roomId, address))) {
    send(ws, { t: 'error', message: 'Your stake is not in the escrow yet.' })
    return
  }
  const room = makeRoom(false, { roomId, stake: chain.stake, maxPlayers: chain.maxPlayers, started: false, resolved: false, lastFundCheck: 0 })
  addPlayer(room, ws.data, ws, cleanName(msg.name), { address, active: true })
}

/** Lets a wallet into a staked room; it only plays once its own deposit is confirmed. */
async function joinWagerRoom(ws: BunSocket, room: Room, msg: Extract<ClientMsg, { t: 'join' }>) {
  const w = room.wager
  if (!w) return
  if (!wagersEnabled) {
    send(ws, { t: 'error', message: 'Wager rooms are not enabled on this server.' })
    return
  }
  if (!msg.auth) {
    send(ws, { t: 'error', message: 'This is a staked room. Sign in with your wallet to join.', needAuth: true })
    return
  }
  const address = await verifyAuth(msg.auth)
  if (!address) {
    send(ws, { t: 'error', message: 'Wallet sign-in failed or expired. Try again.' })
    return
  }
  if ([...room.players.values()].some((p) => p.address === address)) {
    send(ws, { t: 'error', message: 'This wallet is already in the room.' })
    return
  }
  if (w.started) {
    send(ws, { t: 'error', message: 'That staked match has already started.' })
    return
  }
  const deposited = await hasDeposited(w.roomId, address)
  addPlayer(room, ws.data, ws, cleanName(msg.name), { address, active: deposited })
  if (deposited) await checkFunding(room)
}

Bun.serve({
  port: PORT,
  fetch(req, server) {
    const url = new URL(req.url)
    // the score-signing service runs on this machine; expose it under /api like the dev server does
    if (url.pathname.startsWith('/api/')) {
      return fetch(`http://127.0.0.1:3001${url.pathname.slice(4)}${url.search}`, {
        method: req.method,
        headers: { 'content-type': req.headers.get('content-type') ?? 'application/json' },
        body: req.method === 'GET' ? undefined : req.body,
      }).catch(() => new Response(JSON.stringify({ error: 'Score signing is not available.' }), { status: 503, headers: { 'content-type': 'application/json' } }))
    }
    if (url.pathname === '/health') return new Response(JSON.stringify({ ok: true, rooms: rooms.size }), { headers: { 'content-type': 'application/json' } })
    const conn: Conn = { id: crypto.randomUUID().slice(0, 8), room: null, msgs: 0, windowStart: Date.now(), busy: false }
    if (server.upgrade(req, { data: conn })) return undefined
    return serveStatic(url.pathname) ?? new Response('Arc Strike multiplayer server', { status: 426 })
  },
  websocket: {
    open() {},
    message: onMessage,
    close(ws) {
      removePlayer(ws.data)
    },
    idleTimeout: 60,
    maxPayloadLength: 4096,
  },
})

console.log(`Arc Strike multiplayer listening on :${PORT}`)
