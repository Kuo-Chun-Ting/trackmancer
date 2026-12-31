import * as T from 'three'

type View = 'center' | 'intro' | 'returning' | 'drag' | 'held'
type Offset = { side: number, lift: number, pull: number }
const center: Offset = { side: 0, lift: 0, pull: 0 }
const opening: Offset = { side: -1, lift: 1, pull: 1 }
const limit = (value: number) => T.MathUtils.clamp(value, -1, 1)

export function studioCamera(canvas: HTMLCanvasElement, reduced: boolean) {
  const camera = new T.PerspectiveCamera(30, 1, .04, 26)
  let view: View = reduced ? 'center' : 'intro'
  let offset = reduced ? center : opening
  let from = offset
  let start: number | undefined
  let dirty = true
  let compact = false
  let cast = 4

  function resize(aspect: number, count: number, mobile: boolean): void {
    compact = mobile
    cast = count
    camera.aspect = aspect
    dirty = true
  }

  function move(state: View, next: Offset) {
    view = state
    dirty = true
    offset = next
    from = next
    start = undefined
  }

  function hold(): void {
    if (moving()) move('held', offset)
  }

  function home(): void {
    if (reduced) move('center', center)
    else move('returning', offset)
  }

  function tick(ms: number): void {
    if (!moving()) return
    start ??= ms
    const intro = view === 'intro'
    const duration = intro ? 2450 : 570
    const t = Math.min(1, (ms - start) / duration)
    if (t === 1) return move('center', center)
    // Sweep first, then finish the dolly. The last frame is exactly the home pose.
    const ease = 1 - T.MathUtils.smootherstep(t, 0, 1)
    const truck = intro ? 1 - T.MathUtils.smootherstep(t, 0, .92) : ease
    offset = { side: from.side * truck, lift: from.lift * ease, pull: from.pull * ease }
  }

  function update(ms?: number): boolean {
    if (!dirty && !moving()) return false
    if (ms !== undefined) tick(ms)
    const { side, lift, pull } = offset
    const closer = compact ? [0, .40, .29, .095, 0][cast] : 0
    const radius = 5.36 - closer + .59 * pull
    const angle = side * (.226 + .049 * pull)
    const rise = .27 * lift + .16 * pull
    const target = compact ? 1.36 : .6
    camera.position.set(Math.sin(angle) * radius, 1.87 + rise, Math.cos(angle) * radius)
    camera.lookAt(-.065 * side, target - rise * .225, 0)
    camera.updateMatrixWorld()
    if (compact) {
      const height = Math.max(2.21, [0, 3.48, 4.33, 5.10, 5.68][cast] / camera.aspect)
      const padding = 1 + .042 * Math.abs(side) + .053 * Math.max(lift, 0)
      camera.fov = T.MathUtils.radToDeg(2 * Math.atan(height * padding / (2 * Math.hypot(5.36, 1.87 - target))))
      camera.updateProjectionMatrix()
    } else frameDesk(camera, pull)
    canvas.dataset.x = camera.position.x.toFixed(4)
    canvas.dataset.y = camera.position.y.toFixed(4)
    if (canvas.dataset.view !== view) canvas.dataset.view = view
    dirty = false
    return true
  }

  function moving(): boolean {
    return view === 'intro' || view === 'returning'
  }

  function bind(wake: () => void): void {
    let drag: { id: number, x: number, y: number, origin: Offset } | undefined
    canvas.onpointerdown = e => {
      if (!e.isPrimary || e.button !== 0) return
      canvas.setPointerCapture(e.pointerId)
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, origin: offset }
      move('drag', offset)
      wake()
    }
    canvas.onpointermove = e => {
      if (!drag || drag.id !== e.pointerId) return
      const { origin, x, y } = drag
      move('drag', {
        side: limit(origin.side - (e.clientX - x) / (.34 * canvas.clientWidth)),
        lift: limit(origin.lift + (e.clientY - y) / (.34 * canvas.clientHeight)),
        pull: origin.pull
      })
      wake()
    }
    canvas.onlostpointercapture = e => {
      if (drag?.id !== e.pointerId) return
      drag = undefined
      if (view === 'drag') move('held', offset)
      wake()
    }
    canvas.ondblclick = () => { home(); wake() }
    canvas.onkeydown = e => {
      const step = .25
      if (e.key === 'Home' || e.key === 'Escape') home()
      else if (['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        const dx = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0
        const dy = e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0
        move('held', { ...offset, side: limit(offset.side + dx), lift: limit(offset.lift + dy) })
      } else return
      e.preventDefault()
      wake()
    }
    document.getElementById('replay')!.onclick = () => { move('intro', opening); wake() }
    document.getElementById('home')!.onclick = () => { home(); wake() }
  }
  return { camera, update, moving, resize, bind, hold }
}


// Fit both ranks of instruments, including the near corners during a camera drag.
// Keep the same frame for every cast size, with headroom above the singers.
function frameDesk(camera: T.PerspectiveCamera, pull: number): void {
  let left = 0, right = 0, top = 0, bottom = 0
  const point = new T.Vector3()
  for (const [halfWidth, y, z] of [[1.75,.037,2.605],[1.75,.56,2.31],[2.23,.77,1.58],[1.75,2.41,.28]]) {
    for (const side of [-1, 1]) {
      point.set(halfWidth * side, y, z).applyMatrix4(camera.matrixWorldInverse)
      left = Math.min(left, point.x / -point.z)
      right = Math.max(right, point.x / -point.z)
      top = Math.max(top, point.y / -point.z)
      bottom = Math.min(bottom, point.y / -point.z)
    }
  }
  const slope = Math.max((top - bottom) / 1.91, (right - left) / (1.91 * camera.aspect)) * (1 + .14 * pull)
  camera.fov = T.MathUtils.radToDeg(2 * Math.atan(slope))
  camera.updateProjectionMatrix()
  camera.projectionMatrix.elements[8] = (left + right) / (2 * slope * camera.aspect)
  camera.projectionMatrix.elements[9] = (top + bottom) / (2 * slope)
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
}
