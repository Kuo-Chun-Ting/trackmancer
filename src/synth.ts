import { RATE, type Song } from './song'

type Note = { midi: number; time: number; duration: number; velocity: number }
type Voice = { name: string; notes: Note[] }

export function demoSong(): Song {
  const names = ['女高音', '女低音', '男高音', '男低音']
  const pitches = [65, 62, 58, 46]
  const tracks = names.map((name, index) =>
    renderVoice({ name, notes: warmUp(pitches[index]) }, 36 * RATE)
  )
  return { title: '晨光暖聲練習', kind: 'demo', tracks }
}

// Four five-note scales, up and down, moving up a semitone after each breath.
function warmUp(start: number): Note[] {
  const steps = [0, 2, 4, 5, 7, 5, 4, 2, 0]
  return [0, 1, 2, 3].flatMap(round => steps.map((step, beat) => ({
    midi: start + round + step,
    time: round * 9 + beat * 0.75,
    duration: beat === 8 ? 2.45 : 0.71,
    velocity: 0.72 + 0.18 * Math.sin(Math.PI * beat / 8),
  })))
}

export function renderVoice(voice: Voice, frames: number): Song['tracks'][number] {
  const samples = new Float32Array(frames)
  for (const note of voice.notes) addNote(samples, note)
  let peak = 1
  for (let i = 0; i < frames; i++) peak = Math.max(peak, Math.abs(samples[i]))
  if (peak > 1) {
    for (let i = 0; i < frames; i++) samples[i] /= peak
  }
  return { name: voice.name, left: samples, right: samples.slice() }
}

function addNote(samples: Float32Array, note: Note): void {
  const { midi, time, duration, velocity } = note
  const start = Math.round(time * RATE)
  const count = Math.min(Math.round(duration * RATE), samples.length - start)
  const frequency = 440 * 2 ** ((midi - 69) / 12)
  const wave = vowelWave(frequency)
  const step = frequency * wave.length / RATE
  const vibrato = 2 * Math.PI * (4.8 + midi % 7 * 0.11) / RATE
  let phase = 0
  for (let i = 0; i < count; i++) {
    const attack = Math.min(1, i / (0.06 * RATE))
    const release = Math.min(1, (count - 1 - i) / (0.12 * RATE))
    const index = Math.floor(phase)
    const next = index === wave.length - 1 ? 0 : index + 1
    const value = wave[index] + (wave[next] - wave[index]) * (phase - index)
    samples[start + i] += value * velocity * attack * release
    phase += step * (1 + 0.003 * attack * Math.sin(i * vibrato))
    if (phase >= wave.length) phase -= wave.length
  }
}

// A rounded vowel with two broad resonances. Reuse one cycle per pitch.
const waves = new Map<number, Float32Array>()

function vowelWave(frequency: number): Float32Array {
  const existing = waves.get(frequency)
  if (existing) return existing
  const wave = new Float32Array(1024)
  for (let h = 1; h <= 20 && frequency * h < RATE / 2; h++) {
    const hz = frequency * h
    const low = Math.exp(-(((hz - 550) / 180) ** 2))
    const high = Math.exp(-(((hz - 950) / 170) ** 2))
    const gain = (0.42 + 0.46 * low + 0.25 * high) / h
    for (let i = 0; i < wave.length; i++) {
      wave[i] += gain * Math.sin(2 * Math.PI * h * i / wave.length)
    }
  }
  waves.set(frequency, wave)
  return wave
}
