import { expect, test } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

// Use an authorized local recording with overlapping vocal parts, never a generated fallback.
const vocals = process.env.VOCAL_HARMONY_WAV ?? resolve('tests/fixtures/voices/mix.wav')
declare function unexpectedCapture(): Promise<void>

test.beforeEach(async ({ context, baseURL }) => {
  if (baseURL !== 'http://localhost:18765') throw new Error('請使用獨立的測試練習室。')
  await context.route(/^https?:/, route => {
    const url = route.request().url()
    if (url === 'https://www.youtube.com/iframe_api') {
      return route.fulfill({ path: 'tests/fixtures/youtubePlayer.js', contentType: 'application/javascript' })
    }
    if (url === baseURL + '/clip-check.webm') return route.fulfill({ path: vocals, contentType: 'audio/wav' })
    if (new URL(url).origin === baseURL) return route.continue()
    return route.abort()
  })
})

test('test_studio_when_pasting_radio_link_then_open_button_and_enter_keep_video', async ({ page }) => {
  // Arrange
  const url = 'https://www.youtube.com/watch?v=_VxLOj3TB5k&list=RD_VxLOj3TB5k&start_radio=1'
  await page.goto('/')
  const search = page.locator('#search')
  const timeline = page.locator('.clip-editor .timeline')

  // Act & Assert
  await search.fill(url)
  await page.locator('#startVideo').click()
  await expect(timeline).toBeVisible()
  await page.locator('.clip-back').click()
  await search.fill(`[${url}](${url})`)
  await search.press('Enter')
  await expect(timeline).toBeVisible()
  await page.locator('.clip-back').click()
  await search.fill(url + '&t=2&end=7')
  await page.locator('#import').click()
  await page.locator('#youtubeStart').click()
  await expect(page.locator('[data-time=start]')).toHaveValue('00:02')
  await expect(page.locator('[data-time=end]')).toHaveValue('00:07')
})

test('test_studio_when_opening_offline_selection_then_loads_once_without_recording', async ({ page, context, baseURL }) => {
  // Arrange
  let captures = 0
  await context.exposeFunction('unexpectedCapture', () => { captures++ })
  await context.addInitScript(() => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      await unexpectedCapture()
      throw new Error('未操作錄音鍵')
    }
  })
  await page.goto(pathToFileURL(resolve('.test-dist/index.html')).href)
  await expect(page.locator('#edition')).toHaveText('離線練習檔')
  // Override only the test document's local destination before the app builds the selection link.
  const studio = baseURL + '/'
  await page.locator('#goLocal').evaluate((link, url) => link.setAttribute('href', url), studio)
  await page.locator('#search').fill('https://youtu.be/abc123_Z-y0?t=2&end=7&si=private')
  await page.locator('#search').press('Enter')
  const link = page.locator('#clipStudio')
  await expect(link).toHaveAttribute('href', studio + '#youtube=abc123_Z-y0&start=2&end=7')

  // Act
  const next = context.waitForEvent('page')
  await link.click()
  const local = await next

  // Assert
  await expect(local.locator('#edition')).toHaveText('本機版')
  await expect(local.locator('[data-time=start]')).toHaveValue('00:02')
  await expect(local.locator('[data-time=end]')).toHaveValue('00:07')
  await expect(local.locator('.player-host video')).toHaveJSProperty('paused', true)
  await expect(local).toHaveURL(studio)
  await local.reload()
  await expect(local.locator('#library')).toBeHidden()
  await local.locator('#startVideo').click()
  await expect(local.getByRole('textbox', { name: '貼上 YouTube 連結', exact: true })).toBeFocused()
  await local.locator('.clip-back').click()
  await expect(local.locator('#library')).toBeHidden()
  expect(captures).toBe(0)
})

test('test_studio_when_importing_vocals_then_can_mix_and_reload_cleanly', async ({ page }) => {
  // Arrange
  test.setTimeout(60000)
  await page.goto('/')
  await expect(page.locator('#welcome')).toBeVisible()
  await page.locator('#search').focus()
  await expect(page.locator('#matches')).not.toContainText('合成導唱')

  // Act
  const chooser = page.waitForEvent('filechooser')
  await page.locator('#startSong').click()
  await (await chooser).setFiles(vocals)
  await expect(page.locator('#mixer .strip')).toHaveCount(3, { timeout: 45000 })
  await page.keyboard.press('Space')
  await expect.poll(async () => Number(await page.locator('#position').inputValue())).toBeGreaterThan(.1)
  await page.locator('#mixer input').nth(1).fill('0')
  await expect(page.locator('#mixer output')).toHaveText(['80%', '0%', '80%'])
  await page.reload()

  // Assert
  await expect(page.locator('#welcome')).toBeVisible()
  await expect(page.locator('#title')).toBeEmpty()
  await expect(page.locator('#mixer .strip')).toHaveCount(0)
})
