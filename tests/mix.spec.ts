import { expect, test } from '@playwright/test'
import { ANALYSIS_RATE } from '../src/clip/pcm'
import { analyzeVoice, meterLevels } from '../src/levels'
import { mixGains } from '../src/mix'
import { RATE } from '../src/song'
import { vocalPcm } from './vocalFile'

test('test_mixGains_when_part_is_muted_then_other_gains_are_unchanged', () => {
  // Arrange
  const parts = [70, 0, 30, 100].map(volume => ({ volume, muted: false }))

  // Act
  const before = mixGains(parts, null)
  parts[3].muted = true
  const after = mixGains(parts, null)

  // Assert
  expect(before).toEqual([0.175, 0, 0.075, 0.25])
  expect(after).toEqual([0.175, 0, 0.075, 0])
  expect(parts[3].volume).toBe(100)
})

test('test_mixGains_when_solo_is_silent_then_nothing_leaks_through', () => {
  // Arrange
  const parts = [{ volume: 85, muted: true }, { volume: 0, muted: false }, { volume: 90, muted: false }]

  // Act
  const muted = mixGains(parts, 0)
  const zero = mixGains(parts, 1)

  // Assert
  expect(muted).toEqual([0, 0, 0])
  expect(zero).toEqual([0, 0, 0])
})

test('test_mixGains_when_scaling_vocals_then_preserves_balance_and_residual', () => {
  // Arrange
  const parts = [80, 40, 60, 100].map(volume => ({ volume, muted: false }))
  parts[2].muted = true

  // Act & Assert
  expect(mixGains(parts, null, 50)).toEqual([0.1, 0.05, 0, 0.25])
  expect(mixGains(parts, null, 0)).toEqual([0, 0, 0, 0.25])
  expect(mixGains(parts, 1, 0)).toEqual([0, 0, 0, 0])
  expect(mixGains(parts, null, 100)).toEqual([0.2, 0.1, 0, 0.25])
})

test('test_mixGains_when_backing_is_first_then_vocal_group_and_solo_preserve_channel_order', () => {
  // Arrange
  const parts = [100, 80, 40, 60].map(volume => ({ volume, muted: false }))

  // Act
  const half = mixGains(parts, null, 50, 0)
  const backingOnly = mixGains(parts, null, 0, 0)
  const solo = mixGains(parts, 2, 50, 0)
  const noBacking = mixGains(parts, null, 50, -1)

  // Assert
  expect(half).toEqual([0.25, 0.1, 0.05, 0.075])
  expect(backingOnly).toEqual([0.25, 0, 0, 0])
  expect(solo).toEqual([0, 0, 0.05, 0])
  expect(noBacking).toEqual([0.125, 0.1, 0.05, 0.075])
})

type MeterChannel = Parameters<typeof meterLevels>[0][number]

// Each channel, including the backing slot, uses a different real harmony pair.
function harmonyChannel(id: number, gain = 1): MeterChannel {
  const pcm = vocalPcm(1, 0, `pair-${id}`)
  const mono = new Float32Array(RATE)
  for (let i = 0; i < mono.length; i++) {
    const offset = 2 * Math.floor(i * ANALYSIS_RATE / RATE)
    mono[i] = (pcm[offset] + pcm[offset + 1]) / 65536
  }
  return { id, rms: analyzeVoice(mono, mono).rms, gain }
}

test('test_meterLevels_when_backing_is_absent_then_every_voice_feeds_only_the_right_meter', () => {
  // Arrange
  const first = harmonyChannel(1, 0.8)
  const second = harmonyChannel(2, 0.4)
  const frame = 12

  // Act
  const result = meterLevels([first, second], frame)

  // Assert
  expect(result.backing).toBe(0)
  expect(result.vocals).toBeGreaterThan(0)
  expect(result.vocals).toBeCloseTo(Math.hypot(first.rms[frame] * 0.8, second.rms[frame] * 0.4), 7)
})

test('test_meterLevels_when_only_fourth_voice_is_audible_then_only_the_vocal_needle_moves', () => {
  // Arrange
  const channels = Array.from({ length: 5 }, (_, id) => harmonyChannel(id, id === 4 ? 0.75 : 0))
  const frame = 18

  // Act
  const reading = meterLevels(channels, frame)

  // Assert
  expect(reading.backing).toBe(0)
  expect(reading.vocals).toBeGreaterThan(0)
  expect(reading.vocals).toBeCloseTo(channels[4].rms[frame] * 0.75, 7)
})

test('test_meterLevels_when_muting_soloing_or_scaling_vocals_then_meters_follow_each_mix', () => {
  // Arrange
  const parts = [60, 80, 40, 100].map((volume, id) => ({ volume, muted: id === 3 }))
  const channels = parts.map((_, id) => harmonyChannel(id))
  const frame = 27
  const [bed, a, b] = channels.map(channel => channel.rms[frame])
  function mix(solo: number | null, percent: number): ReturnType<typeof meterLevels> {
    const gains = mixGains(parts, solo, percent, 0)
    return meterLevels(channels.map((channel, i) => ({ ...channel, gain: gains[i] * parts.length })), frame)
  }

  // Act
  const half = mix(null, 50)
  const backingOnly = mix(null, 0)
  const solo = mix(2, 100)
  const mutedSolo = mix(3, 100)

  // Assert
  expect(half.backing).toBeGreaterThan(0)
  expect(half.backing).toBeCloseTo(bed * 0.6, 7)
  expect(half.vocals).toBeCloseTo(Math.hypot(a * 0.4, b * 0.2), 7)
  expect(backingOnly).toEqual({ backing: half.backing, vocals: 0 })
  expect(solo.backing).toBe(0)
  expect(solo.vocals).toBeCloseTo(b * 0.4, 7)
  expect(mutedSolo).toEqual({ backing: 0, vocals: 0 })
})

test('test_meterLevels_when_playback_has_ended_then_both_meters_return_to_zero', () => {
  // Arrange
  const channels = [harmonyChannel(0), harmonyChannel(1)]

  // Act
  const result = meterLevels(channels, channels[0].rms.length)

  // Assert
  expect(result).toEqual({ backing: 0, vocals: 0 })
})
