import { isAddress, type Address } from 'viem'

export { wagersAbi } from './wagersAbi'

const raw: unknown = import.meta.env.VITE_WAGERS_ADDRESS

/** Set in .env as VITE_WAGERS_ADDRESS once the wager escrow contract is deployed. */
export const WAGERS_ADDRESS: Address | undefined = typeof raw === 'string' && isAddress(raw) ? raw : undefined
