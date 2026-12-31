import { existsSync } from 'node:fs'

// Exercise the same 3D path as a normal browser. The old headless shell uses CPU rendering.
export const chromiumStudio = {
  channel: existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome') ? 'chrome' : 'chromium',
  launchOptions: { args: ['--enable-gpu'] }
}

export const tabCapture = {
  channel: 'chromium',
  launchOptions: { args: ['--auto-accept-this-tab-capture', '--enable-gpu'], ignoreDefaultArgs: ['--mute-audio'] }
}
