import { RotateCcw, X } from 'lucide-react'
import { RADIANS_PER_PIXEL, resetSettings, updateSettings, useSettings, type CrosshairColor } from '@/lib/settings'

const CROSSHAIR_COLORS: { color: CrosshairColor; label: string }[] = [
  { color: '#39ff88', label: 'Green' },
  { color: '#38bdf8', label: 'Cyan' },
  { color: '#f59e0b', label: 'Amber' },
  { color: '#ffffff', label: 'White' },
]

function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  hint,
  format,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  onChange: (v: number) => void
  hint: string
  format?: (v: number) => string
}) {
  const id = `slider-${label.replace(/\s+/g, '-').toLowerCase()}`
  const pct = ((value - min) / (max - min)) * 100
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between">
        <label htmlFor={id} className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-2)]">
          {label}
        </label>
        <span className="mono text-xs font-bold tabular-nums text-amber-300">
          {format ? format(value) : `${value.toFixed(2)}x`}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="slider"
        style={{ ['--pct' as string]: `${pct}%` }}
      />
      <p className="mt-1 text-[11px] text-[var(--subtle)]">{hint}</p>
    </div>
  )
}

/** CS2-style Mouse, FOV, Zoom Ratio, Crosshair Color & Audio controls. */
export function SettingsPanel({ onClose }: { onClose?: () => void }) {
  const s = useSettings()
  const degPerPx = (RADIANS_PER_PIXEL * s.mouse * 180) / Math.PI
  const turnPx = Math.round(180 / degPerPx)
  const edpi = Math.round(800 * s.mouse)

  return (
    <div className="tac-panel w-full rounded-2xl p-4">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div>
          <h3 className="display text-base font-bold uppercase tracking-wide text-white">CS2 Aim & Video</h3>
          <p className="text-[11px] text-[var(--muted)]">Counter-Strike style movement, counter-strafe & sensitivity.</p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="btn-ghost flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
          >
            <X size={15} />
          </button>
        )}
      </div>

      <div className="space-y-4">
        <Slider
          label="Mouse Sensitivity"
          value={s.mouse}
          min={0.1}
          max={4}
          step={0.05}
          onChange={(v) => updateSettings({ mouse: v })}
          hint="Matches CS2 raw input scaling (m_yaw 0.022°)."
        />
        <Slider
          label="Zoom Sensitivity Ratio"
          value={s.zoom}
          min={0.2}
          max={2}
          step={0.05}
          onChange={(v) => updateSettings({ zoom: v })}
          hint="Applied while aiming down sights / sniper scope."
        />
        <Slider
          label="Field of View (FOV)"
          value={s.fov}
          min={75}
          max={110}
          step={1}
          onChange={(v) => updateSettings({ fov: v })}
          hint="90° is standard tactical shooter FOV."
          format={(v) => `${Math.round(v)}°`}
        />
        <Slider
          label="Music Volume"
          value={s.music}
          min={0}
          max={1}
          step={0.05}
          onChange={(v) => updateSettings({ music: v })}
          hint="Combat soundtrack (ducks under gunfire for footsteps)."
          format={(v) => `${Math.round(v * 100)}%`}
        />

        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--ink-2)]">Crosshair Color</p>
          <div className="grid grid-cols-4 gap-1.5">
            {CROSSHAIR_COLORS.map((c) => {
              const active = s.crosshairColor === c.color
              return (
                <button
                  key={c.color}
                  type="button"
                  onClick={() => updateSettings({ crosshairColor: c.color })}
                  className={`flex items-center justify-center gap-1.5 rounded-lg border py-1.5 text-[11px] font-semibold transition-all ${
                    active ? 'border-amber-400 bg-amber-500/15 text-white' : 'border-white/10 bg-white/5 text-white/65 hover:border-white/25'
                  }`}
                >
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: c.color }} />
                  {c.label}
                </button>
              )
            })}
          </div>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-1.5 text-center">
        <div className="rounded-xl bg-white/5 p-2">
          <p className="text-[9px] font-bold uppercase tracking-wider text-[var(--subtle)]">Fine</p>
          <p className="mono mt-0.5 text-sm font-bold tabular-nums text-white">{degPerPx.toFixed(3)}°</p>
        </div>
        <div className="rounded-xl bg-white/5 p-2">
          <p className="text-[9px] font-bold uppercase tracking-wider text-[var(--subtle)]">180°</p>
          <p className="mono mt-0.5 text-sm font-bold tabular-nums text-white">{turnPx}px</p>
        </div>
        <div className="rounded-xl bg-white/5 p-2">
          <p className="text-[9px] font-bold uppercase tracking-wider text-[var(--subtle)]">eDPI@800</p>
          <p className="mono mt-0.5 text-sm font-bold tabular-nums text-amber-300">{edpi}</p>
        </div>
      </div>

      <button
        type="button"
        onClick={resetSettings}
        className="btn-ghost mt-3 flex min-h-[38px] w-full items-center justify-center gap-2 rounded-xl text-xs font-semibold uppercase tracking-wider"
      >
        <RotateCcw size={14} /> Reset to CS2 defaults
      </button>
    </div>
  )
}
