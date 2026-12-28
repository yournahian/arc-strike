import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { BuyMenu } from '@/components/BuyMenu'
import { Gallery } from '@/components/Gallery'
import { LobbyStage } from '@/components/LobbyStage'
import type { OnlineKind } from '@/components/MultiplayerCard'
import { GameCanvas } from '@/components/GameCanvas'
import { Hud } from '@/components/Hud'
import { Lobby } from '@/components/Lobby'
import { ResultPanel } from '@/components/ResultPanel'
import type { ArcStrikeEngine } from '@/game/engine'
import type { Quality } from '@/game/renderSetup'
import type { MatchReport, Snapshot } from '@/game/types'
import { parseChainError, useArena } from '@/hooks/useArena'
import { cleanName, type ClientMsg } from '@/game/mpShared'
import { NetClient, NetError, type WelcomeMsg } from '@/net/client'
import { WagerDepositDialog } from '@/components/WagerDialog'
import { useWagers } from '@/hooks/useWagers'
import { parseUsdc } from '@/onchain-money'
import type { Hex } from 'viem'
import { recordBotMatch, recordOnlineMatch, usernameFor } from '@/lib/profile'
import { useSettings } from '@/lib/settings'
import { useShop } from '@/hooks/useShop'
import { itemById } from '@/lib/catalog'
import { useEquipped } from '@/lib/inventory'
import { preloadSoldier, setOutfitTint, type EmoteId } from '@/game/soldierModel'
import { CHARACTERS, getCharacterById, loadSelectedCharacterId, saveSelectedCharacterId, type CharacterDef } from '@/lib/charactersRegistry'

type Screen = 'lobby' | 'game' | 'result'

export default function App() {
  const arena = useArena()
  const [engine, setEngine] = useState<ArcStrikeEngine | null>(null)
  const [quality, setQuality] = useState<Quality>('high')
  const [screen, setScreen] = useState<Screen>('lobby')
  const [snap, setSnap] = useState<Snapshot | null>(null)
  const [report, setReport] = useState<MatchReport | null>(null)
  const [matchId, setMatchId] = useState<bigint | null>(null)
  const [gallery, setGallery] = useState(false)
  const [emote, setEmote] = useState<{ id: EmoteId | null; seq: number }>({ id: null, seq: 0 })
  const settings = useSettings()
  const shop = useShop()
  const wagers = useWagers()
  const [pending, setPending] = useState<{ net: NetClient; welcome: WelcomeMsg; name: string } | null>(null)
  const [depositBusy, setDepositBusy] = useState(false)
  const equipped = useEquipped(arena.address ?? 'guest')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [onlineError, setOnlineError] = useState<string | null>(null)
  const [characterId, setCharacterId] = useState<string>(() => loadSelectedCharacterId())
  const character = getCharacterById(characterId)

  const selectCharacter = useCallback((c: CharacterDef) => {
    setCharacterId(c.id)
    saveSelectedCharacterId(c.id)
  }, [])

  // Only preload the active character so startup stays fast and Armory/Gallery never lags
  useEffect(() => {
    preloadSoldier(character.modelPath)
  }, [character.modelPath])

  const addressRef = useRef<string | undefined>(undefined)
  useEffect(() => {
    addressRef.current = arena.address
  }, [arena.address])

  const onMatchEnd = useCallback((r: MatchReport) => {
    recordBotMatch(addressRef.current, r)
    setReport(r)
    setScreen('result')
  }, [])

  const onPvpClosed = useCallback((reason: string) => {
    setOnlineError(reason)
    setScreen('lobby')
  }, [])

  useEffect(() => {
    engine?.setSensitivity(settings)
  }, [engine, settings])

  // equipped cosmetics: weapon skin on the first-person weapon, outfit on the lobby operator
  useEffect(() => {
    const skin = itemById(equipped.weaponSkin)
    const allowed = skin && (!shop.live || shop.owned.has(skin.id) || (skin.passOnly && shop.hasPass))
    engine?.setWeaponSkin(allowed && skin ? { tint: skin.tint, accent: skin.accent, weapon: skin.weapon } : null)
  }, [engine, equipped.weaponSkin, shop.live, shop.owned, shop.hasPass])

  useEffect(() => {
    const outfit = itemById(equipped.outfit)
    const allowed = outfit && (!shop.live || shop.owned.has(outfit.id) || (outfit.passOnly && shop.hasPass))
    setOutfitTint(allowed && outfit ? outfit.tint : null)
  }, [equipped.outfit, shop.live, shop.owned, shop.hasPass])

  // the arena renderer sleeps while the lobby or gallery covers the screen
  useEffect(() => {
    engine?.suspend(screen === 'lobby' || gallery)
  }, [engine, screen, gallery])

  useEffect(() => {
    if (!engine) return
    const id = setInterval(() => setSnap(engine.snapshot()), 80)
    return () => clearInterval(id)
  }, [engine])

  const startPractice = () => {
    setError(null)
    setMatchId(null)
    arena.setSubmitStep('idle')
    setScreen('game')
    engine?.startMatch()
  }

  const startRanked = async () => {
    setError(null)
    setBusy(true)
    try {
      const id = await arena.enterMatch()
      setMatchId(id)
      arena.setSubmitStep('idle')
      setScreen('game')
      engine?.startMatch()
    } catch (err) {
      setError(parseChainError(err))
    } finally {
      setBusy(false)
    }
  }

  const playOnline = async (kind: OnlineKind, code?: string) => {
    if (!engine) return
    if (!arena.address) {
      setOnlineError('Connect your wallet to play online. Your address is your username.')
      return
    }
    setOnlineError(null)
    setBusy(true)
    const net = new NetClient()
    try {
      const callsign = cleanName(usernameFor(arena.address))
      const first: ClientMsg =
        kind === 'global' ? { t: 'global', name: callsign } : kind === 'create' ? { t: 'create', name: callsign } : { t: 'join', name: callsign, code: code ?? '' }
      const welcome = await net.connect(first)
      setMatchId(null)
      setScreen('game')
      engine.startPvp(net, welcome, callsign)
    } catch (err) {
      net.close()
      if (err instanceof NetError && err.needAuth && kind === 'join') {
        await joinStaked(code ?? '', cleanName(usernameFor(arena.address)))
      } else setOnlineError(parseChainError(err))
    } finally {
      setBusy(false)
    }
  }

  const startOnline = (net: NetClient, welcome: WelcomeMsg, name: string) => {
    setMatchId(null)
    setScreen('game')
    engine?.startPvp(net, welcome, name)
  }

  /** A room code that turned out to be staked: sign in, then ask for the deposit. */
  const joinStaked = async (code: string, callsign: string) => {
    const net = new NetClient()
    try {
      const auth = await wagers.signIn()
      const welcome = await net.connect({ t: 'join', name: callsign, code, auth })
      if (welcome.wager && !welcome.wager.you) setPending({ net, welcome, name: callsign })
      else startOnline(net, welcome, callsign)
    } catch (err) {
      net.close()
      setOnlineError(parseChainError(err))
    }
  }

  const createWager = async (stakeUsdc: string, maxPlayers: number) => {
    if (!engine || !arena.address) {
      setOnlineError('Connect your wallet to play staked rooms.')
      return
    }
    setOnlineError(null)
    setBusy(true)
    let net: NetClient | null = null
    try {
      const callsign = cleanName(usernameFor(arena.address))
      const stake = parseUsdc(stakeUsdc)
      const { salt } = await wagers.createRoom(stake, maxPlayers)
      const auth = await wagers.signIn()
      net = new NetClient()
      const welcome = await net.connect({ t: 'create', name: callsign, wager: { auth, salt, stake: stake.toString(), maxPlayers } })
      startOnline(net, welcome, callsign)
    } catch (err) {
      net?.close()
      setOnlineError(parseChainError(err))
    } finally {
      setBusy(false)
    }
  }

  const confirmDeposit = async () => {
    const w = pending?.welcome.wager
    if (!pending || !w) return
    setDepositBusy(true)
    setOnlineError(null)
    try {
      await wagers.deposit(w.roomId as Hex, BigInt(w.stake))
      pending.net.send({ t: 'funded' })
      startOnline(pending.net, pending.welcome, pending.name)
      setPending(null)
    } catch (err) {
      setOnlineError(parseChainError(err))
    } finally {
      setDepositBusy(false)
    }
  }

  const cancelDeposit = () => {
    pending?.net.close()
    setPending(null)
  }

  const recorded = useRef(false)
  useEffect(() => {
    const p = snap?.pvp
    if (!p) {
      recorded.current = false
      return
    }
    if (!p.ended) {
      recorded.current = false
      return
    }
    if (recorded.current) return
    recorded.current = true
    const me = p.scores.find((row) => row.id === p.myId)
    recordOnlineMatch(arena.address, me?.kills ?? 0, p.winnerIsMe)
  }, [snap?.pvp, arena.address])

  const leaveMatch = () => {
    engine?.leaveMatch()
    setScreen('lobby')
  }

  const submit = async () => {
    if (matchId === null || !report) return
    setError(null)
    try {
      await arena.submitScore(matchId, report)
      toast.success('Score recorded onchain')
    } catch (err) {
      setError(parseChainError(err))
    }
  }

  const claim = async () => {
    if (arena.prevSeason === undefined) return
    setBusy(true)
    setError(null)
    try {
      await arena.claimSeason(arena.prevSeason)
      toast.success('Prize paid to the season winner')
    } catch (err) {
      setError(parseChainError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 overflow-hidden bg-[var(--bg)]">
      <GameCanvas quality={quality} onEngine={setEngine} onMatchEnd={onMatchEnd} onPvpClosed={onPvpClosed} />

      {screen === 'game' && snap && (
        <>
          <Hud snap={snap} onResume={() => engine?.requestLock()} onLeave={leaveMatch} />
          {snap.phase === 'buy' && (
            <BuyMenu snap={snap} onBuy={(item) => engine?.buy(item)} onReady={() => engine?.ready()} onLeave={leaveMatch} />
          )}
        </>
      )}

      {screen === 'lobby' && !gallery && (
        <LobbyStage modelPath={character.modelPath} fallbackTint={character.fallbackTint} emote={emote} />
      )}

      {screen === 'lobby' && (
        <Lobby
          arena={arena}
          quality={quality}
          onQuality={setQuality}
          onPractice={startPractice}
          onRanked={() => void startRanked()}
          onClaim={() => void claim()}
          onGallery={() => setGallery(true)}
          wagersLive={wagers.live}
          onCreateWager={(stake, seats) => void createWager(stake, seats)}
          onPlayOnline={(kind, code) => void playOnline(kind, code)}
          onlineError={onlineError}
          busy={busy}
          error={error}
          character={character}
          onSelectCharacter={(c) => {
            setEmote({ id: null, seq: 0 })
            selectCharacter(c)
          }}
          onEmote={(id) => setEmote((prev) => ({ id, seq: prev.seq + 1 }))}
        />
      )}

      {gallery && <Gallery onClose={() => setGallery(false)} characterModelPath={character.modelPath} />}

      {pending?.welcome.wager && (
        <WagerDepositDialog wager={pending.welcome.wager} busy={depositBusy} error={onlineError} onDeposit={() => void confirmDeposit()} onCancel={cancelDeposit} />
      )}

      {screen === 'result' && report && (
        <ResultPanel
          report={report}
          ranked={matchId !== null}
          submitStep={arena.submitStep}
          submitHash={arena.submitHash}
          error={error}
          onSubmit={() => void submit()}
          onAgain={startPractice}
          onLobby={() => {
            setError(null)
            setScreen('lobby')
          }}
        />
      )}
    </div>
  )
}
