import { deployment } from '../api'
import { decodeRecording } from '../separation'
import { drawWave, wavePeaks } from '../timeline'
import { clock, get } from '../ui'
import { encodeClip, toPCM } from './pcm'
import { clearSaveOption, offerSave, readSaved } from './saved'
import { previewAudio, setPreviewRange, setVideo, stopPreview } from './preview'
import { MAX_AUDIO_SECONDS, framesFor, moveClip, parseSeconds, parseVideo, resizeClip, videoRange, videoUrl, type ClipRange } from './selection'

type Recording = { audio: AudioBuffer; name: string }
type Submit = (audio: AudioBuffer, title: string, range?: ClipRange) => Promise<void>
type Read = (signal: AbortSignal) => Promise<File | undefined>

const dialog = get<HTMLDialogElement>('#library')
const clip = get<HTMLFieldSetElement>('#clip')
const problem = get('#problem')
const name = get('#clipName')
const file = get<HTMLInputElement>('#clipFile')
const whole = get('#clipWhole')
const part = get('#clipPart')
const start = get<HTMLInputElement>('#clipStart')
const end = get<HTMLInputElement>('#clipEnd')
const from = get<HTMLInputElement>('#clipFrom')
const to = get<HTMLInputElement>('#clipTo')
const canvas = get<HTMLCanvasElement>('#clipWave canvas')
const submitButton = get<HTMLButtonElement>('#clipSubmit')
const listen = get<HTMLButtonElement>('#listenClip')
const warning = get('#clipWarning')
let video: string | undefined
let recording: Recording | undefined
let currentFile: Pick<File, 'name' | 'size' | 'lastModified'> | undefined
let peaks: number[] = []
let reading: AbortController | undefined
let suggestedEnd = false

export function initClip(pause: () => void, submit: Submit, onReplacement?: () => void): {
  open: (link: string, read?: Read, selected?: ClipRange) => void
  close: () => void
} {
  dialog.addEventListener('close', () => { if (!dialog.open) close() })
  window.addEventListener('pagehide', () => { if (dialog.open) dialog.close() })
  get('#clipPicker').onclick = () => file.click()
  file.onchange = () => {
    const picked = file.files?.[0]
    file.value = ''
    if (!picked) return
    if (currentFile && (picked.name !== currentFile.name || picked.size !== currentFile.size ||
        picked.lastModified !== currentFile.lastModified)) onReplacement?.()
    void loadRecording(async () => picked, false)
  }
  new ResizeObserver(() => { if (peaks.length) drawWave(canvas, peaks, 0) }).observe(canvas)
  setupRange()
  listen.onclick = () => {
    if (recording) void previewAudio(recording.audio, selection()).catch(() => {
      problem.textContent = '無法試聽錄音，請確認瀏覽器的音訊權限。'
    })
  }
  submitButton.onclick = () => {
    if (!recording || submitButton.disabled) return
    stopPreview()
    const range = selection()
    if (deployment.canSeparate) void submit(recording.audio, recording.name, range)
    else download(recording.audio, recording.name, range)
  }
  return { open, close }

  function open(link: string, read?: Read, selected?: ClipRange): void {
    pause()
    close()
    video = link ? parseVideo(link) : undefined
    clip.hidden = false
    get('#libTitle').textContent = video ? 'YouTube 選段' : '選擇練習範圍'
    get('#clipNote').textContent = video
      ? '影片只供預覽。請使用自己的錄音或演出影片，並核對兩者的起點。'
      : '選擇音檔或演出影片。MP4 和 MOV 需瀏覽器支援音訊解碼。'
    if (video && location.protocol === 'file:') {
      get('#clipNote').textContent = '在本機版看影片、拖曳選段並錄音分離。若只想剪輯自己的錄音，可在下方選擇檔案並匯出 WAV。'
    } else if (!deployment.canSeparate) get('#clipNote').textContent += ' 此版本可匯出 WAV，分離請使用正式站或本機版。'
    else if (video && !deployment.local) get('#clipNote').textContent += ' 分離時會上傳選取的音訊。'
    if (!dialog.open) dialog.showModal()
    dialog.scrollTop = 0
    whole.focus({ preventScroll: true })
    start.value = end.value = ''
    try {
      const range = selected ?? (link ? videoRange(link) : undefined)
      setRange(range)
      suggestedEnd = !selected && !!range && !videoUrl(link).searchParams.has('end')
    } catch {
      setRange({ start: NaN, end: NaN })
    }
    if (read) void loadRecording(read)
    else if (deployment.canSeparate && video) {
      const id = video
      void loadRecording(() => readSaved(id), true)
    }
  }
}

function close(): void {
  stopPreview()
  reading?.abort()
  reading = undefined
  clearSaveOption()
  video = recording = undefined
  currentFile = undefined
  suggestedEnd = false
  peaks = []
  name.textContent = problem.textContent = ''
  clip.hidden = true
  get('#libTitle').textContent = '加入歌曲'
}

async function loadRecording(read: Read, saved?: boolean): Promise<void> {
  clearSaveOption()
  stopPreview()
  reading?.abort()
  const task = new AbortController()
  reading = task
  recording = undefined
  peaks = []
  name.textContent = '正在讀取錄音…'
  update()
  try {
    const source = await read(task.signal)
    task.signal.throwIfAborted()
    if (!source) {
      name.textContent = ''
      return
    }
    const audio = await decodeRecording(source)
    task.signal.throwIfAborted()
    currentFile = { name: source.name, size: source.size, lastModified: source.lastModified }
    showRecording(audio, source.name)
    if (deployment.canSeparate && video && saved !== undefined) offerSave(video, source, saved)
    const range = selection()
    if (suggestedEnd && range && range.start + 1 <= audio.duration && range.end > audio.duration) {
      end.value = formatClipPosition(audio.duration)
    }
  } catch (error) {
    if (task.signal.aborted) return
    name.textContent = error instanceof Error ? error.message : '無法讀取錄音。'
  } finally {
    if (task === reading) {
      reading = undefined
      update()
    }
  }
}

function showRecording(audio: AudioBuffer, filename: string): void {
  const left = audio.getChannelData(0)
  const right = audio.getChannelData(audio.numberOfChannels - 1)
  peaks = wavePeaks([{ name: filename, left, right }])
  recording = { audio, name: filename.replace(/\.[^.]+$/, '') }
  name.textContent = filename + ' · ' + formatClipPosition(audio.duration)
}

export function formatClipPosition(seconds: number): string {
  if (!Number.isFinite(seconds)) return ''
  const ms = Math.floor(seconds * 1000 + 1e-7)
  return clock(ms / 1000) + (ms % 1000 ? '.' + String(ms % 1000).padStart(3, '0').replace(/0+$/, '') : '')
}

function setupRange(): void {
  whole.onclick = () => setRange()
  part.onclick = () => {
    const duration = recording?.audio.duration
    setRange(Number.isFinite(parseSeconds(start.value) + parseSeconds(end.value))
      ? { start: parseSeconds(start.value), end: parseSeconds(end.value) }
      : { start: 0, end: duration ? Math.min(30, Math.max(1, Math.floor(duration / 2))) : 30 })
  }
  start.oninput = end.oninput = () => {
    suggestedEnd = false
    update()
  }
  from.oninput = () => resize('start', from.valueAsNumber)
  to.oninput = () => resize('end', to.valueAsNumber)
  get('#clipEarlier').onclick = () => move(-5)
  get('#clipLater').onclick = () => move(5)
}

function selection(): ClipRange | undefined {
  if (get('#clipTimes').hidden) return
  return { start: parseSeconds(start.value), end: parseSeconds(end.value) }
}

function setRange(range?: ClipRange): void {
  suggestedEnd = false
  whole.setAttribute('aria-pressed', String(!range))
  part.setAttribute('aria-pressed', String(!!range))
  get('#clipTimes').hidden = !range
  if (range) {
    start.value = formatClipPosition(range.start)
    end.value = formatClipPosition(range.end)
  }
  update()
}

function resize(side: keyof ClipRange, value: number): void {
  const range = selection()
  if (!range || !recording) return
  const duration = recording.audio.duration
  const valid = range.start >= 0 && range.end <= duration && range.end - range.start >= 1
  setRange(resizeClip(valid ? range : { start: 0, end: Math.min(duration, MAX_AUDIO_SECONDS) }, side, value, duration))
}

function move(seconds: number): void {
  const range = selection()
  if (range && recording) setRange(moveClip(range, seconds, recording.audio.duration))
}

function update(): void {
  stopPreview()
  problem.textContent = warning.textContent = ''
  const range = selection()
  const seconds = range ? Math.round((range.end - range.start) * 1000) / 1000 : 0
  const valid = !range || (range.start >= 0 && seconds >= 1 && seconds <= MAX_AUDIO_SECONDS)
  if (!valid) warning.textContent = '請輸入分:秒或秒數，長度需介於 1 秒與 10 分鐘。'
  else if (recording) {
    try { framesFor(recording.audio, range) }
    catch (error) { warning.textContent = (error as Error).message }
  }
  get('#clipLength').textContent = valid && range ? '共 ' + formatClipPosition(seconds) : ''
  setVideo(video, valid ? range : undefined, valid)
  get<HTMLButtonElement>('#showVideo').disabled = !valid
  submitButton.hidden = !recording
  submitButton.disabled = listen.disabled = !recording || !!warning.textContent
  submitButton.textContent = deployment.canSeparate ? (range ? '分離選段' : '分離整首') : '下載 WAV'
  get('#clipAudio').hidden = !recording
  get('#clipPicker').textContent = recording ? '更換檔案' : '選擇錄音或影片'
  showWave(range)
  get('#clipNote').hidden = !!recording && !video && deployment.canSeparate
  get('#clipEarlier').hidden = get('#clipLater').hidden = !recording
}

function showWave(range?: ClipRange): void {
  if (!recording) return
  const duration = recording.audio.duration
  const active = range && !warning.textContent
  const left = active ? range.start : 0
  const right = active ? range.end : duration
  from.hidden = to.hidden = !range
  setPreviewRange(duration, left, right)
  from.max = to.max = String(duration)
  from.value = String(left)
  to.value = String(right)
  const wave = get('#clipWave')
  wave.style.setProperty('--start', left / duration * 100 + '%')
  wave.style.setProperty('--end', right / duration * 100 + '%')
  get<HTMLButtonElement>('#clipEarlier').disabled = left === 0
  get<HTMLButtonElement>('#clipLater').disabled = right === duration
  drawWave(canvas, peaks, 0)
}

function download(audio: AudioBuffer, title: string, range?: ClipRange): void {
  const link = document.createElement('a')
  const suffix = range ? ' · ' + formatClipPosition(range.start) + '–' + formatClipPosition(range.end) : ''
  link.download = (title + suffix).replace(/:/g, '-') + '.wav'
  link.href = URL.createObjectURL(encodeClip(toPCM(audio, range)))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}
