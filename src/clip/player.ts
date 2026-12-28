import type { ClipRange } from './selection'
import { parseVideo } from './selection'

export interface ClipPlayer {
  readonly duration: number
  readonly position: number
  readonly state: 'playing' | 'paused' | 'buffering' | 'ended' | 'waiting'
  readonly title: string
  readonly normalSpeed: boolean
  readonly valid: boolean
  muted: boolean
  volume: number
  preview: (position?: number) => void
  seek: (position: number) => void
  reloadFrame: (position: number) => void
  prepareRecording: (signal: AbortSignal) => void
  play: (range: ClipRange) => Promise<void>
  pause: () => void
  destroy: () => void
}

interface YouTubePlayer {
  getVolume(): number
  setVolume(value: number): void
  mute(): void
  unMute(): void
  isMuted(): boolean
  getDuration(): number
  getCurrentTime(): number
  getPlaybackRate(): number
  getPlayerState(): number
  getVideoUrl(): string
  getVideoData?(): { title?: string; isLive?: boolean }
  loadVideoById(options: { videoId: string; startSeconds: number; endSeconds?: number }): void
  playVideo(): void
  seekTo(seconds: number, allowSeekAhead: boolean): void
  pauseVideo(): void
  destroy(): void
}
interface YouTubeAPI {
  Player: new (node: HTMLElement, options: {
    videoId: string
    width: string
    height: string
    playerVars: { origin: string; playsinline: number; controls: number; disablekb: number }
    events: { onStateChange: (event: { data: number }) => void; onReady: () => void; onError: (event: { data: number }) => void; onAutoplayBlocked: () => void }
  }) => YouTubePlayer
}

const youtube = () => window as Window & { YT?: YouTubeAPI; onYouTubeIframeAPIReady?: () => void }
let loading: Promise<YouTubeAPI> | undefined

function loadAPI(): Promise<YouTubeAPI> {
  const host = youtube()
  if (host.YT?.Player) return Promise.resolve(host.YT)
  if (loading) return loading
  loading = new Promise<YouTubeAPI>((resolve, reject) => {
    const script = document.createElement('script')
    const timer = setTimeout(fail, 15000)
    function fail(): void {
      clearTimeout(timer)
      script.remove()
      loading = undefined
      delete host.onYouTubeIframeAPIReady
      reject(new Error('unavailable'))
    }
    host.onYouTubeIframeAPIReady = () => {
      if (!host.YT?.Player) return fail()
      clearTimeout(timer)
      delete host.onYouTubeIframeAPIReady
      resolve(host.YT)
    }
    script.src = 'https://www.youtube.com/iframe_api'
    script.onerror = fail
    document.head.append(script)
  })
  return loading
}

function playerState(code: number): ClipPlayer['state'] {
  switch (code) {
    case 0: return 'ended'
    case 1: return 'playing'
    case 2: return 'paused'
    case 3: return 'buffering'
    default: return 'waiting'
  }
}

/** What the requests and the events add to the state that YouTube reports. */
type Playback = {
  /** Playing was asked for, and neither a pause nor an error has ended that since. */
  requested: boolean
  /** A pause was asked for after that. */
  pausing: boolean
  /** Loading went back to unstarted or failed. If it does not go on by itself, only loading the video again helps. */
  broken: boolean
  last?: ClipPlayer['state']
}

/**
 * YouTube goes from buffering back to unstarted when a pause or missing data ends the loading, and sends no error.
 * A first load passes through the same states and then plays.
 */
function follow(playback: Playback, state: ClipPlayer['state']): void {
  if (state === 'playing' || state === 'buffering') playback.broken = false
  if (state === 'waiting' && playback.last === 'buffering') {
    playback.broken = true
    // Without a pause the data may still arrive, and then the video plays.
    if (playback.pausing) playback.requested = false
  }
  playback.last = state
}

function youtubePlayer(player: YouTubePlayer, id: string, playback: Playback): ClipPlayer {
  function load(startSeconds: number, endSeconds?: number): void {
    Object.assign(playback, { requested: true, pausing: false, broken: false })
    player.loadVideoById({ videoId: id, startSeconds, ...(endSeconds !== undefined && { endSeconds }) })
  }
  return {
    get duration() { return player.getDuration() },
    get position() { return player.getCurrentTime() },
    get normalSpeed() { return player.getPlaybackRate() === 1 },
    get muted() { return player.isMuted() },
    set muted(value: boolean) {
      if (value) player.mute()
      else player.unMute()
    },
    get volume() { return player.isMuted() ? 0 : Math.round(player.getVolume()) },
    set volume(value: number) {
      player.setVolume(value)
      if (value > 0 && player.isMuted()) player.unMute()
    },
    get title() { return player.getVideoData?.().title || id },
    get valid() {
      return parseVideo(player.getVideoUrl()) === id && !player.getVideoData?.().isLive
    },
    // YouTube also reports "unstarted" while a requested video loads. It will play once it has loaded.
    get state() {
      const state = playerState(player.getPlayerState())
      return state === 'waiting' && playback.requested ? 'buffering' : state
    },
    // During preview the user can still move the endpoint. Only recording fixes both limits.
    preview(position) {
      if (playback.broken) return load(position ?? 0)
      Object.assign(playback, { requested: true, pausing: false })
      if (position !== undefined) player.seekTo(position, true)
      player.playVideo()
    },
    seek: position => playback.broken ? load(position) : player.seekTo(position, true),
    reloadFrame: position => load(position),
    prepareRecording(signal) {
      const volume = player.getVolume()
      const muted = player.isMuted()
      signal.addEventListener('abort', () => {
        if (muted) player.mute()
        player.setVolume(volume)
      }, { once: true })
      player.setVolume(100)
      if (muted) player.unMute()
    },
    // The cue may report a rounded duration. Let the video finish naturally at the tail.
    play: async ({ start, end }) => load(start, end === player.getDuration() ? undefined : end),
    pause() {
      playback.pausing = true
      // Already back at unstarted, YouTube stays there and reports nothing more.
      if (playback.broken) playback.requested = false
      player.pauseVideo()
    },
    destroy: () => player.destroy(),
  }
}

export async function createPlayer(host: HTMLElement, videoId: string, signal: AbortSignal, failed: (reason: string) => void,
  stateChanged: (state: ClipPlayer['state']) => void): Promise<ClipPlayer> {
  const api = await loadAPI()
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    // Pass the site origin only. The rest of the app uses no-referrer.
    const frame = document.createElement('iframe')
    frame.title = 'YouTube 影片'
    frame.allow = 'autoplay; encrypted-media; picture-in-picture'
    frame.allowFullscreen = true
    frame.referrerPolicy = 'origin'
    const params = new URLSearchParams({ enablejsapi: '1', origin: location.origin, playsinline: '1', controls: '0', disablekb: '1' })
    frame.src = 'https://www.youtube.com/embed/' + videoId + '?' + params
    host.replaceChildren(frame)
    const playback: Playback = { requested: false, pausing: false, broken: false }
    let ready = false
    const timer = setTimeout(unavailable, 15000)
    function abort(): void {
      clearTimeout(timer)
      player.destroy()
      reject(signal.reason)
    }
    function unavailable(reason = 'unavailable'): void {
      if (signal.aborted) return
      if (ready) return failed(reason)
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      player.destroy()
      reject(new Error(reason))
    }
    const player = new api.Player(frame, {
      width: '100%', height: '100%', videoId,
      playerVars: { origin: location.origin, playsinline: 1, controls: 0, disablekb: 1 },
      events: {
        onReady() {
          clearTimeout(timer)
          signal.removeEventListener('abort', abort)
          ready = true
          resolve(youtubePlayer(player, videoId, playback))
        },
        onStateChange(event) {
          const state = playerState(event.data)
          follow(playback, state)
          if (ready && !signal.aborted) stateChanged(state)
        },
        onError(event) {
          Object.assign(playback, { requested: false, broken: true })
          unavailable('youtube' + event.data)
        },
        onAutoplayBlocked: () => unavailable('autoplay'),
      },
    })
    signal.addEventListener('abort', abort, { once: true })
  })
}
