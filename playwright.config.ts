import { chromiumStudio } from './tests/browser'
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests',
  workers: 1,
  projects: [
    { name: 'unit', testMatch: /(?:mix|importer|catalog|capture|clip)\.spec\.ts/ },
    { name: 'audio', testMatch: /audio\.spec\.ts/ },
    { name: 'desktop', testMatch: /(app|desk)\.spec\.ts/, use: { browserName: 'chromium', ...chromiumStudio } },
    ...(['webkit', 'chromium'] as const).map(browserName => ({
      name: 'mobile-' + browserName,
      testMatch: browserName === 'chromium' ? /(app|touch)\.spec\.ts/ : /app\.spec\.ts/,
      use: { browserName, ...(browserName === 'chromium' ? chromiumStudio : {}), isMobile: true, hasTouch: true, viewport: { width: 375, height: 812 } }
    }))
  ]
})
