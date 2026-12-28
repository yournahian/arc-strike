import { useState } from 'react'
import { ConnectKitButton } from 'connectkit'
import { Check, Crown, Loader2, Lock } from 'lucide-react'
import { useShop } from '@/hooks/useShop'
import { parseChainError } from '@/hooks/useArena'
import { CATALOG, PASS_ITEM_ID, type CatalogItem } from '@/lib/catalog'
import { setEquipped, useEquipped } from '@/lib/inventory'
import { formatUsdc } from '@/onchain-money'

const PANEL = 'rounded-3xl border border-white/10 bg-[#16191f]/75 p-4 backdrop-blur-xl'

function Swatch({ item }: { item: CatalogItem }) {
  return (
    <span
      aria-hidden="true"
      className="relative block h-14 w-14 shrink-0 overflow-hidden rounded-2xl border border-white/15"
      style={{ background: `linear-gradient(135deg, ${item.tint} 0 62%, ${item.accent} 62% 100%)` }}
    />
  )
}

/** Cosmetics and the season pass. Items are ERC-1155 tokens bought with USDC; equipping is a local choice. */
export function ShopTab() {
  const shop = useShop()
  const addr = shop.address ?? 'guest'
  const equipped = useEquipped(addr)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  const isEquipped = (i: CatalogItem) => (i.slot === 'weapon' ? equipped.weaponSkin === i.id : equipped.outfit === i.id)
  const toggle = (i: CatalogItem) => {
    if (i.slot === 'weapon') setEquipped(addr, { weaponSkin: isEquipped(i) ? 0 : i.id })
    else if (i.slot === 'outfit') setEquipped(addr, { outfit: isEquipped(i) ? 0 : i.id })
  }

  const buy = async (i: CatalogItem) => {
    setError(null)
    setBusyId(i.id)
    try {
      await shop.buy(i)
    } catch (err) {
      setError(parseChainError(err))
    } finally {
      setBusyId(null)
    }
  }

  const unlocked = (i: CatalogItem) => (i.passOnly ? shop.hasPass : shop.owned.has(i.id))

  const action = (i: CatalogItem, show: (() => void) | undefined) => {
    const base = 'flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-semibold'
    if (i.slot === 'pass') {
      if (shop.hasPass) return <span className={`${base} text-[var(--ok)]`}><Check size={15} /> Owned</span>
    } else if (unlocked(i) || !shop.live) {
      const on = isEquipped(i)
      return (
        <button type="button" onClick={() => toggle(i)} className={`${base} ${on ? 'bg-[var(--accent)] text-[#0d1b2f]' : 'btn-ghost'}`}>
          {on ? 'Equipped' : shop.live ? 'Equip' : 'Try on'}
        </button>
      )
    } else if (i.passOnly) {
      return <span className={`${base} text-[var(--subtle)]`}><Lock size={14} /> Pass only</span>
    }
    if (!shop.live) return <span className={`${base} text-[var(--subtle)]`}>Soon</span>
    if (!shop.address) return <button type="button" onClick={() => show?.()} className={`${base} btn-ghost`}>Connect</button>
    const listed = shop.listing(i.id)
    if (!listed?.active) return <span className={`${base} text-[var(--subtle)]`}>Not on sale</span>
    const soldOut = listed.maxSupply > 0 && listed.minted >= listed.maxSupply
    if (soldOut) return <span className={`${base} text-[var(--subtle)]`}>Sold out</span>
    return (
      <button type="button" disabled={busyId !== null} onClick={() => void buy(i)} className={`${base} btn-primary`}>
        {busyId === i.id ? <Loader2 size={15} className="animate-spin" /> : null}
        {busyId === i.id ? (shop.step === 'approving' ? 'Approving' : 'Buying') : `$${formatUsdc(shop.priceOf(i))}`}
      </button>
    )
  }

  const card = (i: CatalogItem, show: (() => void) | undefined) => (
    <li key={i.id} className={`${PANEL} flex items-center gap-3`}>
      <Swatch item={i} />
      <div className="min-w-0 flex-1">
        <p className="display truncate text-base font-semibold uppercase">{i.name}</p>
        <p className="text-xs text-[var(--muted)]">{i.blurb}</p>
        {i.maxSupply > 0 && (
          <p className="mono mt-0.5 text-[10px] tabular-nums text-[var(--subtle)]">
            {shop.live ? `${shop.listing(i.id)?.minted ?? 0} / ${i.maxSupply} minted` : `Limited to ${i.maxSupply}`}
          </p>
        )}
      </div>
      {action(i, show)}
    </li>
  )

  const [listing, setListing] = useState(false)
  const list = async () => {
    setError(null)
    setListing(true)
    try {
      await shop.listAll()
    } catch (err) {
      setError(parseChainError(err))
    } finally {
      setListing(false)
    }
  }

  const pass = CATALOG.find((i) => i.id === PASS_ITEM_ID)
  const rest = CATALOG.filter((i) => i.id !== PASS_ITEM_ID)

  return (
    <ConnectKitButton.Custom>
      {({ show }) => (
        <div className="space-y-4">
          {!shop.live && (
            <p className="rounded-2xl border border-white/10 bg-[#16191f]/75 px-4 py-3 text-xs text-[var(--muted)]">
              The shop opens soon. You can try everything on now; buying switches on when the shop contract goes live on Arc.
            </p>
          )}
          {shop.isOwner && (
            <div className={PANEL}>
              <p className="text-sm font-semibold">Shop owner</p>
              <p className="mt-0.5 text-xs text-[var(--muted)]">Put every catalogue item on sale at its listed price. One transaction per item.</p>
              <button type="button" disabled={listing} onClick={() => void list()} className="btn-ghost mt-2 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl text-sm">
                {listing && <Loader2 size={15} className="animate-spin" />} List all items
              </button>
            </div>
          )}
          {error && <p role="alert" className="rounded-xl bg-[#16191f]/80 px-3 py-2 text-sm text-[var(--danger)]">{error}</p>}
          {pass && (
            <div className={`${PANEL} relative overflow-hidden`}>
              <div className="spectral absolute inset-x-0 top-0 h-[3px]" />
              <div className="flex items-center gap-3">
                <Crown size={26} className="shrink-0 text-[var(--accent)]" />
                <div className="min-w-0 flex-1">
                  <p className="display text-lg font-semibold uppercase">{pass.name}</p>
                  <p className="text-xs text-[var(--muted)]">{pass.blurb}</p>
                </div>
                {action(pass, show)}
              </div>
            </div>
          )}
          <section aria-label="Weapon skins">
            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--subtle)]">Weapon skins</h3>
            <ul className="space-y-2">{rest.filter((i) => i.slot === 'weapon').map((i) => card(i, show))}</ul>
          </section>
          <section aria-label="Operator outfits">
            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--subtle)]">Operator outfits</h3>
            <ul className="space-y-2">{rest.filter((i) => i.slot === 'outfit').map((i) => card(i, show))}</ul>
          </section>
        </div>
      )}
    </ConnectKitButton.Custom>
  )
}
