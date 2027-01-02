import { describe, expect, it } from 'vitest'
import { cueFor, cues, samples } from './chessAudio'

describe('move sounds', () => {
  it('chooses exactly one cue with mate and check taking priority', () => {
    expect(['e4', 'exd6', 'O-O', 'O-O-O', 'O-O+', 'Qxf7+', 'Qxf7#', 'Qh4#', 'bxa8=Q#'].map(san => cueFor(san)))
      .toEqual(['move', 'capture', 'castle', 'castle', 'check', 'check', 'mate', 'mate', 'mate'])
  })

  it('distinguishes the opponent on quiet moves and keeps special moves recognizable', () => {
    expect(['Nf6', 'bxa8=N', 'g1=Q+', 'Qxe4', 'O-O', 'Qxh2#'].map(san => cueFor(san, true)))
      .toEqual(['opponent', 'promote', 'check', 'capture', 'castle', 'mate'])
    expect(cueFor('e8=Q')).toBe('promote')
  })

  it('separates the king and rook impacts more than the two contacts of a capture', () => {
    for (const tone of ['crisp', 'mellow'] as const) {
      const castle = samples('castle', tone, 48000)
      const capture = samples('capture', tone, 48000)
      const peak = (data: Float32Array, start: number, end: number) =>
        Math.max(...data.slice(48 * start, 48 * end).map(Math.abs))
      expect(peak(castle, 0, 10)).toBeGreaterThan(.2)
      expect(peak(castle, 55, 80)).toBeLessThan(.02)
      expect(peak(castle, 83, 93)).toBeGreaterThan(.2)
      expect(peak(capture, 0, 10)).toBeGreaterThan(.2)
      expect(peak(capture, 22, 32)).toBeGreaterThan(.2)
    }
  })

  it.each([32000, 44100, 48000, 96000])('renders distinct, audible, unclipped sounds at %i Hz', rate => {
    const waveforms = new Set<string>()
    for (const cue of Object.keys(cues) as (keyof typeof cues)[]) {
      for (const tone of ['crisp', 'mellow'] as const) {
        const wave = samples(cue, tone, rate)
        const peak = Math.max(...wave.map(Math.abs))
        expect(peak, cue + ' ' + tone).toBeLessThan(1)
        expect(peak).toBeGreaterThan(.2)
        expect(Math.abs(wave[wave.length - 1])).toBeLessThan(.004)
        if (cue === 'end') {
          const level = (from: number, to: number) => Math.max(...wave.slice(rate * from, rate * to).map(Math.abs))
          expect(level(0, .05)).toBeGreaterThan(.2)
          expect(level(.17, .2)).toBeLessThan(.01)
          expect(level(.21, .26)).toBeGreaterThan(.2)
          expect(level(.42, .5)).toBeGreaterThan(.02)
        } else expect(wave.length).toBeLessThan(rate * .4)
        waveforms.add(wave.slice(0, 16).join())
      }
    }
    expect(waveforms.size).toBe(16)
  })
})
