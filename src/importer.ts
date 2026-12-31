import midi from '@tonejs/midi'
import { MAX_VOICES, RATE, type Song } from './song'
import { renderVoice } from './synth'

export { demoSong } from './synth'

export const MAX_BYTES = 120 * 1024 ** 2
const MAX_TRACK_SECONDS = 1536

type Split = (file: File) => Promise<Song>

export async function importSong(files: File[], split?: Split): Promise<Song> {
  if (files.reduce((sum, file) => sum + file.size, 0) > MAX_BYTES) {
    throw new Error('檔案合計超過 120 MiB。請改用較小的檔案。')
  }
  if (files.some(file => /\.midi?$/i.test(file.name))) {
    if (files.length !== 1) throw new Error('請單獨選取一份多聲部 MIDI。')
    return importMidi(files[0])
  }
  if (files.length === 1 && split) return split(files[0])
  if (files.length < 2 || files.length > MAX_VOICES) {
    throw new Error(`請一次選取 2 至 ${MAX_VOICES} 個聲部音檔。`)
  }
  return importAudio(files)
}

async function importAudio(files: File[]): Promise<Song> {
  const context = new OfflineAudioContext(2, 1, RATE)
  const recordings: AudioBuffer[] = []
  let frames = 0
  for (const file of files) {
    const buffer = await decodeFile(context, file)
    frames = Math.max(frames, buffer.length)
    checkLength(frames, files.length)
    recordings.push(buffer)
  }
  const tracks = files.map(file => {
    const audio = recordings.shift()!
    const left = new Float32Array(frames)
    const right = new Float32Array(frames)
    audio.copyFromChannel(left, 0)
    audio.copyFromChannel(right, audio.numberOfChannels === 1 ? 0 : 1)
    return { name: fileStem(file), left, right }
  })
  return { title: '我的分軌練習', kind: 'audio', tracks }
}

async function decodeFile(context: OfflineAudioContext, file: File): Promise<AudioBuffer> {
  let audio: AudioBuffer
  try {
    audio = await context.decodeAudioData(await file.arrayBuffer())
  } catch {
    throw new Error(`無法解碼「${file.name}」。請檢查檔案或轉成 WAV、MP3 再試。`)
  }
  if (audio.numberOfChannels > 2) {
    throw new Error(`「${file.name}」超過兩個聲道。請將每個聲部存成單聲道或立體聲檔。`)
  }
  return audio
}

async function importMidi(file: File): Promise<Song> {
  const score = await readMidi(file)
  const voices = score.tracks.filter(track => track.notes.some(note => note.duration > 0))
  if (voices.length < 2 || voices.length > MAX_VOICES) {
    throw new Error(`MIDI 需要 2 至 ${MAX_VOICES} 個有音符的聲部。請確認各聲部有各自的音軌或頻道。`)
  }
  const frames = Math.ceil(score.duration * RATE)
  checkLength(frames, voices.length)
  const tracks = voices.map(({ name, notes }, index) =>
    renderVoice({ name: trackName(name) || `聲部 ${index + 1}`, notes }, frames)
  )
  return { title: fileStem(file), kind: 'midi', tracks }
}

async function readMidi(file: File): Promise<midi.Midi> {
  try {
    return new midi.Midi(await file.arrayBuffer())
  } catch {
    throw new Error(`無法讀取「${file.name}」。請選擇有效的 MIDI 檔。`)
  }
}

function checkLength(frames: number, tracks: number): void {
  if (!Number.isFinite(frames) || frames < 1) throw new Error('檔案沒有可播放的內容。')
  const limit = Math.min(600, MAX_TRACK_SECONDS / tracks)
  if (frames > limit * RATE) {
    throw new Error(`匯入 ${tracks} 個聲部時，每軌最長 ${Math.floor(limit)} 秒。請先裁切練習段落。`)
  }
}

function fileStem(file: File): string {
  return file.name.replace(/\.[^.]+$/, '').trim() || file.name
}

function trackName(name: string): string {
  // The MIDI parser maps each byte to a character. Recover UTF-8 labels when possible.
  try {
    const bytes = Uint8Array.from(name, char => char.charCodeAt(0))
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim()
  } catch {
    return name.trim()
  }
}
