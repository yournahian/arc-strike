import { CombatMusic } from './music'
import type { WeaponId } from './types'

/** Small synthesized sound kit: no audio files, everything is generated with WebAudio. */
export class GameAudio {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private noise: AudioBuffer | null = null
  /** Send bus that gives shots a hard-walled corridor echo. */
  private echo: GainNode | null = null
  muted = false
  private music: CombatMusic | null = null
  private musicVolume = 0.5
  private musicIntensity = 0.15

  /** Must be called from a user gesture. */
  resume() {
    if (!this.ctx) {
      this.ctx = new AudioContext()
      this.master = this.ctx.createGain()
      this.master.gain.value = 0.5
      const comp = this.ctx.createDynamicsCompressor()
      this.master.connect(comp)
      this.music = new CombatMusic(this.ctx, comp)
      this.music.setVolume(this.musicVolume)
      this.music.setIntensity(this.musicIntensity)
      this.music.start()
      this.echo = this.ctx.createGain()
      this.echo.gain.value = 0.32
      const delay = this.ctx.createDelay(0.5)
      delay.delayTime.value = 0.13
      const feedback = this.ctx.createGain()
      feedback.gain.value = 0.38
      const damp = this.ctx.createBiquadFilter()
      damp.type = 'lowpass'
      damp.frequency.value = 2400
      this.echo.connect(delay)
      delay.connect(damp)
      damp.connect(feedback)
      feedback.connect(delay)
      damp.connect(comp)
      comp.connect(this.ctx.destination)
      const len = this.ctx.sampleRate
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate)
      const d = this.noise.getChannelData(0)
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1
    }
    void this.ctx.resume()
  }

  setMusicVolume(v: number) {
    this.musicVolume = v
    this.music?.setVolume(v)
  }

  setMusicIntensity(v: number) {
    this.musicIntensity = v
    this.music?.setIntensity(v)
  }

  stopMusic() {
    this.music?.stop()
  }

  private burst(opts: { dur: number; freq: number; freqEnd: number; gain: number; type?: BiquadFilterType; q?: number; echo?: boolean }) {
    if (!this.ctx || !this.master || !this.noise || this.muted) return
    const t = this.ctx.currentTime
    const src = this.ctx.createBufferSource()
    src.buffer = this.noise
    src.playbackRate.value = 0.8 + Math.random() * 0.4
    const f = this.ctx.createBiquadFilter()
    f.type = opts.type ?? 'lowpass'
    f.Q.value = opts.q ?? 0.8
    f.frequency.setValueAtTime(opts.freq, t)
    f.frequency.exponentialRampToValueAtTime(Math.max(40, opts.freqEnd), t + opts.dur)
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(opts.gain, t)
    g.gain.exponentialRampToValueAtTime(0.0008, t + opts.dur)
    src.connect(f)
    f.connect(g)
    g.connect(this.master)
    if (opts.echo && this.echo) g.connect(this.echo)
    src.start(t)
    src.stop(t + opts.dur + 0.05)
  }

  private tone(freq: number, dur: number, gain: number, type: OscillatorType = 'sine', freqEnd?: number, echo = false) {
    if (!this.ctx || !this.master || this.muted) return
    const t = this.ctx.currentTime
    const o = this.ctx.createOscillator()
    o.type = type
    o.frequency.setValueAtTime(freq, t)
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t + dur)
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(gain, t)
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur)
    o.connect(g)
    g.connect(this.master)
    if (echo && this.echo) g.connect(this.echo)
    o.start(t)
    o.stop(t + dur + 0.05)
  }

  shot(id: WeaponId) {
    this.music?.duck()
    switch (id) {
      case 'p9':
        this.burst({ dur: 0.16, freq: 4200, freqEnd: 500, gain: 0.7, echo: true })
        this.tone(180, 0.1, 0.4, 'triangle', 60, true)
        break
      case 'mpz':
        this.burst({ dur: 0.12, freq: 5200, freqEnd: 700, gain: 0.55, echo: true })
        this.tone(220, 0.07, 0.3, 'triangle', 80, true)
        break
      case 'ar47':
        this.burst({ dur: 0.22, freq: 3600, freqEnd: 260, gain: 0.85, echo: true })
        this.tone(120, 0.16, 0.55, 'triangle', 45, true)
        break
      case 'longarc':
        this.burst({ dur: 0.7, freq: 2800, freqEnd: 120, gain: 1, echo: true })
        this.tone(70, 0.45, 0.8, 'sine', 30, true)
        break
    }
  }

  botShot(dist: number) {
    const k = Math.max(0.08, 1 - dist / 55)
    this.burst({ dur: 0.18, freq: 1800, freqEnd: 220, gain: 0.5 * k, echo: true })
  }

  hit(headshot: boolean) {
    this.tone(headshot ? 1500 : 900, 0.09, 0.28, 'square', headshot ? 900 : 500)
  }

  /** A dull, heavy body impact. Below 20% health the music drops out and a high ring follows. */
  hurt(hpAfter = 100) {
    const low = hpAfter < 20
    this.music?.hardDuck(low ? 1.6 : 0.45)
    this.burst({ dur: 0.22, freq: 380, freqEnd: 70, gain: 0.85, type: 'lowpass', q: 0.7 })
    this.tone(78, 0.26, 0.75, 'sine', 36)
    if (low) setTimeout(() => this.tone(3900, 1.3, 0.1, 'sine'), 120)
  }

  reload() {
    this.burst({ dur: 0.05, freq: 2400, freqEnd: 1500, gain: 0.35, type: 'bandpass', q: 3 })
    setTimeout(() => this.burst({ dur: 0.06, freq: 1800, freqEnd: 900, gain: 0.4, type: 'bandpass', q: 3 }), 650)
  }

  empty() {
    this.burst({ dur: 0.03, freq: 3000, freqEnd: 2200, gain: 0.3, type: 'bandpass', q: 4 })
  }

  buy() {
    this.tone(660, 0.08, 0.2, 'sine')
    setTimeout(() => this.tone(990, 0.1, 0.2, 'sine'), 70)
  }

  roundStart() {
    this.tone(520, 0.12, 0.25, 'sine')
    setTimeout(() => this.tone(780, 0.2, 0.25, 'sine'), 130)
  }

  step() {
    this.burst({ dur: 0.05, freq: 380, freqEnd: 140, gain: 0.12 })
  }
}
