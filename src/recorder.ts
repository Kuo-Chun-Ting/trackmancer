import processor from './clip/processor.js?raw'
import { ANALYSIS_RATE } from './clip/pcm'
import { clock, get } from './ui'

type RecorderOptions = {
  beforeStart: () => number
  submit: (audio: AudioBuffer) => Promise<void>
  failed: (message: string) => void
}

type Batch = { frame: number; channels: Float32Array[] }
type Recording = {
  stream?: MediaStream
  context?: AudioContext
  node?: AudioWorkletNode
  timeout?: number
  seconds: number
  frames: number
  batches: Batch[]
}

export function initRecorder({ beforeStart, submit, failed }: RecorderOptions): void {
  const button = get<HTMLButtonElement>('#record')
  const label = button.querySelector('span') ?? button
  const startLabel = label.textContent
  const status = get('#recordState')
  const discard = get('#discard')
  const controls = document.querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLFieldSetElement>(
    '#picker, #shortcuts, #acappella, #clip, #trimLocal, #youtubeStart')
  let current: Recording | null = null

  button.onclick = () => current ? finish(current) : void start()
  discard.onclick = cancel
  const dialog = button.closest('dialog')
  dialog?.addEventListener('close', () => { if (!dialog.open) cancel() })
  window.addEventListener('pagehide', cancel)

  async function start(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) {
      failed('無法在此頁錄音，請以新版瀏覽器開啟本機練習室。')
      return
    }
    const session: Recording = { seconds: beforeStart(), frames: 0, batches: [] }
    current = session
    controls.forEach(control => control.disabled = true)
    discard.hidden = false
    button.disabled = true
    status.textContent = '請允許使用麥克風。'
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      })
      if (current !== session) return release(stream)
      session.stream = stream
      await record(session, stream)
    } catch (error) {
      if (current !== session) return
      cancel()
      failed(error instanceof DOMException && error.name === 'NotAllowedError'
        ? '請在瀏覽器允許使用麥克風後，再按一次錄音。'
        : '無法開始錄音，請檢查麥克風或改用音檔。')
    }
  }

  async function record(session: Recording, stream: MediaStream): Promise<void> {
    const interrupted = (): void => {
      if (current !== session) return
      cancel()
      failed('錄音中斷，請檢查麥克風後重新錄音。')
    }
    stream.getAudioTracks().forEach(track => track.onended = interrupted)
    session.timeout = window.setTimeout(interrupted, (session.seconds + 10) * 1000)
    const context = new AudioContext({ sampleRate: ANALYSIS_RATE })
    session.context = context
    const url = URL.createObjectURL(new Blob([processor], { type: 'text/javascript' }))
    try {
      await Promise.all([context.resume(), context.audioWorklet.addModule(url)])
    } finally {
      URL.revokeObjectURL(url)
    }
    if (current !== session) return
    const node = new AudioWorkletNode(context, 'clip-processor', { channelCountMode: 'explicit', channelCount: 2 })
    session.node = node
    node.onprocessorerror = interrupted
    node.port.onmessage = ({ data }: MessageEvent<Batch>): void => {
      if (current !== session) return
      if (!data.channels || !continuous(session, data)) return interrupted()
      session.batches.push(data)
      session.frames += data.channels[0].length
      status.textContent = '錄音中 ' + clock(session.frames / ANALYSIS_RATE) + ' / ' + clock(session.seconds)
      if (session.frames >= Math.round(session.seconds * ANALYSIS_RATE)) finish(session)
    }
    context.createMediaStreamSource(stream).connect(node).connect(context.destination)
    label.textContent = '停止並分離'
    button.disabled = false
  }

  function finish(session: Recording): void {
    cancel()
    if (session.frames < ANALYSIS_RATE) return failed('錄音需滿 1 秒，請再試一次。')
    void submit(assemble(session)).catch(error => failed(error instanceof Error ? error.message : '無法分離錄音。'))
  }

  function cancel(): void {
    if (!current) return
    const session = current
    current = null
    window.clearTimeout(session.timeout)
    session.node?.port.close()
    session.node?.disconnect()
    if (session.stream) release(session.stream)
    void session.context?.close()
    label.textContent = startLabel
    button.disabled = false
    controls.forEach(control => control.disabled = false)
    discard.hidden = true
    status.textContent = ''
  }
}

function continuous(session: Recording, batch: Batch): boolean {
  return !session.frames || batch.frame === session.batches[0].frame + session.frames
}

function assemble(session: Recording): AudioBuffer {
  const length = Math.min(session.frames, Math.round(session.seconds * ANALYSIS_RATE))
  const audio = new AudioBuffer({ length, numberOfChannels: 2, sampleRate: ANALYSIS_RATE })
  let offset = 0
  for (const { channels } of session.batches) {
    channels.forEach((channel, i) => audio.getChannelData(i).set(channel.subarray(0, length - offset), offset))
    offset += channels[0].length
  }
  return audio
}

function release(stream: MediaStream): void {
  stream.getTracks().forEach(track => track.stop())
}
