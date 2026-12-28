import { isAddress, type Address } from 'viem'

export { shopAbi } from './shopAbi'

const raw: unknown = import.meta.env.VITE_SHOP_ADDRESS

/** Set in .env as VITE_SHOP_ADDRESS once the shop contract is deployed. */
export const SHOP_ADDRESS: Address | undefined = typeof raw === 'string' && isAddress(raw) ? raw : undefined
