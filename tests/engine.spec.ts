import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#title')).toHaveText('晨光暖聲練習')
})

test('test_catalog_when_searching_registered_link_then_splits_and_plays_without_file', async ({ page }) => {
  const external: string[] = []
  page.on('request', req => {
    if (/^https?:/.test(req.url()) && !req.url().startsWith('http://127.0.0.1:18765/')) external.push(req.url())
  })
  await page.locator('#search').fill('https://example.org/choir')
  await page.locator('#matches button').first().click()
  await expect(page.locator('#title')).toHaveText('雙部滑音', { timeout: 30000 })
  await expect(page.locator('#mixer h3')).toHaveText(['人聲 1 · 高', '人聲 2 · 低', '伴奏與殘音'])
  await expect(page.locator('#estimate')).toBeVisible()
  await page.locator('#mixer input').first().fill('0')
  await page.locator('#play').click()
  await expect.poll(async () => Number(await page.locator('#position').inputValue())).toBeGreaterThan(.1)
  await expect(page.locator('#mixer output')).toHaveText(['0%', '80%', '80%'])
  expect(external).toEqual([])
  expect(page.url()).toContain('#song=local')
})

test('test_import_when_one_full_song_then_returns_real_parts_and_recovers_from_silence', async ({ page, request }) => {
  const wav = await (await request.get('/api/recording?song=' + encodeURIComponent('雙部滑音.wav'))).body()
  const file = { name: '一首歌.wav', mimeType: 'audio/wav', buffer: wav }
  await page.locator('#import').click()
  await page.locator('#files').setInputFiles(file)
  await expect(page.locator('#title')).toHaveText('一首歌', { timeout: 30000 })
  await expect(page.locator('.strip')).toHaveCount(3)
  await page.locator('.solo').first().click()
  await page.locator('#import').click()
  await page.locator('#files').setInputFiles({ ...file, buffer: Buffer.from(wav).fill(0,44) })
  await expect(page.locator('#problem')).toContainText('音量太低')
  await page.locator('#library .close').click()
  await expect(page.locator('#title')).toHaveText('一首歌')
  await expect(page.locator('.solo').first()).toHaveAttribute('aria-pressed','true')
})

test('test_record_when_microphone_denied_then_can_retry_and_discard_safely', async ({ page }) => {
  await page.evaluate(() => {
    let calls = 0
    navigator.mediaDevices.getUserMedia = async () => {
      if (!calls++) throw new DOMException('denied', 'NotAllowedError')
      const destination = new AudioContext().createMediaStreamDestination()
      Object.assign(window, { testStream: destination.stream })
      return destination.stream
    }
  })
  await page.locator('#import').click()
  await page.locator('#record').click()
  await expect(page.locator('#problem')).toContainText('允許使用麥克風')
  await page.locator('#record').click()
  await expect(page.locator('#recordState')).toContainText('錄音中')
  await page.locator('#discard').click()
  expect(await page.evaluate(() => (window as Window & { testStream?: MediaStream })
    .testStream?.getTracks()[0].readyState)).toBe('ended')
  await expect(page.locator('#picker')).toBeEnabled()
  await expect(page.locator('#progress')).toBeEmpty()
})

test('test_record_when_stopped_then_analyzes_captured_audio_and_releases_mic', async ({ page }) => {
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext()
      const destination = ctx.createMediaStreamDestination()
      const osc = ctx.createOscillator()
      osc.connect(destination)
      osc.start()
      await ctx.resume()
      Object.assign(window, { testStream: destination.stream })
      return destination.stream
    }
  })
  await page.locator('#import').click()
  await page.locator('#record').click()
  await expect(page.locator('#recordState')).toContainText('0:02')
  const request = page.waitForRequest(req => req.url().includes('/api/separate'))
  await page.locator('#record').click()
  expect((await request).postDataBuffer()!.byteLength).toBeGreaterThan(44100 * 4)
  expect(await page.evaluate(() => (window as Window & { testStream?: MediaStream })
    .testStream?.getTracks()[0].readyState)).toBe('ended')
  await expect(page.locator('#problem')).toContainText('兩個聲部', { timeout: 15000 })
})

test('test_export_when_opened_offline_then_plays_separated_parts_without_files_or_service', async ({ page, browser }, testInfo) => {
  // Arrange
  const { pathToFileURL } = await import('node:url')
  await page.locator('#search').fill('雙部滑音')
  await page.locator('#matches button').filter({ hasText: '雙部滑音' }).click()
  await expect(page.locator('#title')).toHaveText('雙部滑音', { timeout: 30000 })
  await expect(page.locator('#publish')).toBeHidden()

  // Act
  const download = page.waitForEvent('download')
  await page.locator('#export').click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/\.html$/i)
  const path = testInfo.outputPath('雙部滑音.html')
  await file.saveAs(path)
  const offline = await browser.newPage({ offline: true })
  const requests: string[] = []
  try {
    await offline.route(/^https?:/, route => {
      requests.push(route.request().url())
      return route.abort()
    })
    await offline.goto(pathToFileURL(path).href)

    // Assert
    await expect(offline.locator('#title')).toHaveText('雙部滑音')
    await expect(offline.locator('#kind')).toHaveText('AI 分離 · 實驗性')
    await expect(offline.locator('meta[name="fadermancer-engine"]')).toHaveCount(0)
    await expect(offline.locator('#export')).toBeHidden()
    const solo = offline.locator('#mixer .solo').first()
    await solo.click()
    await expect(solo).toHaveAttribute('aria-pressed', 'true')
    await offline.locator('#mixer input').nth(1).fill('0')
    await expect(offline.locator('#mixer output')).toHaveText(['80%', '0%', '80%'])
    await offline.locator('#play').click()
    await expect.poll(async () => Number(await offline.locator('#position').inputValue())).toBeGreaterThan(.1)
    expect(requests).toEqual([])
  } finally {
    await offline.close()
  }
})
