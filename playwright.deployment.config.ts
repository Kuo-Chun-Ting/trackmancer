import { defineConfig } from '@playwright/test'
import { chromiumStudio } from './tests/browser'

const baseURL = 'http://localhost:18971'
export default defineConfig({
  testDir: 'tests',
  testMatch: /deployment\.spec\.ts/,
  timeout: 90000,
  use: { ...chromiumStudio, baseURL },
  webServer: [
    { command: '.venv/bin/python -m http.server 18971 --bind 127.0.0.1 --directory .test-dist/remote', url: baseURL },
    { command: '.venv/bin/python -m tests.serve --split', url: 'http://localhost:18972/health' }
  ]
})
