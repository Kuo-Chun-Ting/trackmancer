// Adapted from piano-accompaniment/shared/clip/selection.ts (b8a7c21).
export const MAX_AUDIO_SECONDS = 600
export type ClipRange = { start: number; end: number }

export type VideoSelection = {
  videoId: string
  range: ClipRange
  volume: number
  acappella: boolean
}

export function videoUrl(input: string): URL {
  const text = input.trim()
  const markdown = /^\[[^\]\n]*\]\((https?:\/\/[^\s()]+)\)$/i.exec(text)
  return new URL(markdown?.[1] ?? text)
}

export function parseVideo(input: string): string | undefined {
  let url: URL
  try { url = videoUrl(input) } catch { return }
  if (!['http:', 'https:'].includes(url.protocol) || url.port || url.username || url.password) return
  const { hostname, pathname, searchParams } = url
  if (hostname === 'youtu.be') return /^\/([\w-]{11})\/?$/.exec(pathname)?.[1]
  if (!['www.youtube.com', 'youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(hostname)) return
  if (pathname === '/watch') {
    const id = searchParams.get('v')
    return id && /^[\w-]{11}$/.test(id) ? id : undefined
  }
  return /^\/(?:shorts|embed)\/([\w-]{11})\/?$/.exec(pathname)?.[1]
}

export function resizeClip(range: ClipRange, side: keyof ClipRange, seconds: number, duration: number): ClipRange {
  const value = Math.round(seconds * 10) / 10
  const { start, end } = range
  if (side === 'start') return { start: Math.max(0, end - MAX_AUDIO_SECONDS, Math.min(value, end - 1)), end }
  return { start, end: Math.min(duration, start + MAX_AUDIO_SECONDS, Math.max(value, start + 1)) }
}

export function moveClip(range: ClipRange, offset: number, duration: number): ClipRange {
  const delta = Math.max(-range.start, Math.min(duration - range.end, Math.round(offset)))
  return { start: range.start + delta, end: range.end + delta }
}

export function parseSeconds(text: string): number {
  const match = /^(?:(\d+):([0-5]?\d)|(\d+))(\.\d{1,3})?$/.exec(text.trim())
  if (!match) return NaN
  return Number(match[1] ?? 0) * 60 + Number(match[2] ?? match[3]) + Number(match[4] ?? 0)
}

function timestamp(input: string): number {
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(input)
  if (!match || !input) return parseSeconds(input)
  return Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0)
}

export function videoRange(input: string): ClipRange | undefined {
  const url = videoUrl(input)
  const raw = url.searchParams.get('start') ?? url.searchParams.get('t') ?? new URLSearchParams(url.hash.slice(1)).get('t')
  const until = url.searchParams.get('end')
  if (!raw && !until) return
  const start = timestamp(raw ?? '0')
  const end = until ? timestamp(until) : start + 30
  if (!Number.isFinite(start) || !Number.isFinite(end)) throw new Error('影片時間格式有誤，請修正連結中的時間。')
  return { start, end }
}

export function framesFor(audio: Pick<AudioBuffer, 'length' | 'sampleRate'>, range?: ClipRange): {
  offset: number; frames: number
} {
  const rate = audio.sampleRate
  const offset = range ? Math.round(range.start * rate) : 0
  const end = range ? Math.round(range.end * rate) : audio.length
  const frames = end - offset
  if (!Number.isFinite(frames) || offset < 0 || frames < rate || frames > MAX_AUDIO_SECONDS * rate) {
    throw new Error('請選擇 1 秒到 10 分鐘的範圍。')
  }
  if (end > audio.length) throw new Error('選段超出錄音長度，請調整時間或選擇整首。')
  return { offset, frames }
}

export function clipAt(position: number, duration: number, length = MAX_AUDIO_SECONDS): ClipRange {
  const end = Math.min(duration, length, MAX_AUDIO_SECONDS)
  return moveClip({ start: 0, end }, Math.floor(position), duration)
}

export function horizontalStep(event: KeyboardEvent): number {
  if (event.metaKey || event.ctrlKey || event.altKey) return 0
  const seconds = event.shiftKey ? 1 : 5
  if (event.key === 'ArrowLeft') return -seconds
  return event.key === 'ArrowRight' ? seconds : 0
}
