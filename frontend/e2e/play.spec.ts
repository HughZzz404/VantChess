import { writeFile } from 'node:fs/promises'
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

async function invite(white: Page, black: Page) {
  await signUp(white, 'White')
  await button(white, '10+5').click()
  await button(white, '创建房间').click()
  await white.locator('summary').click()
  await signUp(black, 'Black', await white.locator('code').innerText())
  await button(black, '切换到浅色主题').tap()
  await button(black, '加入房间').tap()
  await prepare(white, black)
}

const touch = { hasTouch: true, isMobile: true, viewport: { width: 360, height: 800 }, reducedMotion: 'reduce' } as const

function observeGame(page: Page) {
  const events: { type: string, version: number, server_ms: number, data: {
    fen: string, moves: { san: string }[], white_ms: number, black_ms: number, turn: string,
  } }[] = []
  page.on('websocket', ws => {
    if (!ws.url().includes('/ws/v1/games/')) return
    ws.on('framereceived', frame => {
      const event = JSON.parse(frame.payload.toString())
      if (event.data.fen) events.push(event)
    })
  })
  return events
}

test('mobile offline, missed move, recovery, rollback, late move and agreement', async ({ page, browser }, info) => {
  test.setTimeout(60000)
  const mobile = await browser.newPage(touch)
  const events = observeGame(mobile)
  let sendStale = false
  await page.routeWebSocket(/\/ws\/v1\/games\//, client => {
    const server = client.connectToServer()
    client.onMessage(raw => {
      const command = JSON.parse(raw.toString())
      if (sendStale && command.type === 'move') {
        sendStale = false
        server.send(JSON.stringify({ ...command, expected_version: 2 }))
      } else server.send(raw)
    })
  })
  try {
    await invite(page, mobile)
    await play(page, 'e2e4')
    await play(mobile, 'e7e5')
    await expect(last(page)).toHaveText('e5')
    const interrupted = Date.now()
    await mobile.context().setOffline(true)
    await expect(mobile.getByText('网络已断开')).toBeVisible()
    await expect(page.getByText('对手离线')).toBeVisible()
    await play(page, 'g1f3')
    await expect(last(page)).toHaveText('Nf3')
    await expect(last(mobile)).toHaveText('e5')
    await expect(page.getByText(/秒后可申请裁决/)).toBeVisible()
    await expect(entry(mobile)).toBeDisabled()
    const before = await clock(page, '黑方').innerText()
    await expect(clock(page, '黑方')).not.toHaveText(before)
    await expect(page.getByText(/11[0-7] 秒后可申请裁决/)).toBeVisible({ timeout: 6000 })
    await page.screenshot({ path: info.outputPath('offline.png'), fullPage: true })
    const reconnect = Date.now()
    await mobile.context().setOffline(false)
    await Promise.all([page, mobile].map(async target => {
      await expect(target.locator('.peer-state')).toHaveText('在线')
      await expect(target.locator('.live')).toHaveAttribute('data-version', '3')
      await expect(last(target)).toHaveText('Nf3')
      await expect(target.locator('.move-row')).toHaveText(['1. e4 e5', '2. Nf3 —'], { useInnerText: true })
      await expect(clock(target, '黑方')).toHaveClass(/ticking/)
      const squares = await target.locator('cg-board').evaluate((board, flipped) => {
        const rect = board.getBoundingClientRect()
        return Array.from(board.querySelectorAll('piece:not(.ghost)')).map(piece => {
          const box = piece.getBoundingClientRect()
          const x = Math.round(8 * (box.left - rect.left) / rect.width)
          const y = Math.round(8 * (box.top - rect.top) / rect.height)
          return Array.from(piece.classList).sort().join('.') + '@' + 'abcdefgh'[flipped ? 7 - x : x] + (flipped ? y + 1 : 8 - y)
        })
      }, target === mobile)
      expect(squares).toHaveLength(32)
      expect(squares).toEqual(expect.arrayContaining(['knight.white@f3', 'pawn.white@e4', 'black.pawn@e5']))
    }))
    const snap = events.filter(e => e.type === 'snapshot').at(-1)!
    expect(snap.version).toBe(3)
    expect(snap.data.turn).toBe('black')
    expect(snap.data.black_ms).toBeLessThan(events.find(e => e.version === 2)!.data.black_ms - 2500)
    expect(snap.data.moves.map(m => m.san)).toEqual(['e4', 'e5', 'Nf3'])
    expect(snap.data.fen).toContain('5N2/PPPP1PPP/RNBQKB1R b')
    const readClock = async (target: Page, side: string) => {
      const [min, sec] = (await clock(target, side).innerText()).split(':').map(Number)
      return min * 60 + sec
    }
    for (const target of [mobile, page]) {
      expect(await readClock(target, '白方')).toBe(Math.ceil(snap.data.white_ms / 1000))
      expect(Math.abs(await readClock(target, '黑方') - Math.ceil(snap.data.black_ms / 1000))).toBeLessThanOrEqual(1)
    }
    const elapsed = Date.now() - reconnect
    const log = {
      offlineMs: reconnect - interrupted, recoveryMs: elapsed, version: snap.version,
      turn: snap.data.turn, whiteMs: snap.data.white_ms, blackMs: snap.data.black_ms,
      moves: snap.data.moves.map(m => m.san),
    }
    await writeFile(info.outputPath('recovery.json'), JSON.stringify(log, null, 2) + '\n')
    expect(elapsed).toBeLessThanOrEqual(3000)
    await play(mobile, 'b8c6')
    await expect(last(page)).toHaveText('Nc6')
    await button(page, '悔棋').click()
    await expect(mobile.getByText('2. Nf3 Nc6')).toBeVisible()
    await matrix(page, true)
    await mobile.reload()
    await expect(button(mobile, '同意悔棋')).toBeEnabled()
    await mobile.screenshot({ path: info.outputPath('takeback-light-360.png'), fullPage: true })
    await page.screenshot({ path: info.outputPath('takeback-dark-1440.png'), fullPage: true })
    await button(mobile, '同意悔棋').tap()
    for (const target of [page, mobile]) {
      await expect(target.locator('.live')).toHaveAttribute('data-version', '6')
      await expect(last(target)).toHaveText('e5')
      await expect(clock(target, '白方')).toHaveClass(/ticking/)
    }
    sendStale = true
    await play(page, 'g1f3')
    await expect(page.getByRole('alert')).toContainText('局面已有变化')
    await expect(entry(page)).toBeEnabled()
    await expect(last(page)).toHaveText('e5')
    await play(page, 'd2d4')
    await expect(last(mobile)).toHaveText('d4')
    await button(mobile, '提和').tap()
    await button(page, '拒绝和棋').click()
    await button(mobile, '提和').tap()
    await button(page, '同意和棋').click()
    for (const target of [page, mobile]) {
      await expect(target.getByRole('status')).toHaveText('对局结束，和棋')
      await expect(target.getByText('协议和棋 · 1/2-1/2')).toBeVisible()
      await target.getByRole('link', { name: '复盘', exact: true }).click()
      await expect(button(target, 'd4')).toBeVisible()
      await expect(button(target, 'Nf3')).toHaveCount(0)
    }
  } finally {
    await mobile.close()
  }
})

test('explicit leave waits ten real seconds, then the online player can claim', async ({ page, browser }, info) => {
  test.setTimeout(45000)
  const mobile = await browser.newPage(touch)
  try {
    await invite(page, mobile)
    const url = page.url()
    await play(page, 'e2e4')
    await play(mobile, 'e7e5')
    await expect(last(page)).toHaveText('e5')
    await button(page, '离开').click()
    await expect(page.getByRole('dialog')).toContainText('10 秒')
    const start = Date.now()
    await button(page, '确认离开对局').click()
    await expect(page).toHaveURL(/\/play$/)
    await expect(mobile.getByText(/秒后可申请裁决/)).toBeVisible()
    await expect(button(mobile, '申请胜利')).toHaveCount(0)
    await expect(button(mobile, '申请胜利')).toBeEnabled({ timeout: 13000 })
    expect(Date.now() - start).toBeGreaterThanOrEqual(9950)
    await mobile.screenshot({ path: info.outputPath('claim-light-360.png'), fullPage: true })
    await button(mobile, '申请胜利').tap()
    await expect(mobile.getByRole('status')).toHaveText('对局结束，黑方获胜')
    await page.goto(url)
    await expect(page.getByText('离线裁决 · 0-1')).toBeVisible()
    await expect(page.locator('.live')).toHaveAttribute('data-version', '3')
    await page.screenshot({ path: info.outputPath('verdict.png'), fullPage: true })
  } finally {
    await mobile.close()
  }
})

test('opening abort and resignation require confirmation, only the finished game is saved', async ({ page, browser }) => {
  const mobile = await browser.newPage(touch)
  try {
    await invite(page, mobile)
    await button(mobile, '中止对局').tap()
    await button(mobile, '取消').tap()
    await play(page, 'e2e4')
    await expect(last(mobile)).toHaveText('e4')
    await button(mobile, '中止对局').tap()
    await button(mobile, '确认中止对局').tap()
    for (const target of [page, mobile]) {
      await expect(target.getByRole('status')).toHaveText('对局已中止，不计入战绩')
      await expect(target.getByRole('link', { name: '复盘', exact: true })).toHaveCount(0)
      await target.getByRole('link', { name: '新对局' }).click()
    }
    await button(page, '创建房间').click()
    await mobile.getByLabel('输入对方分享的房间号').fill(await page.locator('.share b').innerText())
    await button(mobile, '加入房间').tap()
    await prepare(page, mobile)
    await play(page, 'd2d4')
    await play(mobile, 'g8f6')
    await button(page, '悔棋').click()
    await button(mobile, '拒绝悔棋').tap()
    await expect(page.getByRole('button', { name: /悔棋 \d+s/ })).toBeDisabled()
    await button(page, '认输').click()
    await button(page, '确认认输').click()
    for (const target of [page, mobile]) {
      await expect(target.getByRole('status')).toHaveText('对局结束，黑方获胜')
      const games = await (await target.request.get('/api/v1/games?source=platform')).json()
      expect(games.items).toHaveLength(1)
      expect(games.items[0]).toMatchObject({ termination: 'resign', counts_for_record: true, result: '0-1' })
    }
  } finally {
    await mobile.close()
  }
})
