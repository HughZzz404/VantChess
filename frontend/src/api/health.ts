export type State = 'ok' | 'error' | 'unknown'
export type Health = Record<'api' | 'postgres' | 'redis', State>

export function readHealth(status: number, body: unknown): Health {
  const data = body as {
    status?: string
    code?: string
    checks?: Partial<Health>
    details?: { checks?: Partial<Health> }
  } | null
  const checks = status === 503 && data?.code === 'SERVICE_UNAVAILABLE'
    ? data.details?.checks
    : status === 200 && data?.status === 'ok' ? data.checks : null

  const valid = (value: unknown) => value === 'ok' || value === 'error'
  if (valid(checks?.postgres) && valid(checks?.redis)) {
    return { api: 'ok', postgres: checks.postgres, redis: checks.redis }
  }
  return { api: 'error', postgres: 'unknown', redis: 'unknown' }
}
