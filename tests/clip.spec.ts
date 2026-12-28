import { expect, test } from '@playwright/test'
import { parseVideo, videoRange, framesFor, resizeClip, moveClip, parseSeconds } from '../src/clip/selection'

// URL cases adapted from piano-accompaniment/tests/unit/clip/selection.test.ts.
test('test_parseVideo_when_url_is_pasted_then_only_known_video_routes_are_accepted', () => {
  // Arrange
  const id = 'abc123_Z-y0'
  // Act & Assert
  for (const url of [`https://www.youtube.com/watch?v=${id}&list=123`, `https://youtu.be/${id}?t=56`, `https://m.youtube.com/watch?v=${id}`]) {
    expect(parseVideo(url)).toEqual(id)
  }
  for (const url of ['javascript:bad', 'bad', 'https://youtube.com/watch?v=short', `https://notyoutube.com/watch?v=${id}`,
    `https://youtube.com@evil.io/watch?v=${id}`, `https://youtu.be/${id}/abc`, `https://www.youtube.com/live/${id}`, 'https://youtu.be/clip-check']) {
    expect(parseVideo(url)).toBeUndefined()
  }
})

test('test_parseVideo_when_shared_short_or_embed_then_uses_video_id_only', () => {
  // Arrange
  const id = 'ZYXwvUtSrQ0'
  // Act & Assert
  for (const path of ['shorts/', 'embed/']) {
    expect(parseVideo('https://www.youtube.com/' + path + id + '?si=123')).toBe(id)
    expect(parseVideo('https://example.org/' + path + id)).toBeUndefined()
  }
})

test('test_parseVideo_when_radio_url_is_wrapped_then_loads_only_the_linked_video', () => {
  // Arrange
  const url = 'https://www.youtube.com/watch?v=_VxLOj3TB5k&list=RD_VxLOj3TB5k&start_radio=1'
  const withTime = url + '&t=115&end=129'
  // Act & Assert
  expect(parseVideo(url)).toBe('_VxLOj3TB5k')
  expect(parseVideo(`[${url}](${url})`)).toBe('_VxLOj3TB5k')
  expect(videoRange(`[選段](${withTime})`)).toEqual({ start: 115, end: 129 })
  expect(videoRange(url)).toBeUndefined()
  expect(parseVideo(`[${url}](https://example.org/)`)).toBeUndefined()
  expect(parseVideo('https://example.org/?u=' + url)).toBeUndefined()
})

test('test_videoRange_when_link_contains_times_then_preserves_position_and_end', () => {
  // Arrange
  const base = 'https://youtu.be/abc123_Z-y0'
  // Act & Assert
  expect(videoRange(base)).toBeUndefined()
  expect(videoRange(base + '?t=1m15s&end=185')).toEqual({ start: 75, end: 185 })
  expect(videoRange(base + '#t=90')).toEqual({ start: 90, end: 120 })
  expect(parseSeconds('2:03.5')).toBe(123.5)
  expect(parseSeconds('1:60')).toBeNaN()
  expect(parseSeconds('')).toBeNaN()
  expect(() => videoRange(base + '?t=not-a-time')).toThrow()
})

test('test_resizeClip_when_editing_ranges_then_allows_long_clips_and_preserves_duration_on_move', () => {
  // Arrange
  const range = { start: 72, end: 102 }
  // Act & Assert
  expect(resizeClip(range, 'end', 170.5, 180)).toEqual({ start: 72, end: 170.5 })
  expect(resizeClip(range, 'start', 110, 180).start).toBe(101)
  expect(moveClip(range, -100, 180)).toEqual({ start: 0, end: 30 })
  expect(moveClip(range, 200, 180)).toEqual({ start: 150, end: 180 })
})

test('test_framesFor_when_choosing_all_or_a_clip_then_keeps_tail_and_rejects_invalid_ranges', () => {
  // Arrange
  const audio = { length: 44100 * 601 + 3, sampleRate: 44100 }
  const shorter = { ...audio, length: 44100 * 12 + 3 }
  // Act & Assert
  expect(framesFor(shorter)).toEqual({ offset: 0, frames: shorter.length })
  expect(framesFor(audio, { start: 300.5, end: 400.5 })).toEqual({ offset: 300.5 * 44100, frames: 4410000 })
  expect(() => framesFor(audio)).toThrow()
  for (const range of [{ start: 3, end: 2 }, { start: 0, end: .9 }, { start: 0, end: 13 },
    { start: -1, end: 5 }, { start: NaN, end: 10 }]) {
    expect(() => framesFor(shorter, range)).toThrow()
  }
})
