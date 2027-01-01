import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { expectDemo } from './studio'

test.use({ contextOptions: { reducedMotion: 'reduce' } })

test.beforeEach(async ({ page }) => {
  await page.goto(pathToFileURL(resolve('.test-dist/index.html')).href)
  await expectDemo(page)
  await expectControls(page, 'stacked')
})

async function expectControls(page: Page, layout: 'desk' | 'stacked' | 'side-by-side', voices = 2): Promise<void> {
  const mode = layout === 'desk' ? 'desk' : 'compact'
  await expect(page.locator('body')).toHaveAttribute('data-controls', mode, { timeout: 15000 })
  await expect(page.locator('.strip input.fader[aria-orientation=vertical]')).toHaveCount(voices + 1)
  await expect(page.locator('#mixer .channel')).toHaveCount(0)
  for (const id of ['level0', 'level' + voices, 'mute' + voices, 'position', 'play', 'stop', 'speed', 'markA', 'markB', 'clearLoop']) {
    await expect(page.locator('#' + id)).toBeInViewport()
  }
  if (layout === 'desk') return
  await expect.poll(async () => {
    const badge = await page.locator('#mark' + voices).boundingBox()
    const fader = await page.locator('#level0').boundingBox()
    if (!badge || !fader) return false
    return layout === 'stacked' ? badge.y + badge.height <= fader.y : badge.x + badge.width <= fader.x
  }).toBe(true)
}

test('test_mixer_when_two_fingers_slide_then_both_parts_change_during_playback', async ({ page }) => {
  // Arrange
  await page.locator('#play').tap()
  await expect(page.locator('#play')).toHaveAttribute('aria-label', '暫停')
  const cdp = await page.context().newCDPSession(page)
  const boxes = await page.locator('#level1, #level2').evaluateAll(inputs =>
    inputs.map(input => input.getBoundingClientRect())
  )
  function finger(id: number, fromTop: number): { id: number; x: number; y: number } {
    const { x, y, width, height } = boxes[id]
    return { id, x: x + width / 2, y: y + fromTop * height }
  }

  // Act
  const first = finger(0, 0.5)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [first] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [first, finger(1, 0.5)] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [finger(0, 0), finger(1, 1)] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })

  // Assert
  await expect(page.locator('#mixer output')).toHaveText(['65%', '100%', '0%'])
  await expect(page.locator('#play')).toHaveAttribute('aria-label', '暫停')
})

test('test_mixer_when_holding_and_dragging_diagonally_then_only_vertical_motion_changes_volume', async ({ page }) => {
  // Arrange
  const voice = page.locator('#level2')
  const rail = (await voice.boundingBox())!
  const cdp = await page.context().newCDPSession(page)
  const point = (x: number, y: number) => ({ x: rail.x + x * rail.width, y: rail.y + y * rail.height })
  const cap = point(.5, .27)
  const down = () => cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [cap] })
  const move = (x: number) => cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point(x, .64)] })
  const up = () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })

  // Act
  await down()
  const held = await voice.inputValue()
  await up()
  const released = await voice.inputValue()
  await down()
  await move(.82)
  const diagonal = await voice.inputValue()
  await move(.18)
  const sideways = await voice.inputValue()
  await up()

  // Assert
  expect([held, released]).toEqual(['80', '80'])
  expect(Number(diagonal)).toBeGreaterThan(20)
  expect(Number(diagonal)).toBeLessThan(40)
  expect(sideways).toBe(diagonal)
  await expect(voice).toHaveValue(diagonal)
})

test('test_studio_when_webgl_is_lost_then_keeps_the_mix_editable_until_recovery', async ({ page }) => {
  // Arrange
  const context = await page.evaluateHandle(() =>
    document.querySelector<HTMLCanvasElement>('#stage')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!
  )
  const voice = page.locator('#level1')
  await voice.press('ArrowDown')

  // Act
  await context.evaluate(extension => extension.loseContext())
  await expect(page.locator('body')).toHaveAttribute('data-controls', 'horizontal')
  await expect(voice).toHaveValue('89')
  await voice.fill('57')
  await context.evaluate(extension => extension.restoreContext())

  // Assert
  await expectControls(page, 'stacked')
  await expect(voice).toHaveValue('57')
  await page.locator('#mute1').tap()
  await expect(voice).toHaveValue('0')
})

test('test_studio_when_moving_the_camera_in_a_short_window_then_the_desk_stays_in_place', async ({ page }) => {
  // Arrange
  await page.setViewportSize({ width: 500, height: 320 })
  await expectControls(page, 'side-by-side')
  const first = page.locator('#level1')
  const rail = (await first.boundingBox())!
  const room = (await page.locator('#marks').boundingBox())!
  const camera = page.locator('#stage')
  const initialX = await camera.getAttribute('data-x')

  // Act
  await page.mouse.move(room.x + room.width / 2, room.y + room.height / 2)
  await page.mouse.down()
  await page.mouse.move(room.x + room.width * .8, room.y + room.height / 2)
  await page.mouse.up()

  // Assert
  await expect(camera).not.toHaveAttribute('data-x', initialX!)
  expect(await first.boundingBox()).toEqual(rail)
  await page.touchscreen.tap(rail.x + rail.width / 2, rail.y + rail.height - 2)
  await expect(first).toHaveValue('0')
  await page.locator('#mute1').tap()
  await expect(first).toHaveValue('90')
})

test('test_studio_when_rotating_and_resizing_then_preserves_mix_loop_and_playback', async ({ page }, info) => {
  // Arrange
  const file = info.outputPath('choir.html')
  execFileSync('.venv/bin/python', ['-m', 'tests.practice_fixture', file, '--acappella'])
  await page.goto(pathToFileURL(file).href)
  await expectControls(page, 'stacked', 4)
  const position = page.locator('#position')
  await page.locator('#level1').press('ArrowUp')
  await page.locator('#mute4').tap()
  await page.locator('#speed').selectOption('0.75')
  await position.fill('5')
  await page.locator('#markA').tap()
  await position.fill('7')
  await page.locator('#markB').tap()
  await position.fill('5.5')

  // Act
  await page.setViewportSize({ width: 500, height: 320 })
  await expectControls(page, 'side-by-side', 4)
  await page.setViewportSize({ width: 812, height: 375 })
  await expectControls(page, 'side-by-side', 4)
  await expect(position).toHaveValue('5.5')
  await page.locator('#play').tap()
  await expect.poll(async () => Number(await position.inputValue())).toBeGreaterThan(5.5)
  await page.setViewportSize({ width: 1024, height: 768 })
  await expectControls(page, 'desk', 4)

  // Assert
  await expect(page.locator('#play')).toHaveAccessibleName('暫停')
  await expect(page.locator('#speed')).toHaveValue('0.75')
  await expect(page.locator('#markA')).toHaveAccessibleName(/^A · 0:05/)
  await expect(page.locator('#markB')).toHaveAccessibleName(/^B · 0:07/)
  await expect(page.locator('#mixer output')).toHaveText(['80%', '81%', '80%', '80%', '0%'])
  await page.locator('#mute4').click()
  await expect(page.locator('#level4')).toHaveValue('80')
  await page.locator('#stop').tap()
  await expect(position).toHaveValue('5')
})
