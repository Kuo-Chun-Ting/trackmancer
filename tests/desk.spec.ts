import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { expectDemo } from './studio'
import { vocalTracks } from './vocalFile'

async function expectFourVoices(page: Page, backing: string): Promise<void> {
  await expect(page.locator('#ensemble')).toHaveText('4')
  await expect(page.locator('#counts button')).toHaveCount(0)
  await expect(page.locator('#marks .mark:visible')).toHaveCount(4)
  await expect(page.locator('#mixer .strip .mute:visible')).toHaveText([backing, '01', '02', '03', '04'])
  await expect(page.locator('#mixer input[type=range]:visible')).toHaveCount(5)
  await expect(page.locator('#mark5, #level5, #mute5, #solo5')).toHaveCount(0)
}

test('test_studio_when_opening_four_voice_practice_then_all_faders_work_together_offline', async ({ page }, info) => {
  // Arrange
  const file = info.outputPath('choir.html')
  execFileSync('.venv/bin/python', ['-m', 'tests.practice_fixture', file, '--acappella'])
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.context().setOffline(true)
  await page.goto(pathToFileURL(file).href)
  await expect(page.locator('body')).toHaveAttribute('data-controls','desk', {timeout:15000})
  await expectFourVoices(page, '其他')

  // Act
  await page.locator('#mute1').click()
  await page.locator('#mute4').hover()
  await expect(page.locator('#marks .linked')).toHaveId('mark4')
  await page.locator('#mute4').click()
  await page.keyboard.press('Space')
  await expect(page.locator('#play')).toHaveAccessibleName('暫停')
  await page.locator('#mixTools').click()
  await expect(page.locator('#mixPanel .solo')).toHaveText(['其他', '01', '02', '03', '04'])
  await page.keyboard.press('Escape')

  // Assert
  await expect(page.locator('#mark1')).toHaveAttribute('data-state', 'muted')
  await expect(page.locator('#mark4')).toHaveAttribute('data-state', 'muted')
  await expect(page.locator('#level4')).toHaveValue('0')
  await expect(page.locator('#level1')).toHaveValue('0')
  await expect(page.locator('#level0')).toHaveValue('80')
  await expect(page.locator('#play')).toHaveAccessibleName('暫停')
  await expect.poll(async () => Number(await page.locator('#position').inputValue())).toBeGreaterThan(.1)
  expect(errors).toEqual([])
})

test('test_studio_when_importing_too_many_vocals_then_shows_limit_and_keeps_previous_mix', async ({ page }) => {
  // Arrange
  await page.goto(pathToFileURL(resolve('.test-dist/index.html')).href)
  await expect(page.locator('body')).toHaveAttribute('data-controls', 'desk', { timeout: 15000 })
  await expectDemo(page)
  await page.locator('#mute2').click()

  // Act
  await page.locator('#import').click()
  await page.locator('#files').setInputFiles(vocalTracks(5))

  // Assert
  await expect(page.locator('#problem')).toContainText('2 至 4 個聲部音檔')
  await page.locator('#library .close').click()
  await expectDemo(page)
  await expect(page.locator('#level2')).toHaveValue('0')
})

test('test_studio_when_dragging_a_projected_fader_then_space_respects_mute_and_restores_volume', async ({ page }) => {
  // Arrange
  await page.goto(pathToFileURL(resolve('.test-dist/index.html')).href)
  await expect(page.locator('body')).toHaveAttribute('data-controls', 'desk', {timeout:15000})
  const mute = page.locator('#mute2')
  const slider = page.locator('#level2')
  await expect(slider).toHaveValue('80')
  await expect(mute.locator('svg')).toBeHidden()
  await mute.hover()
  await expect(mute.locator('svg')).toBeVisible()
  await expect(mute).toHaveText('02')
  await expect(page.locator('#mute0')).toHaveText('伴奏')
  await expect(page.locator('#marks [title], #mixer [title]')).toHaveCount(0)
  await expect(slider).toHaveAccessibleName('人聲 2 音量')
  const box = (await slider.boundingBox())!
  const x = box.x + box.width / 2

  // Act
  await page.mouse.move(x, box.y + .24 * box.height)
  await expect(page.locator('#marks .linked')).toHaveId('mark2')
  await expect(page.locator('#mark2 .trackName')).toHaveCount(0)
  await page.mouse.down()
  await page.mouse.move(x, box.y + box.height + 25, {steps:8})
  await page.mouse.up()
  await page.keyboard.press('Space')

  // Assert
  await expect(slider).toHaveValue('0')
  await slider.hover()
  await expect(page.locator('#value2')).toHaveText('0%')
  await expect(mute).toHaveAccessibleDescription('恢復到 80%')
  await expect(page.locator('#marks [title], #mixer [title]')).toHaveCount(0)
  await expect(page.locator('#mark2')).toHaveAttribute('data-state','muted')
  await expect(mute.locator('svg')).toBeVisible()
  await expect(page.locator('#mark1')).toHaveAttribute('data-state','singing')
  await mute.click()
  await page.keyboard.press('Space')
  await expect(slider).toHaveValue('80')
  await expect(page.locator('#play')).toHaveAccessibleName('播放')
})

test('test_studio_when_hovering_imported_faders_then_only_the_linked_badge_shows_the_track_name', async ({ page }) => {
  // Arrange
  await page.goto(pathToFileURL(resolve('.test-dist/index.html')).href)
  await expect(page.locator('body')).toHaveAttribute('data-controls', 'desk', {timeout:15000})
  await page.locator('#import').click()
  await page.locator('#files').setInputFiles(vocalTracks(2))
  const name = page.locator('#mark1 .trackName')
  await expect(name).toHaveText('和聲 1')
  await expect(name).toBeHidden()

  // Act
  const first = page.locator('#level1')
  await first.hover()
  await expect(name).toBeVisible()
  await expect(page.locator('#marks .trackName:visible')).toHaveCount(1)
  await page.locator('#level2').hover()

  // Assert
  await expect(name).toBeHidden()
  await expect(page.locator('#mark2 .trackName')).toBeVisible()
  await expect(page.locator('#mark2 .trackName')).toHaveText('和聲 2')
  await expect(page.locator('#marks [title], #mixer [title]')).toHaveCount(0)
  await expect(first).toHaveAccessibleName('和聲 1 音量')
  await expect(first).toHaveValue('80')
})
