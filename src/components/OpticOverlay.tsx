import { useMemo } from 'react'

type Optic = 'holo' | 'sniper'

function seeded(seed: number) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

/**
 * Screen-space optic: sharp magnified glass in the middle, blurred periphery,
 * an illuminated reticle with slight chromatic fringing, lens flare, scratches and dust.
 */
export function OpticOverlay({ optic }: { optic: Optic }) {
  const sniper = optic === 'sniper'
  const radius = sniper ? 'calc(min(100vw, 100vh) * 0.46)' : 'calc(min(100vw, 100vh) * 0.34)'

  const { specks, scratches } = useMemo(() => {
    const r = seeded(sniper ? 7 : 19)
    const specks = Array.from({ length: 46 }, () => {
      const a = r() * Math.PI * 2
      const d = Math.sqrt(r()) * 46
      return { x: 50 + Math.cos(a) * d, y: 50 + Math.sin(a) * d, s: 0.6 + r() * 2.2, o: 0.1 + r() * 0.45 }
    })
    const scratches = Array.from({ length: 9 }, () => {
      const x = 12 + r() * 76
      const y = 12 + r() * 76
      const len = 6 + r() * 20
      const ang = r() * Math.PI
      return { x1: x, y1: y, x2: x + Math.cos(ang) * len, y2: y + Math.sin(ang) * len, o: 0.05 + r() * 0.12 }
    })
    return { specks, scratches }
  }, [sniper])

  const maskStyle = {
    WebkitMaskImage: `radial-gradient(circle at center, transparent calc(${radius} - 2px), #000 calc(${radius} + 1px))`,
    maskImage: `radial-gradient(circle at center, transparent calc(${radius} - 2px), #000 calc(${radius} + 1px))`,
  }

  return (
    <div className="absolute inset-0" aria-hidden="true">
      {/* depth of field: everything outside the glass is defocused */}
      <div
        className="absolute inset-0"
        style={{
          ...maskStyle,
          backdropFilter: sniper ? undefined : 'blur(9px) brightness(0.62) saturate(0.85)',
          WebkitBackdropFilter: sniper ? undefined : 'blur(9px) brightness(0.62) saturate(0.85)',
          background: sniper ? '#000' : 'rgba(5,10,16,0.25)',
        }}
      />

      {/* optic housing with chromatic fringe */}
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ width: `calc(${radius} * 2)`, height: `calc(${radius} * 2)` }}>
        <div
          className="absolute inset-0 rounded-full"
          style={{
            boxShadow: `inset 0 0 0 calc(${radius} * 0.03) #07090c, inset 0 0 0 calc(${radius} * 0.034) rgba(255,40,80,0.35), inset 0 0 0 calc(${radius} * 0.04) rgba(60,120,255,0.3), inset 0 0 calc(${radius} * 0.25) rgba(0,0,0,0.65)`,
          }}
        />
        {sniper && (
          <>
            {/* matte-black metallic bezel */}
            <div
              className="absolute inset-0 rounded-full"
              style={{
                background: 'conic-gradient(from 35deg, #07080a, #1b1e24, #090a0c, #22262d, #07080a, #181b20, #07080a)',
                WebkitMaskImage: 'radial-gradient(closest-side, transparent calc(100% - 5%), #000 calc(100% - 5% + 1px), #000 calc(100% - 1px), transparent 100%)',
                maskImage: 'radial-gradient(closest-side, transparent calc(100% - 5%), #000 calc(100% - 5% + 1px), #000 calc(100% - 1px), transparent 100%)',
              }}
            />
            <div className="absolute inset-[5%] rounded-full" style={{ boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.1), 0 0 0 1px rgba(0,0,0,0.9)' }} />
            {/* anti-reflective blue coating */}
            <div
              className="absolute inset-[5%] rounded-full"
              style={{ background: 'radial-gradient(circle at center, rgba(70,130,255,0.04) 0, rgba(60,110,255,0.09) 70%, rgba(120,90,255,0.16) 100%)' }}
            />
          </>
        )}
        {/* glass tint and sky reflection */}
        <div
          className="absolute inset-0 rounded-full"
          style={{ background: 'radial-gradient(circle at 34% 28%, rgba(190,225,255,0.14), transparent 45%), radial-gradient(circle at center, transparent 55%, rgba(10,30,40,0.28) 100%)' }}
        />

        {/* lens flare */}
        <div className="absolute inset-0 overflow-hidden rounded-full" style={{ mixBlendMode: 'screen' }}>
          <div className="absolute -right-[8%] -top-[8%] h-[46%] w-[46%] rounded-full" style={{ background: 'radial-gradient(circle, rgba(255,240,205,0.5), rgba(255,170,90,0.12) 40%, transparent 68%)' }} />
          <div className="absolute left-[12%] top-[44%] h-[1.5%] w-[76%] -rotate-[28deg] rounded-full" style={{ background: 'linear-gradient(90deg, transparent, rgba(255,235,200,0.5), transparent)' }} />
          <div className="absolute left-[30%] top-[62%] h-[9%] w-[9%] rounded-full" style={{ background: 'radial-gradient(circle, rgba(110,200,255,0.4), transparent 70%)' }} />
          <div className="absolute left-[22%] top-[72%] h-[5%] w-[5%] rounded-full" style={{ background: 'radial-gradient(circle, rgba(255,120,200,0.45), transparent 70%)' }} />
          <div className="absolute left-[44%] top-[53%] h-[14%] w-[14%] rounded-full border border-[rgba(160,255,200,0.25)]" />
        </div>

        {/* scratches and dust on the lens */}
        <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full overflow-hidden rounded-full">
          {scratches.map((l, i) => (
            <line key={i} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke="#fff" strokeWidth="0.12" opacity={l.o} />
          ))}
          {specks.map((p, i) => (
            <circle key={i} cx={p.x} cy={p.y} r={p.s * 0.12} fill="#fff" opacity={p.o} />
          ))}
        </svg>

        {/* reticle */}
        <svg viewBox="-50 -50 100 100" className="absolute inset-0 h-full w-full overflow-visible">
          <g stroke="#fff" strokeLinecap="round" style={{ filter: 'drop-shadow(0 0 0.6px rgba(0,0,0,0.9))' }}>
            {sniper ? (
              <>
                <line x1="-45" y1="0" x2="-3" y2="0" strokeWidth="0.16" />
                <line x1="3" y1="0" x2="45" y2="0" strokeWidth="0.16" />
                <line x1="0" y1="-45" x2="0" y2="-3" strokeWidth="0.16" />
                <line x1="0" y1="3" x2="0" y2="45" strokeWidth="0.16" />
                {[10, 20, 30].map((d) => (
                  <g key={d} strokeWidth="0.14" opacity="0.7">
                    <line x1={d} y1="-0.9" x2={d} y2="0.9" />
                    <line x1={-d} y1="-0.9" x2={-d} y2="0.9" />
                    <line x1="-0.9" y1={d} x2="0.9" y2={d} />
                    <line x1="-0.9" y1={-d} x2="0.9" y2={-d} />
                  </g>
                ))}
              </>
            ) : (
              <>
                <line x1="-5" y1="0" x2="-1.6" y2="0" strokeWidth="0.3" />
                <line x1="1.6" y1="0" x2="5" y2="0" strokeWidth="0.3" />
                <line x1="0" y1="-5" x2="0" y2="-1.6" strokeWidth="0.3" />
                <line x1="0" y1="1.6" x2="0" y2="5" strokeWidth="0.3" />
              </>
            )}
            <circle r="0.3" fill="#fff" stroke="none" />
          </g>
        </svg>
      </div>
    </div>
  )
}
