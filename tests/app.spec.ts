import { expect, test, type Page } from '@playwright/test'
import midi from '@tonejs/midi'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const html = resolve('dist/index.html')
const errors = new WeakMap<Page, string[]>()

test.beforeEach(async ({ page, isMobile }) => {
  const issues: string[] = []
  errors.set(page, issues)
  page.on('pageerror', error => issues.push(error.message))
  const app = 'https://fadermancer.test/'
  await page.route(/^https?:/, async route => {
    if (isMobile && route.request().url() === app && route.request().isNavigationRequest()) {
      return route.fulfill({ path: html, contentType: 'text/html; charset=utf-8' })
    }
    issues.push(route.request().url())
    await route.abort()
  })
  await page.goto(isMobile ? app : pathToFileURL(html).href)
  await expect(page.locator('h1')).toHaveText('晨光暖聲練習')
})

test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([])
})

test('test_mixer_when_playing_then_multiple_faders_solo_and_mute_are_independent', async ({ page, isMobile }) => {
  const faders = page.locator('#mixer input')
  const mute = page.getByRole('button', { name: '女高音靜音' })
  const solo = page.getByRole('button', { name: '女低音獨聽' })
  await expect(faders).toHaveCount(4)
  if (isMobile) await page.locator('#play').tap()
  else await page.keyboard.press('Space')
  await expect.poll(() => time(page)).toBeGreaterThan(0.12)

  await faders.nth(0).fill('32')
  await faders.nth(1).press('End')
  await faders.nth(2).press('Home')
  await faders.nth(3).press('Home')
  await mute.click()
  if (isMobile) await solo.tap()
  else await solo.click()
  await expect(solo).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.quiet')).toHaveCount(3)
  await solo.click()
  await expect(mute).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('output')).toHaveText(['32%', '100%', '0%', '0%'])
  const previous = await time(page)
  await page.getByText('重設混音').click()
  await expect.poll(() => time(page)).toBeGreaterThan(previous)
  await expect(page.locator('output')).toHaveText(Array(4).fill('80%'))
  await expect(mute).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('button', { name: '暫停' }).click()
  await expect(page.locator('#play')).toHaveAttribute('aria-label', '播放')
})

test('test_timeline_when_loop_is_set_then_repeats_and_can_exit_to_replay', async ({ page }) => {
  const seek = page.locator('#position')
  await page.locator('#forward').click()
  await expect(seek).toHaveValue('5')
  await page.locator('#loop').click()
  await page.locator('#markA').click()
  await page.locator('#markB').click()
  await expect(page.locator('#hint')).toContainText('0.25')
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
  expect(await time(page)).toBeLessThan(3)
  await page.locator('#play').click()
  await seek.fill('35.85')
  await page.locator('#play').click()
  await expect(page.locator('#play')).toHaveAttribute('aria-label', '播放')
  await expect(seek).toHaveValue('0')
  await page.locator('#play').click()
  await expect.poll(() => time(page)).toBeGreaterThan(0.1)
})

test('test_import_when_audio_is_invalid_then_preserves_mix_and_accepts_aligned_files', async ({ page }) => {
  await attachMeter(page)
  await page.locator('#mixer input').first().fill('13')
  await page.locator('#import').click()
  const first = wav('女高音與中文長檔名'.repeat(5) + '.wav', 1, 400)
  const second = wav('女低音.wav', 2, 220)
  const input = page.locator('#files')
  await input.setInputFiles(first)
  await expect(page.locator('#problem')).toContainText('2 至 8')
  await input.setInputFiles([first, { ...second, buffer: Buffer.from('corrupt') }])
  await expect(page.locator('#problem')).toContainText('無法解碼')
  await expect(page.locator('#mixer input').first()).toHaveValue('13')
  await input.setInputFiles([first, second])
  await expect(page.locator('#library')).not.toBeVisible()
  await expect(page.locator('#mixer h3')).toHaveText([first.name.slice(0,-4), '女低音'])
  await expect(page.locator('#duration')).toHaveText('0:02')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.locator('#play').click()
  await waitForPosition(page, 1.22, 1.95)
  await expect.poll(() => readPeak(page), { intervals: [20], timeout: 500 }).toBeGreaterThan(0.05)
})

test('test_output_when_all_faders_are_zero_then_silence_is_reversible', async ({ page }) => {
  await attachMeter(page)
  await page.locator('#import').click()
  await page.locator('#files').setInputFiles([wav('一.wav', 10, 400), wav('二.wav', 10, 220)])
  await expect(page.locator('#mixer input')).toHaveCount(2)
  await page.locator('#play').click()
  await expect.poll(() => readPeak(page)).toBeGreaterThan(0.2)
  for (const slider of await page.locator('#mixer input').all()) await slider.fill('0')
  await expect.poll(() => readPeak(page)).toBeLessThanOrEqual(0.0001)
  const previous = await time(page)
  await page.locator('#mixer input').last().fill('100')
  await expect.poll(() => readPeak(page)).toBeGreaterThan(0.1)
  expect(await time(page)).toBeGreaterThan(previous)
})

test('test_import_when_changing_songs_then_midi_and_demo_start_with_fresh_controls', async ({ page }) => {
  const score = new midi.Midi()
  for (const pitch of [60, 64, 67]) {
    score.addTrack().addNote({ midi: pitch, time: 0, duration: 3, velocity: 0.7 })
  }
  await page.locator('#speed').selectOption('0.5')
  await page.locator('#loop').click()
  await page.locator('#markA').click()
  await page.locator('#position').fill('2')
  await page.locator('#markB').click()
  await page.locator('#play').click()
  await expect.poll(() => time(page)).toBeGreaterThan(0.1)
  await page.locator('#import').click()
  const next = page.waitForEvent('filechooser')
  await page.locator('#picker').click()
  await (await next).setFiles({ name: '三聲部.mid', mimeType: 'audio/midi', buffer: Buffer.from(score.toArray()) })
  await expect(page.locator('h1')).toHaveText('三聲部')
  await expect(page.locator('#mixer input')).toHaveCount(3)
  await expect(page.locator('#speed')).toHaveValue('1')
  await expect(page.locator('#loop')).toHaveAttribute('aria-pressed','false')
  await expect(page.locator('#position')).toHaveValue('0')
  await page.locator('#play').click()
  await expect.poll(() => time(page)).toBeGreaterThan(0.1)
  await page.locator('#import').click()
  await page.locator('#demo').click()
  await expect(page.locator('#mixer input')).toHaveCount(4)
  await expect(page.locator('#play')).toHaveAttribute('aria-label', '播放')
})

test('test_play_when_resume_fails_once_then_reuses_loaded_audio', async ({ page }) => {
  // Arrange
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
  await expect(page.locator('#notice')).toBeVisible()
  await play.click()

  // Assert
  await waitForPosition(page, paused + 0.25, 10)
  await expect(page.locator('#notice')).toBeHidden()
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

function wav(name: string, seconds: number, hz: number): { name: string; mimeType: string; buffer: Buffer } {
  const rate = 16_000
  const size = seconds * rate * 2
  const buffer = Buffer.alloc(size + 44)
  buffer.write('RIFF')
  buffer.writeUInt32LE(size + 36, 4)
  buffer.write('WAVEfmt ', 8)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(rate, 24)
  buffer.writeUInt32LE(rate * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(size, 40)
  for (let i = 0; i < size / 2; i++) {
    buffer.writeInt16LE(Math.round(12000 * Math.sin(2 * Math.PI * hz * i / rate)), 44 + 2 * i)
  }
  return { name, mimeType: 'audio/wav', buffer }
}

test('test_search_when_using_title_or_link_then_four_parts_need_no_files', async ({ page }) => {
  await page.locator('#search').fill('Silent Night')
  await page.locator('#search').press('Enter')
  await expect(page.locator('#title')).toHaveText('平安夜')
  await expect(page.locator('#mixer h3')).toHaveText(['女高音', '女低音', '男高音', '男低音'])
  await expect(page.locator('#duration')).toHaveText('2:31')
  await page.locator('#mixer input').nth(1).fill('0')
  await expect(page.locator('#mixer output').nth(1)).toHaveText('0%')
  await expect(page).toHaveURL(/#song=silent$/)
  await page.reload()
  await expect(page.locator('#title')).toHaveText('平安夜')
  await page.locator('#play').click()
  await waitForPosition(page, 0.2, 4)
  await page.locator('#search').fill('https://open.spotify.com/track/example')
  await expect(page.locator('#matches')).toContainText('不會從串流連結擷取音訊')
})
