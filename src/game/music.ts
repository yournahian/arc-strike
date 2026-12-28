/**
 * Procedural combat soundtrack at 130 BPM: driving kick, industrial bassline, distorted synth pulses,
 * metallic hats, snare rolls and sub-bass drops. Layers fade in with an intensity value (0 to 1) so the
 * track builds toward clutch moments. The mid-range is carved out and the bus ducks on gunshots so
 * footsteps and gunfire stay clear.
 */
const BPM = 130
const STEP = 60 / BPM / 4
const ROOT_E1 = 41.2
const BAR_ROOTS = [0, 0, -4, -2] // semitones from E: E, E, C, D
const BASS_PATTERN: (number | null)[] = [0, null, 0, null, 0, 0, null, 3, 0, null, 0, null, 5, null, 3, 7]
const ARP: number[] = [0, 7, 12, 7, 0, 10, 12, 15]

const hz = (root: number, semis: number) => root * Math.pow(2, semis / 12)
const gate = (i: number, threshold: number) => Math.max(0, Math.min(1, (i - threshold) / 0.12))

function distortionCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 512
  const curve = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1
    curve[i] = Math.tanh(x * amount)
  }
  return curve
}

export class CombatMusic {
  private bus: GainNode
  private noise: AudioBuffer
  private dist: WaveShaperNode
  private timer = 0
  private nextTime = 0
  private step = 0
  private intensity = 0.15
  private target = 0.15
  private volume = 0.5
  private running = false

  constructor(private ctx: AudioContext, destination: AudioNode) {
    this.bus = ctx.createGain()
    const carve = ctx.createBiquadFilter()
    carve.type = 'peaking'
    carve.frequency.value = 1400
    carve.Q.value = 0.7
    carve.gain.value = -5
    const top = ctx.createBiquadFilter()
    top.type = 'lowpass'
    top.frequency.value = 12000
    this.bus.connect(carve)
    carve.connect(top)
    top.connect(destination)
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
    const d = this.noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    this.dist = ctx.createWaveShaper()
    this.dist.curve = distortionCurve(5)
    this.dist.oversample = '2x'
    this.dist.connect(this.bus)
    this.applyVolume()
  }

  private applyVolume() {
    this.bus.gain.setTargetAtTime(this.volume * 0.34, this.ctx.currentTime, 0.05)
  }

  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v))
    this.applyVolume()
  }

  setIntensity(v: number) {
    this.target = Math.max(0, Math.min(1, v))
  }

  /** Deep, longer dip when the player is hit: the music nearly drops out, then swells back. */
  hardDuck(seconds: number) {
    const t = this.ctx.currentTime
    const base = this.volume * 0.34
    this.bus.gain.cancelScheduledValues(t)
    this.bus.gain.setTargetAtTime(base * 0.12, t, 0.01)
    this.bus.gain.setTargetAtTime(base, t + seconds, 0.25)
  }

  /** Brief dip so a gunshot cuts through the mix. */
  duck() {
    const t = this.ctx.currentTime
    const base = this.volume * 0.34
    this.bus.gain.cancelScheduledValues(t)
    this.bus.gain.setTargetAtTime(base * 0.5, t, 0.004)
    this.bus.gain.setTargetAtTime(base, t + 0.09, 0.07)
  }

  start() {
    if (this.running) return
    this.running = true
    this.nextTime = this.ctx.currentTime + 0.1
    this.timer = window.setInterval(() => this.schedule(), 25)
  }

  stop() {
    this.running = false
    window.clearInterval(this.timer)
  }

  private schedule() {
    if (this.ctx.state !== 'running') {
      this.nextTime = this.ctx.currentTime + 0.1
      return
    }
    while (this.nextTime < this.ctx.currentTime + 0.14) {
      this.intensity += (this.target - this.intensity) * 0.12
      this.playStep(this.step, this.nextTime)
      this.step = (this.step + 1) % 128
      this.nextTime += STEP
    }
  }

  private env(g: GainNode, t: number, peak: number, attack: number, decay: number) {
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(peak, t + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay)
  }

  private playStep(step: number, t: number) {
    const I = this.intensity
    const s16 = step % 16
    const bar = Math.floor(step / 16) % 8
    const rootSemis = BAR_ROOTS[bar % 4]

    // kick, four on the floor
    const kick = gate(I, 0.22)
    if (kick > 0 && (s16 % 4 === 0 || (I > 0.9 && s16 === 14))) this.kick(t, kick * (s16 % 4 === 0 ? 1 : 0.6))

    // metallic hats
    const hat = gate(I, 0.32)
    if (hat > 0) this.hat(t, hat * (s16 % 4 === 2 ? 0.9 : s16 % 2 === 0 ? 0.55 : 0.32), s16 % 4 === 2)

    // snare on 2 and 4, and a rising roll at the end of every fourth bar
    const sn = gate(I, 0.5)
    if (sn > 0 && (s16 === 4 || s16 === 12)) this.snare(t, sn)
    const roll = gate(I, 0.7)
    if (roll > 0 && bar % 4 === 3 && s16 >= 8) this.snare(t, roll * (0.35 + (s16 - 8) * 0.09))

    // industrial bassline
    const bass = gate(I, 0.42)
    const note = BASS_PATTERN[s16]
    if (bass > 0 && note !== null) this.bass(t, hz(ROOT_E1, rootSemis + note), bass)

    // distorted synth pulses, high enough to leave the mid-range open
    const syn = gate(I, 0.68)
    if (syn > 0 && s16 % 2 === 0) this.pulse(t, hz(ROOT_E1 * 8, rootSemis + ARP[(s16 / 2 + bar) % ARP.length]), syn)

    // sub drop every 8 bars and a noise riser into it
    if (gate(I, 0.58) > 0 && step === 0) this.subDrop(t)
    if (gate(I, 0.7) > 0 && bar === 7 && s16 === 0) this.riser(t)

    // soft pad when the fight is quiet
    if (s16 === 0 && bar % 2 === 0 && I < 0.55) this.pad(t, 1 - I / 0.55)
  }

  private kick(t: number, amp: number) {
    const o = this.ctx.createOscillator()
    const g = this.ctx.createGain()
    o.frequency.setValueAtTime(150, t)
    o.frequency.exponentialRampToValueAtTime(44, t + 0.09)
    this.env(g, t, 0.9 * amp, 0.002, 0.2)
    o.connect(g)
    g.connect(this.bus)
    o.start(t)
    o.stop(t + 0.3)
  }

  private hat(t: number, amp: number, open: boolean) {
    const src = this.ctx.createBufferSource()
    src.buffer = this.noise
    const hp = this.ctx.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.value = 7500
    const bp = this.ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = 10500
    bp.Q.value = 1.4
    const g = this.ctx.createGain()
    this.env(g, t, 0.28 * amp, 0.001, open ? 0.11 : 0.035)
    src.connect(hp)
    hp.connect(bp)
    bp.connect(g)
    g.connect(this.bus)
    src.start(t, Math.random() * 0.5)
    src.stop(t + 0.15)
  }

  private snare(t: number, amp: number) {
    const src = this.ctx.createBufferSource()
    src.buffer = this.noise
    const bp = this.ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = 2100
    bp.Q.value = 0.9
    const g = this.ctx.createGain()
    this.env(g, t, 0.5 * amp, 0.001, 0.14)
    src.connect(bp)
    bp.connect(g)
    g.connect(this.bus)
    src.start(t, Math.random() * 0.5)
    src.stop(t + 0.2)
    const o = this.ctx.createOscillator()
    o.type = 'triangle'
    o.frequency.setValueAtTime(210, t)
    o.frequency.exponentialRampToValueAtTime(110, t + 0.08)
    const og = this.ctx.createGain()
    this.env(og, t, 0.35 * amp, 0.001, 0.09)
    o.connect(og)
    og.connect(this.bus)
    o.start(t)
    o.stop(t + 0.15)
  }

  private bass(t: number, f: number, amp: number) {
    const o = this.ctx.createOscillator()
    o.type = 'sawtooth'
    o.frequency.value = f
    const lp = this.ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.Q.value = 6
    lp.frequency.setValueAtTime(700, t)
    lp.frequency.exponentialRampToValueAtTime(140, t + STEP * 0.9)
    const g = this.ctx.createGain()
    this.env(g, t, 0.42 * amp, 0.004, STEP * 0.95)
    // filter first, then the shared distortion
    o.connect(lp)
    lp.connect(g)
    g.connect(this.dist)
    o.start(t)
    o.stop(t + STEP)
    const sub = this.ctx.createOscillator()
    sub.frequency.value = f
    const sg = this.ctx.createGain()
    this.env(sg, t, 0.3 * amp, 0.004, STEP * 0.95)
    sub.connect(sg)
    sg.connect(this.bus)
    sub.start(t)
    sub.stop(t + STEP)
  }

  private pulse(t: number, f: number, amp: number) {
    const o = this.ctx.createOscillator()
    o.type = 'square'
    o.frequency.value = f
    const hp = this.ctx.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.value = 1600
    const g = this.ctx.createGain()
    this.env(g, t, 0.07 * amp, 0.003, STEP * 1.6)
    o.connect(hp)
    hp.connect(g)
    g.connect(this.dist)
    o.start(t)
    o.stop(t + STEP * 2)
  }

  private subDrop(t: number) {
    const o = this.ctx.createOscillator()
    o.frequency.setValueAtTime(70, t)
    o.frequency.exponentialRampToValueAtTime(28, t + 1.1)
    const g = this.ctx.createGain()
    this.env(g, t, 0.75, 0.01, 1.2)
    o.connect(g)
    g.connect(this.bus)
    o.start(t)
    o.stop(t + 1.4)
  }

  private riser(t: number) {
    const src = this.ctx.createBufferSource()
    src.buffer = this.noise
    src.loop = true
    const hp = this.ctx.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.setValueAtTime(500, t)
    hp.frequency.exponentialRampToValueAtTime(9000, t + STEP * 16)
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.22, t + STEP * 16)
    g.gain.linearRampToValueAtTime(0.0001, t + STEP * 16 + 0.05)
    src.connect(hp)
    hp.connect(g)
    g.connect(this.bus)
    src.start(t)
    src.stop(t + STEP * 16 + 0.1)
  }

  private pad(t: number, amp: number) {
    for (const semis of [0, 7, 12]) {
      for (const detune of [-6, 6]) {
        const o = this.ctx.createOscillator()
        o.type = 'sawtooth'
        o.frequency.value = hz(ROOT_E1 * 2, semis)
        o.detune.value = detune
        const lp = this.ctx.createBiquadFilter()
        lp.type = 'lowpass'
        lp.frequency.value = 520
        const g = this.ctx.createGain()
        this.env(g, t, 0.028 * amp, 0.6, STEP * 28)
        o.connect(lp)
        lp.connect(g)
        g.connect(this.bus)
        o.start(t)
        o.stop(t + STEP * 32)
      }
    }
  }
}
