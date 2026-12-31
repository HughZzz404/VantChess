import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'

// Registration mutates the database. Run against the isolated Compose project.
test.skip(process.env.E2E_ACCOUNTS !== '1', 'Set E2E_ACCOUNTS=1 on a disposable test stack')
test.use({ trace: 'off' })

const newName = () => 'Chess_' + randomUUID().slice(0, 8)
const password = randomUUID()

async function signUp(page: Page, username: string) {
  await page.goto('/register')
  await page.getByLabel('用户名', { exact: true }).fill(username)
  await page.getByLabel('密码', { exact: true }).fill(password)
  await page.getByLabel('确认密码', { exact: true }).fill(password)
  await page.getByRole('button', { name: '注册', exact: true }).click()
  await expect(page).toHaveURL(/\/account$/)
  await expect(page.getByRole('heading', { name: '个人中心' })).toBeVisible()
}

test('two browsers can sign in and out independently and cannot open administration', async ({ page, browser }) => {
  const other = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true })
  const first = newName()
  const second = newName()
  try {
    await signUp(page, first)
    await signUp(other, second)
    await page.goto('/admin')
    await expect(page.getByRole('heading', { name: '无权访问' })).toBeVisible()
    expect((await page.request.get('/api/v1/admin/users')).status()).toBe(403)
    await page.goto('/account')
    await page.getByRole('button', { name: '退出登录' }).click()
    await expect(page).toHaveURL(/\/login$/)
    expect((await page.request.get('/api/v1/me')).status()).toBe(401)
    await other.reload()
    await expect(other.getByLabel('显示名')).toHaveValue(second)
    await other.getByRole('button', { name: '退出登录' }).tap()
    await expect(other).toHaveURL(/\/login$/)
    await other.goto('/account')
    await expect(other).toHaveURL(/\/login$/)
  } finally {
    await other.close()
  }
})


test('keyboard validation, touch, rotation and both themes fit the device matrix', async ({ browser }, info) => {
  const page = await browser.newPage({ hasTouch: true, reducedMotion: 'reduce' })
  const sizes = [[1440, 900], [1280, 720], [1024, 768], [768, 1024], [390, 844], [360, 800], [375, 812], [812, 375]]
  async function checkLayout(screen: string) {
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height })
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      if (width === 1440 || width === 360) {
        await page.screenshot({ path: info.outputPath(screen + '-' + width + '.png'), fullPage: true })
      }
    }
  }
  try {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await checkLayout('login')
    await page.getByRole('link', { name: '注册' }).tap()
    await page.getByLabel('用户名').fill('ab')
    await page.getByLabel('密码', { exact: true }).fill('test-password')
    const confirmation = page.getByLabel('确认密码', { exact: true })
    await confirmation.fill('oops')
    await confirmation.press('Enter')
    await expect(page.getByRole('alert')).toHaveText('两次输入的密码不一致')
    await checkLayout('register')
    await signUp(page, newName())
    await checkLayout('account-dark')
    await page.getByRole('button', { name: '浅色', exact: true }).tap()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await checkLayout('account-light')
    await page.getByRole('button', { name: '修改密码' }).tap()
    await checkLayout('password')
    await page.getByRole('switch', { name: '默认翻转棋盘' }).focus()
    await page.keyboard.press('Space')
    await expect(page.getByRole('switch', { name: '默认翻转棋盘' })).toBeChecked()
    await page.getByRole('link', { name: '棋盘' }).tap()
    await expect(page.locator('.orientation-black')).toBeVisible()
    await page.getByRole('button', { name: '翻转棋盘' }).tap()
    await expect(page.locator('.orientation-white')).toBeVisible()
    await page.reload()
    await expect(page.locator('.orientation-black')).toBeVisible()
  } finally {
    await page.close()
  }
})


async function signIn(page: Page, username: string, value: string) {
  await page.goto('/login')
  await page.getByLabel('用户名').fill(username)
  await page.getByLabel('密码', { exact: true }).fill(value)
  await page.getByRole('button', { name: '登录', exact: true }).click()
}

test('saved profile and preferences persist and a password change signs out both sessions', async ({ page, browser }) => {
  const name = newName()
  const updated = randomUUID()
  const second = await browser.newPage()
  try {
    await signUp(page, name)
    await page.getByLabel('显示名').fill('白方骑士')
    await page.getByRole('button', { name: '保存显示名' }).click()
    await expect(page.getByRole('status')).toHaveText('显示名已保存')
    await page.getByRole('button', { name: '切换到浅色主题' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    const takeback = page.getByRole('switch', { name: '允许悔棋申请' })
    const flip = page.getByRole('switch', { name: '默认翻转棋盘' })
    await expect(takeback).toBeChecked()
    await expect(flip).not.toBeChecked()
    await takeback.click()
    await expect(takeback).not.toBeChecked()
    await flip.click()
    await expect(flip).toBeChecked()
    await signIn(second, name, password)
    await expect(second).toHaveURL(/\/account$/)
    await expect(second.locator('html')).toHaveAttribute('data-theme', 'light')
    await expect(second.getByLabel('显示名')).toHaveValue('白方骑士')
    await expect(second.getByRole('switch', { name: '允许悔棋申请' })).not.toBeChecked()
    await expect(second.getByRole('switch', { name: '默认翻转棋盘' })).toBeChecked()
    await page.getByRole('button', { name: '修改密码' }).click()
    await page.getByLabel('当前密码', { exact: true }).fill(password)
    await page.getByLabel('新密码', { exact: true }).fill(updated)
    await page.getByLabel('确认新密码', { exact: true }).fill(updated)
    await page.getByRole('button', { name: '确认修改' }).click()
    await expect(page).toHaveURL(/\/login$/)
    await expect(second).toHaveURL(/\/login$/, { timeout: 8000 })
    await signIn(page, name, password)
    await expect(page.getByRole('alert')).toContainText('用户名或密码错误')
    await signIn(page, name, updated)
    await expect(page).toHaveURL(/\/account$/)
  } finally {
    await second.close()
  }
})
