import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { statSync } from 'node:fs'
import { expectChannels, expectMobileLayout } from './studio'

test('test_practice_when_opening_five_tracks_on_mobile_then_plays_without_other_requests', async ({ page, browserName }, info) => {
  // Arrange
  const file = info.outputPath('practice.html')
  execFileSync('.venv/bin/python', ['-m', 'tests.practice_fixture', file])
  const app = 'https://group.test/practice.html?temporary=1'
  const requests: string[] = []
  await page.route(/^https?:/, route => {
    requests.push(route.request().url())
    if (route.request().url() === app) return route.fulfill({ path: file, contentType: 'text/html; charset=utf-8' })
    return route.abort()
  })

  // Act
  await page.goto(app)
  await expect(page.locator('#title')).toHaveText('三分鐘</script><b>練習</b>', { timeout: 15000 })
  await expectMobileLayout(page, browserName)
  await expectChannels(page, ['伴奏與殘音', '人聲 1', '人聲 2', '人聲 3', '人聲 4'])
  await expect(page.locator('#ensemble')).toHaveText('4')
  await expect(page.locator('#counts button, #mark5, #level5, #solo5')).toHaveCount(0)
  await expect(page.locator('#mixer .channel .label, #mixer .strip .mute')).toHaveText(['伴奏', '01', '02', '03', '04'])
  await page.locator('#mixer input').nth(3).fill('0')
  await page.locator('#play').tap()

  // Assert
  expect(statSync(file).size).toBeLessThan(120 * 1024 * 1024)
  await expect(page.locator('#mixer output')).toHaveText(['80%', '80%', '80%', '0%', '80%'])
  await expect(page.locator('#duration')).toHaveText('3:00')
  await expect.poll(async () => Number(await page.locator('#position').inputValue())).toBeGreaterThan(.2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(page.url()).toContain('?temporary=1#song=practice')
  expect(requests).toEqual([app])
})
