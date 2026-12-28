import { useCallback, useMemo, useState } from 'react'
import { erc20Abi } from 'viem'
import { useAccount, usePublicClient, useReadContract, useReadContracts, useSwitchChain, useWriteContract } from 'wagmi'
import { ARC_CHAIN_ID, USDC_ADDRESS } from '@/contracts/arena'
import { SHOP_ADDRESS, shopAbi } from '@/contracts/shop'
import { CATALOG, PASS_BASE, PASS_ITEM_ID, PASS_SEASON, type CatalogItem } from '@/lib/catalog'
import { parseUsdc } from '@/onchain-money'

export type BuyStep = 'idle' | 'switching' | 'approving' | 'buying'

export interface Listing {
  price: bigint
  maxSupply: number
  minted: number
  active: boolean
}

/** Reads the shop catalogue and a wallet's inventory, and buys items with USDC. */
export function useShop() {
  const { address, chainId } = useAccount()
  const publicClient = usePublicClient({ chainId: ARC_CHAIN_ID })
  const { switchChainAsync } = useSwitchChain()
  const { writeContractAsync } = useWriteContract()
  const live = !!SHOP_ADDRESS
  const sellable = useMemo(() => CATALOG.filter((i) => !i.passOnly), [])

  const items = useReadContracts({
    contracts: sellable.map((i) => ({ address: SHOP_ADDRESS, abi: shopAbi, functionName: 'items', args: [BigInt(i.id)], chainId: ARC_CHAIN_ID }) as const),
    query: { enabled: live, refetchInterval: 15000 },
  })
  const zero = '0x0000000000000000000000000000000000000000' as const
  const balances = useReadContract({
    address: SHOP_ADDRESS,
    abi: shopAbi,
    functionName: 'balanceOfBatch',
    args: [sellable.map(() => address ?? zero), sellable.map((i) => BigInt(i.id))],
    chainId: ARC_CHAIN_ID,
    query: { enabled: live && !!address, refetchInterval: 15000 },
  })
  const usdcBalance = useReadContract({
    address: USDC_ADDRESS, abi: erc20Abi, functionName: 'balanceOf', args: [address ?? zero], chainId: ARC_CHAIN_ID,
    query: { enabled: !!address, refetchInterval: 15000 },
  })

  const owner = useReadContract({ address: SHOP_ADDRESS, abi: shopAbi, functionName: 'owner', chainId: ARC_CHAIN_ID, query: { enabled: live } })
  const isOwner = !!address && !!owner.data && owner.data.toLowerCase() === address.toLowerCase()

  const [step, setStep] = useState<BuyStep>('idle')

  const owned = useMemo(() => {
    const set = new Set<number>()
    balances.data?.forEach((b, i) => {
      if (b > 0n) set.add(sellable[i].id)
    })
    return set
  }, [balances.data, sellable])

  const hasPass = owned.has(PASS_ITEM_ID)

  /** On-chain listing for an item, or undefined if the shop has not listed it yet. */
  const listing = useCallback(
    (id: number): Listing | undefined => {
      const idx = sellable.findIndex((i) => i.id === id)
      const r = items.data?.[idx]
      if (!r || r.status !== 'success') return undefined
      const [price, maxSupply, minted, , active] = r.result as readonly [bigint, number, number, number, boolean]
      return { price, maxSupply, minted, active }
    },
    [items.data, sellable],
  )

  const buy = useCallback(
    async (item: CatalogItem) => {
      if (!SHOP_ADDRESS || !address || !publicClient) throw new Error('Connect a wallet first.')
      const listed = listing(item.id)
      if (!listed?.active) throw new Error('This item is not on sale yet.')
      try {
        if (chainId !== ARC_CHAIN_ID) {
          setStep('switching')
          await switchChainAsync({ chainId: ARC_CHAIN_ID })
        }
        const price = listed.price
        const allowance = await publicClient.readContract({ address: USDC_ADDRESS, abi: erc20Abi, functionName: 'allowance', args: [address, SHOP_ADDRESS] })
        if (allowance < price) {
          setStep('approving')
          const h = await writeContractAsync({ address: USDC_ADDRESS, abi: erc20Abi, functionName: 'approve', args: [SHOP_ADDRESS, price], chainId: ARC_CHAIN_ID })
          await publicClient.waitForTransactionReceipt({ hash: h })
        }
        setStep('buying')
        const hash = await writeContractAsync({ address: SHOP_ADDRESS, abi: shopAbi, functionName: 'buy', args: [BigInt(item.id), 1n], chainId: ARC_CHAIN_ID })
        await publicClient.waitForTransactionReceipt({ hash })
        void balances.refetch()
        void items.refetch()
        void usdcBalance.refetch()
      } finally {
        setStep('idle')
      }
    },
    [address, balances, chainId, items, listing, publicClient, switchChainAsync, usdcBalance, writeContractAsync],
  )

  /** Owner only: puts every catalogue item on sale at its catalogue price. */
  const listAll = useCallback(async () => {
    if (!SHOP_ADDRESS || !publicClient || !isOwner) throw new Error('Only the shop owner can list items.')
    if (chainId !== ARC_CHAIN_ID) await switchChainAsync({ chainId: ARC_CHAIN_ID })
    for (const item of sellable) {
      const kind = item.id >= PASS_BASE ? 1 : 0
      const hash = await writeContractAsync({
        address: SHOP_ADDRESS, abi: shopAbi, functionName: 'setItem',
        args: [BigInt(item.id), parseUsdc(item.price), item.maxSupply, kind, true], chainId: ARC_CHAIN_ID,
      })
      await publicClient.waitForTransactionReceipt({ hash })
    }
    void items.refetch()
  }, [chainId, isOwner, items, publicClient, sellable, switchChainAsync, writeContractAsync])

  /** Price in raw USDC: the on-chain listing when live, otherwise the catalogue price. */
  const priceOf = useCallback((item: CatalogItem): bigint => listing(item.id)?.price ?? (item.price ? parseUsdc(item.price) : 0n), [listing])

  return { live, address, owned, hasPass, passSeason: PASS_SEASON, listing, priceOf, buy, step, usdcBalance: usdcBalance.data, isOwner, listAll }
}
