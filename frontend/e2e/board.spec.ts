import { expect, test, type Page } from '@playwright/test'
import { lastSoundGap, observeAudio, sounds } from './moveAudio'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const status = (page: Page) => page.getByRole('status')
const selected = (page: Page) => page.locator('[aria-current="step"]')

// Measure rendered pieces relative to the visible board, independently of app state.
async function piece(page: Page, square: string, expected: string | null) {
  await expect.poll(() => page.locator('cg-board').evaluate((board, square) => {
    const rect = board.getBoundingClientRect()
    const flipped = !!board.closest('.orientation-black')
    for (const el of board.querySelectorAll('piece:not(.fading)')) {
      const box = el.getBoundingClientRect()
      const file = Math.round(8 * (box.x - rect.x) / rect.width)
      const rank = Math.round(8 * (box.y - rect.y) / rect.height)
      const key = 'abcdefgh'[flipped ? 7 - file : file] + (flipped ? rank + 1 : 8 - rank)
      if (key === square) return el.className.split(' ').slice(0, 2).join(' ')
    }
    return null
  }, square)).toBe(expected)
}

async function point(page: Page, square: string) {
  const board = page.locator('cg-board')
  await board.scrollIntoViewIfNeeded()
  const box = (await board.boundingBox())!
  const flipped = await page.locator('.orientation-black').count() > 0
  const file = 'abcdefgh'.indexOf(square[0])
  const rank = Number(square[1]) - 1
  return {
    x: box.x + (0.5 + (flipped ? 7 - file : file)) * box.width / 8,
    y: box.y + (0.5 + (flipped ? rank : 7 - rank)) * box.height / 8,
  }
}

async function play(page: Page, from: string, to: string, touch = false) {
  for (const square of [from, to]) {
    const { x, y } = await point(page, square)
    if (touch) await page.touchscreen.tap(x, y)
    else await page.mouse.click(x, y)
  }
}

test('castling, list jumps, playback and board orientation keep the same ply and side', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: '棋盘' }).click()
  await expect(selected(page)).toHaveText('O-O')
  await piece(page, 'g1', 'white king')
  await piece(page, 'f1', 'white rook')
  // Chessground hides unused highlight elements and reuses them on later moves.
  const highlights = page.locator('square.last-move:visible')
  await expect(highlights).toHaveCount(2)
  await button(page, '翻转棋盘').click()
  await expect(page.locator('.orientation-black')).toBeVisible()
  await expect(status(page)).toContainText('轮到黑方')
  await piece(page, 'g1', 'white king')
  await page.keyboard.press('ArrowLeft')
  await expect(selected(page)).toHaveText('Nf6')
  await piece(page, 'e1', 'white king')
  await piece(page, 'h1', 'white rook')
  await expect(status(page)).toContainText('轮到白方')
  await play(page, 'e1', 'g1')
  await expect(selected(page)).toHaveText('O-O')
  await button(page, 'e4').click()
  await expect(selected(page)).toHaveText('e4')
  await page.keyboard.press('Home')
  await expect(highlights).toHaveCount(0)
  await piece(page, 'e2', 'white pawn')
  await piece(page, 'e1', 'white king')
  await expect(button(page, '上一步')).toBeDisabled()
  await page.keyboard.press('ArrowRight')
  await expect(selected(page)).toHaveText('e4')
  await page.keyboard.press('End')
  await expect(button(page, '下一步')).toBeDisabled()
  await button(page, '自动回放').click()
  await expect(selected(page)).toHaveText('e4')
  await button(page, '暂停回放').click()
  await expect(button(page, '自动回放')).toBeVisible()
})

test('en passant restores both pawns on rewind and removes the bypassed pawn again', async ({ page }) => {
  await page.goto('/board')
  await button(page, '吃过路兵').click()
  await expect(selected(page)).toHaveText('exd6')
  await piece(page, 'd6', 'white pawn')
  await piece(page, 'd5', null)
  await button(page, '上一步').click()
  await piece(page, 'e5', 'white pawn')
  await piece(page, 'd5', 'black pawn')
  await button(page, '下一步').click()
  await piece(page, 'd5', null)
  await button(page, '回到起点').click()
  await expect(status(page)).toContainText('起始局面')
  await button(page, '跳到末步').click()
  await piece(page, 'd6', 'white pawn')
})

test('touch promotion can be cancelled, changed to a knight and replayed', async ({ browser }, info) => {
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 390, height: 844 } })
  try {
    await page.goto('/board')
    await button(page, '兵升变').tap()
    await expect(selected(page)).toHaveText('bxa8=Q')
    await piece(page, 'a8', 'white queen')
    await button(page, '上一步').tap()
    await piece(page, 'b7', 'white pawn')
    await piece(page, 'a8', 'black rook')
    await play(page, 'b7', 'a8', true)
    await expect(page.getByRole('dialog')).toBeVisible()
    await piece(page, 'b7', 'white pawn')
    await piece(page, 'a8', 'black rook')
    await page.screenshot({ path: info.outputPath('promotion-390.png') })
    await button(page, '取消').tap()
    await piece(page, 'b7', 'white pawn')
    await play(page, 'b7', 'a8', true)
    await button(page, '马').tap()
    await expect(selected(page)).toHaveText('bxa8=N')
    await button(page, '上一步').tap()
    await button(page, '下一步').tap()
    await piece(page, 'a8', 'white knight')
    await expect(status(page)).toContainText('轮到黑方')
  } finally {
    await page.close()
  }
})

test('free play handles drag, rejection, failed validation, retry and changing a line', async ({ page }) => {
  await page.goto('/board')
  await button(page, '新棋局').click()
  await expect(status(page)).toContainText('起始局面')
  const field = page.getByLabel('输入着法坐标')
  await field.fill('e7e5')
  await field.press('Enter')
  await expect(page.getByRole('alert')).toContainText('轮到白方')
  await field.fill('e2e5')
  await field.press('Enter')
  await expect(page.getByRole('alert')).toContainText('不合法')
  await expect(selected(page)).toHaveCount(0)
  await field.clear()
  await play(page, 'e2', 'e5')
  await expect(page.getByRole('alert')).toHaveText('e2 不能走到 e5')
  await piece(page, 'e2', 'white pawn')
  const start = await point(page, 'e2')
  const end = await point(page, 'e4')
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await expect(page.locator('square.move-dest:visible')).toHaveCount(2)
  await page.mouse.move(end.x, end.y, { steps: 8 })
  await page.mouse.up()
  await expect(selected(page)).toHaveText('e4')
  await page.route('**/api/v1/board/replay', route => route.abort(), { times: 1 })
  await play(page, 'e7', 'e5')
  await expect(page.getByRole('alert')).toContainText('暂时无法连接')
  await piece(page, 'e7', 'black pawn')
  await piece(page, 'e5', null)
  await expect(selected(page)).toHaveText('e4')
  await play(page, 'e7', 'e5')
  await expect(selected(page)).toHaveText('e5')
  await expect(page.locator('.move-row button')).toHaveCount(2)
  await field.fill('g1f3')
  await field.press('ArrowLeft')
  await expect(selected(page)).toHaveText('e5')
  await field.press('Enter')
  await expect(selected(page)).toHaveText('Nf3')
  await button(page, 'e4').click()
  await play(page, 'c7', 'c5')
  await button(page, '取消').click()
  await expect(page.locator('.move-row button')).toHaveCount(3)
  await piece(page, 'c7', 'black pawn')
  await play(page, 'c7', 'c5')
  await button(page, '确认替换').click()
  await expect(selected(page)).toHaveText('c5')
  await expect(page.locator('.move-row button')).toHaveCount(2)
})

test('sound settings preview every cue, remember mute and only sound new replay steps', async ({ page }, info) => {
  await observeAudio(page)
  await page.goto('/board')
  await button(page, '棋子音效').click()
  const dialog = page.getByRole('dialog', { name: '棋子音效' })
  await expect(dialog).toBeVisible()
  expect(await sounds(page)).toEqual([])
  await button(page, '沉稳').click()
  const volume = page.getByRole('slider', { name: '棋盘音量' })
  await volume.press('ArrowLeft')
  await expect(volume).toHaveValue('70')
  for (const name of ['自己落子', '对手落子', '吃子', '易位', '升变', '将军', '将杀', '对局结束']) {
    await button(page, name).click()
  }
  expect(await sounds(page)).toEqual([90, 90, 90, 110, 130, 175, 225, 160, 340, 920])
  await page.screenshot({ path: info.outputPath('sound-settings.png') })
  await page.setViewportSize({ width: 360, height: 800 })
  await expect(button(page, '对局结束')).toBeInViewport()
  await expect(button(page, '完成')).toBeInViewport()
  await page.screenshot({ path: info.outputPath('sound-settings-360.png') })
  await page.getByRole('switch', { name: '启用音效' }).click()
  await button(page, '完成').click()
  await page.reload()
  await button(page, '上一步').click()
  await button(page, '下一步').click()
  expect(await sounds(page)).toEqual([])
  await button(page, '棋子音效').click()
  await expect(button(page, '沉稳')).toHaveAttribute('aria-pressed', 'true')
  await expect(volume).toHaveValue('70')
  await expect(volume).toBeDisabled()
  await expect(button(page, '将杀')).toBeDisabled()
  await expect(button(page, '对局结束')).toBeDisabled()
  await page.getByRole('switch', { name: '启用音效' }).click()
  await button(page, '完成').click()
  await button(page, '上一步').click()
  await button(page, '下一步').click()
  await button(page, 'O-O').click()
  expect(await sounds(page)).toEqual([90, 175])
})

test('mate stops play and rewinding restores the last legal position', async ({ page }) => {
  await observeAudio(page)
  await page.goto('/board')
  await button(page, '新棋局').click()
  await expect(status(page)).toContainText('起始局面')
  const field = page.getByLabel('输入着法坐标')
  for (const [uci, san] of [['f2f3', 'f3'], ['e7e5', 'e5'], ['g2g4', 'g4'], ['d8h4', 'Qh4#']]) {
    await field.fill(uci)
    await field.press('Enter')
    await expect(selected(page)).toHaveText(san)
  }
  await expect(status(page)).toHaveText('对局结束，黑方获胜')
  expect(await sounds(page)).toEqual([90, 90, 90, 340, 920])
  expect(await lastSoundGap(page)).toBeGreaterThanOrEqual(59)
  await expect(field).toHaveCount(0)
  await expect(page.locator('square.check:visible')).toHaveCount(1)
  await button(page, '上一步').click()
  await expect(field).toBeEnabled()
  await expect(page.locator('square.check:visible')).toHaveCount(0)
  await expect(status(page)).toContainText('轮到黑方')
  await button(page, '下一步').click()
  await expect(status(page)).toHaveText('对局结束，黑方获胜')
  expect(await sounds(page)).toEqual([90, 90, 90, 340, 920, 90, 340])
  await button(page, '复盘').click()
  await expect(status(page)).toContainText('起始局面')
  await button(page, '跳到末步').click()
  await button(page, '新对局').click()
  await expect(button(page, '前往在线对弈')).toBeVisible()
  await button(page, '取消').click()
  await button(page, '重来一局').click()
  await button(page, '确认重开').click()
  await expect(status(page)).toContainText('起始局面')
  await expect(button(page, '下一步')).toBeDisabled()
})

test('a repetition draw rings after the final move and respects mute on a new game', async ({ page }) => {
  await observeAudio(page)
  await page.goto('/board')
  await button(page, '新棋局').click()
  const field = page.getByLabel('输入着法坐标')
  const cycle = ['g1f3', 'g8f6', 'f3g1', 'f6g8']
  for (const muted of [false, true]) {
    await expect(status(page)).toContainText('起始局面')
    if (muted) {
      await button(page, '棋子音效').click()
      await page.getByRole('switch', { name: '启用音效' }).click()
      await button(page, '完成').click()
    }
    for (const uci of [...cycle, ...cycle]) {
      await field.fill(uci)
      await field.press('Enter')
    }
    await expect(status(page)).toHaveText('对局结束，和棋')
    expect(await sounds(page)).toEqual([...Array(8).fill(90), 920])
    if (!muted) {
      expect(await lastSoundGap(page)).toBeGreaterThanOrEqual(59)
      await button(page, '重来一局').click()
      await button(page, '确认重开').click()
    }
  }
})

test('guest boards are independent and recover from a failed initial request', async ({ page, browser }) => {
  const other = await browser.newPage()
  try {
    await page.route('**/api/v1/board/replay', route => route.abort(), { times: 1 })
    await Promise.all([page.goto('/board'), other.goto('/board')])
    await expect(page.getByRole('alert')).toContainText('暂时无法连接')
    await button(page, '重新加载棋盘').click()
    await expect(selected(page)).toHaveText('O-O')
    await expect(selected(other)).toHaveText('O-O')
    await button(page, '新棋局').click()
    await expect(status(page)).toContainText('起始局面')
    await play(page, 'd2', 'd4')
    await expect(selected(page)).toHaveText('d4')
    await button(other, '翻转棋盘').click()
    await expect(selected(other)).toHaveText('O-O')
    await expect(page.locator('.orientation-white')).toBeVisible()
    await page.reload()
    await expect(selected(page)).toHaveText('O-O')
    await expect(other.locator('.orientation-black')).toBeVisible()
  } finally {
    await other.close()
  }
})

test('square board, turn and step survive themes and rotation', async ({ browser }, info) => {
  const page = await browser.newPage({ hasTouch: true, reducedMotion: 'reduce' })
  const sizes = [[1440, 900], [1280, 720], [1024, 768], [768, 1024], [390, 844], [360, 800], [375, 812], [812, 375]]
  try {
    await page.goto('/board')
    await expect(selected(page)).toHaveText('O-O')
    for (const theme of ['dark', 'light']) {
      if (theme === 'light') {
        await button(page, '翻转棋盘').tap()
        await button(page, '切换到浅色主题').tap()
      }
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height })
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
        await expect.poll(async () => {
          const board = (await page.locator('cg-board').boundingBox())!
          return board.width >= 320 && board.width <= width && Math.abs(board.width - board.height) < 1
        }).toBe(true)
        await expect(selected(page)).toHaveText('O-O')
        await expect(status(page)).toContainText('轮到黑方')
        await piece(page, 'g1', 'white king')
        if (width === 1440 || width === 360) {
          await page.screenshot({ path: info.outputPath(`board-${theme}-${width}.png`), fullPage: true })
        }
      }
    }
  } finally {
    await page.close()
  }
})
