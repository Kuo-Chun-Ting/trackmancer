import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { BungeeStretcher, instantiateBungeeSync, Transport, type StereoSource } from 'bungee-web'
import { mixGains } from '../src/mix'
import { RATE } from '../src/song'

const wasm = new WebAssembly.Module(readFileSync(new URL(import.meta.resolve('bungee-web/bungee.wasm'))))
const frequencies = [375, 750, 1125, 1500]
const muteLimit = 10 ** (-80 / 20)

test('test_mix_when_any_subset_is_zeroed_then_residue_is_below_minus_80_dbfs', () => {
  // Arrange. Route only the parts about to go silent to the left, isolating
  // their leakage from any artefacts in the still-audible right channel.
  const silence = new Float32Array(RATE)
  let worstPeak = 0
  for (let mask = 1; mask < 16; mask++) {
    const volumes = frequencies.map((_, i) => (mask & (1 << i)) ? 0 : 100)
    const sources = frequencies.map((hz, i) => volumes[i] === 0
      ? { left: tone(hz), right: silence }
      : { left: silence, right: tone(hz) })
    const player = startMix(sources)
    expect(peak(render(player, RATE / 5).left)).toBeGreaterThan(0.05)

    // Act
    setLevels(player, volumes)
    const { left, right } = render(player, RATE / 2)

    // Assert
    const residual = peak(left.subarray(RATE / 5))
    worstPeak = Math.max(worstPeak, residual)
    expect(residual, `mask ${mask}`).toBeLessThanOrEqual(muteLimit)
    const remaining = peak(right.subarray(RATE / 5))
    if (mask === 15) expect(remaining).toBeLessThanOrEqual(muteLimit)
    else expect(remaining).toBeGreaterThan(0.05)
    expect(player.position).toBeGreaterThan(RATE * 0.65)
  }
  report('worst muted peak (dBFS)', 20 * Math.log10(worstPeak))
})

test('test_mix_when_levels_change_then_each_frequency_follows_only_its_own_fader', () => {
  // Arrange
  const player = startMix(frequencies.map(hz => stereoTone(hz)))
  const baseline = measureLevels(player)

  // Act
  setLevels(player, [100, 25, 60, 0])
  const adjusted = measureLevels(player)
  setLevels(player, [100, 25, 60, 0], 2)
  const solo = measureLevels(player)

  // Assert
  for (const [index, ratio] of [1, 0.25, 0.6, 0].entries()) {
    expect(baseline[index]).toBeGreaterThan(0.1)
    expect(adjusted[index] / baseline[index]).toBeCloseTo(ratio, 2)
    expect(solo[index] / baseline[index]).toBeCloseTo(index === 2 ? ratio : 0, 2)
  }
})

test('test_mix_when_seeking_50_times_then_parts_stay_within_one_millisecond', () => {
  // Arrange. Each part has its own 20 ms slot. The shared delay identifies the target.
  const slot = RATE / 50
  const block = slot * 6
  const player = startMix(frequencies.map((_, part) => {
    const pulse = new Float32Array(50 * block)
    for (let i = 0; i < 50; i++) pulse[i * block + part * slot + 100 + 5 * i] = 1
    return { left: pulse, right: pulse }
  }))

  // Act
  let worstSkew = 0
  for (let i = 0; i < 50; i++) {
    const target = (i * 17 + 1) % 50
    player.seek(target * block)
    const { left } = render(player, 4 * slot)
    const arrivals = frequencies.map((_, part) => {
      const samples = left.subarray(part * slot, (part + 1) * slot)
      expect(peak(samples)).toBeGreaterThan(0.1)
      return samples.indexOf(peak(samples))
    })
    expect(Math.abs(arrivals[0] - (100 + 5 * target))).toBeLessThanOrEqual(RATE / 1000)
    worstSkew = Math.max(worstSkew, Math.max(...arrivals) - Math.min(...arrivals))
  }

  // Assert
  report('worst relative skew (ms)', worstSkew * 1000 / RATE)
  expect(worstSkew).toBeLessThanOrEqual(RATE / 1000)
})

test('test_mix_when_slowed_then_voice_keeps_pitch_and_timeline_slows', () => {
  // Arrange
  const player = startMix([stereoTone(440, 2), stereoTone(660, 2)])
  setLevels(player, [100, 100], 0)

  // Act
  player.speed = 0.75
  player.seek(0)
  render(player, RATE / 2)
  const start = player.position
  const { left } = render(player, RATE)

  // Assert
  let cycles = 0
  for (let i = 1; i < left.length; i++) {
    if (left[i - 1] <= 0 && left[i] > 0) cycles++
  }
  report('pitch at 0.75x (Hz)', cycles)
  expect(Math.abs(cycles - 440)).toBeLessThanOrEqual(1)
  expect((player.position - start) / RATE).toBeCloseTo(0.75, 2)
})

test('test_mix_when_five_tracks_last_five_minutes_then_all_reach_the_end', () => {
  // Arrange
  const tones = [...frequencies, 1875]
  const player = startMix(tones.map(hz => stereoTone(hz, 300)))

  // Act
  for (let second = 0; second < 300; second++) {
    const { left, right } = render(player, RATE)
    for (const channel of [left, right]) {
      const maximum = peak(channel)
      expect(maximum).toBeGreaterThan(0.1)
      expect(maximum).toBeLessThanOrEqual(1)
      if (second === 299) {
        for (const hz of tones) expect(amplitude(channel, hz)).toBeGreaterThan(0.1)
      }
    }
  }
  render(player, 128)

  // Assert
  expect(player.ended).toBe(true)
  expect(player.position).toBe(300 * RATE)
  expect(player.stats.underruns).toBe(0)
})

function startMix(sources: StereoSource[]): Transport {
  const stretcher = new BungeeStretcher(instantiateBungeeSync(wasm), { sampleRate: RATE })
  const player = new Transport(stretcher, sources[0].left.length)
  sources.forEach((source, i) => player.setSource(String(i), source))
  setLevels(player, sources.map(() => 100))
  player.play()
  return player
}

function setLevels(player: Transport, volumes: number[], solo: number | null = null): void {
  const gains = mixGains(volumes.map(volume => ({ volume, muted: false })), solo)
  gains.forEach((gain, i) => player.setChannel(String(i), { gain, pan: 0 }))
}

function render(player: Transport, frames: number): StereoSource {
  const left = new Float32Array(frames)
  const right = new Float32Array(frames)
  for (let start = 0; start < frames; start += 128) {
    const size = Math.min(128, frames - start)
    player.render(left.subarray(start), right.subarray(start), size)
  }
  return { left, right }
}

function tone(hz: number, seconds = 1): Float32Array {
  const samples = new Float32Array(RATE * seconds)
  for (let i = 0; i < RATE; i++) samples[i] = 0.8 * Math.sin(2 * Math.PI * hz * i / RATE)
  for (let i = 1; i < seconds; i++) samples.copyWithin(i * RATE, 0, RATE)
  return samples
}

function stereoTone(hz: number, seconds = 1): StereoSource {
  const left = tone(hz, seconds)
  return { left, right: left.slice() }
}

function peak(samples: Float32Array): number {
  let maximum = 0
  for (const sample of samples) maximum = Math.max(maximum, Math.abs(sample))
  return maximum
}

function measureLevels(player: Transport): number[] {
  // 80 ms holds a whole number of cycles for each probe frequency.
  const samples = render(player, RATE * 0.28).left.subarray(RATE / 5)
  return frequencies.map(hz => amplitude(samples, hz))
}

function amplitude(samples: Float32Array, hz: number): number {
  let x = 0
  let y = 0
  for (let i = 0; i < samples.length; i++) {
    const phase = 2 * Math.PI * hz * i / RATE
    x += samples[i] * Math.cos(phase)
    y += samples[i] * Math.sin(phase)
  }
  return 2 * Math.hypot(x, y) / samples.length
}

function report(type: string, value: number): void {
  test.info().annotations.push({ type, description: String(value) })
}
