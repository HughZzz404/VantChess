import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { lastSoundGap, observeAudio, sounds } from './moveAudio'

test.skip(process.env.E2E_ACCOUNTS !== '1', 'Use the disposable test stack for invitation games')
test.use({ trace: 'off', reducedMotion: 'reduce' })

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const board = (page: Page) => page.locator('.practice-board')
const entry = (page: Page) => page.getByLabel('输入着法坐标')
const last = (page: Page) => page.locator('[aria-current="step"]')
const clock = (page: Page, side: string) => page.getByRole('timer', { name: side + '剩余时间' })
const sizes = [[1440, 900], [1280, 720], [1024, 768], [768, 1024], [390, 844], [360, 800], [375, 812], [812, 375]]

async function signUp(page: Page, name: string, invite?: string) {
  await page.goto(invite || '/register')
  if (invite) {
    await expect(page.getByText(/收到对弈邀请/)).toBeVisible()
    await page.getByRole('link', { name: '注册' }).click()
  }
  const password = randomUUID()
  await page.getByLabel('用户名').fill(name + password.slice(0, 8))
  await page.getByLabel('密码', { exact: true }).fill(password)
  await page.getByLabel('确认密码', { exact: true }).fill(password)
  await button(page, '注册').click()
  if (invite) await expect(page.getByRole('heading', { name: '收到对弈邀请' })).toBeVisible()
  else {
    await expect(page).toHaveURL(/\/account$/)
    await page.getByRole('link', { name: '在线对弈' }).click()
    await expect(button(page, '10+0')).toHaveAttribute('aria-pressed', 'true')
  }
}

async function matrix(page: Page, live = false) {
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await expect.poll(() => page.locator('.actions a, .actions button').evaluateAll(items =>
      items.every(el => el.scrollWidth <= el.clientWidth && el.clientHeight <= 44),
    )).toBe(true)
    if (live) {
      await expect.poll(async () => {
        const box = (await page.locator('cg-board').boundingBox())!
        return Math.abs(box.width - box.height)
      }).toBeLessThan(1)
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 })
}

async function prepare(a: Page, b: Page) {
  await button(a, '准备').click()
  await expect(button(a, '取消准备')).toBeVisible()
  await expect(b.getByText('已准备', { exact: true })).toBeVisible()
  await button(b, '准备').click()
  for (const page of [a, b]) {
    await expect(page).toHaveURL(/\/games\/[^/]+\/play$/)
    await expect(board(page)).toBeVisible()
    await expect(page.getByText('已连接', { exact: true })).toBeVisible()
  }
  expect(a.url()).toBe(b.url())
}

async function play(page: Page, uci: string) {
  await expect(entry(page)).toBeEnabled()
  await entry(page).fill(uci)
  await entry(page).press('Enter')
}

test('invite survives registration, both boards, clocks and main lines agree after reload', async ({ page, browser }, info) => {
  const mobile = await browser.newPage({ hasTouch: true, reducedMotion: 'reduce', viewport: { width: 390, height: 844 } })
  try {
    await signUp(page, 'Host')
    await button(page, '10+5').click()
    await button(page, '黑方').click()
    await matrix(page)
    await page.screenshot({ path: info.outputPath('play-dark-1440.png'), fullPage: true })
    await button(page, '创建房间').click()
    await expect(button(page, '等待对手加入')).toBeDisabled()
    await page.locator('summary').click()
    const link = await page.locator('code').innerText()
    await page.locator('summary').click()
    await signUp(mobile, 'Guest', link)
    await button(mobile, '切换到浅色主题').tap()
    await button(mobile, '加入房间').tap()
    await expect(button(page, '准备')).toBeEnabled()
    await button(page, '准备').click()
    await expect(mobile.getByText('已准备', { exact: true })).toBeVisible()
    await mobile.screenshot({ path: info.outputPath('room-light-390.png'), fullPage: true })
    await button(page, '取消准备').click()
    await expect(mobile.getByText('未准备')).toHaveCount(2)
    await matrix(page)
    await prepare(page, mobile)
    await expect(board(page)).toHaveClass(/orientation-black/)
    await expect(board(mobile)).toHaveClass(/orientation-white/)
    await expect(entry(page)).toBeDisabled()
    await expect(clock(page, '黑方')).toHaveText('10:00')
    await expect(clock(page, '白方')).not.toHaveText('10:00')
    const bounds = (await mobile.locator('cg-board').boundingBox())!
    for (const rank of [6.5, 4.5]) {
      await mobile.touchscreen.tap(bounds.x + bounds.width * 4.5 / 8, bounds.y + bounds.height * rank / 8)
    }
    await expect(last(page)).toHaveText('e4')
    await expect(last(mobile)).toHaveText('e4')
    await expect(clock(page, '白方')).toHaveText(await clock(mobile, '白方').innerText())
    await play(page, 'e7e4')
    await expect(page.getByRole('alert')).toContainText('不合法')
    await play(page, 'e7e5')
    await expect(last(mobile)).toHaveText('e5')
    await mobile.reload()
    await expect(last(mobile)).toHaveText('e5')
    await play(mobile, 'g1f3')
    await play(page, 'b8c6')
    await play(mobile, 'f1c4')
    await play(page, 'g8f6')
    await play(mobile, 'd2d3')
    await play(page, 'f8c5')
    await play(mobile, 'e1g1')
    await expect(last(page)).toHaveText('O-O')
    await expect(last(mobile)).toHaveText('O-O')
    await expect(page.locator('.move-list')).toHaveText(await mobile.locator('.move-list').innerText(), { useInnerText: true })
    await matrix(page, true)
    await page.screenshot({ path: info.outputPath('game-dark-1440.png'), fullPage: true })
    await mobile.setViewportSize({ width: 360, height: 800 })
    await button(mobile, '翻转棋盘').tap()
    await expect(board(mobile)).toHaveClass(/orientation-black/)
    await expect(last(mobile)).toHaveText('O-O')
    await mobile.mouse.move(0, 0)
    await mobile.screenshot({ path: info.outputPath('game-light-360.png'), fullPage: true })
    await mobile.setViewportSize({ width: 812, height: 375 })
    await expect(last(mobile)).toHaveText('O-O')
    await page.getByRole('link', { name: '在线对弈' }).click()
    await page.getByRole('link', { name: /继续对弈/ }).click()
    await expect(last(page)).toHaveText('O-O')
    await expect(entry(page)).toBeEnabled()
  } finally {
    await mobile.close()
  }
})

test('lost move receipt reconnects without auto-playing and replaying its ID cannot add a second increment', async ({ page, browser }) => {
  await observeAudio(page)
  const other = await browser.newPage()
  let attempts = 0
  let submitted = 0
  let original = ''
  let accepted = 0
  let repeated = 0
  let sendTimeout: () => void
  await page.routeWebSocket(/\/ws\/v1\/games\//, client => {
    const server = client.connectToServer()
    const attempt = ++attempts
    client.onMessage(raw => {
      if (JSON.parse(raw.toString()).type === 'move') {
        submitted++
        original = raw.toString()
      }
      server.send(raw)
    })
    server.onMessage(async raw => {
      const event = JSON.parse(raw.toString())
      if (attempt === 1 && event.type === 'move.accepted') {
        accepted = event.data.white_ms
        await client.close({ code: 4000, reason: 'lost confirmation' })
        await server.close()
        return
      }
      if (attempt === 2 && event.type === 'snapshot') {
        if (!event.reply_to) server.send(original)
        else if (event.version === 1 && event.data.ply === 1) repeated = event.data.white_ms
      }
      // Keep the last SAN in the timeout payload, as the server does. Only
      // inject it on the browser side, after verifying the real second move.
      if (event.type === 'move.accepted' && event.version === 2) {
        const ended = JSON.stringify({ type: 'game.ended', version: 3, data: {
          ...event.data, status: 'finished', termination: 'timeout', white_ms: 0, result: '0-1',
        } })
        sendTimeout = () => client.send(ended)
      }
      client.send(raw)
    })
  })
  try {
    await signUp(page, 'First')
    await signUp(other, 'Second')
    await button(page, '10+5').click()
    await button(page, '创建房间').click()
    await other.getByLabel('输入对方分享的房间号').fill(await page.locator('.share b').innerText())
    await button(other, '加入房间').click()
    await prepare(page, other)
    await play(page, 'e2e4')
    await expect(last(other)).toHaveText('e4')
    await expect(last(page)).toHaveText('e4')
    await expect.poll(() => repeated).toBeGreaterThan(0)
    expect(repeated).toBe(accepted)
    expect(submitted).toBe(1)
    expect(await sounds(page)).toEqual([])
    await play(other, 'e7e5')
    await expect(last(page)).toHaveText('e5')
    expect(await sounds(page)).toEqual([110])
    await expect(page.locator('.move-row')).toHaveCount(1)
    sendTimeout!()
    sendTimeout!()
    await expect(page.getByRole('status')).toHaveText('对局结束，黑方获胜')
    expect(await sounds(page)).toEqual([110, 920])
  } finally {
    await other.close()
  }
})

test('room code, replacement, checkmate and private replay for each color', async ({ page, browser }, info) => {
  const other = await browser.newPage()
  try {
    await Promise.all([observeAudio(page), observeAudio(other)])
    await signUp(page, 'White')
    await signUp(other, 'Black')
    await button(page, '10+5').click()
    await button(page, '创建房间').click()
    const code = await page.locator('.share b').innerText()
    async function join() {
      await other.getByLabel('输入对方分享的房间号').fill(code)
      await button(other, '加入房间').click()
      await expect(button(other, '准备')).toBeEnabled()
    }
    await join()
    await button(other, '离开房间').click()
    await expect(button(page, '等待对手加入')).toBeVisible()
    await join()
    await prepare(page, other)
    const oldGame = page.url()
    await play(page, 'f2f5')
    await expect(page.getByRole('alert')).toContainText('不合法')
    expect(await sounds(page)).toEqual([])
    await play(page, 'f2f3')
    await play(other, 'e7e5')
    await play(page, 'g2g4')
    await play(other, 'd8h4')
    for (const who of [page, other]) {
      await expect(last(who)).toHaveText('Qh4#')
      await expect(who.getByRole('status')).toHaveText('对局结束，黑方获胜')
      const opening = who === page ? [90, 110, 90] : [110, 90, 110]
      expect(await sounds(who)).toEqual([...opening, 340, 920])
      expect(await lastSoundGap(who)).toBeGreaterThanOrEqual(59)
      await expect(entry(who)).toHaveCount(0)
      await expect(button(who, '重来一局')).toBeEnabled()
      await expect(who.getByRole('link', { name: '新对局' })).toHaveAttribute('href', '/play')
      if (who === page) {
        await who.setViewportSize({ width: 1280, height: 720 })
        await who.screenshot({ path: info.outputPath('mate-dark-1280.png'), fullPage: true })
      }
    }
    await matrix(page, true)
    await button(page, '重来一局').click()
    await expect(button(other, '接受再战')).toBeVisible()
    await other.reload()
    await expect(button(other, '接受再战')).toBeEnabled()
    expect(await sounds(other)).toEqual([])
    await other.setViewportSize({ width: 360, height: 800 })
    await other.screenshot({ path: info.outputPath('rematch-360.png'), fullPage: true })
    await button(other, '拒绝').click()
    await expect(page.getByText('对手已拒绝再战')).toBeVisible()
    await button(other, '重来一局').click()
    await expect(button(page, '接受再战')).toBeEnabled()
    await button(other, '取消邀请').click()
    await expect(page.getByText('对手已取消邀请')).toBeVisible()
    await button(page, '重来一局').click()
    await button(other, '接受再战').click()
    for (const who of [page, other]) {
      await expect(who).not.toHaveURL(oldGame)
      await expect(board(who)).toHaveClass(who === page ? /orientation-black/ : /orientation-white/)
      await expect(who.locator('.match-meta b')).toHaveText('10+5')
      await expect(clock(who, '黑方')).toHaveText('10:00')
      await expect(last(who)).toHaveCount(0)
    }
    expect(page.url()).toBe(other.url())
    const nextGame = page.url()
    await play(other, 'e2e4')
    await expect(last(page)).toHaveText('e4')
    expect(await sounds(page)).toEqual([90, 110, 90, 340, 920, 110])
    await button(other, '棋子音效').click()
    await other.getByRole('switch', { name: '启用音效' }).click()
    await button(other, '完成').click()
    await play(page, 'd7d5')
    await play(other, 'e4d5')
    await play(page, 'd8d5')
    await play(other, 'f1b5')
    await expect(last(page)).toHaveText('Bb5+')
    expect(await sounds(page)).toEqual([90, 110, 90, 340, 920, 110, 90, 130, 130, 160])
    expect(await sounds(other)).toEqual([90])
    for (const who of [page, other]) {
      await who.goto(oldGame)
      await expect(who.getByRole('link', { name: '进入再战' })).toHaveAttribute('href', new URL(nextGame).pathname)
      await who.getByRole('link', { name: '复盘', exact: true }).click()
      await expect(button(who, 'Qh4#')).toBeVisible()
      await expect(who.getByText(who === page ? /本人执白/ : /本人执黑/)).toBeVisible()
      await button(who, '翻转棋盘').click()
      await button(who, 'e5').click()
      expect(await sounds(who)).toEqual(who === page ? [110] : [])
    }
    await page.goto(oldGame)
    await page.getByRole('link', { name: '新对局' }).click()
    await expect(button(page, '创建房间')).toBeEnabled()
  } finally {
    await other.close()
  }
})
