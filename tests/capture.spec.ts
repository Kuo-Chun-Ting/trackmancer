import { expect, test } from '@playwright/test'
import { captureTab, matchesTab } from '../src/clip/capture'

// Adapted from piano-accompaniment/tests/unit/clip/capture.test.ts.
const originals = ['navigator', 'location'].map(key => ({
  key, descriptor: Object.getOwnPropertyDescriptor(globalThis, key)
}))

test.afterEach(() => {
  for (const { key, descriptor } of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else Reflect.deleteProperty(globalThis, key)
  }
})

function stub_capture(mode: 'wrong_tab' | 'screen' | 'no_audio' | 'current' = 'current') {
  let handle = ''
  const mock_stopped: string[] = []
  const video = {
    readyState: 'live', stop: () => mock_stopped.push('video'),
    getSettings: () => ({ displaySurface: mode === 'screen' ? 'monitor' : 'browser' }),
    getCaptureHandle: () => ({ handle: mode === 'wrong_tab' ? 'other' : handle })
  }
  const audio = mode === 'no_audio' ? [] : [{ readyState: 'live', stop: () => mock_stopped.push('audio') }]
  const stream = { getTracks: () => [video, ...audio], getVideoTracks: () => [video], getAudioTracks: () => audio }
  const stub_devices = {
    setCaptureHandleConfig: (config: { handle?: string }): void => { handle = config.handle ?? '' },
    getDisplayMedia: async () => stream
  }
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: stub_devices } })
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { origin: 'https://example.test' } })
  return { mock_stopped, stub_devices, getHandle: () => handle }
}

for (const mode of ['wrong_tab', 'screen', 'no_audio'] as const) {
  test(`test_captureTab_when_${mode}_then_rejects_and_releases_all_tracks`, async () => {
    // Arrange
    const { mock_stopped, getHandle } = stub_capture(mode)
    // Act & Assert
    await expect(captureTab(new AbortController().signal)).rejects.toThrow('share')
    expect(mock_stopped.sort()).toEqual(mode === 'no_audio' ? ['video'] : ['audio', 'video'])
    expect(getHandle()).toBe('')
  })
}

test('test_captureTab_when_cancelled_before_grant_then_releases_late_stream_and_preserves_next_handle', async () => {
  // Arrange
  const { mock_stopped, stub_devices, getHandle } = stub_capture()
  const controller = new AbortController()
  const pending = captureTab(controller.signal)
  // Act
  controller.abort()
  stub_devices.setCaptureHandleConfig({ handle: 'next' })
  // Assert
  await expect(pending).rejects.toThrow()
  expect(mock_stopped.sort()).toEqual(['audio', 'video'])
  expect(getHandle()).toBe('next')
})

test('test_captureTab_when_current_tab_is_shared_then_validates_identity_and_releases_on_abort', async () => {
  // Arrange
  const { mock_stopped, getHandle } = stub_capture()
  const controller = new AbortController()
  // Act
  const { stream, handle } = await captureTab(controller.signal)
  const matched = matchesTab(stream, handle)
  controller.abort()
  // Assert
  expect(matched).toBe(true)
  expect(matchesTab(stream, handle)).toBe(false)
  expect(mock_stopped.sort()).toEqual(['audio', 'video'])
  expect(getHandle()).toBe('')
})
