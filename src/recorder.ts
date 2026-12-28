import { clock, get } from './ui'

type RecorderOptions = {
  beforeStart: () => void
  submit: (file: File) => Promise<void>
  failed: (message: string) => void
}

type Recording = {
  stream?: MediaStream
  recorder?: MediaRecorder
  tick?: number
  limit?: number
}

export function initRecorder({ beforeStart, submit, failed }: RecorderOptions): {
  cancel: () => void
  active: () => boolean
} {
  const button = get<HTMLButtonElement>('#record')
  const label = button.querySelector('span') ?? button
  const startLabel = label.textContent
  const status = get('#recordState')
  const discard = get('#discard')
  const controls = document.querySelectorAll<HTMLButtonElement | HTMLInputElement>('#picker, #demo, #acappella')
  let current: Recording | null = null

  button.onclick = () => current ? finish(current) : void start()
  discard.onclick = cancel
  button.closest('dialog')?.addEventListener('close', cancel)
  window.addEventListener('pagehide', cancel)
  return { cancel, active: () => current !== null }

  async function start(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      failed('無法在此頁錄音，請以新版瀏覽器開啟 HTTPS 網站或本機練習室。')
      return
    }
    beforeStart()
    const session: Recording = {}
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
      record(session, stream)
    } catch (error) {
      if (current !== session) return
      cancel()
      failed(error instanceof DOMException && error.name === 'NotAllowedError'
        ? '請在瀏覽器允許使用麥克風後，再按一次錄音。'
        : '無法開始錄音，請檢查麥克風或改用音檔。')
    }
  }

  function record(session: Recording, stream: MediaStream): void {
    const recorder = new MediaRecorder(stream)
    const chunks: Blob[] = []
    session.recorder = recorder
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
    function interrupted(): void {
      if (current !== session) return
      cancel()
      failed('錄音中斷，請檢查麥克風後重新錄音。')
    }
    recorder.onerror = interrupted
    stream.getAudioTracks().forEach(track => track.onended = interrupted)
    recorder.onstop = async () => {
      if (current !== session) return
      cancel()
      if (!chunks.length) return failed('沒有錄到聲音，請再試一次。')
      const type = chunks[0].type || recorder.mimeType
      const extension = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm'
      try {
        await submit(new File(chunks, '合唱練習.' + extension, { type }))
      } catch (error) {
        failed(error instanceof Error ? error.message : '無法分離錄音，請重新錄製。')
      }
    }
    recorder.start()
    label.textContent = '停止並分離'
    button.disabled = false
    startTimer(session)
  }

  function startTimer(session: Recording): void {
    const started = performance.now()
    function updateTime(): void {
      status.textContent = '錄音中 ' + clock((performance.now() - started) / 1000) + ' / 5:00'
    }
    updateTime()
    session.tick = window.setInterval(updateTime, 500)
    session.limit = window.setTimeout(() => finish(session), 300_000)
  }

  function finish(session: Recording): void {
    if (session.recorder?.state !== 'recording') return
    button.disabled = true
    session.recorder.stop()
    if (session.stream) release(session.stream)
    session.stream = undefined
  }

  function cancel(): void {
    if (!current) return
    const session = current
    current = null
    window.clearInterval(session.tick)
    window.clearTimeout(session.limit)
    if (session.recorder?.state === 'recording') session.recorder.stop()
    if (session.stream) release(session.stream)
    label.textContent = startLabel
    button.disabled = false
    controls.forEach(control => control.disabled = false)
    discard.hidden = true
    status.textContent = ''
  }
}

function release(stream: MediaStream): void {
  stream.getTracks().forEach(track => track.stop())
}
