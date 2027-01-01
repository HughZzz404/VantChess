import { ref } from 'vue'

export const cues = { move: '落子', capture: '吃子', castle: '易位', check: '将军', mate: '将杀', end: '对局结束' }
type Cue = keyof typeof cues
export const timbres = { crisp: '清脆', mellow: '沉稳' }
type Timbre = keyof typeof timbres
const key = 'vantchess.moveSound'
export const enabled = ref(true)
export const timbre = ref<Timbre>('crisp')
try {
  const saved = JSON.parse(localStorage.getItem(key) ?? '{}')
  enabled.value = saved.enabled !== false
  if (saved.timbre === 'mellow') timbre.value = 'mellow'
} catch { /* Storage is optional. */ }

export function cueFor(san: string): Cue {
  if (san.endsWith('#')) return 'mate'
  if (san.endsWith('+')) return 'check'
  if (san.includes('x')) return 'capture'
  if (san.startsWith('O-O')) return 'castle'
  return 'move'
}

// Two strikes of the same metal bell, a short tap followed by a long ring.
// Its sustained, slightly detuned partials contrast with the dry board sounds.
function bell(tone: Timbre, rate: number) {
  const data = new Float32Array(Math.ceil(.92 * rate))
  const frequency = tone === 'mellow' ? 784 : 928
  function strike(delay: number, decay: number) {
    const start = Math.round(delay * rate)
    for (let i = 0; i + start < data.length; i++) {
      const t = i / rate
      const phase = 2 * Math.PI * frequency * t
      const ring = Math.exp(-t / decay)
      const body = .19 * Math.sin(phase) + .07 * Math.sin(phase * 1.004)
      const shimmer = .095 * Math.sin(phase * 2.68) + .045 * Math.sin(phase * 4.17)
      data[start + i] += Math.min(1, t / .003) * ring * (body + ring * shimmer)
    }
  }
  strike(0, .043)
  strike(.21, .138)
  return data
}

// Original percussive sounds. Each impact excites a short grain of noise and
// several inharmonic wood resonances. Even multi-impact cues use one buffer.
export function samples(cue: Cue, tone: Timbre, rate: number) {
  if (cue === 'end') return bell(tone, rate)
  const duration = { move: .09, capture: .13, castle: .175, check: .16, mate: .34 }[cue]
  const data = new Float32Array(Math.ceil(rate * duration))
  const warm = tone === 'mellow'
  let seed = 4537
  function impact(delay: number, force: number, pitch: number, decay: number, edge: number) {
    const start = Math.round(delay * rate)
    const omega = 2 * Math.PI * pitch * (warm ? .76 : 1) / rate
    let grain = 0
    for (let i = 0; i + start < data.length; i++) {
      const t = i / rate
      const p = i * omega
      seed = Math.imul(1664525, seed) + 1013904223 | 0
      grain += (seed / 2147483648 - grain) * (warm ? .32 : .58)
      const tail = Math.exp(-t / decay)
      const body = .36 * Math.sin(p) + .25 * Math.sin(2.41 * p) + .18 * Math.sin(4.72 * p) * tail
      const click = edge * (.25 * Math.sin(7.6 * p) + .88 * grain) * Math.exp(-t / .005)
      data[start + i] += .68 * force * Math.min(1, t / .00065) * (body * tail + click)
    }
  }
  switch (cue) {
    case 'move': impact(0, .86, 432, .009, .74); break
    case 'capture':
      impact(0, .72, 965, .007, 1.1)
      impact(.016, .95, 386, .013, 1)
      break
    case 'castle':
      impact(0, .72, 492, .01, .74)
      impact(.078, .92, 358, .012, .8)
      break
    case 'check':
      impact(0, .82, 730, .02, 1)
      impact(.032, .56, 1340, .014, .4)
      break
    case 'mate':
      impact(0, .92, 568, .013, .95)
      impact(.065, 1.06, 191, .041, .9)
      impact(.073, .42, 308, .023, .42)
      break
  }
  return data
}

let context: AudioContext | undefined
const buffers = new Map<string, AudioBuffer>()
let endSound: AudioBufferSourceNode | undefined

export function stopEndSound() {
  endSound?.stop()
  endSound = undefined
}

// Unlock from a real gesture, including the room's Ready button so the black
// player can hear White's first move. Never queue a sound across a reconnect.
export function prepareSound() {
  if (!enabled.value) return
  try {
    context ??= new AudioContext()
    if (context.state === 'suspended') void context.resume().catch(() => {})
  } catch { /* A browser may disallow audio. */ }
}

export function configureSound(on: boolean, tone: Timbre) {
  stopEndSound()
  enabled.value = on
  timbre.value = tone
  try { localStorage.setItem(key, JSON.stringify({ enabled: on, timbre: tone })) } catch { /* Session only. */ }
  prepareSound()
}

export function playCue(cue: Cue, when = 0) {
  if (!enabled.value || context?.state !== 'running') return
  stopEndSound()
  const id = timbre.value + cue
  let buffer = buffers.get(id)
  if (!buffer) {
    const wave = samples(cue, timbre.value, context.sampleRate)
    buffer = context.createBuffer(1, wave.length, context.sampleRate)
    buffer.copyToChannel(wave, 0)
    buffers.set(id, buffer)
  }
  const source = context.createBufferSource()
  source.buffer = buffer
  source.connect(context.destination)
  const start = Math.max(when, context.currentTime)
  source.start(start)
  if (cue === 'end') endSound = source
  return start + buffer.duration
}

export function soundMove(san: string | null, finished = false) {
  if (!san) return stopEndSound()
  const until = playCue(cueFor(san))
  if (finished && until !== undefined) playCue('end', until + .06)
}
