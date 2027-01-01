import { describe, expect, it } from 'vitest'
import { destinations, gameResult, moveRows, squares, type Position } from './replay'

function node(ply: number, turn: Position['turn'], number: number, san: string | null): Position {
  return {
    ply, turn, san, fen: `4k3/8/8/8/8/8/4P3/4K3 ${turn[0]} - - 0 ${number}`,
    check: false, uci: null, legal_moves: [], result: '*', termination: null,
  }
}

describe('replay', () => {
  it('merges four promotion options into one target without changing UCI', () => {
    const moves = ['b7a8q', 'b7a8r', 'b7a8n', 'b7a8b', 'b7b8q', 'e1e2']
    const dests = destinations(moves)
    expect(dests.get('b7')).toEqual(['a8', 'b8'])
    expect(dests.get('e1')).toEqual(['e2'])
    expect(squares(moves[2])).toEqual(['b7', 'a8'])
    expect(moves).toHaveLength(6)
  })

  it('pairs SAN by side in the position before each move', () => {
    const first = node(1, 'black', 1, 'e4')
    const reply = node(2, 'white', 2, 'c5')
    expect(moveRows([node(0, 'white', 1, null), first, reply])).toEqual([
      { number: 1, white: first, black: reply },
    ])
    expect(moveRows([node(0, 'white', 1, null)])).toEqual([])
  })

  it('keeps a black first move on its original fullmove row', () => {
    const first = node(1, 'white', 18, 'Kd7')
    const next = node(2, 'black', 18, 'e4')
    expect(moveRows([node(0, 'black', 17, null), first, next])).toEqual([
      { number: 17, black: first },
      { number: 18, white: next },
    ])
  })

  it('distinguishes unfinished positions, mates and draws', () => {
    const start = node(0, 'white', 1, null)
    expect(gameResult(start)).toBe('')
    expect(gameResult({ ...start, termination: 'checkmate', result: '0-1' })).toBe('对局结束，黑方获胜')
    expect(gameResult({ ...start, termination: 'timeout', result: '1-0' })).toBe('对局结束，白方获胜')
    expect(gameResult({ ...start, termination: 'threefold', result: '1/2-1/2' })).toBe('对局结束，和棋')
  })
})
