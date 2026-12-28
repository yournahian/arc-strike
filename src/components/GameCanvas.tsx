import { useEffect, useRef } from 'react'
import { ArcStrikeEngine } from '@/game/engine'
import type { Quality } from '@/game/renderSetup'
import type { MatchReport } from '@/game/types'

interface Props {
  quality: Quality
  onEngine: (engine: ArcStrikeEngine | null) => void
  onMatchEnd: (report: MatchReport) => void
  onPvpClosed: (reason: string) => void
}

/** Mounts the WebGL engine into a full-bleed container and tears it down on unmount. */
export function GameCanvas({ quality, onEngine, onMatchEnd, onPvpClosed }: Props) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = host.current
    if (!el) return
    const engine = new ArcStrikeEngine(el, quality, { onMatchEnd, onPvpClosed })
    onEngine(engine)
    return () => {
      onEngine(null)
      engine.dispose()
    }
  }, [quality, onEngine, onMatchEnd, onPvpClosed])

  return <div ref={host} className="fixed inset-0" aria-label="Arc Strike arena" />
}
