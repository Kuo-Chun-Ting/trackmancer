import { demoSong, importSong } from './importer'
import { initRecorder } from './recorder'
import { initSearch, showLink } from './search'
import { hasEngine, separateSong } from './separation'
import type { Song } from './song'
import { get } from './ui'

const dialog = get<HTMLDialogElement>('#library')
const input = get<HTMLInputElement>('#files')
const clearVoices = get<HTMLInputElement>('#acappella')
const problem = get('#problem')
let pending: AbortController | null = null

export function initLibrary(load: (song: Song) => void, pause: () => void): void {
  setupOptions()
  get('#import').onclick = () => {
    problem.textContent = ''
    dialog.showModal()
  }
  get('#picker').onclick = () => input.click()
  input.onchange = () => {
    const files = Array.from(input.files ?? [])
    input.value = ''
    if (files.length) void processFiles(files)
  }
  get('#demo').onclick = () => finish(demoSong(), '')
  dialog.addEventListener('close', () => pending?.abort())
  get('#cancel').onclick = () => dialog.close()
  if (hasEngine) {
    initRecorder({
      beforeStart: () => { pause(); problem.textContent = '' },
      submit: file => processFiles([file]),
      failed: message => { problem.textContent = message }
    })
  }
  void initSearch(choose, (file, signal) => importSong([file], f => separateSong(f, false, signal)))

  function processFiles(files: File[]): Promise<void> {
    const fullSong = files.length === 1 && !/\.midi?$/i.test(files[0].name)
    const status = fullSong ? '正在分離人聲，可能需要幾分鐘…' : '正在讀取聲部…'
    return choose(status, signal => importSong(files, f => separateSong(f, clearVoices.checked, signal)), '')
  }

  async function choose(status: string, task: (signal: AbortSignal) => Promise<Song>, id: string): Promise<void> {
    if (pending) return
    const controller = new AbortController()
    pending = controller
    problem.textContent = ''
    showProgress(status)
    if (!dialog.open) dialog.showModal()
    try {
      const song = await task(controller.signal)
      if (!controller.signal.aborted) finish(song, id)
    } catch (error) {
      if (!controller.signal.aborted) {
        problem.textContent = error instanceof Error ? error.message : '請重新選取歌曲。'
      }
    } finally {
      pending = null
      showProgress('')
    }
  }

  function finish(song: Song, id: string): void {
    load(song)
    showLink(id)
    get('#searchStatus').textContent = ''
    dialog.close()
  }
}

function showProgress(message: string): void {
  get('#progress').textContent = message
  get('#options').hidden = !!message
  get('#cancel').hidden = !message
  get('#libTitle').textContent = message ? '準備練習' : '加入歌曲'
}

function setupOptions(): void {
  get('#live').hidden = !hasEngine
  get('#experimental').hidden = !hasEngine
  get('#offline').hidden = hasEngine
  get('#goLocal').hidden = location.protocol !== 'file:'
  if (hasEngine) {
    get('#formats').textContent = '完整歌曲建議用 WAV 或 MP3。也能選 2 至 8 個分軌音檔或一份多軌 MIDI。'
  }
}
