import { chromiumStudio } from './tests/browser'
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests',
  projects: [
    { name: 'vocals', testMatch: /vocals\.spec\.ts/, use: chromiumStudio },
    { name: 'tab', testMatch: /tab[.]spec[.]ts/, use: {
      channel: 'chromium',
      launchOptions: { args: ['--auto-accept-this-tab-capture', '--enable-gpu'], ignoreDefaultArgs: ['--mute-audio'] }
    } },
    { name: 'local', testMatch: /engine\.spec\.ts/, use: chromiumStudio },
    ...(['chromium', 'webkit'] as const).map(browserName => ({
      name: 'share-' + browserName,
      testMatch: /share\.spec\.ts/,
      use: { browserName, ...(browserName === 'chromium' ? chromiumStudio : {}), isMobile: true, hasTouch: true, viewport: { width: 375, height: 812 } }
    }))
  ],
  timeout: 45000,
  workers: 1,
  use: { baseURL: 'http://localhost:18765' },
  webServer: {
    command: '.venv/bin/python -m tests.serve',
    url: 'http://localhost:18765/',
    reuseExistingServer: false,
    timeout: 60000
  }
})
