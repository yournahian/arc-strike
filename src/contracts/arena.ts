import { isAddress, type Address } from 'viem'
import { getUsdc, requireChain } from '@/onchain-facts'

export { arenaAbi } from './arenaAbi'

export const ARC_CHAIN_ID = 5042002 as const

const raw: unknown = import.meta.env.VITE_ARENA_ADDRESS

/** Set in .env as VITE_ARENA_ADDRESS once the prize-pool contract is deployed. */
export const ARENA_ADDRESS: Address | undefined = typeof raw === 'string' && isAddress(raw) ? raw : undefined

/**
 * Paid seasons open as soon as the prize-pool contract address is configured. Until then the lobby
 * shows a "coming soon" notice.
 */
export const PRIZE_POOL_LIVE = ARENA_ADDRESS !== undefined

export const ARC_CHAIN = requireChain(ARC_CHAIN_ID)

const usdcFact = getUsdc(ARC_CHAIN_ID)
if (!usdcFact) throw new Error('USDC is not registered for Arc Testnet')
export const USDC_ADDRESS = usdcFact.address as Address
