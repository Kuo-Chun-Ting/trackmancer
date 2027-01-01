import { expect, test, type Page } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { vocalFile, vocalTracks } from './vocalFile'
import { expectChannels, expectDemo, expectMobileLayout, openCollection, openVideo } from './studio'

const html = resolve('.test-dist/index.html')
const errors = new WeakMap<Page, string[]>()

test.beforeEach(async ({ page, isMobile, browserName }) => {
  const issues: string[] = []
  errors.set(page, issues)
  page.on('pageerror', error => issues.push(error.message))
  const app = 'https://trackmancer.test/'
  await page.route(/^https?:/, async route => {
    if (isMobile && route.request().url() === app && route.request().isNavigationRequest()) {
      return route.fulfill({ path: html, contentType: 'text/html; charset=utf-8' })
    }
    issues.push(route.request().url())
    await route.abort()
  })
  await page.goto(isMobile ? app : pathToFileURL(html).href)
  await expectDemo(page)
  if (isMobile) await expectMobileLayout(page, browserName)
  else await expect(page.locator('body')).toHaveAttribute('data-controls', 'desk', { timeout: 15000 })
})

test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([])
})

async function loadVocals(page: Page): Promise<void> {
  await page.locator('#import').click()
  await page.locator('#files').setInputFiles(vocalTracks())
  await expect(page.locator('#library')).toBeHidden()
  await expect(page.locator('#mixer input')).toHaveCount(4)
}

test('test_mixer_when_playing_then_multiple_faders_solo_and_mute_are_independent', async ({ page, isMobile }) => {
  await loadVocals(page)
  const faders = page.locator('#mixer input')
  const mute = page.locator('#mixer .mute').first()
  const solo = page.locator('#mixPanel .solo').nth(1)
  if (isMobile) await page.locator('#play').tap()
  else await page.keyboard.press('Space')
  await expect.poll(() => time(page)).toBeGreaterThan(0.12)

  await faders.nth(0).fill('32')
  await faders.nth(1).press('End')
  await faders.nth(2).press('Home')
  await faders.nth(3).press('Home')
  await mute.click()
  await expect(faders.first()).toHaveValue('0')
  await mute.click()
  await expect(faders.first()).toHaveValue('32')
  await mute.click()
  await page.locator('#mixTools').click()
  if (isMobile) await solo.tap()
  else await solo.click()
  await expect(solo).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('#mixer .excluded')).toHaveCount(3)
  await solo.click()
  await expect(mute).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('#mixer output')).toHaveText(['0%', '100%', '0%', '0%'])
  const previous = await time(page)
  await page.locator('#reset').click()
  await page.keyboard.press('Escape')
  await expect.poll(() => time(page)).toBeGreaterThan(previous)
  await expect(page.locator('#mixer output')).toHaveText(Array(4).fill('80%'))
  await expect(mute).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('button', { name: '暫停' }).click()
  await expect(page.locator('#play')).toHaveAttribute('aria-label', '播放')
})

test('test_timeline_when_loop_is_set_then_repeats_and_can_exit_to_replay', async ({ page }) => {
  await loadVocals(page)
  const seek = page.locator('#position')
  await page.locator('#forward').click()
  await expect(seek).toHaveValue('5')
  await page.locator('#markA').click()
  await page.locator('#markB').click()
  await expect(page.locator('#notice')).toContainText('0.25')
  await seek.fill('5.8')
  await page.locator('#markB').click()
  await expect(seek).toHaveValue('5')
  await page.locator('#speed').selectOption('0.75')
  await page.locator('#play').click()
  await waitForPosition(page, 5.4, 5.8)
  await waitForPosition(page, 5, 5.35)
  await page.locator('#clearLoop').click()
  await expect.poll(() => time(page)).toBeGreaterThan(5.85)
  await page.locator('#back').click()
  await expect.poll(() => time(page)).toBeLessThan(3)
  await page.locator('#play').click()
  await seek.fill('7.85')
  await page.locator('#play').click()
  await expect(page.locator('#play')).toHaveAttribute('aria-label', '播放')
  await expect(seek).toHaveValue('0')
  await page.locator('#play').click()
  await expect.poll(() => time(page)).toBeGreaterThan(0.1)
})

test('test_import_when_audio_is_invalid_then_preserves_mix_and_accepts_aligned_files', async ({ page }) => {
  await loadVocals(page)
  await attachMeter(page)
  await page.locator('#mixer input').first().fill('13')
  await page.locator('#import').click()
  const first = vocalFile('和聲與中文長檔名'.repeat(5) + '.wav', 2)
  const second = vocalFile('重唱.wav', 6)
  const input = page.locator('#files')
  await page.locator('#fileOptions > summary').click()
  await page.locator('#trimLocal').uncheck()
  await input.setInputFiles(first)
  await expect(page.locator('#problem')).toContainText('2 至 4')
  await input.setInputFiles([first, { ...second, buffer: second.buffer.subarray(0, 12) }])
  await expect(page.locator('#problem')).toContainText('無法解碼')
  await expect(page.locator('#mixer input').first()).toHaveValue('13')
  await input.setInputFiles([first, second])
  await expect(page.locator('#library')).not.toBeVisible()
  await expectChannels(page, [first.name.slice(0, -4), '重唱'])
  await expect(page.locator('#duration')).toHaveText('0:06')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.locator('#play').click()
  await waitForPosition(page, 2.22, 4)
  await expect.poll(() => readPeak(page), { intervals: [20], timeout: 1500 }).toBeGreaterThan(0.02)
})

test('test_output_when_all_faders_are_zero_then_silence_is_reversible', async ({ page }) => {
  await attachMeter(page)
  await page.locator('#import').click()
  await page.locator('#files').setInputFiles(vocalTracks(2))
  await expect(page.locator('#mixer input')).toHaveCount(2)
  await page.locator('#play').click()
  await expect.poll(() => readPeak(page)).toBeGreaterThan(0.02)
  for (const slider of await page.locator('#mixer input').all()) await slider.fill('0')
  await expect.poll(() => readPeak(page)).toBeLessThanOrEqual(0.0001)
  const previous = await time(page)
  await page.locator('#mixer input').last().fill('100')
  await expect.poll(() => readPeak(page)).toBeGreaterThan(0.02)
  expect(await time(page)).toBeGreaterThan(previous)
})

test('test_import_when_changing_songs_then_vocal_recordings_start_with_fresh_controls', async ({ page }) => {
  await loadVocals(page)
  await page.locator('#speed').selectOption('0.5')
  await page.locator('#markA').click()
  await page.locator('#position').fill('2')
  await page.locator('#markB').click()
  await page.locator('#play').click()
  await expect.poll(() => time(page)).toBeGreaterThan(0.1)
  await page.locator('#import').click()
  const next = page.waitForEvent('filechooser')
  await page.locator('#picker').click()
  await (await next).setFiles(vocalTracks(3))
  await expect(page.locator('#kind')).toHaveText('分軌錄音')
  await expect(page.locator('#mixer input')).toHaveCount(3)
  await expect(page.locator('#speed')).toHaveValue('1')
  await expect(page.locator('#loop')).toHaveAttribute('aria-pressed','false')
  await expect(page.locator('#position')).toHaveValue('0')
  await page.locator('#play').click()
  await expect.poll(() => time(page)).toBeGreaterThan(0.1)
  await loadVocals(page)
  await expect(page.locator('#play')).toHaveAttribute('aria-label', '播放')
})

test('test_play_when_resume_fails_once_then_reuses_loaded_audio', async ({ page }) => {
  // Arrange
  await loadVocals(page)
  await attachMeter(page)
  await page.evaluate(() => {
    const resume = AudioContext.prototype.resume
    let calls = 0
    AudioContext.prototype.resume = function (this: AudioContext): Promise<void> {
      if (++calls === 2) return Promise.reject(new Error('Temporary interruption'))
      return resume.call(this)
    }
  })
  const play = page.locator('#play')
  await play.click()
  await waitForPosition(page, 0.1, 3)
  await play.click()
  const paused = await time(page)

  // Act
  await play.click()
  await expect(page.locator('#status.retry')).toContainText('音訊暫時中斷')
  await play.click()

  // Assert
  await waitForPosition(page, paused + 0.25, 10)
  await expect(page.locator('#status.retry')).toBeHidden()
  await expect.poll(() => readPeak(page)).toBeGreaterThan(0.02)
})

async function time(page: Page): Promise<number> {
  return Number(await page.locator('#position').inputValue())
}

async function waitForPosition(page: Page, min: number, max: number): Promise<void> {
  await page.waitForFunction(([min, max]) => {
    const t = document.querySelector<HTMLInputElement>('#position')!.valueAsNumber
    return t >= min && t < max
  }, [min, max], { timeout: 5000 })
}

declare global {
  interface Window { meter?: AnalyserNode }
}

async function attachMeter(page: Page): Promise<void> {
  await page.evaluate(() => {
    const connect = AudioNode.prototype.connect
    AudioWorkletNode.prototype.connect = function (this: AudioWorkletNode, destination: AudioNode): AudioNode {
      const meter = this.context.createAnalyser()
      meter.fftSize = 1024
      window.meter = meter
      Reflect.apply(connect, this, [meter])
      return Reflect.apply(connect, this, [destination])
    } as typeof connect
  })
}

async function readPeak(page: Page): Promise<number> {
  return page.evaluate(() => {
    if (!window.meter) return 0
    const data = new Float32Array(window.meter.fftSize)
    window.meter.getFloatTimeDomainData(data)
    return Math.max(...data.map(Math.abs))
  })
}

test('test_search_when_using_title_or_link_then_embedded_vocals_need_no_files', async ({ page }) => {
  // Arrange
  await page.locator('#import').click()
  await expect(page.locator('#collection')).toBeHidden()
  await expect(page.locator('.demoName strong')).toHaveText('不該')
  await expect(page.locator('.demoName small')).toContainText('0:14')
  await page.locator('#openSong').click()
  await expect(page.locator('#play')).toHaveAccessibleName('暫停')
  await expect.poll(() => time(page)).toBeGreaterThan(0.1)
  await page.locator('#stop').click()
  await expectDemo(page)
  const url = 'https://trackmancer.test/voices.html'
  const audio = vocalTracks(4, 4).map(file => file.buffer.toString('base64'))
  const data = JSON.stringify({ title: '重唱練習', audio, acappella: true, scale: 1 })
  const embedded = '<script type="application/json" id="practice">' + data + '</script>'
  const body = readFileSync(html, 'utf8').replace('</head>', embedded + '</head>')
  await page.route(url, route => route.fulfill({ body, contentType: 'text/html; charset=utf-8' }))
  await page.goto(url)
  await expect(page.locator('#title')).toHaveText('重唱練習')
  await loadVocals(page)

  // Act
  await openCollection(page)
  await page.locator('#search').fill('重唱')
  await expect(page.locator('#matches')).toContainText('團練歌曲')
  await page.locator('#search').press('Enter')

  // Assert
  await expect(page.locator('#title')).toHaveText('重唱練習')
  await expectChannels(page, ['其餘聲音', '人聲 1', '人聲 2', '人聲 3'])
  await expect(page.locator('#duration')).toHaveText('0:04')
  await page.locator('#mixer input').nth(1).fill('0')
  await expect(page.locator('#mixer output').nth(1)).toHaveText('0%')
  await expect(page).toHaveURL(/#song=practice$/)
  await page.reload()
  await expect(page.locator('#title')).toHaveText('重唱練習')
  await page.locator('#play').click()
  await waitForPosition(page, 0.2, 4)
  await openCollection(page)
  await page.locator('#search').fill('https://open.spotify.com/track/example')
  await expect(page.locator('#matches')).toContainText('不會從串流連結擷取音訊')
})

test('test_clip_when_offline_then_adjusts_range_and_downloads_only_selected_wav', async ({ page, isMobile }) => {
  // Arrange
  await openVideo(page, 'https://youtu.be/abc123_Z-y0?t=2&end=7&si=private')
  if (isMobile) {
    await expect(page.locator('#goLocal')).toBeHidden()
    await expect(page.locator('#clipStudio')).toBeHidden()
  } else {
    await expect(page.locator('#clipStudio')).toBeVisible()
    await expect(page.locator('#clipStudio')).toHaveAttribute('href', 'http://localhost:8765/#youtube=abc123_Z-y0&start=2&end=7')
  }
  await expect(page.locator('#clipStart')).toHaveValue('0:02')
  await page.locator('#clipFile').setInputFiles(vocalFile('練習.wav', 5))
  await expect(page.locator('#clipWarning')).toContainText('超出')
  await expect(page.locator('#clipSubmit')).toBeDisabled()

  // Act
  await page.locator('#clipEnd').fill('0:01')
  await expect(page.locator('#clipStudio')).toBeHidden()
  await expect(page.locator('#clipWarning')).toContainText('1 秒')
  await page.locator('#clipEnd').fill('0:04')
  await page.locator('#clipWhole').click()
  if (!isMobile) await expect(page.locator('#clipStudio')).toHaveAttribute('href', 'http://localhost:8765/#youtube=abc123_Z-y0')
  await expect(page.locator('#clipTimes')).toBeHidden()
  await page.locator('#clipPart').click()
  await page.locator('#clipEarlier').click()
  await expect(page.locator('#clipStart')).toHaveValue('0:00')
  await page.locator('#clipLater').click()
  await expect(page.locator('#clipEnd')).toHaveValue('0:05')
  await page.locator('#clipFrom').fill('2.5')
  await expect(page.locator('#clipSubmit')).toHaveAccessibleName('下載 WAV')
  await expect(page.locator('#localVoiceMode')).toBeHidden()
  await page.locator('#listenClip').click()
  await expect(page.locator('#listenClip')).toHaveAttribute('aria-pressed', 'true')
  const download = page.waitForEvent('download')
  await page.locator('#clipSubmit').click()

  // Assert
  const bytes = readFileSync(await (await download).path())
  expect(bytes.toString('ascii', 0, 4)).toBe('RIFF')
  expect(bytes.readUInt32LE(24)).toBe(44100)
  expect(bytes.readUInt16LE(22)).toBe(2)
  expect(bytes.length).toBe(44 + 44100 * 4 * 2.5)
  await expect(page.locator('#listenClip')).toHaveAttribute('aria-pressed', 'false')
  expect(await page.locator('#library').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.locator('#library .close').click()
  await page.locator('#import').click()
  await page.locator('#files').setInputFiles(vocalFile('換歌.wav', 4))
  await expect(page.locator('#videoTools')).toBeHidden()
  await expect(page.locator('#clipName')).toContainText('換歌.wav')
  await expect(page.locator('#clipWhole')).toHaveAttribute('aria-pressed', 'true')
})

test('test_transport_when_clicked_then_space_toggles_playback_without_repeating_controls', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機滑鼠與鍵盤')
  const play = page.locator('#play')
  const seek = page.locator('#position')
  const rate = page.locator('#speed')

  // A single key press may repeat keydown events when held down.
  const mute = page.locator('#mute1')
  await mute.click()
  await page.keyboard.down('Space')
  await page.keyboard.down('Space')
  await page.keyboard.up('Space')
  await expect(play).toHaveAccessibleName('暫停')
  await expect.poll(() => time(page)).toBeGreaterThan(0.1)
  await expect(mute).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Space')
  await expect(play).toHaveAccessibleName('播放')
  await expect(mute).toHaveAttribute('aria-pressed', 'true')

  async function clickAndToggle(id: string): Promise<void> {
    await page.locator(id).click()
    await page.keyboard.press('Space')
    await expect(play).toHaveAccessibleName('暫停')
    await page.keyboard.press('Space')
    await expect(play).toHaveAccessibleName('播放')
  }

  await clickAndToggle('#forward')
  await expect.poll(() => time(page)).toBeGreaterThanOrEqual(5)
  expect(await time(page)).toBeLessThan(10)
  await clickAndToggle('#back')
  await expect.poll(() => time(page)).toBeLessThan(5)
  await clickAndToggle('#stop')
  await expect.poll(() => time(page)).toBeLessThan(1)
  await clickAndToggle('#slower')
  expect(Number(await rate.inputValue())).toBeLessThan(1)
  await clickAndToggle('#faster')
  await expect(rate).toHaveValue('1')
  await page.locator('#faster').click()
  await clickAndToggle('#resetRate')
  await expect(rate).toHaveValue('1')
  await rate.click()
  await rate.selectOption('0.75')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Space')
  await expect(play).toHaveAccessibleName('暫停')
  await page.keyboard.press('Space')
  await expect(play).toHaveAccessibleName('播放')
  await expect(rate).toHaveValue('0.75')
  await seek.fill('2')
  await clickAndToggle('#markA')
  await seek.fill('5')
  await clickAndToggle('#markB')
  await expect(page.locator('#region')).toBeVisible()
  await clickAndToggle('#clearLoop')
  await expect(page.locator('#region')).toBeHidden()
  await play.click()
  await expect(play).toHaveAccessibleName('暫停')
  await page.keyboard.press('Space')
  await expect(play).toHaveAccessibleName('播放')

  // Tabbed controls must still get their own native Space action.
  await seek.fill('0')
  await page.locator('#forward').focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(page.locator('#forward')).toBeFocused()
  await page.keyboard.press('Space')
  await expect(seek).toHaveValue('5')
  await expect(play).toHaveAccessibleName('播放')
})

test('test_clip_when_clicked_then_space_controls_only_local_preview_and_preserves_text_input', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機滑鼠與鍵盤')
  // Arrange
  await page.locator('#import').click()
  await page.locator('#url').fill('a')
  await page.keyboard.press('Space')
  await expect(page.locator('#url')).toHaveValue('a ')
  await page.locator('#files').setInputFiles(vocalFile('練習.wav', 8))
  const preview = page.locator('#listenClip')
  await expect(preview).toBeEnabled()

  // Act
  await page.locator('#clipPart').click()
  await page.keyboard.press('Space')
  await expect(preview).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => Number(await page.locator('#clipScrub').inputValue())).toBeGreaterThan(0.1)
  await page.keyboard.press('Space')
  await expect(preview).toHaveAttribute('aria-pressed', 'false')
  await page.locator('#clipMonitor').click()
  await page.keyboard.press('Space')
  await expect(preview).toHaveAttribute('aria-pressed', 'true')
  await page.locator('#clipStop').click()
  await expect(preview).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('Space')
  await expect(preview).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Space')

  // Assert
  await expect(preview).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('#clipPart')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('#position')).toHaveValue('0')
  await page.locator('#clipPart').focus()
  await page.keyboard.press('Shift+Tab')
  await expect(page.locator('#clipWhole')).toBeFocused()
  await page.keyboard.press('Space')
  await expect(page.locator('#clipWhole')).toHaveAttribute('aria-pressed', 'true')
  await expect(preview).toHaveAttribute('aria-pressed', 'false')
})
