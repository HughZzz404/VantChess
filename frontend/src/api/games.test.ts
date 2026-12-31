import { describe, expect, it } from 'vitest'
import { players, results, type Score } from './games'
import { startingPly } from '../replay'

describe('imported game labels', () => {
  it('preserves an unknown result and does not infer a player from the account', () => {
    const game: Score = { event: '?', white: '?', black: 'Ann', result: '*' }
    expect(players(game)).toBe('白方 vs Ann')
    expect(results[game.result]).toBe('结果未知')
    expect(results['1/2-1/2']).toBe('和棋')
  })
})

describe('saved replay links', () => {
  it('distinguishes the start and a requested step from the default last move', () => {
    expect(startingPly(3, 0)).toBe(0)
    expect(startingPly(3, 1)).toBe(1)
    for (const target of [undefined, NaN, -1, 1.5, 17]) expect(startingPly(3, target)).toBe(2)
    expect(startingPly(1)).toBe(0)
  })
})
