import { useCallback, useState } from 'react'
import { erc20Abi, toHex, type Address, type Hex } from 'viem'
import { useAccount, usePublicClient, useSignMessage, useSwitchChain, useWriteContract } from 'wagmi'
import { ARC_CHAIN_ID, USDC_ADDRESS } from '@/contracts/arena'
import { WAGERS_ADDRESS, wagersAbi } from '@/contracts/wagers'
import { wagerAuthMessage, type WagerAuth } from '@/game/mpShared'

export type WagerStep = 'idle' | 'signing' | 'switching' | 'approving' | 'depositing' | 'settling' | 'refunding'

/** Wallet actions for staked rooms: sign in, deposit a stake, and collect the result. */
export function useWagers() {
  const { address, chainId } = useAccount()
  const publicClient = usePublicClient({ chainId: ARC_CHAIN_ID })
  const { switchChainAsync } = useSwitchChain()
  const { writeContractAsync } = useWriteContract()
  const { signMessageAsync } = useSignMessage()
  const [step, setStep] = useState<WagerStep>('idle')
  const live = !!WAGERS_ADDRESS

  /** Proves to the game server that this wallet is yours. Costs no gas. */
  const signIn = useCallback(async (): Promise<WagerAuth> => {
    if (!address) throw new Error('Connect a wallet first.')
    setStep('signing')
    try {
      const ts = Date.now()
      const signature = await signMessageAsync({ message: wagerAuthMessage(address, ts) })
      return { address, ts, signature }
    } finally {
      setStep('idle')
    }
  }, [address, signMessageAsync])

  const ensureReady = useCallback(
    async (amount: bigint) => {
      if (!WAGERS_ADDRESS || !address || !publicClient) throw new Error('Staked rooms are not open yet.')
      if (chainId !== ARC_CHAIN_ID) {
        setStep('switching')
        await switchChainAsync({ chainId: ARC_CHAIN_ID })
      }
      const allowance = await publicClient.readContract({ address: USDC_ADDRESS, abi: erc20Abi, functionName: 'allowance', args: [address, WAGERS_ADDRESS] })
      if (allowance < amount) {
        setStep('approving')
        const h = await writeContractAsync({ address: USDC_ADDRESS, abi: erc20Abi, functionName: 'approve', args: [WAGERS_ADDRESS, amount], chainId: ARC_CHAIN_ID })
        await publicClient.waitForTransactionReceipt({ hash: h })
      }
    },
    [address, chainId, publicClient, switchChainAsync, writeContractAsync],
  )

  /** Opens an escrow room with your stake as the first deposit. */
  const createRoom = useCallback(
    async (stake: bigint, maxPlayers: number): Promise<{ salt: Hex; roomId: Hex }> => {
      try {
        await ensureReady(stake)
        if (!WAGERS_ADDRESS || !address || !publicClient) throw new Error('Staked rooms are not open yet.')
        setStep('depositing')
        const salt = toHex(crypto.getRandomValues(new Uint8Array(32)))
        const hash = await writeContractAsync({ address: WAGERS_ADDRESS, abi: wagersAbi, functionName: 'createRoom', args: [salt, stake, maxPlayers], chainId: ARC_CHAIN_ID })
        await publicClient.waitForTransactionReceipt({ hash })
        const roomId = await publicClient.readContract({ address: WAGERS_ADDRESS, abi: wagersAbi, functionName: 'roomIdFor', args: [address, salt] })
        return { salt, roomId }
      } finally {
        setStep('idle')
      }
    },
    [address, ensureReady, publicClient, writeContractAsync],
  )

  /** Puts your stake into an existing room. */
  const deposit = useCallback(
    async (roomId: Hex, stake: bigint) => {
      try {
        await ensureReady(stake)
        if (!WAGERS_ADDRESS || !publicClient) throw new Error('Staked rooms are not open yet.')
        setStep('depositing')
        const hash = await writeContractAsync({ address: WAGERS_ADDRESS, abi: wagersAbi, functionName: 'join', args: [roomId], chainId: ARC_CHAIN_ID })
        await publicClient.waitForTransactionReceipt({ hash })
      } finally {
        setStep('idle')
      }
    },
    [ensureReady, publicClient, writeContractAsync],
  )

  /** Submits the server-signed result. The winner is paid; a draw cancels the room so everyone can refund. */
  const settle = useCallback(
    async (roomId: Hex, winner: Address, signature: Hex) => {
      if (!WAGERS_ADDRESS || !publicClient) throw new Error('Staked rooms are not open yet.')
      try {
        if (chainId !== ARC_CHAIN_ID) {
          setStep('switching')
          await switchChainAsync({ chainId: ARC_CHAIN_ID })
        }
        setStep('settling')
        const hash = await writeContractAsync({ address: WAGERS_ADDRESS, abi: wagersAbi, functionName: 'settle', args: [roomId, winner, signature], chainId: ARC_CHAIN_ID })
        await publicClient.waitForTransactionReceipt({ hash })
      } finally {
        setStep('idle')
      }
    },
    [chainId, publicClient, switchChainAsync, writeContractAsync],
  )

  const claimRefund = useCallback(
    async (roomId: Hex) => {
      if (!WAGERS_ADDRESS || !publicClient) throw new Error('Staked rooms are not open yet.')
      try {
        setStep('refunding')
        const hash = await writeContractAsync({ address: WAGERS_ADDRESS, abi: wagersAbi, functionName: 'claimRefund', args: [roomId], chainId: ARC_CHAIN_ID })
        await publicClient.waitForTransactionReceipt({ hash })
      } finally {
        setStep('idle')
      }
    },
    [publicClient, writeContractAsync],
  )

  return { live, address, step, signIn, createRoom, deposit, settle, claimRefund }
}
