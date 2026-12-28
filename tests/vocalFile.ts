import { readFileSync } from 'node:fs'

const headerSize = 44
const rate = 44_100
const channels = 2
const recordings = new Map<string, Buffer>()

function recording(name = 'mix'): Buffer {
  const source = recordings.get(name)
  if (source) return source
  const file = readFileSync(new URL(`./fixtures/voices/${name}.wav`, import.meta.url))
  if (file.toString('ascii', 0, 4) !== 'RIFF' || file.toString('ascii', 8, 16) !== 'WAVEfmt ' ||
      file.readUInt16LE(20) !== 1 || file.readUInt16LE(22) !== channels || file.readUInt32LE(24) !== rate ||
      file.readUInt16LE(34) !== 16 || file.toString('ascii', 36, 40) !== 'data' ||
      file.readUInt32LE(40) !== file.length - headerSize || file.length !== headerSize + rate * channels * 2 * 8) {
    throw new Error('真人和聲混音需為 8 秒、44.1 kHz、立體聲 PCM16 WAV。')
  }
  recordings.set(name, file)
  return file
}

export function vocalPcm(seconds: number, startSeconds = 0, name = 'mix'): Int16Array<ArrayBuffer> {
  const data = recording(name).subarray(headerSize)
  const samples = new Int16Array(Math.round(seconds * rate) * channels)
  const bytes = Buffer.from(samples.buffer)
  const start = Math.round(startSeconds * rate) * channels * samples.BYTES_PER_ELEMENT
  const copied = data.copy(bytes, 0, start % data.length)
  if (copied < bytes.length) bytes.fill(data, copied)
  return samples
}

export function vocalWav(seconds: number, startSeconds = 0, name = 'mix'): Buffer {
  const pcm = vocalPcm(seconds, startSeconds, name)
  const wav = Buffer.concat([recording(name).subarray(0, headerSize), Buffer.from(pcm.buffer)])
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.writeUInt32LE(pcm.byteLength, 40)
  return wav
}

type VocalFile = { name: string; mimeType: string; buffer: Buffer }

export function vocalFile(name: string, seconds: number, startSeconds = 0): VocalFile {
  return { name, mimeType: 'audio/wav', buffer: vocalWav(seconds, startSeconds) }
}

export function vocalTracks(count = 4, seconds = 8): VocalFile[] {
  return Array.from({ length: count }, (_, index) => ({
    name: `和聲 ${index + 1}.wav`, mimeType: 'audio/wav', buffer: vocalWav(seconds, 0, `pair-${index}`)
  }))
}
