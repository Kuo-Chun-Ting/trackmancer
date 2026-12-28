import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests',
  workers: 2,
  projects: [
    { name: 'unit', testMatch: /(?:mix|importer|catalog|capture|clip)\.spec\.ts/ },
    { name: 'audio', testMatch: /audio\.spec\.ts/ },
    { name: 'desktop', testMatch: /app\.spec\.ts/, use: { browserName: 'chromium' } },
    ...(['webkit', 'chromium'] as const).map(browserName => ({
      name: 'mobile-' + browserName,
      testMatch: browserName === 'chromium' ? /(app|touch)\.spec\.ts/ : /app\.spec\.ts/,
      use: { browserName, isMobile: true, hasTouch: true, viewport: { width: 375, height: 812 } }
    }))
  ]
})
