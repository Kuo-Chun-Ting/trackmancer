import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { vocalFile } from './vocalFile'

const recording = '/api/recording?song=' + encodeURIComponent('二部和聲.wav')

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#edition')).toHaveText('本機版')
  await expect(page.locator('#welcome')).toBeVisible()
  await expect(page.locator('#mixer .strip')).toHaveCount(0)
})

test('test_catalog_when_searching_registered_link_then_splits_and_plays_without_file', async ({ page }) => {
  const external: string[] = []
  page.on('request', req => {
    if (/^https?:/.test(req.url()) && !req.url().startsWith('http://localhost:18765/')) external.push(req.url())
  })
  await page.locator('#search').fill('https://example.org/choir')
  await page.locator('#matches button').first().click()
  await expect(page.locator('#title')).toHaveText('二部和聲', { timeout: 30000 })
  await expect(page.locator('#mixer h3')).toHaveText(['人聲 1 · 高', '人聲 2 · 低', '伴奏與殘音'])
  await expect(page.locator('#estimate')).toBeVisible()
  const group = page.getByRole('slider', { name: '已分出的人聲' })
  await group.fill('0')
  await expect(page.locator('#vocalPercent')).toHaveText('0%')
  await expect(page.locator('#mixer output')).toHaveText(['80%', '80%', '80%'])
  await page.locator('#reset').click()
  await expect(group).toHaveValue('100')
  await page.locator('#mixer input').first().fill('0')
  await page.locator('#play').click()
  await expect.poll(async () => Number(await page.locator('#position').inputValue())).toBeGreaterThan(.1)
  await expect(page.locator('#mixer output')).toHaveText(['0%', '80%', '80%'])
  expect(external).toEqual([])
  expect(page.url()).toContain('#song=local')
})

test('test_import_when_one_full_song_then_returns_real_parts_and_recovers_from_silence', async ({ page, request }) => {
  const wav = await (await request.get(recording)).body()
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
  await page.reload()
  await expect(page.locator('#welcome')).toBeVisible()
  await expect(page.locator('#title')).toBeEmpty()
  await expect(page.locator('#mixer .strip')).toHaveCount(0)
})

async function useVocalMicrophone(page: Page, denyFirst = false): Promise<void> {
  await page.evaluate(async ({ recording, denyFirst }) => {
    const ctx = new AudioContext()
    const file = await fetch(recording)
    const source = ctx.createBufferSource()
    source.buffer = await ctx.decodeAudioData(await file.arrayBuffer())
    const destination = ctx.createMediaStreamDestination()
    source.connect(destination)
    navigator.mediaDevices.getUserMedia = async () => {
      if (denyFirst) {
        denyFirst = false
        throw new DOMException('denied', 'NotAllowedError')
      }
      await ctx.resume()
      source.start()
      Object.assign(window, { testStream: destination.stream })
      return destination.stream
    }
  }, { recording, denyFirst })
}

test('test_record_when_microphone_denied_then_can_retry_and_discard_safely', async ({ page }) => {
  await useVocalMicrophone(page, true)
  await page.locator('#import').click()
  await page.locator('#record').click()
  await expect(page.locator('#problem')).toContainText('允許使用麥克風')
  await page.locator('#record').click()
  await expect(page.locator('#recordState')).toContainText('錄音中')
  await expect(page.locator('#youtubeStart')).toBeDisabled()
  await page.locator('#discard').click()
  await expect(page.locator('#youtubeStart')).toBeEnabled()
  expect(await page.evaluate(() => (window as Window & { testStream?: MediaStream })
    .testStream?.getTracks()[0].readyState)).toBe('ended')
  await expect(page.locator('#picker')).toBeEnabled()
  await expect(page.locator('#progress')).toBeEmpty()
})

test('test_record_when_stopped_then_submits_vocals_releases_mic_and_reports_model_error', async ({ page }) => {
  // Arrange
  await useVocalMicrophone(page)
  await page.route('**/api/separate*', route =>
    route.fulfill({ status: 422, json: { detail: '無法辨識人聲。' } }))
  await page.locator('#import').click()
  await page.locator('#record').click()
  await expect(page.locator('#recordState')).toContainText('0:02')
  const request = page.waitForRequest(req => req.url().includes('/api/separate'))

  // Act
  await page.locator('#record').click()

  // Assert
  const pcm = (await request).postDataBuffer()!
  expect(pcm.byteLength).toBeGreaterThan(44100 * 4)
  expect(pcm.some(byte => byte !== 0)).toBe(true)
  expect(await page.evaluate(() => (window as Window & { testStream?: MediaStream })
    .testStream?.getTracks()[0].readyState)).toBe('ended')
  await expect(page.locator('#problem')).toContainText('無法辨識人聲')
})

test('test_sharing_when_configured_then_publish_is_enabled_after_separation', async ({ page }) => {
  // Arrange
  const body = execFileSync('.venv/bin/python', ['-m', 'tests.serve', '--sharing-page'])
  await page.route('/', route => route.fulfill({ body, contentType: 'text/html; charset=utf-8' }))
  await page.reload()
  const publish = page.getByRole('button', { name: '建立分享連結' })
  await expect(publish).toBeHidden()

  // Act
  await page.locator('#search').fill('二部和聲')
  await page.locator('#matches button').filter({ hasText: '二部和聲' }).click()

  // Assert
  await expect(page.locator('#title')).toHaveText('二部和聲', { timeout: 30000 })
  await expect(publish).toBeVisible()
  await expect(publish).toBeEnabled()
})

test('test_export_when_opened_offline_then_plays_separated_parts_without_files_or_service', async ({ page, browser }, testInfo) => {
  // Arrange
  const { pathToFileURL } = await import('node:url')
  await page.locator('#search').fill('二部和聲')
  await page.locator('#matches button').filter({ hasText: '二部和聲' }).click()
  await expect(page.locator('#title')).toHaveText('二部和聲', { timeout: 30000 })
  await expect(page.locator('#publish')).toBeHidden()

  // Act
  const download = page.waitForEvent('download')
  await page.locator('#export').click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/\.html$/i)
  const path = testInfo.outputPath('二部和聲.html')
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
    await expect(offline.locator('#title')).toHaveText('二部和聲')
    await expect(offline.locator('#edition')).toHaveText('離線練習檔')
    await expect(offline.locator('#goLocal')).toBeVisible()
    await offline.locator('#import').click()
    await offline.locator('#files').setInputFiles([vocalFile('前段.wav', 4), vocalFile('後段.wav', 4, 4)])
    await expect(offline.locator('#title')).toHaveText('我的分軌練習')
    await offline.locator('#original').click()
    await expect(offline.locator('#title')).toHaveText('二部和聲')
    await expect(offline).toHaveURL(/#song=practice$/)
    await offline.reload()
    await expect(offline.locator('#title')).toHaveText('二部和聲')
    await expect(offline.locator('#original')).toBeHidden()
    await expect(offline.locator('#kind')).toHaveText('AI 分離 · 實驗性')
    await expect(offline.locator('meta[name="trackmancer-engine"]')).toHaveCount(0)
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

test('test_clip_when_link_matches_local_video_then_separates_only_selected_samples', async ({ page, request }) => {
  // Arrange
  const blocked = await blockExternalMedia(page)
  const name = '二部和聲.wav'
  const wav = await (await request.get(recording)).body()
  await page.route('**/api/library', route => route.fulfill({
    json: [{ id: name, title: '二部和聲', link: 'https://www.youtube.com/watch?v=abc123_Z-y0' }]
  }))
  await page.reload()
  await page.locator('#search').focus()
  await expect(page.locator('#matches')).toContainText('二部和聲')

  // Act
  await page.locator('#search').fill('https://youtu.be/abc123_Z-y0?t=2&end=7')
  await page.locator('#search').press('Enter')
  await page.locator('#youtubeLocal').click()
  await expect(page.locator('#clip')).toBeVisible()
  await expect(page.locator('#clipStart')).toHaveValue('0:02')
  await expect(page.locator('#clipEnd')).toHaveValue('0:07')
  await expect(page.locator('#clipSubmit')).toBeEnabled()
  const sent = page.waitForRequest(req => new URL(req.url()).pathname === '/api/separate')
  await page.locator('#clipSubmit').click()

  // Assert
  expectPcm((await sent).postDataBuffer()!, wav, 2, 7)
  await expect(page.locator('#duration')).toHaveText('0:05', { timeout: 30000 })
  await expect(page.locator('#mixer .strip')).toHaveCount(3)
  expect(blocked).toEqual([])
})

test('test_clip_when_previewing_and_importing_whole_song_then_failed_split_can_retry', async ({ page, request }) => {
  // Arrange
  const blocked = await blockExternalMedia(page)
  const wav = await (await request.get(recording)).body()
  await page.route('https://www.youtube-nocookie.com/embed/**', route =>
    route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<p>測試影片</p>' }))
  await page.route('**/api/separate*', route =>
    route.fulfill({ status: 422, json: { detail: '這次無法分離，請重試。' } }))

  // Act
  await page.locator('#search').fill('https://www.youtube.com/watch?v=ZYXwvUtSrQ0')
  await page.locator('#search').press('Enter')
  await page.locator('#youtubeLocal').click()
  await page.locator('#clipFile').setInputFiles({ name: '演出.wav', mimeType: 'audio/wav', buffer: wav })
  await expect(page.locator('#clipSubmit')).toBeEnabled()
  await page.locator('#clipPart').click()
  await page.locator('#clipStart').fill('1.5')
  await page.locator('#clipEnd').fill('5.5')
  await page.locator('#showVideo').click()
  await expect(page.locator('#clip iframe')).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/ZYXwvUtSrQ0?start=1&end=6')
  await page.locator('#clipWhole').click()
  await expect(page.locator('#clip iframe')).toHaveCount(0)
  await page.locator('#showVideo').click()
  await expect(page.locator('#clip iframe')).toHaveAttribute('referrerpolicy', 'origin')
  await expect(page.frameLocator('#clip iframe').getByText('測試影片')).toBeVisible()
  const sent = page.waitForRequest(req => new URL(req.url()).pathname === '/api/separate')
  await page.locator('#clipSubmit').click()

  // Assert
  expectPcm((await sent).postDataBuffer()!, wav, 0, 8)
  await expect(page.locator('#problem')).toHaveText('這次無法分離，請重試。')
  await expect(page.locator('#clip iframe')).toHaveCount(0)
  await expect(page.locator('#welcome')).toBeVisible()
  await expect(page.locator('#title')).toBeEmpty()
  await expect(page.locator('#clipSubmit')).toBeEnabled()
  expect(blocked).toEqual([])
})

async function blockExternalMedia(page: Page): Promise<string[]> {
  const blocked: string[] = []
  const local = new URL(page.url()).origin
  await page.route(url => /^https?:$/.test(url.protocol) && url.origin !== local, route => {
    blocked.push(route.request().url())
    return route.abort()
  })
  await page.route('https://www.youtube.com/iframe_api', route => route.fulfill({
    contentType: 'application/javascript', body: 'window.onYouTubeIframeAPIReady()'
  }))
  await page.exposeFunction('reportTabCapture', () => { blocked.push('getDisplayMedia') })
  function preventCapture(): void {
    navigator.mediaDevices.getDisplayMedia = async () => {
      await (window as Window & { reportTabCapture?: () => Promise<void> }).reportTabCapture?.()
      throw new DOMException('Unexpected capture', 'NotAllowedError')
    }
  }
  await page.addInitScript(preventCapture)
  await page.evaluate(preventCapture)
  return blocked
}

function expectPcm(actual: Buffer, wav: Buffer, start: number, end: number): void {
  // The catalogue fixture is a stereo 44.1 kHz Int16 WAV with a 44-byte header.
  const bytesPerSecond = 44100 * 2 * 2
  const expected = wav.subarray(44 + start * bytesPerSecond, 44 + end * bytesPerSecond)
  expect(actual.length).toBe((end - start) * bytesPerSecond)
  let maxError = 0
  for (let i = 0; i < actual.length; i += 2) {
    maxError = Math.max(maxError, Math.abs(actual.readInt16LE(i) - expected.readInt16LE(i)))
  }
  expect(maxError).toBeLessThanOrEqual(1)
}

test('test_clip_when_recording_then_stops_at_duration_and_sends_live_audio_once', async ({ page }) => {
  // Arrange
  const blocked = await blockExternalMedia(page)
  await useVocalMicrophone(page)
  const requests: number[] = []
  page.on('request', req => {
    if (new URL(req.url()).pathname === '/api/separate') requests.push(req.postDataBuffer()!.length)
  })
  await page.locator('#search').fill('https://youtu.be/abc123_Z-y0?t=40&end=44')
  await page.locator('#search').press('Enter')
  await page.locator('#youtubeLocal').click()

  // Act
  await page.locator('#record').click()
  await expect(page.locator('#clipStart')).toBeDisabled()
  await expect(page.locator('#recordState')).toContainText('/ 0:04')

  // Assert
  await expect.poll(() => requests, { timeout: 8000 }).toEqual([44100 * 4 * 4])
  expect(await page.evaluate(() => (window as Window & { testStream?: MediaStream })
    .testStream?.getTracks()[0].readyState)).toBe('ended')
  await expect(page.locator('#duration')).toHaveText('0:04', { timeout: 30000 })
  await expect(page.locator('#mixer .strip')).toHaveCount(3)
  expect(requests).toHaveLength(1)
  expect(blocked).toEqual([])
})

test('test_clip_when_remembering_a_file_then_reuses_only_with_consent_and_can_forget', async ({ page, request }) => {
  // Arrange
  const blocked = await blockExternalMedia(page)
  const wav = await (await request.get(recording)).body()
  const file = { name: '演出.wav', mimeType: 'audio/wav', buffer: wav }
  const open = async (link: string): Promise<void> => {
    await page.reload()
    await page.locator('#search').fill(link)
    await page.locator('#search').press('Enter')
    await page.locator('#youtubeLocal').click()
    await expect(page.locator('#clip')).toBeVisible()
    await expect(page.locator('#record')).toBeEnabled()
  }
  const link = 'https://youtu.be/ZYXwvUtSrQ0'
  await open(link)
  await page.locator('#clipFile').setInputFiles(file)
  await expect(page.locator('#rememberClip')).toBeVisible()

  // Act
  await open(link)
  await expect(page.locator('#clipName')).toBeEmpty()
  await page.locator('#clipFile').setInputFiles(file)
  await page.locator('#rememberClip').click()
  await expect(page.locator('#savedStatus')).toContainText('自動載入')
  await open('https://youtu.be/abc123_Z-y0')
  await expect(page.locator('#clipName')).toBeEmpty()
  await open('https://youtu.be/ZYXwvUtSrQ0?t=5')
  await expect(page.locator('#clipEnd')).toHaveValue('0:08')
  await open('https://www.youtube.com/watch?v=ZYXwvUtSrQ0&t=2&end=4')

  // Assert
  await expect(page.locator('#clipName')).toContainText(file.name)
  await expect(page.locator('#clipLength')).toHaveText('共 0:02')
  await page.locator('#rememberClip').click()
  await expect(page.locator('#savedStatus')).toContainText('已移除')
  await open(link)
  await expect(page.locator('#clipName')).toBeEmpty()
  expect(blocked).toEqual([])
})

test('test_clip_when_cancelled_during_analysis_then_drops_result_and_resets_dialog', async ({ page, request }) => {
  // Arrange
  const wav = await (await request.get(recording)).body()
  let release!: () => void
  const wait = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/separate*', async route => {
    await wait
    await route.fulfill({ status: 422, json: { detail: '已過期' } })
  })
  await page.locator('#import').click()
  await page.locator('#trimLocal').click()
  await page.locator('#clipFile').setInputFiles({ name: '重唱.wav', mimeType: 'audio/wav', buffer: wav })
  await page.locator('#clipPart').click()
  const sent = page.waitForRequest(req => req.url().includes('/api/separate'))

  // Act
  await page.locator('#clipSubmit').click()
  await sent
  await page.locator('#cancel').click()
  release()
  await page.locator('#import').click()

  // Assert
  await expect(page.locator('#libTitle')).toHaveText('加入歌曲')
  await expect(page.locator('#picker')).toBeEnabled()
  await expect(page.locator('#problem')).toBeEmpty()
  await expect(page.locator('#clip')).toBeHidden()
  await expect(page.locator('#welcome')).toBeVisible()
  await expect(page.locator('#title')).toBeEmpty()
})


test('test_import_when_vocals_are_combined_then_two_tracks_mix_and_export_offline', async ({ page, browser }, info) => {
  // Arrange. Combine real separated voices to simulate a single vocal estimate.
  const { pathToFileURL } = await import('node:url')
  await page.route('**/api/separate*', async route => {
    const response = await route.fetch()
    const count = Number(response.headers()['x-parts'])
    const samples = new Float32Array(Uint8Array.from(await response.body()).buffer)
    const frames = samples.length / count
    const pair = samples.slice(-2 * frames)
    for (let i = 0; i < samples.length - pair.length; i++) pair[i % frames] += samples[i]
    await route.fulfill({ body: Buffer.from(pair.buffer), headers: { 'X-Parts': '2' } })
  })
  await page.locator('#search').fill('二部和聲')
  await page.locator('#matches button').filter({ hasText: '二部和聲' }).click()
  const names = ['已分出的人聲', '伴奏與殘音']
  await expect(page.locator('#mixer h3')).toHaveText(names, { timeout: 30000 })
  await expect(page.locator('#vocalGroup')).toBeHidden()

  // Act
  await page.locator('#mixer input').first().fill('0')
  await expect(page.locator('#mixer output')).toHaveText(['0%', '80%'])
  const download = page.waitForEvent('download')
  await page.locator('#export').click()
  const path = info.outputPath('two-tracks.html')
  await (await download).saveAs(path)
  const offline = await browser.newPage({ offline: true })
  try {
    await offline.goto(pathToFileURL(path).href)
    // Assert
    await expect(offline.locator('#mixer h3')).toHaveText(names)
    await offline.locator('#mixer input').last().fill('0')
    await expect(offline.locator('#mixer output')).toHaveText(['80%', '0%'])
    await offline.locator('#play').click()
    await expect.poll(async () => Number(await offline.locator('#position').inputValue())).toBeGreaterThan(.1)
  } finally {
    await offline.close()
  }
})
