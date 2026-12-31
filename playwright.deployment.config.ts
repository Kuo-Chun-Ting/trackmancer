import { defineConfig } from '@playwright/test'
import { chromiumStudio, tabCapture } from './tests/browser'

const baseURL = 'http://localhost:18971'
const apiOrigin = 'http://localhost:18972'
export default defineConfig({
  testDir: 'tests',
  workers: 1,
  projects: [
    { name: 'deployment', testMatch: /deployment\.spec\.ts/, use: chromiumStudio },
    { name: 'remote-tab', testMatch: /tab\.spec\.ts/, use: tabCapture, metadata: { apiOrigin } }
  ],
  timeout: 90000,
  use: { baseURL },
  webServer: [
    { command: '.venv/bin/python -m http.server 18971 --bind 127.0.0.1 --directory .test-dist/remote', url: baseURL },
    { command: '.venv/bin/python -m tests.serve --split', url: apiOrigin + '/health' }
  ]
})
