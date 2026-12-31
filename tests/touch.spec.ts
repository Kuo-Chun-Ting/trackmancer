import { expect, test } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { vocalTracks } from './vocalFile'

test('test_mixer_when_two_fingers_slide_then_both_parts_change_during_playback', async ({ page }) => {
  // Arrange
  await page.goto(pathToFileURL(resolve('.test-dist/index.html')).href)
  await page.locator('#import').tap()
  await page.locator('#files').setInputFiles(vocalTracks())
  await expect(page.locator('#library')).toBeHidden()
  await expect(page.locator('#mixer input')).toHaveCount(4)
  await page.locator('#play').tap()
  await expect(page.locator('#play')).toHaveAttribute('aria-label', '暫停')
  const cdp = await page.context().newCDPSession(page)
  const boxes = await page.locator('#mixer input').evaluateAll(inputs =>
    inputs.map(input => input.getBoundingClientRect())
  )
  function finger(id: number, value: number): { id: number; x: number; y: number } {
    const { x, y, width, height } = boxes[id]
    return { id, x: x + 10 + value * (width - 20), y: y + height / 2 }
  }

  // Act
  const first = finger(0, 0.8)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [first] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [first, finger(1, 0.8)] })
  for (const [top, bottom] of [[0.6, 0.5], [0.3, 0]]) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove', touchPoints: [finger(0, top), finger(1, bottom)]
    })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })

  // Assert
  await expect(page.locator('#mixer output')).toHaveText(['30%', '0%', '80%', '80%'])
  await expect(page.locator('#play')).toHaveAttribute('aria-label', '暫停')
})
