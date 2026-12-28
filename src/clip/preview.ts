import { get } from '../ui'
import { framesFor, type ClipRange } from './selection'

const host = get('#clipVideo')
const listen = get<HTMLButtonElement>('#listenClip')
const show = get<HTMLButtonElement>('#showVideo')
const external = get<HTMLAnchorElement>('#openVideo')
const studio = get<HTMLAnchorElement>('#clipStudio')
let context: AudioContext | undefined

export function stopPreview(): void {
  host.replaceChildren()
  show.setAttribute('aria-expanded', 'false')
  get('span', show).textContent = '預覽 YouTube'
  if (context) void context.close()
  context = undefined
  listen.textContent = '試聽錄音'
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
  const playing = !!context
  stopPreview()
  if (playing) return
  const { offset, frames } = framesFor(audio, range)
  const ctx = new AudioContext()
  context = ctx
  try {
    await ctx.resume()
    if (ctx !== context) return
    const source = ctx.createBufferSource()
    source.buffer = audio
    source.connect(ctx.destination)
    source.onended = () => { if (ctx === context) stopPreview() }
    source.start(0, offset / audio.sampleRate, frames / audio.sampleRate)
    listen.textContent = '停止試聽'
  } catch (error) {
    if (ctx !== context) return
    stopPreview()
    throw error
  }
}
