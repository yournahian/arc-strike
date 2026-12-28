import { useEffect, useState } from 'react'
import { ConnectKitButton } from 'connectkit'
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Crown,
  Flame,
  Gamepad2,
  Loader2,
  Radar,
  Settings,
  Shield,
  ShoppingBag,
  Smile,
  Swords,
  Trophy,
  Users,
  Wallet,
  X,
} from 'lucide-react'
import { useProfile, usernameFor } from '@/lib/profile'
import { CHARACTERS, type CharacterDef } from '@/lib/charactersRegistry'
import type { Quality } from '@/game/renderSetup'
import type { EmoteId } from '@/game/soldierModel'
import type { useArena } from '@/hooks/useArena'
import { Avatar } from './Avatar'
import { AgentsTab, WeaponsTab } from './LobbyTabs'
import { MultiplayerCard, type OnlineKind } from './MultiplayerCard'
import { ShopTab } from './ShopTab'
import { PrizePoolPanel } from './PrizePoolPanel'
import { SettingsPanel } from './SettingsPanel'

type Arena = ReturnType<typeof useArena>
type Tab = 'lobby' | 'weapons' | 'agents' | 'shop' | 'rooms' | 'prize' | 'settings'
type LaunchMode = 'global' | 'bots' | 'rooms' | 'ranked'

interface Props {
  arena: Arena
  quality: Quality
  onQuality: (q: Quality) => void
  onPractice: () => void
  onRanked: () => void
  onClaim: () => void
  onGallery: () => void
  wagersLive: boolean
  onCreateWager: (stakeUsdc: string, maxPlayers: number) => void
  onPlayOnline: (kind: OnlineKind, code?: string) => void
  onlineError: string | null
  busy: boolean
  error: string | null
  character: CharacterDef
  onSelectCharacter: (c: CharacterDef) => void
  onEmote: (emoteId: EmoteId | null) => void
}

const LAUNCH_MODES: { id: LaunchMode; label: string; sub: string; tag: string }[] = [
  { id: 'global', label: 'Global FFA', sub: 'Online • Up to 8 Players', tag: 'PVP' },
  { id: 'bots', label: 'Tactical Bots', sub: '5 Rounds • No Wallet', tag: 'FREE' },
  { id: 'rooms', label: 'Custom / Wager', sub: 'Private Room • USDC Stake', tag: 'SQUAD' },
  { id: 'ranked', label: 'Ranked Prize', sub: 'Season USDC Leaderboard', tag: 'ARC' },
]

const LOBBY_EMOTES: { id: EmoteId; emoji: string; label: string }[] = [
  { id: 'hiphop', emoji: '🕺', label: 'HIP HOP' },
  { id: 'boom', emoji: '🔥', label: 'BOOM DANCE' },
  { id: 'shake', emoji: '💃', label: 'SHAKE IT' },
  { id: 'ymca', emoji: '🙌', label: 'YMCA' },
  { id: 'victory', emoji: '🏆', label: 'VICTORY' },
  { id: 'wave', emoji: '👋', label: 'BIG WAVE' },
]

const KEYS: [string, string][] = [
  ['WASD', 'Move'],
  ['Ctrl / C', 'Crouch'],
  ['Space', 'Jump'],
  ['Mouse', 'Aim'],
  ['Click', 'Fire'],
  ['R', 'Reload'],
  ['1-4 / Wheel', 'Weapons'],
  ['Right click', 'Aim down sights'],
  ['Tab', 'Scoreboard'],
]

function rankFor(kills: number, wins: number): { tier: string; level: number; pct: number } {
  const xp = kills * 15 + wins * 80
  const level = Math.floor(xp / 250) + 1
  const pct = Math.min(100, Math.round(((xp % 250) / 250) * 100))
  if (level >= 25) return { tier: 'GLOBAL ELITE', level, pct }
  if (level >= 15) return { tier: 'COMMANDER', level, pct }
  if (level >= 8) return { tier: 'VETERAN', level, pct }
  if (level >= 3) return { tier: 'OPERATOR', level, pct }
  return { tier: 'RECRUIT', level, pct }
}

export function Lobby({
  arena,
  quality,
  onQuality,
  onPractice,
  onRanked,
  onClaim,
  onGallery,
  onPlayOnline,
  wagersLive,
  onCreateWager,
  onlineError,
  busy,
  error,
  character,
  onSelectCharacter,
  onEmote,
}: Props) {
  const [tab, setTab] = useState<Tab>('lobby')
  const [mode, setMode] = useState<LaunchMode>('global')
  const [emoteOpen, setEmoteOpen] = useState(false)
  const [activeEmote, setActiveEmote] = useState<{ id: EmoteId; emoji: string; label: string; key: number } | null>(null)
  const profile = useProfile(arena.address)

  useEffect(() => {
    if (!activeEmote) return
    const timer = window.setTimeout(() => setActiveEmote(null), 6500)
    return () => window.clearTimeout(timer)
  }, [activeEmote])

  const triggerEmote = (em: { id: EmoteId; emoji: string; label: string }) => {
    if (activeEmote?.id === em.id) {
      setActiveEmote(null)
      onEmote(null)
      return
    }
    setActiveEmote({ ...em, key: Date.now() })
    onEmote(em.id)
    setEmoteOpen(false)
  }

  const totalKills = (profile?.kills ?? 0) + (profile?.onlineKills ?? 0)
  const totalWins = (profile?.botVictories ?? 0) + (profile?.onlineWins ?? 0)
  const rank = rankFor(totalKills, totalWins)

  const charIdx = Math.max(0, CHARACTERS.findIndex((c) => c.id === character.id))
  const cycleCharacter = (delta: number) => {
    const next = CHARACTERS[(charIdx + delta + CHARACTERS.length) % CHARACTERS.length]
    onSelectCharacter(next)
  }

  const handleDeploy = (openWallet?: () => void) => {
    if (mode === 'bots') {
      onPractice()
      return
    }
    if (mode === 'rooms') {
      setTab('rooms')
      return
    }
    if (mode === 'ranked') {
      setTab('prize')
      return
    }
    if (!arena.address) {
      openWallet?.()
      return
    }
    onPlayOnline('global')
  }

  const activeMode = LAUNCH_MODES.find((m) => m.id === mode) ?? LAUNCH_MODES[0]
  const deployLabel =
    mode === 'bots'
      ? 'DEPLOY VS BOTS'
      : mode === 'rooms'
        ? 'OPEN ROOMS'
        : mode === 'ranked'
          ? 'ENTER PRIZE POOL'
          : arena.address
            ? 'START MATCH'
            : 'CONNECT & PLAY'

  return (
    <div className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between overflow-hidden">
      {/* Subtle tactical edge vignette so center 3D operator stays crystal clear */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-[#070a10]/85 via-[#070a10]/40 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-[#070a10]/92 via-[#070a10]/45 to-transparent" />

      {/* ==================== TOP BAR (CLEAN BR LAYOUT — NO DUPLICATE TABS) ==================== */}
      <header className="pointer-events-auto relative z-20 flex items-center justify-between gap-3 px-4 py-3 md:px-6">
        {/* Top-Left: Player Profile / Rank Badge */}
        <button
          type="button"
          onClick={() => setTab(tab === 'agents' ? 'lobby' : 'agents')}
          className="tac-panel tac-clip-sm flex items-center gap-3 px-3 py-2 text-left transition-all hover:border-amber-400/50 active:scale-[0.98]"
        >
          <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-amber-500/30 to-orange-600/20 ring-1 ring-amber-400/50">
            {arena.address ? <Avatar address={arena.address} size={32} /> : <Shield size={20} className="text-amber-400" />}
            <span className="mono absolute -bottom-1 -right-1 rounded bg-amber-400 px-1 text-[9px] font-black text-black">
              LV.{rank.level}
            </span>
          </div>
          <div className="hidden sm:block">
            <div className="flex items-center gap-2">
              <span className="display text-sm font-extrabold uppercase tracking-wide text-white">
                {arena.address ? usernameFor(arena.address) : 'GUEST OPERATOR'}
              </span>
              <span className="rounded bg-amber-400/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-widest text-amber-300">
                {rank.tier}
              </span>
            </div>
            <div className="mt-1 flex items-center gap-2">
              <div className="h-1 w-24 overflow-hidden rounded-full bg-white/15">
                <div className="h-full bg-gradient-to-r from-amber-400 to-orange-500" style={{ width: `${Math.max(12, rank.pct)}%` }} />
              </div>
              <span className="mono text-[10px] text-white/60">
                {totalKills}K • {totalWins}W
              </span>
            </div>
          </div>
        </button>

        {/* Top-Center: Brand Emblem + Server Status (Zero duplicate navigation!) */}
        <div className="hidden items-center gap-3 md:flex">
          <div className="tac-panel tac-clip-sm flex items-center gap-2.5 px-4 py-2">
            <span className="flex h-6 w-6 items-center justify-center rounded bg-gradient-to-br from-amber-400 to-orange-500 text-black shadow-[0_0_12px_rgba(245,158,11,0.45)]">
              <Flame size={14} strokeWidth={2.5} />
            </span>
            <span className="display text-sm font-black uppercase tracking-[0.2em] text-white">ARC STRIKE</span>
            <span className="mono rounded bg-emerald-400/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">USDC</span>
          </div>
          <div className="tac-panel hidden items-center gap-1.5 rounded-lg px-3 py-2 xl:flex">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
            <span className="mono text-[10px] font-bold uppercase tracking-wider text-emerald-300">ARC TESTNET</span>
          </div>
        </div>

        {/* Top-Right: Economy / Wallet / Armory / Settings */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onGallery}
            title="3D Armory & Weapon Lab"
            className="tac-panel tac-clip-sm flex h-10 items-center gap-1.5 px-3.5 text-xs font-bold uppercase tracking-wider text-white/85 transition-all hover:border-amber-400/60 hover:text-amber-300 active:scale-95"
          >
            <Radar size={15} className="text-amber-400" />
            <span className="hidden sm:inline">3D Armory</span>
          </button>

          <ConnectKitButton.Custom>
            {({ isConnected, show, address }) => (
              <button
                type="button"
                onClick={show}
                className={`tac-clip-sm flex h-10 items-center gap-2 px-3.5 text-xs font-bold uppercase tracking-wider transition-all active:scale-95 ${
                  isConnected
                    ? 'border border-emerald-400/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                    : 'border border-amber-400/55 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                }`}
              >
                {isConnected && address ? <Avatar address={address} size={18} /> : <Wallet size={15} />}
                <span className={isConnected ? 'mono text-[11px]' : ''}>
                  {isConnected && address ? usernameFor(address) : 'Connect'}
                </span>
              </button>
            )}
          </ConnectKitButton.Custom>

          <button
            type="button"
            onClick={() => setTab(tab === 'settings' ? 'lobby' : 'settings')}
            aria-label="Settings"
            className={`tac-panel flex h-10 w-10 items-center justify-center rounded-lg transition-all active:scale-95 ${
              tab === 'settings' ? 'border-amber-400 text-amber-300' : 'text-white/80 hover:border-amber-400/50 hover:text-white'
            }`}
          >
            <Settings size={16} />
          </button>
        </div>
      </header>

      {/* ==================== MIDDLE STAGE: SINGLE LEFT BR RAIL OR SLIDE-OVER DRAWER ==================== */}
      <div className="relative z-10 flex min-h-0 flex-1 items-start justify-between overflow-hidden px-4 py-2 md:px-6">
        {tab === 'lobby' ? (
          <aside className="pointer-events-auto flex flex-col gap-2">
            {[
              { id: 'agents' as Tab, label: 'Operators', sub: `${CHARACTERS.length} Units`, icon: Users, grad: 'from-amber-400 to-orange-500' },
              { id: 'weapons' as Tab, label: 'Loadout', sub: 'Skins & Stats', icon: Swords, grad: 'from-sky-400 to-blue-600' },
              { id: 'shop' as Tab, label: 'Store', sub: 'Skins & Pass', icon: ShoppingBag, grad: 'from-emerald-400 to-teal-600' },
              { id: 'rooms' as Tab, label: 'Rooms', sub: wagersLive ? 'USDC Wagers' : 'Private 4-Code', icon: Gamepad2, grad: 'from-orange-400 to-red-600' },
              { id: 'prize' as Tab, label: 'Prize Pool', sub: 'Season USDC', icon: Trophy, grad: 'from-yellow-300 to-amber-500' },
            ].map((item) => {
              const Icon = item.icon
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className="tac-panel tac-clip-sm group flex w-44 items-center gap-3 px-3 py-2.5 text-left transition-all hover:translate-x-1 hover:border-amber-400/60 active:scale-[0.98]"
                >
                  <span
                    className={`tac-clip-sm flex h-8 w-8 shrink-0 items-center justify-center bg-gradient-to-br ${item.grad} text-black shadow-lg`}
                  >
                    <Icon size={16} strokeWidth={2.4} />
                  </span>
                  <span className="min-w-0">
                    <span className="display block text-xs font-extrabold uppercase tracking-[0.12em] text-white group-hover:text-amber-300">
                      {item.label}
                    </span>
                    <span className="block truncate text-[10px] text-white/55">{item.sub}</span>
                  </span>
                </button>
              )
            })}

            {/* Season Event Banner */}
            <button
              type="button"
              onClick={() => setTab('prize')}
              className="tac-clip-sm mt-1 hidden w-44 border border-amber-400/45 bg-gradient-to-br from-amber-500/25 via-[#121824]/95 to-orange-600/20 p-3 text-left backdrop-blur-xl transition-all hover:scale-[1.02] active:scale-[0.98] sm:block"
            >
              <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-amber-300">
                <Crown size={12} /> Season 01
              </div>
              <p className="display mt-1 text-sm font-black uppercase leading-tight text-white">Arc USDC Championship</p>
              <p className="mt-1 text-[10px] text-white/65">Enter for the live onchain pot</p>
            </button>
          </aside>
        ) : (
          <section className="pointer-events-auto tac-panel flex h-full max-h-full w-full max-w-[420px] flex-col overflow-hidden rounded-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-3">
              <div>
                <p className="mono text-[10px] uppercase tracking-[0.2em] text-amber-400">ARC STRIKE // COMMAND</p>
                <h2 className="display text-lg font-extrabold uppercase tracking-wide text-white">
                  {tab === 'weapons' && 'Weapon Loadout'}
                  {tab === 'agents' && 'Operator Roster'}
                  {tab === 'shop' && 'Tactical Store'}
                  {tab === 'rooms' && 'Private Rooms & Wagers'}
                  {tab === 'prize' && 'Season Prize Pool'}
                  {tab === 'settings' && 'System Settings'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setTab('lobby')}
                aria-label="Back to lobby"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-white/75 hover:border-amber-400/60 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <div className="tac-scroll min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
              {tab === 'rooms' && (
                <MultiplayerCard
                  busy={busy}
                  error={onlineError}
                  address={arena.address}
                  onPlay={onPlayOnline}
                  wagersLive={wagersLive}
                  onCreateWager={onCreateWager}
                />
              )}
              {tab === 'prize' && <PrizePoolPanel arena={arena} busy={busy} error={error} onRanked={onRanked} onClaim={onClaim} />}
              {tab === 'weapons' && <WeaponsTab onGallery={onGallery} />}
              {tab === 'agents' && <AgentsTab address={arena.address} selectedId={character.id} onSelect={onSelectCharacter} />}
              {tab === 'shop' && <ShopTab />}
              {tab === 'settings' && (
                <>
                  <SettingsPanel onClose={() => setTab('lobby')} />
                  <section className="tac-panel rounded-2xl p-4">
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-amber-400">Graphics Quality</p>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      {(['high', 'balanced'] as const).map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => onQuality(q)}
                          className={`min-h-[40px] rounded-xl text-xs font-bold uppercase tracking-wider ${
                            quality === q ? 'bg-amber-400 text-black' : 'btn-ghost'
                          }`}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                    <p className="mt-4 text-[10px] font-bold uppercase tracking-[0.16em] text-amber-400">Controls</p>
                    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
                      {KEYS.map(([k, v]) => (
                        <div key={k} className="contents">
                          <dt>
                            <kbd className="mono rounded border border-white/15 bg-white/5 px-2 py-0.5 text-[11px] text-white">{k}</kbd>
                          </dt>
                          <dd className="text-white/70">{v}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                </>
              )}
            </div>
          </section>
        )}

        {/* Right-Side Battle Royale Emote / Emoji Dock */}
        {tab === 'lobby' && (
          <div className="pointer-events-auto absolute right-4 top-1/2 z-20 flex -translate-y-1/2 flex-col items-end gap-2 md:right-6">
            {emoteOpen && (
              <div className="tac-panel tac-clip-sm grid grid-cols-2 gap-1.5 p-2 shadow-2xl">
                {LOBBY_EMOTES.map((em) => {
                  const playing = activeEmote?.id === em.id
                  return (
                    <button
                      key={em.id}
                      type="button"
                      onClick={() => triggerEmote(em)}
                      className={`flex flex-col items-center justify-center gap-0.5 rounded-lg border px-3 py-2 transition-all hover:scale-105 active:scale-95 ${
                        playing
                          ? 'border-amber-400 bg-amber-400/25 shadow-[0_0_16px_rgba(245,158,11,0.35)]'
                          : 'border-white/10 bg-white/5 hover:border-amber-400/70 hover:bg-amber-400/15'
                      }`}
                    >
                      <span className="text-xl leading-none">{em.emoji}</span>
                      <span className="mono text-[9px] font-bold tracking-wider text-white/80">{em.label}</span>
                    </button>
                  )
                })}
              </div>
            )}
            <button
              type="button"
              onClick={() => setEmoteOpen((v) => !v)}
              aria-label="Lobby Emotes"
              className={`tac-panel tac-clip-sm flex flex-col items-center justify-center gap-1 px-3 py-2.5 transition-all active:scale-95 ${
                emoteOpen
                  ? 'border-amber-400/80 bg-amber-400/20 text-amber-300 shadow-[0_0_20px_rgba(245,158,11,0.3)]'
                  : 'text-white/80 hover:border-amber-400/60 hover:text-amber-300'
              }`}
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-amber-400 to-orange-500 text-black shadow-md">
                <Smile size={18} strokeWidth={2.5} />
              </span>
              <span className="mono text-[9px] font-extrabold uppercase tracking-[0.14em]">EMOTES</span>
            </button>
          </div>
        )}
      </div>

      {/* ==================== BOTTOM BAR: OPERATOR SWITCHER + BR LAUNCH DOCK ==================== */}
      <footer className="pointer-events-none relative z-20 flex flex-col gap-3 px-4 pb-4 md:flex-row md:items-end md:justify-between md:px-6 md:pb-5">
        {/* Bottom-Left: Active 3D Operator Switcher */}
        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => cycleCharacter(-1)}
            aria-label="Previous operator"
            className="tac-panel flex h-10 w-10 items-center justify-center rounded-lg text-white/80 transition-all hover:border-amber-400/60 hover:text-amber-300 active:scale-95"
          >
            <ChevronLeft size={18} />
          </button>

          <button
            type="button"
            onClick={() => setTab('agents')}
            className="tac-panel tac-clip-sm min-w-[205px] px-4 py-2 text-left transition-all hover:border-amber-400/50 active:scale-[0.98]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="mono text-[10px] font-bold uppercase tracking-[0.18em]" style={{ color: character.accent }}>
                {character.codename}
              </span>
              <span className="mono text-[10px] text-white/45">
                {charIdx + 1}/{CHARACTERS.length}
              </span>
            </div>
            <div className="display text-lg font-extrabold uppercase leading-tight tracking-tight text-white">
              {character.name}
            </div>
            <div className="text-[10px] uppercase tracking-wider text-white/55">
              {character.role} • Drag 360°
            </div>
          </button>

          <button
            type="button"
            onClick={() => cycleCharacter(1)}
            aria-label="Next operator"
            className="tac-panel flex h-10 w-10 items-center justify-center rounded-lg text-white/80 transition-all hover:border-amber-400/60 hover:text-amber-300 active:scale-95"
          >
            <ChevronRight size={18} />
          </button>
        </div>

        {/* Bottom-Right: BR Mode Picker + Big START / DEPLOY Button */}
        <div className="pointer-events-auto flex w-full flex-col gap-2 md:w-[340px]">
          {onlineError && (
            <p role="alert" className="rounded-lg border border-rose-500/40 bg-rose-950/80 px-3 py-1.5 text-xs text-rose-200 backdrop-blur-md">
              {onlineError}
            </p>
          )}

          <div className="grid grid-cols-2 gap-1.5">
            {LAUNCH_MODES.map((m) => {
              const selected = mode === m.id
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMode(m.id)}
                  className={`tac-clip-sm border px-2.5 py-1.5 text-left transition-all active:scale-95 ${
                    selected
                      ? 'border-amber-400/85 bg-amber-500/20 text-white shadow-[0_0_16px_rgba(245,158,11,0.25)]'
                      : 'border-white/10 bg-[#0b1018]/80 text-white/65 hover:border-white/25 hover:text-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="display text-[11px] font-bold uppercase tracking-wider">{m.label}</span>
                    <span className={`mono text-[9px] font-bold ${selected ? 'text-amber-300' : 'text-white/40'}`}>{m.tag}</span>
                  </div>
                </button>
              )
            })}
          </div>

          <ConnectKitButton.Custom>
            {({ show }) => (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleDeploy(show)}
                className="btn-deploy tac-clip flex min-h-[64px] w-full items-center justify-between px-6 text-left"
              >
                <span>
                  <span className="block text-xl font-black leading-none tracking-[0.14em]">{deployLabel}</span>
                  <span className="mt-1 block text-[10px] font-bold uppercase tracking-[0.12em] opacity-80">
                    {activeMode.sub}
                  </span>
                </span>
                {busy ? (
                  <Loader2 size={24} className="animate-spin" />
                ) : mode === 'global' && !arena.address ? (
                  <Wallet size={24} />
                ) : (
                  <Crosshair size={26} strokeWidth={2.5} />
                )}
              </button>
            )}
          </ConnectKitButton.Custom>
        </div>
      </footer>
    </div>
  )
}
