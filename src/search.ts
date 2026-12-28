import { parseVideo } from './clip/selection'
import { catalog, loadScore } from './catalog'
import { hasEngine } from './separation'
import { practice, readPractice } from './practice'
import { get } from './ui'
import type { Song } from './song'

type Selection = { video?: string; id: string; title: string; english: string; link?: string }
type Recording = { id: string; title: string; link: string }
type Choose = (name: string, task: (signal: AbortSignal) => Promise<Song>, id: string) => Promise<void>
type ImportFile = (file: File, signal: AbortSignal) => Promise<Song>

const search = get<HTMLInputElement>('#search')
const matches = get('#matches')
const shortcuts = get('#shortcuts')
let collection: Selection[] = catalog

type OpenClip = (link: string, recording?: (signal: AbortSignal) => Promise<File>) => void

async function readRecording(id: string, signal: AbortSignal): Promise<File> {
  const filename = id.slice(6)
  const res = await fetch('/api/recording?song=' + encodeURIComponent(filename), { signal })
  if (!res.ok) throw new Error('無法讀取曲庫錄音，請確認檔案還在且未超過 120 MiB。')
  return new File([await res.blob()], filename)
}

export async function initSearch(choose: Choose, importFile: ImportFile, openClip: OpenClip): Promise<void> {
  function select(song: Selection): void {
    search.value = ''
    matches.hidden = true
    search.blur()
    if (song.video) {
      const read = song.id.startsWith('local/') ? (signal: AbortSignal) => readRecording(song.id, signal) : undefined
      openClip(song.video, read)
      return
    }
    if (song.id === 'practice') {
      void choose('正在準備合唱練習…', readPractice, song.id)
      return
    }
    if (!song.id.startsWith('local/')) {
      void choose('正在準備四部導唱…', () => loadScore(song.id), song.id)
      return
    }
    void choose('正在分離曲庫錄音，可能需要幾分鐘…', async signal => {
      return importFile(await readRecording(song.id, signal), signal)
    }, song.id)
  }

  for (const song of catalog) shortcuts.append(songButton(song, select, false))
  if (practice) {
    collection = [{ id: 'practice', title: practice.title, english: '團練歌曲' }, ...catalog]
  }
  setupSearch(select)
  if (hasEngine) {
    get('#startVideo').onclick = get('#youtubeStart').onclick = () => {
      if (parseVideo(search.value)) {
        get<HTMLFormElement>('#finder').requestSubmit()
      } else {
        openClip('')
      }
    }
    openVideoLink(openClip)
    try {
      const res = await fetch('/api/library')
      const recordings: Recording[] = await res.json()
      collection = [...recordings.map(song => ({ ...song, id: 'local/' + song.id, english: '曲庫錄音' })), ...catalog]
      if (!matches.hidden) displayMatches(select)
    } catch {
      get('#searchStatus').textContent = '暫時無法連上本機曲庫，仍可選擇內建歌曲。'
    }
  }
  const openLink = (): void => {
    const id = new URLSearchParams(location.hash.slice(1)).get('song') ?? (practice ? 'practice' : null)
    if (!id) return
    const song = collection.find(item => item.id === id)
    if (song) select(song)
    else get('#searchStatus').textContent = '目前的曲庫沒有這首歌，請重新選曲。'
  }
  window.addEventListener('hashchange', openLink)
  openLink()
}

function setupSearch(select: (song: Selection) => void): void {
  search.oninput = search.onfocus = () => displayMatches(select)
  get('#finder').onsubmit = event => {
    event.preventDefault()
    displayMatches(select)
    matches.querySelector('button')?.click()
  }
  document.addEventListener('click', event => {
    if (!(event.target as Element).closest('#finder')) matches.hidden = true
  })
  get('#finder').onkeydown = event => {
    if (event.key === 'Escape') {
      search.focus()
      matches.hidden = true
    }
    if (event.key === 'ArrowDown' && event.target === search) {
      event.preventDefault()
      matches.querySelector('button')?.focus()
    }
  }
  get('#finder').addEventListener('focusout', event => {
    if (event.relatedTarget instanceof Node && !get('#finder').contains(event.relatedTarget)) matches.hidden = true
  })
}

function displayMatches(select: (song: Selection) => void): void {
  matches.hidden = false
  const query = search.value.trim()
  const video = parseVideo(query)
  if (video) {
    const local = collection.filter(song => song.link && parseVideo(song.link) === video)
    const description = location.protocol === 'file:' ? '可帶到本機版選段錄音' : '搭配自己的錄音'
    const options = local.length ? local : [{ id: 'video', title: 'YouTube 選段', english: hasEngine ? '拖曳選段，錄完自動分離' : description }]
    matches.replaceChildren(...options.map(song => songButton({ ...song, video: query }, select, true)))
    return
  }
  const songId = getPracticeId(query)
  const terms = query.toLowerCase().split(/\s+/)
  const found = collection.filter(song => {
    if (!query) return song.id === 'practice' || song.id.startsWith('local/')
    const title = (song.title + ' ' + song.english).toLowerCase()
    return song.id === songId || song.link === query && !!query || terms.every(term => title.includes(term))
  })
  matches.replaceChildren(...found.map(song => songButton(song, select, true)))
  if (!query && !found.length) {
    matches.hidden = true
    return
  }
  if (found.length === 0) {
    matches.textContent = /^https?:/i.test(query)
      ? '曲庫沒有對應的版本。這裡不會從串流連結擷取音訊。'
      : '曲庫裡沒有這首歌。可改用自己的合唱錄音。'
  }
}

function openVideoLink(openClip: OpenClip): void {
  const params = new URLSearchParams(location.hash.slice(1))
  const id = params.get('youtube')
  if (id === null) return
  history.replaceState(null, '', location.pathname + location.search)
  if (!id) return openClip('')
  const video = new URL('https://youtu.be/')
  video.pathname = id
  if (parseVideo(video.href) !== id) {
    get('#searchStatus').textContent = '影片連結無效，請重新貼上 YouTube 連結。'
    return
  }
  for (const key of ['start', 'end']) {
    const value = params.get(key)
    if (value !== null) video.searchParams.set(key, value)
  }
  openClip(video.href)
}

function getPracticeId(input: string): string | null {
  try {
    return new URLSearchParams(new URL(input).hash.slice(1)).get('song')
  } catch {
    return null
  }
}

function songButton(song: Selection, select: (song: Selection) => void, detail: boolean): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = song.title
  if (detail) {
    const info = document.createElement('small')
    info.textContent = catalog.some(item => item.id === song.id) ? '合成導唱 · ' + song.english : song.english
    button.append(info)
  }
  button.onclick = () => select(song)
  return button
}

export function showLink(id: string): void {
  get('#original').hidden = !practice || id === 'practice'
  const copy = get<HTMLButtonElement>('#copy')
  copy.hidden = !id
  const query = new URLSearchParams({ song: id })
  const hash = id ? '#' + query : ''
  if (location.hash !== hash) history.replaceState(null, '', location.pathname + location.search + hash)
  get('#searchStatus').textContent = ''
  copy.onclick = async () => {
    const url = location.href
    try {
      await navigator.clipboard.writeText(url)
      get('#searchStatus').textContent = location.protocol === 'file:' || hasEngine
        ? '已複製本機連結，僅這台裝置可開啟。' : '已複製練習連結。'
    } catch {
      get('#searchStatus').textContent = url
    }
  }
}
