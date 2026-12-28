import { useEffect, useState } from 'react'

interface Props {
  flash: number
  dir: number
  pulse: number
  hp: number
}

interface Shard {
  id: number
  x: number
  y: number
  size: number
  dx: number
  dy: number
  delay: number
}

let shardId = 0

/** Fragments that drift in the screen edges after a hit: blocky red dust. */
function makeShards(): Shard[] {
  return Array.from({ length: 16 }, () => {
    const angle = Math.random() * Math.PI * 2
    const radius = 0.38 + Math.random() * 0.12
    return {
      id: shardId++,
      x: 50 + Math.cos(angle) * radius * 100 * 1.15,
      y: 50 + Math.sin(angle) * radius * 100,
      size: 4 + Math.floor(Math.random() * 7),
      dx: (Math.random() - 0.5) * 36,
      dy: -14 - Math.random() * 30,
      delay: Math.random() * 0.15,
    }
  })
}

/**
 * First-person hit feedback: a flat neon-red crescent that points at the shooter, a red edge vignette
 * with blocky dust, and a pulse when health is low. The middle of the screen stays clear.
 */
export function DamageFX({ flash, dir, pulse, hp }: Props) {
  const [shards, setShards] = useState<Shard[]>([])

  useEffect(() => {
    if (pulse === 0) return
    setShards(makeShards())
    const id = window.setTimeout(() => setShards([]), 1500)
    return () => window.clearTimeout(id)
  }, [pulse])

  const low = hp > 0 && hp < 35
  return (
    <>
      <div
        aria-hidden="true"
        className={`absolute inset-0 ${low ? 'low-health-pulse' : ''}`}
        style={{
          opacity: Math.min(1, flash * 0.95 + (low ? 0.18 : 0)),
          background: 'radial-gradient(ellipse at center, rgba(0,0,0,0) 52%, rgba(160,18,44,0.28) 78%, rgba(120,8,30,0.62) 100%)',
        }}
      />

      {flash > 0.08 && (
        <div className="absolute left-1/2 top-1/2 h-0 w-0" style={{ transform: `rotate(${dir}rad)`, opacity: Math.min(1, flash * 1.3) }}>
          <svg className="absolute -left-[130px] -top-[150px]" width="260" height="120" viewBox="0 0 260 120" fill="none" aria-hidden="true">
            {/* three flat segments make a crescent: a low-poly arc rather than a smooth curve */}
            <path d="M18 92 L52 52 L86 36" stroke="#ff3a55" strokeWidth="9" strokeLinecap="butt" strokeLinejoin="miter" />
            <path d="M96 31 L130 26 L164 31" stroke="#ff5a70" strokeWidth="11" strokeLinecap="butt" />
            <path d="M174 36 L208 52 L242 92" stroke="#ff3a55" strokeWidth="9" strokeLinecap="butt" strokeLinejoin="miter" />
            <path d="M130 14 L130 20" stroke="#ffb3be" strokeWidth="4" />
          </svg>
        </div>
      )}

      {shards.map((s) => (
        <span
          key={s.id}
          className="shard absolute bg-[#d11f3d]"
          style={{
            left: `${s.x}%`,
            top: `${s.y}%`,
            width: s.size,
            height: s.size,
            animationDelay: `${s.delay}s`,
            ['--dx' as string]: `${s.dx}px`,
            ['--dy' as string]: `${s.dy}px`,
          }}
        />
      ))}
    </>
  )
}
