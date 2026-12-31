import { clock, get, setIcon } from '../ui'
import { framesFor, type ClipRange } from './selection'

const host = get('#clipVideo')
const listen = get<HTMLButtonElement>('#listenClip')
const show = get<HTMLButtonElement>('#showVideo')
const external = get<HTMLAnchorElement>('#openVideo')
const studio = get<HTMLAnchorElement>('#clipStudio')
const scrub = get<HTMLInputElement>('#clipScrub')
const monitor = get<HTMLInputElement>('#clipMonitor')
const cursor = get('#clipCursor')
const time = get('#clipTime')
const stop = get<HTMLButtonElement>('#clipStop')
let start = 0
let end = 0
let position = 0
let playing: { context: AudioContext; gain: GainNode; origin: number } | undefined
let animation = 0

export function setPreviewRange(duration: number, left: number, right: number): void {
  start = left
  end = right
  scrub.max = String(duration)
  scrub.disabled = listen.disabled
  render(start)
}

function render(seconds: number): void {
  position = Math.min(end, Math.max(start, seconds))
  scrub.value = String(position)
  const duration = Number(scrub.max)
  cursor.style.left = (duration ? position / duration * 100 : 0) + '%'
  const text = clock(position) + ' / ' + clock(duration)
  if (time.textContent !== text) time.textContent = text
  stop.disabled = !playing && position === start
}

function update(): void {
  if (!playing) return
  render(playing.context.currentTime - playing.origin)
  animation = requestAnimationFrame(update)
}

function pauseAt(seconds: number): void {
  cancelAnimationFrame(animation)
  if (playing) void playing.context.close()
  playing = undefined
  setIcon(listen, 'play')
  listen.setAttribute('aria-label', '試聽錄音')
  listen.setAttribute('aria-pressed', 'false')
  render(seconds)
}

stop.onclick = () => pauseAt(start)
scrub.oninput = () => pauseAt(scrub.valueAsNumber)
monitor.oninput = () => {
  if (playing) playing.gain.gain.value = monitor.valueAsNumber / 100
}

export function stopPreview(): void {
  host.replaceChildren()
  show.setAttribute('aria-expanded', 'false')
  get('span', show).textContent = '預覽 YouTube'
  pauseAt(start)
}

// The cross-origin player is an optional visual reference. Never connect it to Web Audio.
export function setVideo(id: string | undefined, range?: ClipRange, valid = true): void {
  get('#videoTools').hidden = !id
  const handoff = get('#handoff')
  handoff.hidden = !id || !valid || location.protocol !== 'file:'
  if (!id) return
  if (!handoff.hidden) {
    const params = new URLSearchParams({ youtube: id })
    if (range) {
      params.set('start', String(range.start))
      params.set('end', String(range.end))
    }
    studio.href = get<HTMLAnchorElement>('#goLocal').href + '#' + params
  }
  const start = Math.floor(range?.start ?? 0)
  external.href = 'https://www.youtube.com/watch?v=' + id + '&t=' + start
  show.hidden = location.protocol === 'file:'
  show.onclick = () => {
    const open = host.childElementCount > 0
    stopPreview()
    if (open) return
    const url = new URL('https://www.youtube-nocookie.com/embed/' + id)
    if (range) {
      url.searchParams.set('start', String(start))
      url.searchParams.set('end', String(Math.ceil(range.end)))
    }
    const frame = document.createElement('iframe')
    frame.title = 'YouTube 選段預覽'
    frame.referrerPolicy = 'origin'
    frame.allowFullscreen = true
    frame.src = url.href
    host.append(frame)
    show.setAttribute('aria-expanded', 'true')
    get('span', show).textContent = '關閉預覽'
  }
}

export async function previewAudio(audio: AudioBuffer, range?: ClipRange): Promise<void> {
  if (playing) return pauseAt(playing.context.currentTime - playing.origin)
  if (host.childElementCount) stopPreview()
  const { offset, frames } = framesFor(audio, range)
  if (position >= end) position = start
  const ctx = new AudioContext()
  const gain = ctx.createGain()
  playing = { context: ctx, gain, origin: ctx.currentTime - position }
  setIcon(listen, 'pause')
  listen.setAttribute('aria-label', '暫停試聽')
  listen.setAttribute('aria-pressed', 'true')
  try {
    await ctx.resume()
    if (ctx !== playing?.context) return
    const source = ctx.createBufferSource()
    source.buffer = audio
    gain.gain.value = monitor.valueAsNumber / 100
    source.connect(gain).connect(ctx.destination)
    source.onended = () => { if (ctx === playing?.context) pauseAt(start) }
    playing.origin = ctx.currentTime - position
    source.start(0, position, (offset + frames) / audio.sampleRate - position)
    update()
  } catch (error) {
    if (ctx !== playing?.context) return
    stopPreview()
    throw error
  }
}
