import { ref } from 'vue'
import { cueFor, samples, type Cue, type Timbre } from './chessAudio'

const key = 'vantchess.moveSound'
export const enabled = ref(true)
export const timbre = ref<Timbre>('crisp')
export const volume = ref(75)
try {
  const saved = JSON.parse(localStorage.getItem(key) ?? '{}')
  enabled.value = saved.enabled !== false
  if (saved.timbre === 'mellow') timbre.value = 'mellow'
  if (Number.isFinite(saved.volume) && saved.volume >= 5 && saved.volume <= 100) volume.value = saved.volume
} catch { /* Storage is optional. */ }

let context: AudioContext | undefined
let output: GainNode | undefined
const buffers = new Map<string, AudioBuffer>()
let endSound: AudioBufferSourceNode | undefined

export function stopEndSound() {
  endSound?.stop()
  endSound = undefined
}

// Unlock on a gesture, including Ready, so Black can hear White's first move.
export function prepareSound() {
  if (!enabled.value) return
  try {
    if (!context) {
      context = new AudioContext()
      output = context.createGain()
      output.gain.value = volume.value / 100
      output.connect(context.destination)
    }
    if (context.state === 'suspended') void context.resume().catch(() => {})
  } catch { /* A browser may disallow audio. */ }
}

export function configureSound(on: boolean, tone: Timbre, level = volume.value) {
  if (!on || tone !== timbre.value) stopEndSound()
  enabled.value = on
  timbre.value = tone
  volume.value = level
  try {
    localStorage.setItem(key, JSON.stringify({ enabled: on, timbre: tone, volume: level }))
  } catch { /* Session only. */ }
  prepareSound()
  if (context && output) output.gain.setTargetAtTime(on ? level / 100 : 0, context.currentTime, .005)
}

export function playCue(cue: Cue, when = 0) {
  if (!enabled.value || context?.state !== 'running' || !output) return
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
  source.connect(output)
  const start = Math.max(when, context.currentTime)
  source.start(start)
  if (cue === 'end') endSound = source
  return start + buffer.duration
}

export function soundMove(san: string | null, options: { opponent?: boolean, finished?: boolean } = {}) {
  if (!san) return stopEndSound()
  const until = playCue(cueFor(san, options.opponent))
  if (options.finished && until !== undefined) playCue('end', until + .06)
}
