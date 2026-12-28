import { createApp, type App } from 'vue'
import ClipEditor from './clip/ClipEditor.vue'
import { parseVideo, type ClipRange, type VideoSelection } from './clip/selection'
import { initClip } from './clip/editor'
import { demoSong, importSong } from './importer'
import { practice } from './practice'
import { initRecorder } from './recorder'
import { initSearch, showLink } from './search'
import { hasEngine, separateBuffer, separateSong } from './separation'
import type { Song } from './song'
import { get } from './ui'

const dialog = get<HTMLDialogElement>('#library')
const input = get<HTMLInputElement>('#files')
const clearVoices = get<HTMLInputElement>('#acappella')
const problem = get('#problem')
let pending: AbortController | null = null

export function initLibrary(load: (song: Song) => void, pause: () => void): void {
  setupOptions()
  const clip = initClip(pause, split)
  function split(audio: AudioBuffer, title: string, range?: ClipRange): Promise<void> {
    return choose('正在分離人聲，可能需要幾分鐘…',
      signal => separateBuffer(audio, title, clearVoices.checked, signal, range), '')
  }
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
    if (!hasEngine) return clip.open(link, read)
    if (editor) closeVideo()
    pause()
    problem.textContent = ''
    host.hidden = false
    const fromLibrary = dialog.open
    dialog.removeAttribute('aria-labelledby')
    dialog.setAttribute('aria-label', 'YouTube 選段錄音')
    if (!dialog.open) dialog.showModal()
    dialog.scrollTop = 0
    editor = createApp(ClipEditor, {
      previous,
      initialLink: link,
      onBack: () => {
        if (!fromLibrary) return dialog.close()
        closeVideo()
        problem.textContent = ''
        get('#youtubeStart').focus()
      },
      onLocal: (current: string, range?: ClipRange) => {
        closeVideo()
        const id = parseVideo(current)
        clip.open(id ? current : '', id && id === parseVideo(link) ? read : undefined, range)
      },
      separate: (audio: AudioBuffer, title: string, selection: VideoSelection) =>
        choose('正在分離人聲，可能需要幾分鐘…',
          signal => separateBuffer(audio, title, selection.acappella, signal), '', selection)
    })
    editor.mount(host)
  }
  dialog.addEventListener('close', () => {
    // A close event is queued and can arrive after the next editor has opened.
    if (dialog.open) return
    pending?.abort()
    closeVideo()
    get<HTMLDetailsElement>('#examples').open = false
  })
  get('#youtubeStart').hidden = !hasEngine
  get('#startVideo').hidden = !hasEngine
  get('#import').onclick = () => {
    problem.textContent = ''
    dialog.showModal()
  }
  get('#startSong').onclick = get('#picker').onclick = () => input.click()
  input.onchange = () => {
    const files = Array.from(input.files ?? [])
    input.value = ''
    if (files.length) void processFiles(files)
  }
  get('#demo').onclick = () => finish(demoSong(), '')
  get('#cancel').onclick = () => editor ? pending?.abort() : dialog.close()
  dialog.addEventListener('cancel', event => {
    if (!editor || !pending) return
    event.preventDefault()
    pending.abort()
  })
  if (hasEngine) {
    initRecorder({
      beforeStart: () => {
        pause()
        problem.textContent = ''
        return clip.recordingLimit()
      },
      submit: clip.submitLive,
      failed: message => { problem.textContent = message }
    })
  }
  void initSearch(choose, (file, signal) => importSong([file], f => separateSong(f, false, signal)), openSource)

  function processFiles(files: File[]): Promise<void> {
    const fullSong = files.length === 1 && !/\.midi?$/i.test(files[0].name)
    const status = fullSong ? '正在分離人聲，可能需要幾分鐘…' : '正在讀取聲部…'
    return choose(status, signal => importSong(files, f => separateSong(f, clearVoices.checked, signal)), '')
  }

  async function choose(status: string, task: (signal: AbortSignal) => Promise<Song>, id: string,
    selection?: VideoSelection): Promise<void> {
    if (pending) return
    const controller = new AbortController()
    pending = controller
    problem.textContent = ''
    showProgress(status)
    if (!dialog.open) dialog.showModal()
    try {
      const song = await task(controller.signal)
      if (!controller.signal.aborted) finish(song, id, selection)
    } catch (error) {
      if (!controller.signal.aborted) {
        problem.textContent = error instanceof Error ? error.message : '請重新選取歌曲。'
      }
    } finally {
      pending = null
      showProgress('')
    }
  }

  function finish(song: Song, id: string, selection?: VideoSelection): void {
    reselect.hidden = !selection
    reselect.onclick = selection ? () => openSource('https://youtu.be/' + selection.videoId, undefined, selection) : null
    load(song)
    showLink(id)
    get('#searchStatus').textContent = ''
    dialog.close()
    get('#play').focus({ preventScroll: true })
  }
}

function showProgress(message: string): void {
  get('#progress').textContent = message
  get('#options').hidden = !!message
  get('#cancel').hidden = !message
  const title = get('#libTitle')
  if (message) title.dataset.previous = title.textContent ?? ''
  title.textContent = message ? '準備練習' : dialog.open && title.dataset.previous || '加入歌曲'
}

function setupOptions(): void {
  const file = location.protocol === 'file:'
  const edition = hasEngine ? '本機版' : file ? '離線練習檔' : practice ? '團練分享頁' : '網頁版'
  get('#edition').textContent = edition
  document.title += ' · ' + edition
  get('#welcome').hidden = !!practice
  get('#fileHelp').hidden = !file
  get('#voiceMode').hidden = !hasEngine
  get('#live').hidden = !hasEngine
  get('#experimental').hidden = !hasEngine
  get('#offline').hidden = hasEngine
  get('#goLocal').hidden = !file
  if (hasEngine) {
    get('#welcomeText').textContent = '在上方貼上 YouTube 連結，按 Enter 選整首或一段。也可以匯入一首有和聲的歌，分離後就能分別調整人聲和伴奏。'
    get('#formats').textContent = '完整歌曲建議用 WAV 或 MP3。也能選 2 至 8 個分軌音檔或一份多軌 MIDI。'
  }
}
