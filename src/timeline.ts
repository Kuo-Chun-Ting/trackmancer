import { get, clock } from './ui'
import type { Player } from './player'
import type { Song } from './song'

const canvas = get<HTMLCanvasElement>('.wave canvas')
const position = get<HTMLInputElement>('#position')
const region = get('#region')
const loop = get('#loop')
const editor = get('#loopEditor')
const markA = get('#markA')
const markB = get('#markB')
const hint = get('#hint')
let start: number | null = null
let end: number | null = null
let peaks: number[] = []

export function initTimeline(player: Player): void {
  new ResizeObserver(() => draw(player.time / player.duration || 0)).observe(canvas)
  position.oninput = () => player.seek(position.valueAsNumber)
  loop.onclick = () => {
    if (!editor.hidden) return clearLoop(player)
    editor.hidden = false
    loop.setAttribute('aria-pressed', 'true')
    hint.textContent = '移動播放位置，按「設起點 A」。'
  }
  markA.onclick = () => {
    start = player.time
    end = null
    player.setLoop(null)
    showMarkers(player.duration)
    hint.textContent = '移到段落結尾，按「設終點 B」。'
  }
  markB.onclick = () => {
    const now = player.time
    if (start === null || now - start < 0.25) {
      hint.textContent = '先設起點 A，終點需晚至少 0.25 秒。'
      return
    }
    end = now
    player.setLoop([start, end])
    showMarkers(player.duration)
    hint.textContent = '循環中'
  }
  get('#clearLoop').onclick = () => clearLoop(player)
}

function clearLoop(player: Player): void {
  start = end = null
  editor.hidden = true
  loop.setAttribute('aria-pressed', 'false')
  player.setLoop(null)
  showMarkers(player.duration)
}

function showMarkers(duration: number): void {
  markA.textContent = start === null ? '設起點 A' : 'A  ' + clock(start)
  markB.textContent = end === null ? '設終點 B' : 'B  ' + clock(end)
  region.hidden = start === null
  region.style.left = ((start ?? 0) / duration) * 100 + '%'
  region.style.width = end === null ? '0' : (end - start!) / duration * 100 + '%'
}

export function loadWave(song: Song): void {
  peaks = wavePeaks(song.tracks)
}

export function wavePeaks(tracks: Song['tracks']): number[] {
  const length = tracks[0].left.length
  const bucket = length / 600
  const values = Array.from({ length: 600 }, (_, i) => {
    let sum = 0
    for (const { left, right } of tracks) {
      for (let j = Math.floor(i * bucket); j < Math.floor((i + 1) * bucket); j += 13) {
        sum += left[j] ** 2 + right[j] ** 2
      }
    }
    return Math.sqrt(sum)
  })
  const max = Math.max(0.0001, ...values)
  return values.map(value => value / max)
}

export function resetTimeline(player: Player): void {
  position.max = String(player.duration)
  get('#duration').textContent = clock(player.duration)
  clearLoop(player)
  updateTimeline(player)
}

export function updateTimeline(player: Player): void {
  const time = player.time
  const fraction = time / player.duration || 0
  position.value = String(time)
  get('#elapsed').textContent = clock(time)
  position.setAttribute('aria-valuetext', clock(time))
  get('#needle').style.left = fraction * 100 + '%'
  draw(fraction)
}

function draw(progress: number): void {
  drawWave(canvas, peaks, progress)
}

export function drawWave(canvas: HTMLCanvasElement, peaks: number[], progress: number): void {
  const ctx = canvas.getContext('2d')!
  const { clientWidth: width, clientHeight: height } = canvas
  const ratio = window.devicePixelRatio
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.clearRect(0, 0, width, height)
  ctx.lineWidth = 2.6
  ctx.lineCap = 'round'
  for (let x = 2; x < width; x += 5) {
    const h = Math.max(1, peaks[Math.floor(x / width * peaks.length)] * (height / 2 - 3))
    ctx.strokeStyle = x / width < progress ? '#eadbff' : '#9b91c7'
    ctx.beginPath()
    ctx.moveTo(x, height / 2 - h)
    ctx.lineTo(x, height / 2 + h)
    ctx.stroke()
  }
}
