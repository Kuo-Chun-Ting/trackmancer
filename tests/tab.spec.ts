import { expect, test, type Page } from '@playwright/test'
import { vocalFile, vocalWav } from './vocalFile'
import { expectSeparated, nextSeparation, openVideo } from './studio'

// The isolated test browser can share only its own test tab. No remote media loads.
test.beforeEach(async ({ page, baseURL }, testInfo) => {
  const apiOrigin = testInfo.project.metadata.apiOrigin
  const issues: string[] = []
  page.on('pageerror', e => issues.push(e.message))
  await page.route(/^https?:/, route => {
    const url = new URL(route.request().url())
    if (url.href === 'https://www.youtube.com/iframe_api') {
      return route.fulfill({ path: 'tests/fixtures/youtubePlayer.js', contentType: 'application/javascript' })
    }
    if (url.origin === 'https://www.youtube.com' && url.pathname.startsWith('/embed/')) {
      return route.fulfill({ contentType: 'text/html', body: '' })
    }
    if (url.origin === baseURL && url.pathname === '/clip-check.webm') {
      return route.fulfill({ path: 'tests/fixtures/voices/duet.webm', contentType: 'video/webm' })
    }
    if (url.pathname === '/api/separate' && url.origin === (apiOrigin ?? baseURL)) return route.continue()
    if (url.origin === baseURL && (!apiOrigin || !url.pathname.startsWith('/api/'))) return route.continue()
    issues.push(url.href)
    return route.abort()
  })
  await page.addInitScript(() => {
    const devices = navigator.mediaDevices
    const share = devices.getDisplayMedia.bind(devices)
    const tracks: MediaStreamTrack[] = []
    Object.assign(window, { tracks })
    devices.getDisplayMedia = async options => {
      const stream = await share(options)
      tracks.push(...stream.getTracks())
      return stream
    }
    devices.getUserMedia = async () => { throw Error('Unexpected microphone request') }
  })
  await page.goto('/')
  await openVideo(page, 'https://youtu.be/ZYXwvUtSrQ0')
  await expect(page.locator('.clip-editor .timeline')).toBeVisible()
  if (apiOrigin) await expect(page.locator('.clip-tip')).toContainText('上傳')
  else await expect(page.locator('.clip-tip')).not.toContainText('上傳')
  failures.set(page, issues)
})

const failures = new WeakMap<Page, string[]>()
test.afterEach(async ({ page }) => {
  if (failures.has(page)) expect(failures.get(page)).toEqual([])
})

async function tracks(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as Window & {tracks?: MediaStreamTrack[]}).tracks!.map(t => t.readyState))
}

async function drag(page: Page, handle: string, delta: number, cancel = false): Promise<void> {
  const box = (await page.locator('.clip-editor .timeline').boundingBox())!
  const point = (await page.locator('.clip-editor ' + handle).boundingBox())!
  const x = point.x + point.width / 2
  const y = point.y + point.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + box.width * delta / 8, y, { steps: 9 })
  if (cancel) await page.keyboard.press('Escape')
  await page.mouse.up()
}

test('test_editor_when_dragging_then_previews_seeks_moves_and_reverts_without_capture', async ({ page }) => {
  // Arrange
  const start = page.locator('[data-time=start]')
  const end = page.locator('[data-time=end]')
  const video = page.locator('.player-host video')
  const head = page.locator('.clip-editor .playhead')
  await expect(end).toHaveValue('00:08')
  // Act
  await drag(page, '[data-side=start]', 1)
  await drag(page, '[data-side=end]', -3)
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeCloseTo(5, 1)
  await drag(page, 'button.move', 1)
  await expect(start).toHaveValue('00:02')
  await expect(end).toHaveValue('00:06')
  await drag(page, '[data-side=start]', 1, true)
  await expect(start).toHaveValue('00:02')
  await page.locator('.clip-listen').click()
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(2.1)
  await page.locator('.clip-stop').click()
  await expect(head).toHaveAttribute('aria-valuenow', '2')
  await drag(page, '.playhead', 2)
  await expect(head).toHaveAttribute('aria-valuenow', '4')
  await head.press('Shift+ArrowRight')
  await expect(head).toHaveAttribute('aria-valuenow', '5')
  await head.press('ArrowDown')
  await expect(page.locator('.clip-buttons output')).toContainText('%')
  await page.locator('#videoWhole').click()
  await expect(start).toHaveValue('00:00')
  await expect(end).toHaveValue('00:08')
  await page.locator('#videoPart').click()
  // Assert
  await expect(start).toHaveValue('00:02')
  await expect(end).toHaveValue('00:06')
  expect(await tracks(page)).toEqual([])
  await expect(page.locator('#clipFile')).toBeHidden()
})

// Tab audio drift changes over a capture. Compare the same two seconds in 100 ms
// blocks, each within 100 ms of the intended position. Score silence as zero.
function similarity(pcm: Buffer, wav: Buffer, start: number): number {
  const rate = 44100
  const block = rate / 10
  let sum = 0
  for (let from = rate / 2; from < rate * 2.5; from += block) {
    let best = 0
    for (let shift = -block; shift <= block; shift += 3) {
      let dot = 0, a = 0, b = 0
      for (let f = from; f < from + block; f += 13) {
        const x = pcm.readInt16LE(4 * f)
        const y = wav.readInt16LE(44 + 4 * (start * rate + f + shift))
        a += x * x
        b += y * y
        dot += x * y
      }
      if (a && b) best = Math.max(best, dot / Math.sqrt(a * b))
    }
    sum += best
  }
  return sum / 20
}

for (const whole of [false, true]) {
  test('test_recordClip_when_' + (whole ? 'whole' : 'trimmed') + '_then_real_tab_audio_feeds_model_once', async ({ page, baseURL }, testInfo) => {
    // Arrange
    const sent: Buffer[] = []
    page.on('request', req => {
      if (new URL(req.url()).pathname === '/api/separate') sent.push(req.postDataBuffer()!)
    })
    const original = vocalWav(8)
    const duration = await page.locator('.player-host video').evaluate((v: HTMLVideoElement) => v.duration)
    if (whole) await page.locator('#videoWhole').click()
    else {
      await drag(page, '[data-side=start]', 2)
      await drag(page, '[data-side=end]', -2)
    }
    // Act
    const response = nextSeparation(page)
    await page.locator('.clip-record').click()
    await expect(page.locator('.clip-cancel')).toBeVisible()
    await expect(page.locator('.clip-buttons [role=timer]')).toBeVisible({ timeout: 9000 })
    await expect(page.locator('#processing')).toBeHidden()
    // Assert
    await expect(page.locator('#library')).toBeHidden({ timeout: 32000 })
    expect(sent).toHaveLength(1)
    expect(sent[0].length).toBe(Math.round((whole ? duration : 4) * 44100) * 4)
    const selected = similarity(sent[0], original, whole ? 0 : 2)
    const wrongRange = similarity(sent[0], original, whole ? 2 : 0)
    expect(selected).toBeGreaterThan(.65)
    expect(wrongRange).toBeLessThan(.65)
    expect(await tracks(page)).toEqual(['ended', 'ended'])
    await expect(page.locator('#title')).toHaveText(whole ? '雙部練習' : '雙部練習 · 00:02–00:06')
    await expect(page.locator('#duration')).toHaveText(whole ? '0:08' : '0:04')
    const result = await response
    expect(new URL(result.url()).origin).toBe(testInfo.project.metadata.apiOrigin ?? baseURL)
    await expectSeparated(page, result)
    await page.locator('#mixer input').nth(1).fill('0')
    await expect(page.locator('#mixer output').nth(1)).toHaveText('0%')
    await page.getByRole('button', { name: '重新選取片段' }).click()
    await expect(page.locator('[data-time=start]')).toHaveValue(whole ? '00:00' : '00:02')
    await expect(page.locator('[data-time=end]')).toHaveValue(whole ? '00:08' : '00:06')
    await page.locator('.clip-back').click()
    await expect(page.locator('#library')).toBeHidden()
    await page.locator('#import').click()
    await page.locator('#files').setInputFiles([vocalFile('前段.wav', 4), vocalFile('後段.wav', 4, 4)])
    await expect(page.locator('#kind')).toHaveText('分軌錄音')
    await expect(page.locator('#reselectClip')).toBeHidden()
    expect(sent).toHaveLength(1)
  })
}

test('test_recordClip_when_cancelled_then_releases_share_and_preserves_selection', async ({ page }) => {
  // Arrange
  const sent: string[] = []
  page.on('request', req => { if (req.url().includes('/api/separate')) sent.push(req.url()) })
  await drag(page, '[data-side=start]', 2)
  const timeline = page.locator('.clip-editor .timeline')
  const y = (await timeline.boundingBox())!.y
  // Act
  await page.locator('.clip-record').click()
  await expect(page.locator('.clip-buttons [role=timer]')).toBeVisible({ timeout: 9000 })
  await expect(page.locator('#processing')).toBeHidden()
  expect((await timeline.boundingBox())!.y).toBeCloseTo(y, 0)
  await page.keyboard.press('Escape')
  await expect(page.locator('.clip-listen')).toBeFocused()
  await page.keyboard.press('Space')
  await expect(page.locator('.clip-listen')).toHaveAccessibleName('暫停')
  // Assert
  await expect(page.locator('[data-time=start]')).toHaveValue('00:02')
  expect(await tracks(page)).toEqual(['ended', 'ended'])
  await expect(page.locator('.clip-record')).toBeEnabled()
  expect(sent).toEqual([])
})

test('test_recordClip_when_permission_denied_then_can_resume_same_preview', async ({ page }) => {
  // Arrange
  await page.evaluate(() => {
    navigator.mediaDevices.getDisplayMedia = async () => { throw new DOMException('Denied', 'NotAllowedError') }
  })
  await drag(page, '[data-side=start]', 2)
  // Act
  await page.locator('.clip-record').click()
  // Assert
  await expect(page.locator('.clip-error')).toContainText('分享目前分頁')
  await expect(page.locator('[data-time=start]')).toHaveValue('00:02')
  await page.locator('.clip-listen').click()
  await expect(page.locator('.clip-listen')).toHaveAccessibleName('暫停')
  expect(await tracks(page)).toEqual([])
})

test('test_recordClip_when_playback_stalls_then_discards_audio_and_keeps_range', async ({ page }) => {
  // Arrange
  const requests: string[] = []
  page.on('request', r => { if (r.url().includes('/api/separate')) requests.push(r.url()) })
  await drag(page, '[data-side=end]', -3)
  await page.locator('.player-host video').evaluate(v => v.setAttribute('data-stalled', ''))
  // Act
  await page.locator('.clip-record').click()
  // Assert
  await expect(page.locator('.clip-error')).toContainText('不同步')
  await expect(page.locator('[data-time=end]')).toHaveValue('00:05')
  expect(await tracks(page)).toEqual(['ended', 'ended'])
  expect(requests).toEqual([])
})

test('test_recordClip_when_model_fails_then_retries_without_another_capture', async ({ page }) => {
  // Arrange
  const sent: Buffer[] = []
  const modes: (string | null)[] = []
  await page.route('**/api/separate*', route => {
    modes.push(new URL(route.request().url()).searchParams.get('acappella'))
    sent.push(route.request().postDataBuffer()!)
    return route.fulfill({ status: 422, json: { detail: '測試分離失敗 ' + sent.length } })
  })
  const advanced = page.locator('details#videoOptions')
  await expect(advanced.locator('summary')).toHaveText('進階設定')
  await expect(advanced).toHaveJSProperty('open', false)
  await drag(page, '[data-side=end]', -6)
  // Act
  await page.locator('.clip-record').click()
  await expect(page.locator('#problem')).toHaveText('測試分離失敗 1', { timeout: 9000 })
  await expect(page.locator('#processing')).toBeHidden()
  await expect(page.locator('#retryTake')).toHaveAccessibleName('重試')
  await advanced.locator('summary').click()
  const mode = advanced.getByRole('checkbox', { name: /清唱/ })
  await expect(mode).not.toBeChecked()
  await mode.check()
  await page.locator('#retryTake').click()
  // Assert
  await expect(page.locator('#problem')).toHaveText('測試分離失敗 2')
  await expect(page.locator('[data-time=end]')).toHaveValue('00:02')
  expect(modes).toEqual(['false', 'true'])
  expect(sent).toHaveLength(2)
  expect(sent[0].equals(sent[1])).toBe(true)
  expect(await tracks(page)).toEqual(['ended', 'ended'])
})

test('test_editor_when_pasting_timestamp_then_shows_selection_and_returns_to_sources', async ({ page }) => {
  // Arrange
  await page.locator('.clip-back').click()
  await expect(page.locator('#url')).toBeVisible()
  // Act
  await page.locator('#url').fill('https://youtu.be/ZYXwvUtSrQ0?t=2&end=6')
  await page.locator('#youtubeStart').click()
  // Assert
  await expect(page.locator('[data-time=start]')).toHaveValue('00:02')
  await expect(page.locator('[data-time=end]')).toHaveValue('00:06')
  await page.locator('.clip-back').click()
  await expect(page.locator('#url')).toBeFocused()
  expect(await tracks(page)).toEqual([])
})

test('test_editor_when_opening_video_link_then_restores_range_without_recording', async ({ page }) => {
  // Arrange
  const uploads: string[] = []
  page.on('request', request => { if (request.method() === 'POST') uploads.push(request.url()) })
  // Act
  await page.goto('/#youtube=ZYXwvUtSrQ0&start=2&end=6')
  await page.reload()
  // Assert
  await expect(page.locator('[data-time=start]')).toHaveValue('00:02')
  await expect(page.locator('[data-time=end]')).toHaveValue('00:06')
  await expect(page.locator('.clip-record')).toBeEnabled()
  expect(await tracks(page)).toEqual([])
  expect(uploads).toEqual([])
})

test('test_editor_when_using_saved_file_then_keeps_range_without_uploading', async ({ page }, testInfo) => {
  // Arrange
  const uploads: string[] = []
  page.on('request', request => { if (request.method() === 'POST') uploads.push(request.url()) })
  await drag(page, '[data-side=start]', 2)
  await drag(page, '[data-side=end]', -2)
  // Act
  await page.locator('#youtubeLocal').click()
  await page.locator('#clipFile').setInputFiles(vocalFile('二部.wav', 8))
  await page.locator('#rememberClip').click()
  await expect(page.locator('#rememberClip')).toHaveText('移除此瀏覽器的副本')
  await page.reload()
  await openVideo(page, 'https://youtu.be/ZYXwvUtSrQ0?start=2&end=6')
  await expect(page.locator('.clip-editor .timeline')).toBeVisible()
  await page.locator('#youtubeLocal').click()
  // Assert
  await expect(page.locator('#clipName')).toContainText('二部.wav')
  await expect(page.locator('#clipFrom')).toHaveValue('2')
  await expect(page.locator('#clipTo')).toHaveValue('6')
  if (testInfo.project.metadata.apiOrigin) await expect(page.locator('#clipNote')).toContainText('上傳')
  await page.locator('#rememberClip').click()
  await expect(page.locator('#savedStatus')).toContainText('已移除副本')
  expect(await tracks(page)).toEqual([])
  expect(uploads).toEqual([])
})

test('test_recordClip_when_rounded_cue_changes_then_includes_actual_tail', async ({ page }) => {
  // Arrange
  await page.getByRole('button', { name: '換連結' }).click()
  await page.locator('.clip-link input').fill('https://youtu.be/RoundedCue1')
  await page.locator('.clip-link button').click()
  await expect(page.locator('[data-side=end]')).toHaveAttribute('aria-valuenow', '9')
  const duration = await page.locator('.player-host video').evaluate((v: HTMLVideoElement) => v.duration)
  await expect(page.locator('[data-side=end]')).toHaveAttribute('aria-valuenow', String(Math.ceil(duration)))
  const sent = page.waitForRequest(req => new URL(req.url()).pathname === '/api/separate', { timeout: 14000 })
  await page.route('**/api/separate*', route => route.fulfill({ status: 422, json: { detail: '錄製完成' } }))
  // Act
  await page.locator('.clip-record').click()
  // Assert
  expect((await sent).postDataBuffer()!.length).toBe(Math.round(duration * 44100) * 4)
  await expect(page.locator('#retryTake')).toBeVisible()
})

test('test_recordClip_when_silent_then_no_model_request', async ({ page }) => {
  // Arrange
  const requests: string[] = []
  page.on('request', req => { if (req.url().includes('/api/separate')) requests.push(req.url()) })
  await drag(page, '[data-side=end]', -6)
  await page.locator('.player-host video').evaluate(v => v.setAttribute('data-silent', ''))
  // Act
  await page.locator('.clip-record').click()
  // Assert
  await expect(page.locator('.clip-error')).toContainText('沒有錄到聲音', { timeout: 8000 })
  expect(await tracks(page)).toEqual(['ended', 'ended'])
  expect(requests).toEqual([])
})

test('test_editor_when_cancelling_analysis_then_returns_to_recorded_range', async ({ page }) => {
  // Arrange
  let release!: () => void
  const wait = new Promise<void>(resolve => { release = resolve })
  let requests = 0
  const sent = page.waitForRequest(req => new URL(req.url()).pathname === '/api/separate')
  await page.route('**/api/separate*', async route => {
    requests++
    await wait
    await route.continue()
  })
  await drag(page, '[data-side=end]', -6)
  const record = page.locator('.clip-record')
  await expect(record).toHaveText('錄製')
  await expect(record).toHaveAccessibleName('錄製')
  await record.click()
  const recording = page.locator('.clip-buttons [role=timer]')
  await expect(recording).toBeVisible({ timeout: 9000 })
  await expect(recording).toHaveText(/00:0[01] *\/ *00:02/)
  await expect(page.locator('#processing')).toBeHidden()
  await sent
  await expect(recording).toBeHidden()
  await expect(page.locator('#processing')).toBeVisible()
  await expect(page.locator('#processingTitle')).toHaveText('雙部練習')
  await expect(page.locator('#processingRange')).toHaveText(/00:00.*00:02/)
  await expect(page.locator('#progress')).toHaveText('處理中')
  await expect(page.locator('#cancel')).toHaveAccessibleName('取消等待')
  await expect(page.locator('#waitTime')).toHaveText('00:00')
  await expect(page.locator('#waitTime')).toHaveText(/00:0[1-9]/)
  // Act
  await page.locator('#cancel').click()
  // Assert
  await expect(page.locator('#processing')).toBeHidden()
  await expect(page.locator('#cancel')).toBeHidden()
  await expect(page.locator('#retryTake')).toBeFocused()
  await expect(page.locator('[data-time=end]')).toHaveValue('00:02')
  expect(await tracks(page)).toEqual(['ended', 'ended'])

  // Act. Resume waiting while the first request is still pending.
  const response = nextSeparation(page)
  await page.locator('#retryTake').click()
  await expect(page.locator('#processing')).toBeVisible()
  release()

  // Assert
  const result = await response
  await page.unrouteAll({ behavior: 'wait' })
  expect(result.ok()).toBe(true)
  expect(requests).toBe(1)
  await expect(page.locator('#title')).toHaveText('雙部練習 · 00:00–00:02')
  expect(await tracks(page)).toEqual(['ended', 'ended'])
})
