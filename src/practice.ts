import { partName } from './separation'
import { RATE, type Song } from './song'
import { get } from './ui'

type Practice = { title: string; acappella: boolean; scale: number; audio: string[] }
const embedded = document.getElementById('practice')
export const practice: Practice | null = embedded ? JSON.parse(embedded.textContent!) : null
const canPublish = !!document.querySelector('meta[name="trackmancer-share"][content="s3"]')

export async function readPractice(signal: AbortSignal): Promise<Song> {
  if (!practice) throw new Error('找不到練習曲。')
  const context = new OfflineAudioContext(1, 1, RATE)
  const tracks: Song['tracks'] = []
  for (const encoded of practice.audio) {
    signal.throwIfAborted()
    const data = atob(encoded)
    const bytes = new Uint8Array(data.length)
    for (let i = 0; i < data.length; i++) bytes[i] = data.charCodeAt(i)
    const buffer = await context.decodeAudioData(bytes.buffer).catch(() => {
      throw new Error('無法解碼練習網頁的 FLAC 聲部，請使用新版 Chrome 或 Safari。')
    })
    const left = buffer.getChannelData(0)
    if (practice.scale !== 1) {
      for (let i = 0; i < left.length; i++) left[i] *= practice.scale
    }
    const name = partName(tracks.length, practice.audio.length, practice.acappella)
    tracks.push({ name, left, right: left.slice() })
  }
  return { title: practice.title, kind: 'separated', tracks, acappella: practice.acappella }
}

export function showSharing(song: Song): void {
  const local = get<HTMLButtonElement>('#export')
  const remote = get<HTMLButtonElement>('#publish')
  const status = get('#shareStatus')
  status.textContent = ''
  get('#sharing').hidden = !song.recording
  local.disabled = remote.disabled = false
  remote.hidden = !canPublish
  local.onclick = remote.onclick = null
  if (!song.recording) return
  local.onclick = () => void save(false)
  remote.onclick = () => {
    if (confirm('確認有權分享此錄音並上傳曲名與全部聲部至 S3？任何持有連結者都可下載，連結最長有效 7 天。到期不會自動刪除雲端檔案。')) void save(true)
  }

  async function save(publish: boolean): Promise<void> {
    local.disabled = remote.disabled = true
    status.textContent = publish ? '正在上傳練習網頁…' : '正在打包練習網頁…'
    const current = local.onclick
    try {
      const result = await createPractice(song, publish)
      if (publish) {
        const link = await result.text()
        if (local.onclick === current) status.textContent = link
      } else {
        download(await result.blob())
        if (local.onclick === current) status.textContent = '下載完成後可直接用桌機瀏覽器開啟。'
      }
    } catch (error) {
      if (local.onclick === current) status.textContent = error instanceof Error ? error.message : '匯出失敗。'
    } finally {
      if (local.onclick === current) local.disabled = remote.disabled = false
    }
  }
}

async function createPractice(song: Song, publish: boolean): Promise<Response> {
  const { pcm } = song.recording!
  const params = new URLSearchParams({
    title: song.title, count: String(song.tracks.length), acappella: String(!!song.acappella), publish: String(publish)
  })
  const res = await fetch('/api/practice?' + params, { method: 'POST', body: pcm })
  if (!res.ok) {
    const message = await res.json().catch(() => null)
    throw new Error(message?.detail || '無法匯出，請確認本機練習室仍在執行。')
  }
  return res
}

function download(blob: Blob): void {
  const link = document.createElement('a')
  link.download = '合唱練習.html'
  link.href = URL.createObjectURL(blob)
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}
