import { useCallback, useState } from 'react'
import { erc20Abi, parseEventLogs, type Hex } from 'viem'
import { useAccount, usePublicClient, useReadContract, useSwitchChain, useWriteContract } from 'wagmi'
import { ARC_CHAIN_ID, ARENA_ADDRESS, USDC_ADDRESS, arenaAbi } from '@/contracts/arena'
import type { MatchReport } from '@/game/types'

export type EntryStep = 'idle' | 'switching' | 'approving' | 'entering' | 'registering'
export type SubmitStep = 'idle' | 'signing' | 'submitting' | 'done' | 'error'

export function parseChainError(err: unknown): string {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase()
  if (msg.includes('user rejected') || msg.includes('user denied')) return 'Transaction cancelled.'
  if (msg.includes('insufficient funds') || msg.includes('exceeds balance')) return 'Not enough USDC. Use Get test USDC in the sidebar.'
  if (msg.includes('seasonended')) return 'This season has ended. Settle it and start a new match.'
  if (msg.includes('reverted')) return 'The transaction was rejected by the contract.'
  if (msg.includes('network') || msg.includes('timeout')) return 'Network issue. Try again.'
  return err instanceof Error && err.message.length < 140 ? err.message : 'Something went wrong. Please try again.'
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = (await res.json()) as T & { error?: string }
  if (!res.ok) throw new Error(data.error ?? 'Referee request failed')
  return data
}

export function useArena() {
  const { address, chainId } = useAccount()
  const publicClient = usePublicClient({ chainId: ARC_CHAIN_ID })
  const { switchChainAsync } = useSwitchChain()
  const { writeContractAsync } = useWriteContract()
  const enabled = !!ARENA_ADDRESS
  const poll = { query: { enabled, refetchInterval: 8000 } }

  const entryFee = useReadContract({ address: ARENA_ADDRESS, abi: arenaAbi, functionName: 'entryFee', chainId: ARC_CHAIN_ID, query: { enabled } })
  const season = useReadContract({ address: ARENA_ADDRESS, abi: arenaAbi, functionName: 'currentSeason', chainId: ARC_CHAIN_ID, ...poll })
  const seasonLength = useReadContract({ address: ARENA_ADDRESS, abi: arenaAbi, functionName: 'seasonLength', chainId: ARC_CHAIN_ID, query: { enabled } })
  const pot = useReadContract({
    address: ARENA_ADDRESS, abi: arenaAbi, functionName: 'pot', args: [season.data ?? 0n], chainId: ARC_CHAIN_ID,
    query: { enabled: enabled && season.data !== undefined, refetchInterval: 8000 },
  })
  const totalPrize = useReadContract({
    address: ARENA_ADDRESS, abi: arenaAbi, functionName: 'totalPrize', args: [season.data ?? 0n], chainId: ARC_CHAIN_ID,
    query: { enabled: enabled && season.data !== undefined, refetchInterval: 8000 },
  })
  const feeBps = useReadContract({ address: ARENA_ADDRESS, abi: arenaAbi, functionName: 'feeBps', chainId: ARC_CHAIN_ID, query: { enabled } })
  const best = useReadContract({
    address: ARENA_ADDRESS, abi: arenaAbi, functionName: 'best', args: [season.data ?? 0n], chainId: ARC_CHAIN_ID,
    query: { enabled: enabled && season.data !== undefined, refetchInterval: 8000 },
  })
  const prevSeason = season.data !== undefined && season.data > 0n ? season.data - 1n : undefined
  const prevEnabled = enabled && prevSeason !== undefined
  const prevPot = useReadContract({
    address: ARENA_ADDRESS, abi: arenaAbi, functionName: 'pot', args: [prevSeason ?? 0n], chainId: ARC_CHAIN_ID,
    query: { enabled: prevEnabled, refetchInterval: 8000 },
  })
  const prevBest = useReadContract({
    address: ARENA_ADDRESS, abi: arenaAbi, functionName: 'best', args: [prevSeason ?? 0n], chainId: ARC_CHAIN_ID,
    query: { enabled: prevEnabled, refetchInterval: 8000 },
  })
  const prevClaimed = useReadContract({
    address: ARENA_ADDRESS, abi: arenaAbi, functionName: 'claimed', args: [prevSeason ?? 0n], chainId: ARC_CHAIN_ID,
    query: { enabled: prevEnabled, refetchInterval: 8000 },
  })
  const balance = useReadContract({
    address: USDC_ADDRESS, abi: erc20Abi, functionName: 'balanceOf', args: [address ?? '0x0000000000000000000000000000000000000000'],
    chainId: ARC_CHAIN_ID, query: { enabled: !!address, refetchInterval: 8000 },
  })
  const allowance = useReadContract({
    address: USDC_ADDRESS, abi: erc20Abi, functionName: 'allowance',
    args: [address ?? '0x0000000000000000000000000000000000000000', ARENA_ADDRESS ?? '0x0000000000000000000000000000000000000000'],
    chainId: ARC_CHAIN_ID, query: { enabled: !!address && enabled, refetchInterval: 8000 },
  })

  const [entryStep, setEntryStep] = useState<EntryStep>('idle')
  const [submitStep, setSubmitStep] = useState<SubmitStep>('idle')
  const [submitHash, setSubmitHash] = useState<Hex | null>(null)

  const refetchAll = useCallback(() => {
    void season.refetch()
    void pot.refetch()
    void best.refetch()
    void balance.refetch()
    void allowance.refetch()
  }, [season, pot, best, balance, allowance])

  /** Approve if needed, pay the entry fee, and tell the referee the match has started. */
  const enterMatch = useCallback(async (): Promise<bigint> => {
    if (!ARENA_ADDRESS || !address || !publicClient || entryFee.data === undefined) throw new Error('Connect a wallet first.')
    try {
      if (chainId !== ARC_CHAIN_ID) {
        setEntryStep('switching')
        await switchChainAsync({ chainId: ARC_CHAIN_ID })
      }
      const current = (await publicClient.readContract({
        address: USDC_ADDRESS, abi: erc20Abi, functionName: 'allowance', args: [address, ARENA_ADDRESS],
      }))
      if (current < entryFee.data) {
        setEntryStep('approving')
        const approveHash = await writeContractAsync({
          address: USDC_ADDRESS, abi: erc20Abi, functionName: 'approve', args: [ARENA_ADDRESS, entryFee.data], chainId: ARC_CHAIN_ID,
        })
        await publicClient.waitForTransactionReceipt({ hash: approveHash })
      }
      setEntryStep('entering')
      const hash = await writeContractAsync({
        address: ARENA_ADDRESS, abi: arenaAbi, functionName: 'enterMatch', chainId: ARC_CHAIN_ID,
      })
      const receipt = await publicClient.waitForTransactionReceipt({ hash })
      const [entered] = parseEventLogs({ abi: arenaAbi, logs: receipt.logs, eventName: 'MatchEntered' })
      if (!entered) throw new Error('Entry confirmed but no match was created.')
      setEntryStep('registering')
      await post('/start', { matchId: entered.args.matchId.toString() })
      refetchAll()
      return entered.args.matchId
    } finally {
      setEntryStep('idle')
    }
  }, [address, chainId, entryFee.data, publicClient, refetchAll, switchChainAsync, writeContractAsync])

  /** Ask the referee to attest the finished match, then record the score onchain. */
  const submitScore = useCallback(
    async (matchId: bigint, report: MatchReport) => {
      if (!ARENA_ADDRESS || !publicClient) return
      setSubmitHash(null)
      try {
        setSubmitStep('signing')
        const { score, signature } = await post<{ score: number; signature: Hex }>('/sign', { matchId: matchId.toString(), report })
        setSubmitStep('submitting')
        const hash = await writeContractAsync({
          address: ARENA_ADDRESS, abi: arenaAbi, functionName: 'submitScore', args: [matchId, score, signature], chainId: ARC_CHAIN_ID,
        })
        setSubmitHash(hash)
        await publicClient.waitForTransactionReceipt({ hash })
        setSubmitStep('done')
        refetchAll()
      } catch (err) {
        setSubmitStep('error')
        throw err
      }
    },
    [publicClient, refetchAll, writeContractAsync],
  )

  /** Adds USDC to the current season's prize. Sponsors are refunded if nobody scores. */
  const sponsorSeason = useCallback(
    async (amount: bigint) => {
      if (!ARENA_ADDRESS || !address || !publicClient || season.data === undefined) throw new Error('Connect a wallet first.')
      try {
        if (chainId !== ARC_CHAIN_ID) {
          setEntryStep('switching')
          await switchChainAsync({ chainId: ARC_CHAIN_ID })
        }
        const current = await publicClient.readContract({ address: USDC_ADDRESS, abi: erc20Abi, functionName: 'allowance', args: [address, ARENA_ADDRESS] })
        if (current < amount) {
          setEntryStep('approving')
          const h = await writeContractAsync({ address: USDC_ADDRESS, abi: erc20Abi, functionName: 'approve', args: [ARENA_ADDRESS, amount], chainId: ARC_CHAIN_ID })
          await publicClient.waitForTransactionReceipt({ hash: h })
        }
        setEntryStep('entering')
        const hash = await writeContractAsync({ address: ARENA_ADDRESS, abi: arenaAbi, functionName: 'sponsor', args: [season.data, amount], chainId: ARC_CHAIN_ID })
        await publicClient.waitForTransactionReceipt({ hash })
        void totalPrize.refetch()
        void balance.refetch()
      } finally {
        setEntryStep('idle')
      }
    },
    [address, balance, chainId, publicClient, season.data, switchChainAsync, totalPrize, writeContractAsync],
  )

  const claimSeason = useCallback(
    async (seasonId: bigint) => {
      if (!ARENA_ADDRESS || !publicClient) return
      const hash = await writeContractAsync({
        address: ARENA_ADDRESS, abi: arenaAbi, functionName: 'claim', args: [seasonId], chainId: ARC_CHAIN_ID,
      })
      await publicClient.waitForTransactionReceipt({ hash })
      refetchAll()
    },
    [publicClient, refetchAll, writeContractAsync],
  )

  return {
    enabled, address, connectedChainId: chainId,
    entryFee: entryFee.data, season: season.data, seasonLength: seasonLength.data, pot: pot.data,
    totalPrize: totalPrize.data, feeBps: feeBps.data, sponsorSeason,
    best: best.data,
    balance: balance.data, allowance: allowance.data,
    prevSeason, prevPot: prevPot.data, prevClaimed: prevClaimed.data, prevBest: prevBest.data,
    entryStep, submitStep, submitHash, setSubmitStep,
    enterMatch, submitScore, claimSeason, refetchAll,
  }
}
