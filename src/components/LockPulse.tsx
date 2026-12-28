import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'

const GREEN = '#ffffff'

/**
 * Plays when the cursor locks into the game view: a translucent pointer glides to the center,
 * snaps into a glowing crosshair, and a radial pulse confirms the lock.
 */
export function LockPulse({ pulse }: { pulse: number }) {
  const reduce = useReducedMotion()
  const last = useRef({ x: 0, y: 0 })
  const seen = useRef(pulse)
  const [shot, setShot] = useState<{ id: number; dx: number; dy: number } | null>(null)

  useEffect(() => {
    const move = (e: MouseEvent) => {
      if (e.clientX || e.clientY) last.current = { x: e.clientX, y: e.clientY }
    }
    window.addEventListener('mousemove', move)
    return () => window.removeEventListener('mousemove', move)
  }, [])

  useEffect(() => {
    if (pulse <= seen.current) return
    seen.current = pulse
    const dx = last.current.x ? last.current.x - window.innerWidth / 2 : window.innerWidth * 0.18
    const dy = last.current.y ? last.current.y - window.innerHeight / 2 : window.innerHeight * 0.12
    setShot({ id: pulse, dx, dy })
    const t = window.setTimeout(() => setShot(null), 1400)
    return () => window.clearTimeout(t)
  }, [pulse])

  if (reduce) return null

  return (
    <AnimatePresence>
      {shot && (
        <motion.div key={shot.id} className="pointer-events-none absolute inset-0 z-10" exit={{ opacity: 0 }}>
          <div className="absolute left-1/2 top-1/2">
            {/* radial pulse */}
            <motion.div
              className="absolute -left-14 -top-14 h-28 w-28 rounded-full border-2"
              style={{ borderColor: GREEN, boxShadow: `0 0 24px ${GREEN}66` }}
              initial={{ scale: 0.2, opacity: 0 }}
              animate={{ scale: [0.2, 0.2, 3.2], opacity: [0, 0.9, 0] }}
              transition={{ duration: 1.1, times: [0, 0.3, 1], ease: 'easeOut' }}
            />
            {/* menu cursor flying into the center */}
            <motion.svg
              width="26"
              height="26"
              viewBox="0 0 26 26"
              className="absolute -left-1 -top-1"
              initial={{ x: shot.dx, y: shot.dy, opacity: 0.95, scale: 1 }}
              animate={{ x: 0, y: 0, opacity: [0.95, 0.95, 0], scale: [1, 1, 0.5] }}
              transition={{ duration: 0.5, times: [0, 0.8, 1], ease: [0.2, 0.8, 0.2, 1] }}
            >
              <path d="M3 2l17 8-7 2.5L9.5 20z" fill="rgba(255,255,255,0.75)" stroke="rgba(255,255,255,0.95)" strokeWidth="1.4" strokeLinejoin="round" />
            </motion.svg>
            {/* locked crosshair */}
            <motion.div
              className="absolute -left-5 -top-5 h-10 w-10"
              initial={{ scale: 2.2, opacity: 0, rotate: 45 }}
              animate={{ scale: 1, opacity: [0, 1, 1, 0], rotate: 0 }}
              transition={{ delay: 0.4, duration: 0.9, times: [0, 0.2, 0.7, 1], ease: 'easeOut' }}
            >
              <svg viewBox="-20 -20 40 40" fill="none" stroke={GREEN} strokeWidth="2" strokeLinecap="round" style={{ filter: `drop-shadow(0 0 6px ${GREEN})` }}>
                <path d="M0 -17v8M0 9v8M-17 0h8M9 0h8" />
                <circle r="1.6" fill={GREEN} stroke="none" />
              </svg>
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
