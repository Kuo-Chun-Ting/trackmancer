import './library.css'
import { createApp, type App } from 'vue'
import ClipEditor from './clip/ClipEditor.vue'
import { parseVideo, videoRange, type ClipRange, type VideoSelection } from './clip/selection'
import { initClip, formatClipPosition } from './clip/editor'
import { formatElapsedTime } from './clip/elapsedTime'
import { importSong } from './importer'
import { practice } from './practice'
import { initSearch, recordingFor, showLink } from './search'
import { deployment } from './api'
import { separateBuffer, separateSong } from './separation'
import type { Song } from './song'
import { get, initIcons } from './ui'

const dialog = get<HTMLDialogElement>('#library')
const url = get<HTMLInputElement>('#url')
const badLink = get('#badLink')
const clearVoices = get<HTMLInputElement>('#acappella')
const problem = get('#problem')
let pending: AbortController | null = null

export function clipShortcut(): (() => void) | null {
  if (!dialog.open || pending) return null
  // The video editor only renders an enabled listen button while preview is available.
  const toggle = dialog.querySelector<HTMLButtonElement>(
    '#youtubeEditor:not([hidden]) .clip-listen:enabled, #clip:not([hidden]) #listenClip:enabled')
  return toggle ? () => toggle.click() : null
}

export function initLibrary(load: (song: Song) => void, pause: () => void, playDemo: () => void): void {
  initIcons(dialog)
  setupOptions()
  const localVoices = get<HTMLInputElement>('#localAcappella')
  const clip = initClip(pause, split, resetVoiceMode)
  function resetVoiceMode(): void {
    localVoices.checked = clearVoices.checked = false
    get<HTMLDetailsElement>('#localVoiceMode').open = false
  }
  function split(audio: AudioBuffer, title: string, range?: ClipRange): Promise<void> {
    return choose('正在分離人聲，可能需要幾分鐘…', signal => separateBuffer(audio, title, clearVoices.checked, signal, range), '', range)
  }
  localVoices.onchange = () => { clearVoices.checked = localVoices.checked }
  clearVoices.onchange = () => { localVoices.checked = clearVoices.checked }
  const host = get('#youtubeEditor')
  const reselect = get('#reselectClip')
  let editor: App | undefined
  function closeVideo(): void {
    editor?.unmount()
    editor = undefined
    host.hidden = true
    dialog.removeAttribute('aria-label')
    dialog.setAttribute('aria-labelledby', 'libTitle')
  }

  function openSource(link: string, read?: (signal: AbortSignal) => Promise<File>, previous?: VideoSelection): void {
    if (!deployment.canSeparate) return clip.open(link, read)
    if (editor) closeVideo()
    pause()
    problem.textContent = ''
    host.hidden = false
    const fromLibrary = dialog.open
    dialog.removeAttribute('aria-labelledby')
    dialog.setAttribute('aria-label', 'YouTube 選段錄音')
    if (!dialog.open) dialog.showModal()
    dialog.scrollTop = 0
    const session = new AbortController()
    const recordings = new WeakMap<AudioBuffer, { acappella: boolean; result: Promise<Song> }>()

    // A take already contains just the selected audio. Cancelling the wait does
    // not stop the server, so a retry can use the request that is still running.
    function processTake(audio: AudioBuffer, title: string, acappella: boolean, wait: AbortSignal) {
      let take = recordings.get(audio)
      if (!take || take.acappella !== acappella) {
        const result = separateBuffer(audio, title, acappella, session.signal)
        take = { acappella, result }
        recordings.set(audio, take)
        result.catch(() => {
          if (recordings.get(audio)?.result === result) recordings.delete(audio)
        })
      }
      return Promise.race([take.result, new Promise<never>((_, reject) => {
        wait.addEventListener('abort', () => reject(wait.reason), { once: true })
      })])
    }

    editor = createApp(ClipEditor, {
      previous,
      initialLink: link,
      uploadsAudio: !deployment.local,
      onBack: () => {
        if (!fromLibrary) return dialog.close()
        closeVideo()
        problem.textContent = ''
        url.focus()
      },
      onLocal: (current: string, range?: ClipRange) => {
        closeVideo()
        const id = parseVideo(current)
        clip.open(id ? current : '', (id && id === parseVideo(link) && read) || recordingFor(current), range)
      },
      // Captured audio is already trimmed. Only the title and editor need the original range.
      separate: (audio: AudioBuffer, title: string, selection: VideoSelection, whole: boolean) =>
        choose(title, signal => processTake(audio, title, selection.acappella, signal),
          '', whole ? undefined : selection.range, selection)
    })
    editor.onUnmount(() => session.abort())
    editor.mount(host)
  }
  dialog.addEventListener('close', () => {
    // A close event is queued and can arrive after the next editor has opened.
    if (dialog.open) return
    pending?.abort()
    dialog.classList.remove('over')
    closeVideo()
    get<HTMLDetailsElement>('#collection').open = false
    get<HTMLDetailsElement>('#fileOptions').open = false
    resetVoiceMode()
    get('#matches').hidden = true
    get<HTMLInputElement>('#search').value = ''
    url.value = ''
    clearLinkError()
  })
  get('#import').onclick = () => {
    problem.textContent = ''
    if (!dialog.open) dialog.showModal()
    if (matchMedia('(pointer: fine)').matches) url.focus()
  }
  get('.close', dialog).onclick = () => dialog.close()
  get('#libBack').onclick = () => {
    clip.close()
    resetVoiceMode()
    get('#picker').focus()
  }
  setupVideoForm(openSource)
  setupUpload(processFiles)
  get('#openSong').onclick = () => {
    reselect.hidden = true
    reselect.onclick = null
    showLink('')
    dialog.close()
    playDemo()
  }
  get('#cancel').onclick = () => {
    pending?.abort()
    if (!editor) dialog.close()
  }
  dialog.addEventListener('cancel', event => {
    if (!pending) return
    if (editor) event.preventDefault()
    pending.abort()
  })
  void initSearch(choose, (file, signal) => importSong([file], f => separateSong(f, false, signal)), openSource)

  function processFiles(files: File[]): void {
    if (!files.length || pending) return
    const fullSong = files.length === 1 && !/\.midi?$/i.test(files[0].name)
    if (fullSong && get<HTMLInputElement>('#trimLocal').checked) {
      clip.open('', async () => files[0])
      return
    }
    const message = fullSong ? '正在分離人聲，可能需要幾分鐘…' : '正在讀取聲部…'
    void choose(message, signal => importSong(files, f => separateSong(f, clearVoices.checked, signal)), '')
  }

  async function choose(title: string, task: (signal: AbortSignal) => Promise<Song>, id: string,
    range?: ClipRange, selection?: VideoSelection): Promise<void> {
    if (pending) return
    pause()
    const controller = new AbortController()
    pending = controller
    problem.textContent = ''
    const endProgress = showProgress(title, selection?.range)
    try {
      const song = await task(controller.signal)
      if (controller.signal.aborted) return
      if (range) {
        const time = selection ? formatElapsedTime : formatClipPosition
        song.title += ' · ' + time(range.start) + '–' + time(range.end)
      }
      finish(song, id, selection)
    } catch (error) {
      if (!controller.signal.aborted) {
        problem.textContent = error instanceof Error ? error.message : '請重新選取歌曲。'
      }
    } finally {
      pending = null
      endProgress()
      if (dialog.open) {
        const control = dialog.querySelector<HTMLElement>('#retryTake, #clip:not([hidden]) #clipSubmit') ?? get('#picker')
        control.focus({ preventScroll: true })
      }
    }
  }

  function finish(song: Song, id: string, selection?: VideoSelection): void {
    reselect.hidden = !selection
    reselect.onclick = selection ? () => openSource('https://youtu.be/' + selection.videoId, undefined, selection) : null
    load(song)
    showLink(id)
    dialog.close()
    get('#play').focus({ preventScroll: true })
  }
}

function clearLinkError(): void {
  badLink.textContent = ''
  url.removeAttribute('aria-invalid')
}

function setupVideoForm(openSource: (link: string, read?: (signal: AbortSignal) => Promise<File>) => void): void {
  url.oninput = clearLinkError
  get('#videoLink').onsubmit = event => {
    event.preventDefault()
    const link = url.value.trim()
    try {
      if (!parseVideo(link)) throw new Error(link ? '無法辨識這個 YouTube 連結。' : '請貼上 YouTube 連結。')
      videoRange(link)
    } catch (error) {
      badLink.textContent = (error as Error).message
      url.setAttribute('aria-invalid', 'true')
      url.focus()
      return
    }
    clearLinkError()
    openSource(link, recordingFor(link))
  }
}

function setupUpload(processFiles: (files: File[]) => void): void {
  const input = get<HTMLInputElement>('#files')
  get('#picker').onclick = () => input.click()
  input.onchange = () => {
    const files = Array.from(input.files ?? [])
    input.value = ''
    processFiles(files)
  }
  const acceptsFiles = (event: DragEvent) =>
    !!event.dataTransfer?.types.includes('Files') && !!get('#regular').getClientRects().length
  dialog.ondragover = event => {
    if (!acceptsFiles(event)) return
    event.preventDefault()
    event.dataTransfer!.dropEffect = 'copy'
    dialog.classList.add('over')
  }
  dialog.ondragleave = event => {
    if (!(event.relatedTarget instanceof Node && dialog.contains(event.relatedTarget))) dialog.classList.remove('over')
  }
  dialog.ondrop = event => {
    if (!acceptsFiles(event)) return
    event.preventDefault()
    dialog.classList.remove('over')
    processFiles(Array.from(event.dataTransfer?.files ?? []))
  }
}

function showProgress(message: string, range?: ClipRange): () => void {
  const options = get('#options')
  const panel = get('#processing')
  const heading = get('#libTitle')
  const previous = heading.textContent
  const progress = get('#progress')
  panel.classList.toggle('recorded', !!range)
  let timer: number | undefined
  if (range) {
    get('#processingTitle').textContent = message
    get('#processingRange').textContent = formatElapsedTime(range.start) + ' – ' + formatElapsedTime(range.end)
    progress.textContent = '處理中'
    dialog.setAttribute('aria-labelledby', 'processingTitle')
    const elapsed = get('#waitTime')
    const started = performance.now()
    const tick = () => { elapsed.textContent = formatElapsedTime((performance.now() - started) / 1000) }
    tick()
    timer = window.setInterval(tick, 1000)
  } else {
    heading.textContent = '準備練習'
    progress.textContent = message
  }
  options.hidden = true
  panel.hidden = false
  if (!dialog.open) dialog.showModal()
  panel.focus({ preventScroll: true })
  return () => {
    window.clearInterval(timer)
    panel.hidden = true
    options.hidden = false
    progress.textContent = ''
    if (dialog.getAttribute('aria-labelledby') === 'processingTitle') dialog.removeAttribute('aria-labelledby')
    if (!range) heading.textContent = dialog.open ? previous : '加入歌曲'
  }
}

function setupOptions(): void {
  const file = location.protocol === 'file:'
  const edition = deployment.local ? '本機版' : file ? '離線練習檔' : practice ? '團練分享頁' : '網頁版'
  if (!deployment.local && deployment.canSeparate) get('#fileInfo').prepend('分離時會上傳音訊。')
  if (deployment.canSeparate) get('#noExport').textContent = '分離歌曲後，就能匯出離線練習網頁。'
  get('#edition').textContent = edition
  document.title += ' · ' + edition
  get('#fileHelp').hidden = !file
  get('#voiceMode').hidden = !deployment.canSeparate
  get('#localVoiceMode').hidden = !deployment.canSeparate
  get('#offline').hidden = deployment.canSeparate
  get('#goLocal').hidden = !file
  if (!deployment.canSeparate) get('#videoNotice').textContent = '可預覽影片並剪輯自己的錄音'
}
