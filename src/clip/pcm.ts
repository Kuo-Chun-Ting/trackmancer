import { framesFor, type ClipRange } from './selection'

export const ANALYSIS_RATE = 44_100

export function toPCM(audio: AudioBuffer, range?: ClipRange): Int16Array<ArrayBuffer> {
  const { offset, frames } = framesFor(audio, range)
  const out = new Int16Array(frames * 2)
  for (let ch = 0; ch < 2; ch++) {
    const channel = audio.getChannelData(ch % audio.numberOfChannels)
    for (let i = 0; i < frames; i++) {
      out[2 * i + ch] = Math.round(Math.max(-1, Math.min(1, channel[offset + i])) * 32767)
    }
  }
  return out
}

// WAV header from piano-accompaniment/shared/clip/pcm.ts (b8a7c21).
export function encodeClip(pcm: Int16Array<ArrayBuffer>): Blob {
  const bytes = pcm.byteLength
  const rate = ANALYSIS_RATE
  const count = 2
  const output = new Uint8Array(44)
  const view = new DataView(output.buffer)
  const tag = (at: number, name: string) => output.set(new TextEncoder().encode(name), at)
  tag(0, 'RIFF')
  view.setUint32(4, bytes + 36, true)
  tag(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, count, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * count * 2, true)
  view.setUint16(32, count * 2, true)
  view.setUint16(34, 16, true)
  tag(36, 'data')
  view.setUint32(40, bytes, true)
  return new Blob([output, pcm], { type: 'audio/wav' })
}
