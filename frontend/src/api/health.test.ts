import { expect, it } from 'vitest'
import { readHealth } from './health'

it('keeps the API and database online when only Redis is unavailable', () => {
  const data = {
    code: 'SERVICE_UNAVAILABLE',
    message: '部分服务暂不可用',
    request_id: 'req-1',
    details: { checks: { postgres: 'ok', redis: 'error' } },
  }
  expect(readHealth(503, data)).toEqual({ api: 'ok', postgres: 'ok', redis: 'error' })
})

it('does not claim database outages when the gateway sends HTML', () => {
  expect(readHealth(200, '<html>')).toEqual({
    api: 'error', postgres: 'unknown', redis: 'unknown',
  })
})

it('requires a valid check for both services before reporting success', () => {
  expect(readHealth(200, { status: 'ok', checks: { postgres: 'ok' } }).api).toBe('error')
  expect(readHealth(200, { status: 'ok', checks: { postgres: 'ok', redis: 'ok' } }))
    .toEqual({ api: 'ok', postgres: 'ok', redis: 'ok' })
})
