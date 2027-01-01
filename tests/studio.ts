import { expect, type Page, type Response } from '@playwright/test'

export async function expectDemo(page: Page): Promise<void> {
  await expect(page.locator('#title')).toHaveText('不該', { timeout: 15000 })
  await expect(page.locator('#duration')).toHaveText('0:14')
  await expect(page.locator('#ensemble')).toHaveText('2')
  await expect(page.locator('#mixer input[type=range]')).toHaveCount(3)
  await expectChannels(page, ['伴奏與殘音', '人聲 1', '人聲 2'])
  await expect(page.locator('#play')).toHaveAttribute('aria-label', '播放')
  await expect(page.locator('#position')).toHaveValue('0')
}

export async function expectMobileLayout(page: Page, browserName: string): Promise<void> {
  // The initial horizontal layout is transient until the renderer loads or falls back.
  const layout = browserName === 'webkit'
    ? 'body[data-controls=compact], body.flat[data-controls=horizontal]'
    : 'body[data-controls=compact]'
  await expect(page.locator(layout)).toHaveCount(1, { timeout: 15000 })
}

export async function expectChannels(page: Page, names: string[]): Promise<void> {
  const channels = page.locator('#mixer [data-name]')
  await expect(channels).toHaveCount(names.length)
  for (const [index, name] of names.entries()) {
    await expect(channels.nth(index)).toHaveAttribute('data-name', name)
  }
}

export async function openCollection(page: Page): Promise<void> {
  await page.locator('#import').click()
  await page.locator('#collection > summary').click()
}

export async function openVideo(page: Page, link: string): Promise<void> {
  await page.locator('#import').click()
  await page.locator('#url').fill(link)
  await page.locator('#url').press('Enter')
}

export async function expectSeparated(page: Page, response: Response): Promise<string[]> {
  expect(response.ok()).toBe(true)
  const count = Number(response.headers()['x-parts'])
  expect(count).toBeGreaterThanOrEqual(3)
  expect(count).toBeLessThanOrEqual(5)
  const names = Array.from({ length: count }, (_, i) => i ? '人聲 ' + i : '伴奏與殘音')
  await expect(page.locator('#library')).toBeHidden()
  await expect(page.locator('#mixer .strip')).toHaveCount(count)
  await expect(page.locator('#counts button, #level5')).toHaveCount(0)
  await expectChannels(page, names)
  return names
}

export function nextSeparation(page: Page): Promise<Response> {
  return page.waitForResponse(response => new URL(response.url()).pathname === '/api/separate')
}
