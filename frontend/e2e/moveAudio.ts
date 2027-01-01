import type { Page } from '@playwright/test'

declare global {
  interface Window { playedImpacts: number[], soundStarts: number[] }
}

// Observe starts in the browser without replacing audio playback.
export async function observeAudio(page: Page) {
  await page.addInitScript(() => {
    window.playedImpacts = []
    window.soundStarts = []
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      start.apply(this, args)
      if (this.context.state === 'running' && this.buffer) {
        window.playedImpacts.push(Math.round(this.buffer.duration * 1000))
        window.soundStarts.push(Math.round((args[0] ?? 0) * 1000))
      }
    }
  })
}

export const sounds = (page: Page) => page.evaluate(() => window.playedImpacts)
export const lastSoundGap = (page: Page) => page.evaluate(() => {
  const [start, next] = window.soundStarts.slice(-2)
  return next - start - window.playedImpacts.at(-2)!
})
