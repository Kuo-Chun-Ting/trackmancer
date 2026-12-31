import { expect, test, type Browser } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { expectChannels, expectDemo, expectSeparated, nextSeparation } from './studio'

const api = 'http://localhost:18972'

test('test_deployment_when_using_remote_api_then_separates_and_exports_offline', async ({ page, browser, baseURL }, testInfo) => {
  // Arrange
  expect(baseURL).toMatch(/^http:\/\/localhost:18971\/?$/)
  const calls: string[] = []
  page.on('request', request => {
    const { origin, pathname } = new URL(request.url())
    if (request.method() !== 'OPTIONS' && pathname.startsWith('/api/')) calls.push(origin + pathname)
  })
  await page.goto('/')
  await expectDemo(page)
  await page.locator('#import').click()
  await expect(page.locator('#collection')).toBeHidden()
  await expect(page.locator('#fileInfo')).toContainText('分離時會上傳音訊')
  await page.locator('#files').setInputFiles('.test-dist/cloud-duet.wav')
  await expect(page.locator('#clipSubmit')).toBeEnabled()
  expect(calls).toEqual([])

  // Act
  const separation = nextSeparation(page)
  await page.locator('#clipSubmit').click()
  const response = await separation
  const names = await expectSeparated(page, response)
  await page.locator('#mixer input').nth(1).fill('0')
  await page.locator('#play').click()
  await expect.poll(async () => Number(await page.locator('#position').inputValue())).toBeGreaterThan(.1)
  await page.locator('#play').click()
  await page.locator('#share').click()
  await expect(page.locator('#publish')).toBeHidden()
  const exported = page.waitForResponse(res => res.url().startsWith(api + '/api/practice?'))
  const download = page.waitForEvent('download')
  await page.locator('#export').click()
  const path = testInfo.outputPath('duet.html')
  await (await download).saveAs(path)

  // Assert
  expect(calls).toEqual([api + '/api/separate', api + '/api/practice'])
  expect(response.headers()['content-encoding']).toBe('gzip')
  expect((await exported).headers()['content-encoding']).toBe('gzip')
  await expectOfflineExport(browser, path, names)
})

async function expectOfflineExport(browser: Browser, path: string, names: string[]): Promise<void> {
  const offline = await browser.newPage({ offline: true })
  const requests: string[] = []
  try {
    offline.on('request', request => {
      if (/^https?:/.test(request.url())) requests.push(request.url())
    })
    await offline.goto(pathToFileURL(path).href)
    await expect(offline.locator('#title')).toHaveText('cloud-duet', { timeout: 15000 })
    await expectChannels(offline, names)
    expect(requests).toEqual([])
  } finally {
    await offline.close()
  }
}
