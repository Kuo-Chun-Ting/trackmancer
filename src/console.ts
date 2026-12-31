import * as T from 'three'
import type { Channel } from './audio'

const height = .078

type Point = { x: number, y: number, depth: number }
type Rail = { top: Point, foot: Point }

export function mixingDesk(model: T.Object3D, roomCamera: T.Camera) {
  const part = (name: string) => model.getObjectByName(name)!
  const tracks = Array.from({length: 5}, (_, i) => ({
    strip: part('Strip' + i),
    cap: part('Fader' + i),
    meter: part('Meter' + i),
    paint: (part('Fader' + i).children.find(c => c.name.includes('_Cap')) as T.Mesh).material as T.MeshStandardMaterial
  }))
  // Soft occlusion underneath a moving skirt, on the fixed fader plate.
  const contact = contactShadow()
  for (const { cap } of tracks) cap.add(contact.clone())
  const desk = part('Desk')
  // Only the desk is visible in the fixed, close-up view.
  desk.traverse(node => node.layers.set(1))
  const distance = 4.8, tilt = .50, halfHeight = .55
  const closeUp = new T.PerspectiveCamera(T.MathUtils.radToDeg(2 * Math.atan(halfHeight / distance)), 1, .1, 10)
  closeUp.layers.set(1)
  closeUp.position.set(0, distance * Math.cos(tilt), .57 + distance * Math.sin(tilt))
  closeUp.rotation.x = tilt - Math.PI / 2
  desk.add(closeUp)
  const mixer = document.getElementById('mixer')!
  const { faderZero: low, faderFull: high } = desk.userData
  const travel = low - high
  const panel = part('Transport')
  const transport = document.getElementById('transport')!
  const buttonIds: Record<string,string> = {start:'markA',end:'markB',clear:'clearLoop',prev:'back',next:'forward'}
  const buttons = ['start','end','clear','prev','play','stop','next','resetRate','slower','faster'].map(id => {
    const key = part('Key_' + id)
    return { key, button: document.getElementById(buttonIds[id] ?? id)!, rest: key.position.y }
  })
  // Derive the pitch from the authored full-size deck, independent of the cast.
  const pitch = tracks[1].strip.position.x - tracks[0].strip.position.x
  const backing = part('NeedleL')
  const vocals = part('NeedleR')
  let count = 0
  let ids: number[] = []
  const backingColor = tracks[0].paint.color.clone()
  let rails: Rail[] = []
  let width = 0, screenHeight = 0
  let camera = roomCamera

  function arrange(channels: Channel[], compact: boolean): void {
    ids = channels.map(channel => channel.id)
    const size = channels.length
    tracks[0].paint.color.copy(ids[0] === 0 ? backingColor : tracks[1].paint.color)
    camera = compact ? closeUp : roomCamera
    if (compact) roomCamera.layers.disable(1)
    else roomCamera.layers.enable(1)
    count = size
    width = mixer.clientWidth
    screenHeight = mixer.clientHeight
    const showWings = !compact || width >= 530
    const slots = showWings ? tracks.length : Math.max(3, size)
    const half = pitch * slots / 2
    // Keep meters on the wings only when both fit without shrinking the keys.
    // Allow for the front edge projecting wider than the back.
    closeUp.aspect = (half + (showWings ? .44 : 0)) * 1.055 / halfHeight
    closeUp.updateProjectionMatrix()
    part('Bed').scale.x = slots / tracks.length
    panel.visible = !compact
    for (const side of [-1, 1]) {
      const plate = part(side < 0 ? 'BlankL' : 'BlankR')
      const wing = part(side < 0 ? 'WingL' : 'WingR')
      wing.visible = showWings
      wing.position.x = side * half
      plate.visible = slots > size
      plate.position.x = side * pitch * (slots + size) / 4
      plate.scale.x = (slots - size) / 2 || 1
    }
    tracks.forEach(({strip,paint}, i) => {
      strip.visible = i < size
      strip.position.x = (i - (size - 1) / 2) * pitch
      paint.emissiveIntensity = 0
    })
    desk.updateWorldMatrix(true, true)
  }

  function project(x: number, y: number, z: number): Point {
    const p = new T.Vector3(x, y, z).applyMatrix4(desk.matrixWorld).applyMatrix4(camera.matrixWorldInverse)
    const depth = -p.z
    p.applyMatrix4(camera.projectionMatrix)
    return { x: (1 + p.x) * width / 2, y: (1 - p.y) * screenHeight / 2, depth }
  }

  function align(): void {
    const compact = camera === closeUp
    if (!compact) alignPanel(transport, panel, camera, width, screenHeight)
    rails = tracks.slice(0, count).map(({strip}, i) => {
      const x = strip.position.x
      const top = project(x, height, low - travel)
      const foot = project(x, height, low)
      place('mute' + ids[i], project(x, .049, .11), project(x-.174,.049,.11),project(x+.174,.049,.11))
      place('value' + ids[i], project(x, .026, 1.04),project(x-.116,.026,1.04),project(x+.116,.026,1.04))
      // The DOM hit surface follows the four corners of the real fader track.
      const pad = Math.min(15, (foot.y - top.y) * .14)
      const hitWidth = compact ? .23 : .19
      const corners = [-1,1,1,-1].map((side,j) => {
        const p = project(x + side * hitWidth, height, j < 2 ? low - travel : low)
        p.y += j < 2 ? -pad : pad
        return p
      })
      hitSurface(document.getElementById('level' + ids[i])!, corners)
      return { top, foot }
    })
  }

  function updateKeys(): void {
    if (!panel.visible) return
    for (const {key,button,rest} of buttons) {
      key.position.y = rest - (button.matches(':active:enabled') ? .011 : 0)
    }
  }

  function setLevel(i: number, gain: number, energy: number): void {
    const { cap, meter } = tracks[i]
    cap.position.z = low - travel * gain
    meter.visible = energy > .002 && gain > 0
    meter.scale.z = Math.max(.002, energy)
  }

  function setMeters(levels: { backing: number; vocals: number }, dt: number): void {
    swing(backing, levels.backing, dt)
    swing(vocals, levels.vocals, dt)
  }

  function highlight(i: number, on: boolean): void {
    const slot = ids.indexOf(i)
    if (slot !== -1) tracks[slot].paint.emissiveIntensity = on ? .44 : 0
  }

  return { arrange, align, closeUp, setLevel, setMeters, updateKeys, highlight, rail: (i: number) => rails[ids.indexOf(i)] }
}

// The HTML controls share the real panel's plane. Preserve perspective for hit testing.
function alignPanel(player: HTMLElement, panel: T.Object3D, camera: T.Camera, width: number, height: number) {
  const px = 3.08 / player.offsetWidth
  const local = new T.Matrix4().set(
    px, 0, 0, -1.54,
    0, 0, 1, .055,
    0, px, 0, .044,
    0, 0, 0, 1
  )
  const screen = new T.Matrix4().set(
    width/2, 0, 0, width/2,
    0, -height/2, 0, height/2,
    0, 0, 1, 0,
    0, 0, 0, 1
  )
  const projection = screen.multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse)
    .multiply(panel.matrixWorld).multiply(local)
  const m = projection.multiplyScalar(1 / projection.elements[15]).elements
  // Flatten depth only. Keep the divisor in the last row for oblique camera views.
  m[2] = m[6] = m[14] = m[8] = m[9] = m[11] = 0
  m[10] = 1
  player.style.setProperty('--pose','matrix3d(' + m.join(',') + ')')
}

function contactShadow(): T.Mesh {
  const canvas = document.createElement('canvas')
  canvas.width=160
  canvas.height=128
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#000'
  ctx.filter = 'blur(9px)'
  ctx.beginPath()
  ctx.roundRect(24,23,112,82,9)
  ctx.fill()
  const shadow = new T.Mesh(new T.PlaneGeometry(.28,.225),new T.MeshBasicMaterial({
    map:new T.CanvasTexture(canvas),transparent:true,opacity:.68,depthWrite:false
  }))
  shadow.rotation.x=-Math.PI/2
  shadow.position.set(.005,.026,.009)
  return shadow
}

function place(id: string, at: Point, left: Point, right: Point): void {
  const el = document.getElementById(id)!
  el.style.left = at.x + 'px'
  el.style.top = at.y + 'px'
  el.style.width = Math.max(35, Math.hypot(right.x-left.x,right.y-left.y)) + 'px'
  el.style.setProperty('--angle',Math.atan2(right.y-left.y,right.x-left.x)+'rad')
}

function hitSurface(el: HTMLElement, corners: Point[]): void {
  const xs = corners.map(p => p.x), ys = corners.map(p => p.y)
  const left = Math.min(...xs), top = Math.min(...ys)
  el.style.left = left + 'px'
  el.style.top = top + 'px'
  el.style.width = Math.max(...xs) - left + 'px'
  el.style.height = Math.max(...ys) - top + 'px'
  el.style.clipPath = 'polygon(' + corners.map(p => (p.x-left)+'px '+(p.y-top)+'px').join(',') + ')'
}

type FaderEvents = {
  rail: () => Rail
  adjust: (gain: number) => void
  hold: () => void
}

export function fader(channel: Channel, events: FaderEvents): HTMLElement {
  const el = document.createElement('input')
  el.type = 'range'
  el.oninput = () => events.adjust(el.valueAsNumber)
  el.className = 'fader'
  el.tabIndex = 0
  el.role = 'slider'
  el.setAttribute('aria-orientation', 'vertical')
  el.setAttribute('aria-valuemin', '0')
  el.setAttribute('aria-valuemax', '100')
  const update = (volume: number) => events.adjust(T.MathUtils.clamp(Math.round(volume), 0, 100))
  el.onkeydown = event => {
    const step: Record<string, number> = {
      ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10, Home: -100, End: 100
    }
    if (!Object.hasOwn(step, event.key)) return
    event.preventDefault()
    events.hold()
    update(channel.volume + step[event.key])
  }
  let drag: { id: number, offset: number } | undefined
  // Chromium can still move the native horizontal thumb after pointerdown.
  // Only the projected 3D rail should handle a finger's position.
  const preventNativeSlide = (event: TouchEvent) => {
    if (event.cancelable) event.preventDefault()
  }
  el.addEventListener('touchstart', preventNativeSlide, { passive: false })
  el.addEventListener('touchmove', preventNativeSlide, { passive: false })
  el.onpointerdown = event => {
    if (event.button !== 0 || drag) return
    event.preventDefault()
    el.focus({preventScroll:true})
    events.hold()
    const rail = events.rail()
    const y = localY(event)
    const t = channel.volume / 100
    const p = t * rail.top.depth / ((1 - t) * rail.foot.depth + t * rail.top.depth)
    const offset = y - T.MathUtils.lerp(rail.foot.y, rail.top.y, p)
    const onCap = Math.abs(offset) <= Math.max(7, .134 * (rail.foot.y - rail.top.y))
    drag = { id: event.pointerId, offset: onCap ? offset : 0 }
    el.setPointerCapture(event.pointerId)
    if (!onCap) update(percent(rail, y))
  }
  el.onpointermove = event => {
    if (event.pointerId !== drag?.id) return
    update(percent(events.rail(), localY(event) - drag.offset))
  }
  el.onlostpointercapture = event => {
    if (drag?.id === event.pointerId) drag = undefined
  }
  return el
}

function localY(event: PointerEvent): number {
  return event.clientY - document.getElementById('mixer')!.getBoundingClientRect().top
}

// Invert the perspective divide. Equal pixel distances do not mean equal travel.
function percent({top, foot}: Rail, y: number): number {
  const p = T.MathUtils.clamp((foot.y - y) / (foot.y - top.y), 0, 1)
  return 100 * p * foot.depth / ((1 - p) * top.depth + p * foot.depth)
}

function swing(needle: T.Object3D, level: number, dt: number): void {
  const target = .72 - 1.44 * Math.tanh(level * 6)
  needle.rotation.y = T.MathUtils.damp(needle.rotation.y, target, 14, dt)
}
