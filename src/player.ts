import { BungeeNode, compileBungee } from 'bungee-web'
import wasmUrl from 'bungee-web/bungee.wasm?url'
import worklet from 'bungee-web/worklet?raw'
import { RATE, type Song } from './song'

export class Player {
  private context?: AudioContext
  private engine?: BungeeNode
  private meter?: AnalyserNode
  private readonly samples = new Float32Array(1024)
  private pending?: Promise<BungeeNode>
  private tracks: Song['tracks'] = []
  private gains: number[] = []
  private position = 0
  private speed = 1
  private range: [number, number] | null = null
  private starting = false
  playing = false
  duration = 0

  constructor(private changed: () => void, private failed: (message: string) => void) {}

  get time(): number {
    if (!this.playing || !this.engine) return this.position
    const t = this.engine.position() / RATE
    if (!this.range) return Math.min(this.duration, Math.max(0,t))
    // Bungee extrapolates between reports without wrapping the estimate.
    const [a,b] = this.range
    return a + Math.max(0,t-a) % (b-a)
  }

  load(song: Song, gains: number[]): void {
    this.pause()
    this.duration = song.tracks[0].left.length / RATE
    this.position = 0
    this.range = null
    this.speed = 1
    this.tracks = song.tracks
    this.gains = gains
    if (this.engine) this.transfer(this.engine)
  }

  async play(): Promise<void> {
    if (this.starting || this.playing) return
    this.starting = true
    try {
      this.context ??= createPlaybackContext()
      const resume = this.context.resume()
      this.pending ??= this.initialize(this.context).catch(error => {
        this.pending = undefined
        throw error
      })
      const [engine] = await Promise.all([this.pending, resume])
      if (!this.starting) return
      if (this.position >= this.duration) this.seek(0)
      engine.play()
      this.playing = true
    } catch (error) {
      console.error(error)
      this.failed(this.engine ? '音訊暫時中斷，請再按一次播放。' :
        '無法啟動音訊。請使用新版瀏覽器，手機請透過 HTTPS 開啟。')
    } finally {
      this.starting = false
      this.changed()
    }
  }

  pause(): void {
    this.starting = false
    this.position = this.time
    this.engine?.pause()
    this.playing = false
    this.changed()
  }

  stop(): void {
    this.pause()
    this.seek(this.range?.[0] ?? 0)
  }

  // Measure post-fader audio, including solo, tempo and mute. No extra audio output.
  outputLevel(): number {
    if (!this.playing || !this.meter) return 0
    this.meter.getFloatTimeDomainData(this.samples)
    let power = 0
    for (const x of this.samples) power += x * x
    return Math.sqrt(power / this.samples.length)
  }

  seek(seconds: number): void {
    const [min, max] = this.range ?? [0, this.duration]
    this.position = Math.max(min, Math.min(seconds, max - (this.range ? 1 / RATE : 0)))
    this.engine?.seek(Math.round(this.position * RATE))
    this.changed()
  }

  setSpeed(speed: number): void {
    this.speed = speed
    this.engine?.setSpeed(speed)
  }

  setLoop(range: [number, number] | null): void {
    this.range = range
    this.engine?.setLoop(this.frameRange())
    if (range) this.seek(range[0])
  }

  mix(gains: number[]): void {
    this.gains = gains
    gains.forEach((gain, i) => this.engine?.setChannel(String(i), { gain, pan: 0 }))
  }

  private async initialize(context: AudioContext): Promise<BungeeNode> {
    const url = 'data:text/javascript;charset=utf-8,' + encodeURIComponent(worklet)
    const [module] = await Promise.all([
      compileBungee(fetch(wasmUrl)), BungeeNode.addModule(context, url)
    ])
    const engine = new BungeeNode(context, module)
    await engine.ready
    engine.node.connect(context.destination)
    this.meter = context.createAnalyser()
    this.meter.fftSize = this.samples.length
    engine.node.connect(this.meter)
    engine.on('ended', () => {
      this.playing = false
      this.position = 0
      engine.seek(0)
      this.changed()
    })
    engine.on('error', () => this.failed('播放發生錯誤，請重新開啟練習室。'))
    this.transfer(engine)
    this.engine = engine
    return engine
  }

  private transfer(engine: BungeeNode): void {
    // load transfers ownership of the PCM. The UI has already read the waveform.
    engine.load(this.tracks[0].left.length, this.tracks.map(({ left, right }, i) =>
      ({ id: String(i), left, right, gain: this.gains[i] })
    ))
    engine.setSpeed(this.speed)
    engine.setLoop(this.frameRange())
    engine.seek(Math.round(this.position * RATE))
  }

  private frameRange(): { start: number; end: number } | null {
    return this.range && {
      start: Math.round(this.range[0] * RATE), end: Math.round(this.range[1] * RATE)
    }
  }
}

function createPlaybackContext(): AudioContext {
  const { audioSession } = navigator as Navigator & { audioSession?: { type: string } }
  if (audioSession) audioSession.type = 'playback'
  return new AudioContext({ sampleRate: RATE })
}
