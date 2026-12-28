/**
 * Chain helpers for staked rooms: verify who a player is, read the escrow contract,
 * and sign the winner. Used by the multiplayer server; needs REFEREE_PRIVATE_KEY and VITE_WAGERS_ADDRESS.
 */
import { createPublicClient, encodeAbiParameters, getAddress, http, isAddress, keccak256, verifyMessage, type Address, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { wagersAbi } from '../src/contracts/wagersAbi'
import { WAGER_AUTH_WINDOW_MS, wagerAuthMessage, type WagerAuth } from '../src/game/mpShared'
import { getChain } from '../src/onchain-facts'

const ARC_CHAIN_ID = 5042002
const key = process.env.REFEREE_PRIVATE_KEY
const wagersEnv = process.env.VITE_WAGERS_ADDRESS

export const wagersEnabled = !!key && !!wagersEnv && isAddress(wagersEnv)
const wagers = (wagersEnabled ? getAddress(wagersEnv as string) : '0x0000000000000000000000000000000000000000') as Address
const account = wagersEnabled && key ? privateKeyToAccount(key as Hex) : null

function rpcUrl(): string {
  if (process.env.WAGER_RPC_URL) return process.env.WAGER_RPC_URL
  const chains = (process.env.RPC_PROXY_CHAINS || '').split(',')
  if (process.env.RPC_PROXY_BASE_URL && chains.includes('Arc_Testnet')) {
    return `${process.env.RPC_PROXY_BASE_URL}/api/rpc/Arc_Testnet?_rpc_token=${process.env.RPC_PROXY_TOKEN}`
  }
  const chain = getChain(ARC_CHAIN_ID)
  if (!chain) throw new Error('Arc Testnet missing from onchain facts')
  return chain.rpcUrls[0]
}

const client = wagersEnabled ? createPublicClient({ transport: http(rpcUrl()) }) : null
let chainIdCache: number | null = null

async function chainId(): Promise<number> {
  if (chainIdCache === null && client) chainIdCache = await client.getChainId()
  return chainIdCache ?? ARC_CHAIN_ID
}

/** Returns the checksummed address if `auth` is a fresh signature from that wallet. */
export async function verifyAuth(auth: WagerAuth | undefined): Promise<Address | null> {
  if (!auth || typeof auth.address !== 'string' || !isAddress(auth.address)) return null
  if (typeof auth.signature !== 'string' || typeof auth.ts !== 'number') return null
  if (Math.abs(Date.now() - auth.ts) > WAGER_AUTH_WINDOW_MS) return null
  const ok = await verifyMessage({ address: auth.address, message: wagerAuthMessage(auth.address, auth.ts), signature: auth.signature as Hex }).catch(() => false)
  return ok ? getAddress(auth.address) : null
}

export const deriveRoomId = (creator: Address, salt: Hex): Hex =>
  keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'bytes32' }], [creator, salt]))

export interface ChainRoom {
  stake: bigint
  maxPlayers: number
  count: number
  state: number
}

export async function readRoom(roomId: Hex): Promise<ChainRoom | null> {
  if (!client) return null
  const r = (await client.readContract({ address: wagers, abi: wagersAbi, functionName: 'room', args: [roomId] })) as readonly [bigint, number, number, number, bigint, bigint]
  return { stake: r[0], maxPlayers: r[1], count: r[2], state: r[3] }
}

export async function hasDeposited(roomId: Hex, who: Address): Promise<boolean> {
  if (!client) return false
  return (await client.readContract({ address: wagers, abi: wagersAbi, functionName: 'isPlayer', args: [roomId, who] })) as boolean
}

/** Signs `winner` (or the zero address for a draw) as the result of the room. */
export async function signResult(roomId: Hex, winner: Address | null): Promise<Hex> {
  if (!account) throw new Error('Wagers are not enabled')
  const who = winner ?? ('0x0000000000000000000000000000000000000000' as Address)
  const digest = keccak256(
    encodeAbiParameters(
      [{ type: 'uint256' }, { type: 'address' }, { type: 'bytes32' }, { type: 'address' }],
      [BigInt(await chainId()), wagers, roomId, who],
    ),
  )
  return account.signMessage({ message: { raw: digest } })
}
