import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { vocalFile } from './vocalFile'
import { expectChannels, expectDemo, expectSeparated, nextSeparation, openCollection, openVideo } from './studio'

const recording = '/api/recording?song=' + encodeURIComponent('二部和聲.wav')

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#edition')).toHaveText('本機版')
  await expectDemo(page)
})

test('test_catalog_when_searching_registered_link_then_splits_and_plays_without_file', async ({ page }) => {
  const external: string[] = []
  page.on('request', req => {
    if (/^https?:/.test(req.url()) && !req.url().startsWith('http://localhost:18765/')) external.push(req.url())
  })
  await openCollection(page)
  const response = nextSeparation(page)
  await page.locator('#search').fill('https://example.org/choir')
  await page.locator('#matches button').first().click()
  await expect(page.locator('#title')).toHaveText('二部和聲', { timeout: 30000 })
  const names = await expectSeparated(page, await response)
  await expect(page.locator('#estimate')).toBeVisible()
  await page.locator('#mixTools').click()
  const group = page.locator('#vocalLevel')
  await group.fill('0')
  await expect(page.locator('#vocalPercent')).toHaveText('0%')
  await expect(page.locator('#mixer output')).toHaveText(names.map(() => '80%'))
  await page.locator('#reset').click()
  await expect(group).toHaveValue('100')
  await page.keyboard.press('Escape')
  await page.locator('#mixer input').nth(1).fill('0')
  await page.locator('#play').click()
  await expect.poll(async () => Number(await page.locator('#position').inputValue())).toBeGreaterThan(.1)
  await expect(page.locator('#mixer output')).toHaveText(names.map((_, i) => i === 1 ? '0%' : '80%'))
  expect(external).toEqual([])
  expect(page.url()).toContain('#song=local')
})

test('test_import_when_one_full_song_then_returns_real_parts_and_recovers_from_silence', async ({ page, request }) => {
  const wav = await (await request.get(recording)).body()
  const file = { name: '一首歌.wav', mimeType: 'audio/wav', buffer: wav }
  await page.locator('#import').click()
  await expect(page.locator('details#fileOptions > summary')).toHaveText('進階設定')
  await expect(page.locator('#fileOptions')).toHaveJSProperty('open', false)
  await page.locator('#fileOptions > summary').click()
  await expect(page.locator('#acappella')).not.toBeChecked()
  await page.locator('#trimLocal').uncheck()
  const response = nextSeparation(page)
  await page.locator('#files').setInputFiles(file)
  await expect(page.locator('#title')).toHaveText('一首歌', { timeout: 30000 })
  await expectSeparated(page, await response)
  await page.locator('#mixTools').click()
  await page.locator('#mixPanel .solo').nth(1).click()
  await page.keyboard.press('Escape')
  await page.route('**/api/separate*', route =>
    route.fulfill({ status: 422, json: { detail: '音量太低' } }))
  await page.locator('#import').click()
  await page.locator('#files').setInputFiles(file)
  await expect(page.locator('#problem')).toContainText('音量太低')
  await page.locator('#library .close').click()
  await expect(page.locator('#title')).toHaveText('一首歌')
  await page.locator('#mixTools').click()
  await expect(page.locator('#mixPanel .solo').nth(1)).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await expectDemo(page)
})

test('test_sources_when_switching_between_youtube_and_files_then_never_requests_microphone', async ({ page }) => {
  // Arrange
  const blocked = await blockExternalMedia(page)
  // Act
  await openVideo(page, 'https://youtu.be/ZYXwvUtSrQ0')
  await page.locator('.clip-back').click()
  await expect(page.locator('#url')).toBeFocused()
  await page.locator('#files').setInputFiles(vocalFile('二部和聲.wav', 8))
  await expect(page.locator('#listenClip')).toBeEnabled()
  await page.locator('#libBack').click()

  // Assert
  await expect(page.locator('#picker')).toBeEnabled()
  await expect(page.locator('#youtubeStart')).toBeEnabled()
  await expect(page.locator('#processing')).toBeHidden()
  await expect(page.locator('#cancel')).toBeHidden()
  await expect(page.locator('#record')).toHaveCount(0)
  expect(blocked).toEqual([])
})

test('test_import_when_model_fails_then_can_retry_same_recording', async ({ page }) => {
  // Arrange
  const song = vocalFile('重唱.wav', 8)
  const requests: Buffer[] = []
  await page.route('**/api/separate*', async route => {
    requests.push(route.request().postDataBuffer()!)
    if (requests.length === 1) {
      await route.fulfill({ status: 422, json: { detail: '無法辨識人聲。' } })
    } else {
      await route.continue()
    }
  })
  await page.locator('#import').click()
  await page.locator('#files').setInputFiles(song)

  // Act
  await page.locator('#clipSubmit').click()
  await expect(page.locator('#problem')).toContainText('無法辨識人聲')
  await expect(page.locator('#clipName')).toContainText(song.name)
  await page.locator('#clipSubmit').click()

  // Assert
  await expect(page.locator('#title')).toHaveText('重唱', { timeout: 30000 })
  expect(requests).toHaveLength(2)
  expectPcm(requests[0], song.buffer, 0, 8)
  expect(requests[1].equals(requests[0])).toBe(true)
})

test('test_sharing_when_configured_then_publish_is_enabled_after_separation', async ({ page }) => {
  // Arrange
  // The standalone page contains the room model and the choir recording.
  const body = execFileSync('.venv/bin/python', ['-m', 'tests.serve', '--sharing-page'], {
    maxBuffer: 32 * 1024 * 1024
  })
  await page.route('/', route => route.fulfill({ body, contentType: 'text/html; charset=utf-8' }))
  await page.reload()
  const publish = page.getByRole('button', { name: '建立分享連結' })
  await expect(publish).toBeHidden()

  // Act
  await openCollection(page)
  await page.locator('#search').fill('二部和聲')
  await page.locator('#matches button').filter({ hasText: '二部和聲' }).click()

  // Assert
  await expect(page.locator('#title')).toHaveText('二部和聲', { timeout: 30000 })
  await page.locator('#share').click()
  await expect(publish).toBeVisible()
  await expect(publish).toBeEnabled()
})

test('test_export_when_opened_offline_then_plays_separated_parts_without_files_or_service', async ({ page, browser }, testInfo) => {
  // Arrange
  const { pathToFileURL } = await import('node:url')
  const response = nextSeparation(page)
  await openCollection(page)
  await page.locator('#search').fill('二部和聲')
  await page.locator('#matches button').filter({ hasText: '二部和聲' }).click()
  await expect(page.locator('#title')).toHaveText('二部和聲', { timeout: 30000 })
  const names = await expectSeparated(page, await response)
  await page.locator('#share').click()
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
    await offline.locator('#import').click()
    await expect(offline.locator('#goLocal')).toBeVisible()
    await offline.locator('#files').setInputFiles([vocalFile('前段.wav', 4), vocalFile('後段.wav', 4, 4)])
    await expect(offline.locator('#title')).toHaveText('我的分軌練習')
    await offline.locator('#help').click()
    await offline.locator('#original').click()
    await expect(offline.locator('#title')).toHaveText('二部和聲')
    await expect(offline).toHaveURL(/#song=practice$/)
    await offline.reload()
    await expect(offline.locator('#title')).toHaveText('二部和聲')
    await offline.locator('#help').click()
    await expect(offline.locator('#original')).toBeHidden()
    await offline.keyboard.press('Escape')
    await expect(offline.locator('#kind')).toHaveText('AI 分離')
    await expect(offline.locator('meta[name="trackmancer-engine"]')).toHaveCount(0)
    await offline.locator('#share').click()
    await expect(offline.locator('#export')).toBeHidden()
    await offline.keyboard.press('Escape')
    await offline.locator('#mixTools').click()
    const solo = offline.locator('#mixPanel .solo').nth(1)
    await solo.click()
    await expect(solo).toHaveAttribute('aria-pressed', 'true')
    await offline.keyboard.press('Escape')
    await offline.locator('#mixer input').last().fill('0')
    await expectChannels(offline, names)
    await expect(offline.locator('#mixer output')).toHaveText(names.map((_, i) => i === names.length - 1 ? '0%' : '80%'))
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
  await openCollection(page)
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
  const response = nextSeparation(page)
  const sent = page.waitForRequest(req => new URL(req.url()).pathname === '/api/separate')
  await page.locator('#clipSubmit').click()

  // Assert
  expectPcm((await sent).postDataBuffer()!, wav, 2, 7)
  await expect(page.locator('#duration')).toHaveText('0:05', { timeout: 30000 })
  await expectSeparated(page, await response)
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
  await openVideo(page, 'https://www.youtube.com/watch?v=ZYXwvUtSrQ0')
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
  await expectDemo(page)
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
  await page.exposeFunction('reportCapture', (name: string) => { blocked.push(name) })
  function preventCapture(): void {
    for (const method of ['getUserMedia', 'getDisplayMedia'] as const) {
      navigator.mediaDevices[method] = async () => {
        await (window as Window & { reportCapture?: (name: string) => Promise<void> }).reportCapture?.(method)
        throw new DOMException('Unexpected capture', 'NotAllowedError')
      }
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

test('test_clip_when_replacing_recording_then_submits_selected_range_only_once', async ({ page }) => {
  // Arrange
  const song = vocalFile('重唱.wav', 8)
  const requests: Buffer[] = []
  page.on('request', req => {
    if (new URL(req.url()).pathname === '/api/separate') requests.push(req.postDataBuffer()!)
  })
  await page.locator('#import').click()
  await page.locator('#files').setInputFiles(vocalFile('原始.wav', 7, 1))
  await expect(page.locator('#clipName')).toContainText('原始.wav')
  await page.locator('#clipFile').setInputFiles(song)
  await expect(page.locator('#clipName')).toContainText(song.name)
  await page.locator('#clipPart').click()
  await page.locator('#clipStart').fill('1')
  await page.locator('#clipEnd').fill('5')

  // Act
  const response = nextSeparation(page)
  await page.locator('#clipSubmit').click()

  // Assert
  await expect(page.locator('#duration')).toHaveText('0:04', { timeout: 30000 })
  await expectSeparated(page, await response)
  expect(requests).toHaveLength(1)
  expectPcm(requests[0], song.buffer, 1, 5)
})

test('test_clip_when_remembering_a_file_then_reuses_only_with_consent_and_can_forget', async ({ page, request }) => {
  // Arrange
  const blocked = await blockExternalMedia(page)
  const wav = await (await request.get(recording)).body()
  const file = { name: '演出.wav', mimeType: 'audio/wav', buffer: wav }
  const open = async (link: string): Promise<void> => {
    await page.reload()
    await openVideo(page, link)
    await page.locator('#youtubeLocal').click()
    await expect(page.locator('#clip')).toBeVisible()
    await expect(page.locator('#clipPicker')).toBeEnabled()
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
  await page.locator('#files').setInputFiles({ name: '重唱.wav', mimeType: 'audio/wav', buffer: wav })
  await expect(page.locator('#clipName')).toContainText('重唱.wav')
  await page.locator('#clipPart').click()
  await page.locator('#clipStart').fill('1')
  await page.locator('#clipEnd').fill('5')
  await page.locator('#localVoiceMode > summary').click()
  await page.locator('#localAcappella').check()
  await expect(page.locator('#clipSubmit')).toHaveAccessibleName('分離選段')
  const sent = page.waitForRequest(req => req.url().includes('/api/separate'))

  // Act
  await page.locator('#clipSubmit').click()
  expect(new URL((await sent).url()).searchParams.get('acappella')).toBe('true')
  await expect(page.locator('#processing')).toBeVisible()
  await expect(page.locator('#libTitle')).toHaveText('準備練習')
  await expect(page.locator('#progress')).toContainText('正在分離人聲')
  await expect(page.locator('#waitTime')).toBeHidden()
  await expect(page.locator('#cancel')).toHaveAccessibleName('取消等待')
  await page.locator('#cancel').click()
  release()
  await page.locator('#import').click()

  // Assert
  await expect(page.locator('#libTitle')).toHaveText('加入歌曲')
  await expect(page.locator('#picker')).toBeEnabled()
  await expect(page.locator('#problem')).toBeEmpty()
  await expect(page.locator('#clip')).toBeHidden()
  await expect(page.locator('#processing')).toBeHidden()
  await expect(page.locator('#cancel')).toBeHidden()
  await expectDemo(page)
  await page.locator('#fileOptions > summary').click()
  await expect(page.locator('#acappella')).not.toBeChecked()
  await page.locator('#files').setInputFiles(vocalFile('下一首.wav', 6))
  await expect(page.locator('#clipName')).toContainText('下一首.wav')
  await expect(page.locator('#localVoiceMode')).toHaveJSProperty('open', false)
  await page.locator('#localVoiceMode > summary').click()
  await expect(page.locator('#localAcappella')).not.toBeChecked()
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
  await openCollection(page)
  await page.locator('#search').fill('二部和聲')
  await page.locator('#matches button').filter({ hasText: '二部和聲' }).click()
  const names = ['伴奏與殘音', '已分出的人聲']
  await expect(page.locator('#title')).toHaveText('二部和聲', { timeout: 30000 })
  await expectChannels(page, names)
  await page.locator('#mixTools').click()
  await expect(page.locator('#vocalGroup')).toBeHidden()
  await page.keyboard.press('Escape')

  // Act
  await page.locator('#mixer input').last().fill('0')
  await expect(page.locator('#mixer output')).toHaveText(['80%', '0%'])
  await page.locator('#share').click()
  const download = page.waitForEvent('download')
  await page.locator('#export').click()
  const path = info.outputPath('two-tracks.html')
  await (await download).saveAs(path)
  const offline = await browser.newPage({ offline: true })
  try {
    await offline.goto(pathToFileURL(path).href)
    // Assert
    await expectChannels(offline, names)
    await offline.locator('#mixer input').first().fill('0')
    await expect(offline.locator('#mixer output')).toHaveText(['0%', '80%'])
    await offline.locator('#play').click()
    await expect.poll(async () => Number(await offline.locator('#position').inputValue())).toBeGreaterThan(.1)
  } finally {
    await offline.close()
  }
})
