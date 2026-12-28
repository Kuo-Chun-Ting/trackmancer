import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { BungeeStretcher, instantiateBungeeSync, Transport, type StereoSource } from 'bungee-web'
import { ANALYSIS_RATE } from '../src/clip/pcm'
import { mixGains } from '../src/mix'
import { RATE } from '../src/song'
import { vocalPcm } from './vocalFile'

const wasm = new WebAssembly.Module(readFileSync(new URL(import.meta.resolve('bungee-web/bungee.wasm'))))
const muteLimit = 10 ** (-80 / 20)

test('test_mix_when_any_subset_is_zeroed_then_residue_is_below_minus_80_dbfs', () => {
  // Arrange. Route the muted group to the left so its residue is measurable.
  const clips = harmonyClips(4)
  let worstPeak = 0
  for (let mask = 1; mask < 16; mask++) {
    const volumes = clips.map((_, i) => (mask & (1 << i)) ? 0 : 100)
    const player = startMix(routeClips(clips, mask))
    expect(peak(render(player, RATE / 2).left)).toBeGreaterThan(0.05)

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
    expect(player.position).toBeGreaterThan(RATE * 0.95)
  }
  report('worst muted peak (dBFS)', 20 * Math.log10(worstPeak))
})

test('test_mix_when_levels_change_then_each_recording_follows_only_its_own_fader', () => {
  // Arrange. Compare identical time spans so changes in vocal intensity cancel.
  const clips = harmonyClips(4)
  const volumes = [100, 25, 60, 0]
  const frames = RATE / 2
  let worstError = 0
  for (const [index, volume] of volumes.entries()) {
    const sources = routeClips(clips, 1 << index)
    const baseline = render(startMix(sources), 3 * frames).left
    const player = startMix(sources)
    render(player, frames)

    // Act
    setLevels(player, volumes)
    const adjusted = render(player, frames).left
    setLevels(player, volumes, 2)
    const solo = render(player, frames).left

    // Assert
    expect(peak(baseline)).toBeGreaterThan(0.1)
    const adjustedError = gainError(adjusted, baseline.subarray(frames, 2 * frames), volume / 100)
    const soloError = gainError(solo, baseline.subarray(2 * frames), index === 2 ? volume / 100 : 0)
    worstError = Math.max(worstError, adjustedError, soloError)
  }
  report('worst fader relative RMS error', worstError)
  expect(worstError).toBeLessThan(0.005)
})

test('test_mix_when_seeking_50_times_then_parts_stay_within_one_millisecond', () => {
  // Arrange. Observe each input in isolation while all four play through the mixer.
  const clips = harmonyClips(4)
  const players = clips.map((_, part) => startMix(routeClips(clips, 1 << part)))
  let worstSkew = 0
  let worstOffset = 0

  // Act
  for (let i = 0; i < 50; i++) {
    const target = Math.round((0.1 + ((i * 17 + 1) % 50) * 0.03) * RATE)
    const offsets = players.map((player, part) => {
      player.seek(target)
      return bestLag(clips[part], target, render(player, RATE / 4).left)
    })
    worstSkew = Math.max(worstSkew, Math.max(...offsets) - Math.min(...offsets))
    worstOffset = Math.max(worstOffset, ...offsets.map(Math.abs))
  }

  // Assert
  report('worst relative skew (ms)', worstSkew * 1000 / RATE)
  report('worst absolute seek error (ms)', worstOffset * 1000 / RATE)
  expect(worstSkew).toBeLessThanOrEqual(RATE / 1000)
  expect(worstOffset).toBeLessThanOrEqual(RATE / 1000)
})

test('test_mix_when_slowed_then_voice_keeps_pitch_and_timeline_slows', () => {
  // Arrange
  const [song] = harmonyClips(1)
  const player = startMix([{ left: song, right: song }])

  // Act
  player.speed = 0.75
  player.seek(0)
  const { left } = render(player, 8 * RATE)
  const pitch = comparePitch(song.subarray(0, 6 * RATE), left)

  // Assert
  report('pitch shift at 0.75x (cents)', pitch.cents)
  report('pitch similarity', pitch.similarity)
  expect(pitch.similarity).toBeGreaterThan(0.95)
  expect(Math.abs(pitch.cents)).toBeLessThanOrEqual(4)
  expect(player.position / RATE).toBeCloseTo(6, 2)
})

test('test_mix_when_five_tracks_last_five_minutes_then_all_reach_the_end', () => {
  // Arrange. Check the final second against the sample-wise sum of all five clips.
  const length = 300 * RATE
  const expected = new Float32Array(RATE)
  const clips = harmonyClips(5)
  let worstError = 0
  const player = startMix(clips.map(clip => {
    const samples = new Float32Array(length)
    for (let i = 0; i < length; i += clip.length) samples.set(clip.subarray(0, length - i), i)
    for (let i = 0; i < RATE; i++) expected[i] += samples[length - RATE + i] / clips.length
    return { left: samples, right: samples }
  }))

  // Act
  for (let second = 0; second < 300; second++) {
    const { left, right } = render(player, RATE)
    for (const channel of [left, right]) {
      const maximum = peak(channel)
      expect(maximum).toBeGreaterThan(0.1)
      expect(maximum).toBeLessThanOrEqual(1)
      if (second === 299) worstError = Math.max(worstError, gainError(channel, expected, 1))
    }
  }
  render(player, 128)

  // Assert
  report('final mix relative RMS error', worstError)
  expect(worstError).toBeLessThan(0.005)
  expect(player.ended).toBe(true)
  expect(player.position).toBe(length)
  expect(player.stats.underruns).toBe(0)
})

// Each input combines two different sung parts. The first four pairs share no takes.
function harmonyClips(count: number): Float32Array[] {
  return Array.from({ length: count }, (_, part) => {
    const pcm = vocalPcm(8, 0, `pair-${part}`)
    const mono = (frame: number): number => (pcm[frame * 2] + pcm[frame * 2 + 1]) / 65536
    const clip = new Float32Array(8 * RATE)
    for (let i = 0; i < clip.length; i++) {
      const source = i * ANALYSIS_RATE / RATE
      const first = Math.floor(source)
      const fraction = source - first
      clip[i] = mono(first) * (1 - fraction) + mono(first + 1) * fraction
    }
    const maximum = peak(clip)
    expect(maximum).toBeGreaterThan(0)
    return clip.map(sample => 0.8 * sample / maximum)
  })
}

function routeClips(clips: Float32Array[], leftMask: number): StereoSource[] {
  const silence = new Float32Array(clips[0].length)
  return clips.map((clip, i) => leftMask & (1 << i)
    ? { left: clip, right: silence }
    : { left: silence, right: clip })
}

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

function peak(samples: Float32Array): number {
  let maximum = 0
  for (const sample of samples) maximum = Math.max(maximum, Math.abs(sample))
  return maximum
}

function gainError(output: Float32Array, baseline: Float32Array, gain: number): number {
  let power = 0
  let error = 0
  for (let i = RATE / 5; i < output.length; i++) {
    power += baseline[i] ** 2
    error += (output[i] - gain * baseline[i]) ** 2
  }
  expect(power).toBeGreaterThan(0)
  return Math.sqrt(error / power)
}

function bestLag(source: Float32Array, target: number, output: Float32Array): number {
  const radius = RATE / 500
  let best = -1
  let offset = 0
  for (let lag = -radius; lag <= radius; lag++) {
    let product = 0
    let power = 0
    let outputPower = 0
    for (let i = 0; i < output.length; i++) {
      const sample = source[target + i + lag]
      product += sample * output[i]
      power += sample * sample
      outputPower += output[i] * output[i]
    }
    const similarity = product / Math.sqrt(power * outputPower)
    if (similarity > best) {
      best = similarity
      offset = lag
    }
  }
  expect(best).toBeGreaterThan(0.99)
  return offset
}

// Frequency scaling dilates the lag axis of the waveform autocorrelation.
// Compare all the voices together without assuming a fixed note or pitch.
function comparePitch(source: Float32Array, output: Float32Array): { cents: number; similarity: number } {
  const original = autocorrelation(source)
  const slowed = autocorrelation(output)
  let best = { cents: NaN, similarity: -1 }
  for (let cents = -600; cents <= 600; cents++) {
    const ratio = 2 ** (cents / 1200)
    let product = 0
    let power = 0
    let outputPower = 0
    for (let lag = RATE / 1000; lag <= RATE / 75; lag++) {
      const x = lag * ratio
      const i = Math.floor(x)
      const value = original[i] + (x - i) * (original[i + 1] - original[i])
      product += value * slowed[lag]
      power += value ** 2
      outputPower += slowed[lag] ** 2
    }
    const similarity = product / Math.sqrt(power * outputPower)
    if (similarity > best.similarity) best = { cents, similarity }
  }
  return best
}

function autocorrelation(samples: Float32Array): Float64Array {
  const result = new Float64Array(RATE / 50)
  for (let lag = 0; lag < result.length; lag++) {
    let sum = 0
    for (let i = lag; i < samples.length; i++) sum += samples[i] * samples[i - lag]
    result[lag] = sum
  }
  return result
}

function report(type: string, value: number): void {
  test.info().annotations.push({ type, description: String(value) })
}
