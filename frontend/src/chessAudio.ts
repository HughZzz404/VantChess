export const cues = {
  move: '自己落子', opponent: '对手落子', capture: '吃子', castle: '易位',
  promote: '升变', check: '将军', mate: '将杀', end: '对局结束',
}
export type Cue = keyof typeof cues
export const timbres = { crisp: '清脆', mellow: '沉稳' }
export type Timbre = keyof typeof timbres

export function cueFor(san: string, opponent = false): Cue {
  if (san.endsWith('#')) return 'mate'
  if (san.endsWith('+')) return 'check'
  if (san.includes('=')) return 'promote'
  if (san.includes('x')) return 'capture'
  if (san.startsWith('O-O')) return 'castle'
  return opponent ? 'opponent' : 'move'
}

// Each row is one resonance: frequency (Hz), decay constant (ms), relative level.
// The board carries the low end, the piece adds a brief, much brighter edge.
type Modes = [number, number, number][]
const board: Modes = [
  [173, 15, .34], [285, 11, .65], [391, 9, .5], [570, 7, .58], [847, 6, .28],
]
const piece: Modes = [
  [698, 6, .42], [1065, 5, .32], [1591, 4, .55], [1979, 3, .23], [3181, 2, .3], [4254, 2, .21],
]
const rim: Modes = [
  [1078, 7, .24], [1461, 8, .58], [2243, 5, .45], [3657, 3, .39], [5110, 2, .27],
]
const metal: Modes = [
  [842, 141, .63], [846, 123, .28], [1478, 89, .16], [2246, 68, .24],
  [2350, 47, .18], [3623, 29, .12], [5296, 14, .09],
]
const lengthMs = { move: 90, opponent: 110, capture: 130, castle: 175, promote: 225, check: 160, mate: 340, end: 920 }

// A short noisy contact excites a bank of damped resonators. This is rendered
// once per sound and timbre, without sampling remote files or starting a synth graph.
export function samples(cue: Cue, tone: Timbre, rate: number) {
  const data = new Float32Array(Math.round(lengthMs[cue] * rate / 1000))
  const warm = tone === 'mellow'
  let seed = 683
  function strike(ms: number, modes: Modes, level: number, pitch: number, sustain = 1) {
    const start = Math.round(ms * rate / 1000)
    const contact = new Float32Array(Math.ceil(rate * .005))
    contact[0] = 1
    const hardness = modes === metal ? 0 : (warm ? .64 : 1)
    const rolloff = 1 - Math.exp(-2 * Math.PI * (warm ? 2600 : 5200) / rate)
    let grain = 0
    for (let i = 1; i < contact.length; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) | 0
      const noise = seed / 2147483648
      grain += rolloff * (noise - grain)
      const tail = Math.exp(-i / (rate * .0016))
      contact[i] = noise * .1 * Math.sqrt(44100 / rate) * tail * hardness
      data[start + i] += level * grain * hardness * tail
    }
    for (const [hz, decay, weight] of modes) {
      const omega = 2 * Math.PI * hz * pitch / rate
      const damping = Math.exp(-1000 / (rate * decay * sustain))
      const a = 2 * damping * Math.cos(omega)
      const b = damping * damping
      const excitation = Math.sin(omega) * level * weight
      const limit = Math.min(data.length - start, Math.ceil(.007 * rate * decay * sustain))
      let prev = 0
      let prev2 = 0
      for (let i = 0; i < limit; i++) {
        const y = a * prev - b * prev2 + (contact[i] ?? 0) * excitation
        data[start + i] += y
        prev2 = prev
        prev = y
      }
    }
  }

  function place(ms: number, level: number, size: number) {
    strike(ms, piece, level * (warm ? .48 : .91), size * (warm ? .83 : 1))
    strike(ms + .45, board, level, size * (warm ? .86 : 1), warm ? 1.12 : .91)
    strike(ms + 3.4, piece, .18 * level, size * .94, .7)
  }
  const bright = warm ? .86 : 1
  switch (cue) {
    case 'move':
      place(0, 1, 1)
      break
    case 'opponent':
      place(0, 1, .78)
      strike(6, board, .25, .88)
      break
    case 'capture':
      strike(0, rim, 1.45, bright)
      strike(6, piece, .59, 1.14)
      place(22, 1, .93)
      break
    case 'castle':
      place(0, .84, .88)
      place(83, 1, 1.12)
      break
    case 'promote':
      place(0, .73, .91)
      strike(55, rim, .9, .84 * bright, 1.7)
      strike(86, rim, .68, 1.23 * bright, 1.7)
      break
    case 'check':
      place(0, .86, 1.06)
      strike(32, rim, .86, .9 * bright, 2.35)
      break
    case 'mate':
      strike(0, rim, .9, .72 * bright, 1.65)
      place(56, 1, .8)
      strike(58, board, .92, .68, 3.2)
      break
    case 'end':
      // A single notification: short and long strikes on the same bell.
      strike(0, metal, .9, bright, .26)
      strike(210, metal, 1, bright)
      break
  }
  const fade = Math.round(rate * .008)
  for (let i = 0; i < fade; i++) data[data.length - 1 - i] *= i / fade
  let peak = 0
  for (const sample of data) peak = Math.max(peak, Math.abs(sample))
  const gain = (cue === 'end' ? .32 : .77) / peak
  for (let i = 0; i < data.length; i++) data[i] *= gain
  return data
}
