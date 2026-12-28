import { MAX_BYTES } from './importer'
import { ANALYSIS_RATE as analysisRate, toPCM } from './clip/pcm'
import type { ClipRange } from './clip/selection'
import { RATE, type Song } from './song'

export const hasEngine = !!document.querySelector('meta[name="trackmancer-engine"][content="local"]')

export async function separateSong(file: File, acappella: boolean, signal: AbortSignal): Promise<Song> {
  if (!hasEngine) {
    throw new Error('單曲自動分離需使用本機版。離線版可直接選曲、載入 2 至 8 個聲部音檔或一份 MIDI。')
  }
  const audio = await decodeRecording(file)
  return separateBuffer(audio, file.name.replace(/\.[^.]+$/, ''), acappella, signal)
}

export async function separateBuffer(audio: AudioBuffer, title: string, acappella: boolean,
  signal: AbortSignal, range?: ClipRange): Promise<Song> {
  signal.throwIfAborted()
  const pcm = toPCM(audio, range)
  const res = await fetch('/api/separate?acappella=' + acappella, {
    method: 'POST', headers: { 'Content-Type': 'application/octet-stream' },
    body: pcm, signal
  })
  if (!res.ok) {
    const info = await res.json().catch(() => null)
    throw new Error(info?.detail || '分離服務無法處理這首歌。請確認本機服務仍在執行。')
  }
  const count = Number(res.headers.get('X-Parts'))
  const frames = Math.ceil(pcm.length / 2 * RATE / analysisRate)
  const samples = new Float32Array(await res.arrayBuffer())
  if (!Number.isInteger(count) || count < 2 || count > 6 || samples.length !== count * frames) {
    throw new Error('分離結果不完整，請重新試一次。')
  }
  const tracks = Array.from({ length: count }, (_, i) => {
    const left = samples.slice(i * frames, (i + 1) * frames)
    return { left, right: left.slice(), name: partName(i, count, acappella) }
  })
  const recording = { pcm: new Blob([samples], { type: 'application/octet-stream' }), acappella }
  return { title, kind: 'separated', tracks, recording }
}

export function partName(i: number, count: number, acappella: boolean): string {
  if (i === count - 1) return acappella ? '其餘聲音' : '伴奏與殘音'
  if (count === 2) return '已分出的人聲'
  const label = i === 0 ? '高' : i === count - 2 ? '低' : '中'
  return '人聲 ' + (i + 1) + ' · ' + label
}

export async function decodeRecording(file: File): Promise<AudioBuffer> {
  if (file.size > MAX_BYTES) throw new Error('檔案超過 120 MiB，請選擇較小的錄音。')
  const ctx = new OfflineAudioContext(2, 1, analysisRate)
  const audio = await ctx.decodeAudioData(await file.arrayBuffer()).catch(() => {
    throw new Error('瀏覽器無法讀取這個檔案的聲音。影片請試用 MP4，也可改用 WAV 或 MP3。')
  })
  if (audio.duration < 1 || audio.numberOfChannels > 2) {
    throw new Error('請使用至少 1 秒的單聲道或立體聲錄音。')
  }
  return audio
}
