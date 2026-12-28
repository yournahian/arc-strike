import { useEffect, useRef } from 'react'
import { Showcase } from '@/game/showcase'
import type { EmoteId } from '@/game/soldierModel'

interface Props {
  modelPath: string
  fallbackTint?: string | null
  emote?: { id: EmoteId | null; seq: number }
}

/** Live 3D tactical hangar behind the lobby menu. Drag to rotate the active character 360°. */
export function LobbyStage({ modelPath, fallbackTint, emote }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const stageRef = useRef<Showcase | null>(null)

  useEffect(() => {
    const el = host.current
    if (!el) return
    const stage = new Showcase(el, 'hangar')
    stageRef.current = stage
    return () => {
      stageRef.current = null
      stage.dispose()
    }
  }, [])

  useEffect(() => {
    stageRef.current?.setCharacter(modelPath, fallbackTint)
  }, [modelPath, fallbackTint])

  useEffect(() => {
    if (!emote || emote.seq === 0) return
    stageRef.current?.playEmote(emote.id)
  }, [emote?.seq])

  return <div ref={host} className="fixed inset-0 z-20 bg-[#141922]" aria-hidden="true" />
}
