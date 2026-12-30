import { test, expect } from '@playwright/test'

test('the gateway serves the live status, its schema and a manual refresh', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: '服务状态' }).click()
  await expect(page.getByRole('heading', { name: '所有服务正常' })).toBeVisible()
  await expect(page.getByText('运行正常')).toHaveCount(3)
  const next = page.waitForResponse('**/api/v1/health')
  await page.getByRole('button', { name: '重新检查' }).click()
  expect((await next).status()).toBe(200)
  const schema = await page.request.get('/api/v1/openapi.json')
  expect((await schema.json()).paths['/api/v1/health'].get.responses).toHaveProperty('503')
})

test('narrow screens distinguish a cache outage from a lost API connection', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.route('**/api/v1/health', route => route.fulfill({
    status: 503,
    json: {
      code: 'SERVICE_UNAVAILABLE',
      message: '部分服务暂不可用',
      request_id: 'e2e',
      details: { checks: { postgres: 'ok', redis: 'error' } },
    },
  }))
  await page.goto('/status')
  await expect(page.getByRole('heading', { name: '部分服务异常' })).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: 'Redis' })).toContainText('连接异常')
  await expect(page.getByText('运行正常')).toHaveCount(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)

  await page.route('**/api/v1/health', route => route.abort())
  await page.getByRole('button', { name: '重新检查' }).click()
  await expect(page.getByRole('heading', { name: '无法连接后端' })).toBeVisible()
  await expect(page.getByText('状态未知')).toHaveCount(2)
})
