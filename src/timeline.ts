import type { Song } from './song'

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
    ctx.strokeStyle = x / width < progress ? '#ecd1a2' : '#9ba9ab'
    ctx.beginPath()
    ctx.moveTo(x, height / 2 - h)
    ctx.lineTo(x, height / 2 + h)
    ctx.stroke()
  }
}
