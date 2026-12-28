import { RATE, type Song } from './song'

export const hasEngine = !!document.querySelector('meta[name="fadermancer-engine"][content="local"]')
const analysisRate = 44_100

export async function separateSong(file: File, acappella: boolean, signal: AbortSignal): Promise<Song> {
  if (!hasEngine) {
    throw new Error('單曲自動分離需使用本機版。離線版可直接選曲、載入 2 至 8 個聲部音檔或一份 MIDI。')
  }
  const pcm = await toPCM(file)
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
  if (!Number.isInteger(count) || count < 3 || count > 6 || samples.length !== count * frames) {
    throw new Error('分離結果不完整，請重新試一次。')
  }
  const tracks = Array.from({ length: count }, (_, i) => {
    const left = samples.slice(i * frames, (i + 1) * frames)
    return { left, right: left.slice(), name: partName(i, count, acappella) }
  })
  const recording = { pcm: new Blob([samples], { type: 'application/octet-stream' }), acappella }
  return { title: file.name.replace(/\.[^.]+$/, ''), kind: 'separated', tracks, recording }
}

export function partName(i: number, count: number, acappella: boolean): string {
  if (i === count - 1) return acappella ? '其餘聲音' : '伴奏與殘音'
  const label = i === 0 ? '高' : i === count - 2 ? '低' : '中'
  return '人聲 ' + (i + 1) + ' · ' + label
}

async function toPCM(file: File): Promise<Int16Array<ArrayBuffer>> {
  const ctx = new OfflineAudioContext(2, 1, analysisRate)
  const audio = await ctx.decodeAudioData(await file.arrayBuffer()).catch(() => {
    throw new Error('瀏覽器無法解碼這段錄音。請試用 WAV 或 MP3。')
  })
  if (audio.duration < 1 || audio.duration > 600 || audio.numberOfChannels > 2) {
    throw new Error('請使用 1 秒到 10 分鐘的單聲道或立體聲錄音。')
  }
  const out = new Int16Array(audio.length * 2)
  for (let ch = 0; ch < 2; ch++) {
    const channel = audio.getChannelData(ch % audio.numberOfChannels)
    for (let i = 0; i < channel.length; i++) {
      out[2 * i + ch] = Math.round(Math.max(-1, Math.min(1, channel[i])) * 32767)
    }
  }
  return out
}
