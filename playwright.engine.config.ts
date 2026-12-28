import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests',
  projects: [
    { name: 'local', testMatch: /engine\.spec\.ts/ },
    ...(['chromium', 'webkit'] as const).map(browserName => ({
      name: 'share-' + browserName,
      testMatch: /share\.spec\.ts/,
      use: { browserName, isMobile: true, hasTouch: true, viewport: { width: 375, height: 812 } }
    }))
  ],
  timeout: 45000,
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:18765' },
  webServer: {
    command: '.venv/bin/python -m tests.serve',
    url: 'http://127.0.0.1:18765/',
    timeout: 60000
  }
})
