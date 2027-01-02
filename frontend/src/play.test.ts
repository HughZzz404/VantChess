import { describe, expect, it } from 'vitest'
import { clockText, remaining, invitation, controlLabel, secondsLeft, withdrawnLine } from './play'

describe('server clocks', () => {
  const clocks = { white_ms: 603200, black_ms: 600000, turn: 'black', status: 'playing' } as const
  it('subtracts elapsed time from only the active side and never adds an increment locally', () => {
    expect(remaining(clocks, 'white', 1800)).toBe(603200)
    expect(remaining(clocks, 'black', 1800)).toBe(598200)
    expect(remaining(clocks, 'black', 700000)).toBe(0)
    expect(remaining({ ...clocks, status: 'finished' }, 'black', 5000)).toBe(600000)
  })
  it('keeps a visible tenth below ten seconds and rounds up before flag fall', () => {
    expect([603200, 600000, 9900, 1, 0].map(clockText)).toEqual(['10:04', '10:00', '0:09.9', '0:00.1', '0:00.0'])
    expect(controlLabel('10+5')).toBe('每方 10 分钟，每步加 5 秒')
    expect(controlLabel('3+0')).toBe('每方 3 分钟，不加秒')
  })
})

it('keeps only a VantChess invitation fragment when signing in', () => {
  const invite = 'b'.repeat(64)
  expect(invitation('#invite=' + invite)).toBe(invite)
  expect(invitation('#invite=https://example.test')).toBe('')
  expect(invitation('#invite=' + invite + '&other=1')).toBe('')
})

it('counts down on server time without unlocking a claim early', () => {
  expect([0, 1, 59999, 60000, 61000].map(now => secondsLeft(60000, now))).toEqual([60, 60, 1, 0, 0])
  expect(secondsLeft(null, 500)).toBe(0)
})

it('names the full rollback range even if the requester played again', () => {
  const offer = { target_ply: 2, offered_by: 'white', offer_id: 'a', withdraw: [{ san: 'Nf3' }, { san: 'Nc6' }] } as const
  expect(withdrawnLine({ ...offer, withdraw: [...offer.withdraw] })).toBe('2. Nf3 Nc6')
  expect(withdrawnLine({ ...offer, target_ply: 3, offered_by: 'black', withdraw: ['Nc6', 'Bc4', 'Bc5'].map(san => ({ san })) })).toBe('2… Nc6 3. Bc4 Bc5')
})
