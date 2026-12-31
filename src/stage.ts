import modelUrl from './assets/studio.glb?inline'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { Channel } from './audio'
import { framesPerSecond, meterLevels } from './levels'
import { finish, toneRoom } from './materials'
import { singer, type Pose } from './performance'
import { mixingDesk } from './console'
import { studioCamera } from './camera'

export async function buildStage(canvas: HTMLCanvasElement) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  const scene = new T.Scene()
  const [{scene: model}] = await Promise.all([
    new GLTFLoader().loadAsync(modelUrl),
    document.fonts.load('500 14px "Noto Sans TC"', '人聲伴奏').catch(() => [])
  ])
  renderer.toneMapping = T.LinearToneMapping
  renderer.toneMappingExposure = .91
  scene.background = new T.Color('#17181b')
  scene.add(model)
  finish(model)
  toneRoom(model, 'A')
  lighting(scene, renderer)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const rig = studioCamera(canvas, reduced)
  const cast = [0, 1, 2, 3].map(i => singer(scene, model, i, reduced))
  const desk = mixingDesk(model, rig.camera)
  scene.traverse(node => {
    if (node instanceof T.Light) node.layers.enable(1)
  })
  const room = document.getElementById('marks')!
  const mixer = document.getElementById('mixer')!
  const roomView = new T.Vector4()
  const deskView = new T.Vector4()
  const cones = [0, 1].map(i => {
    const mesh = model.getObjectByName('Cone' + i)!
    return {mesh, rest:mesh.position.z}
  })
  const marker = new T.Vector3()
  let split = false
  let marks: { label: HTMLElement, x: number, z: number }[] = []

  function resize(voices: Channel[], compact: boolean, backing: Channel | undefined): void {
    const count = voices.length
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h || !room.clientHeight || !mixer.clientHeight) return
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2, Math.sqrt(2950000 / (w * h))))
    renderer.setSize(w, h, false)
    split = compact
    // CSS owns the two rectangles. Three.js measures from the bottom of the canvas.
    roomView.set(0, h - room.clientHeight, room.clientWidth, room.clientHeight)
    deskView.set(w - mixer.clientWidth, 0, mixer.clientWidth, mixer.clientHeight)
    rig.resize(room.clientWidth / room.clientHeight, count, compact)
    desk.arrange(backing ? [backing, ...voices] : voices, compact)
    const gap = count === 2 ? 1.51 : count === 3 ? 1.255 : 1.018
    for (let i = count; i < cast.length; i++) cast[i].hide()
    marks = Array.from({ length: count }, (_, i) => {
      const edge = i - (count - 1) / 2
      const x = edge * gap
      const z = count < 3 ? .185 : Math.abs(edge) < 1 ? .075 : 0
      const yaw = count === 1 ? -.075 : -Math.sign(edge) * (count === 2 ? .19 : .112)
      cast[i].place(x, z, yaw)
      return { label: document.getElementById('mark' + voices[i].id)!, x, z }
    })
    rig.update()
    projectLabels()
    desk.align()
  }

  function projectLabels(): void {
    for (const {label, x, z} of marks) {
      marker.set(x, .90, z).project(rig.camera)
      label.style.left = (50 + 50 * marker.x) + '%'
      marker.set(x * .84, split ? .86 : .96, .791).project(rig.camera)
      label.style.bottom = (50 + 50 * marker.y) + '%'
    }
  }

  function draw(ms: number, time: number, dt: number, channels: Channel[], voices: Channel[], playing: boolean, rms: number): Pose[] {
    if (rig.update(ms)) {
      projectLabels()
      if (!split) desk.align()
    }
    const frame = Math.floor(time * framesPerSecond)
    const level = (channel: Channel) => playing ? channel.levels[frame] || 0 : 0
    const poses = voices.map((v, i) => cast[i].update(dt, level(v), v.gain))
    const backing = channels[0]?.id === 0 ? channels[0] : undefined
    desk.setMeters(meterLevels(channels, playing ? frame : -1), dt)
    if (backing) desk.setLevel(0, backing.volume / 100, level(backing) * backing.gain)
    for (let i = 1; i <= voices.length; i++) {
      desk.setLevel(backing ? i : i - 1, voices[i - 1].volume / 100, voices[i - 1].gain ? poses[i - 1].energy : 0)
    }
    // Show the envelope at a readable motion rate. Only the two diaphragms move.
    if (!reduced) {
      const strength = Math.tanh(Math.max(0, rms - .001) * 9)
      const excursion = strength * Math.sin(ms * .062)
      for (const {mesh,rest} of cones) {
        mesh.position.z = rest + excursion * .007
        mesh.scale.x = mesh.scale.y = 1 + excursion * .027
      }
    }
    desk.updateKeys()
    renderer.setScissorTest(split)
    renderer.setViewport(roomView)
    renderer.setScissor(roomView)
    renderer.render(scene, rig.camera)
    if (split) {
      renderer.setViewport(deskView)
      renderer.setScissor(deskView)
      renderer.render(scene, desk.closeUp)
    }
    return poses
  }

  await renderer.compileAsync(scene, rig.camera)
  return { resize, draw, bind: rig.bind, moving: rig.moving, hold: rig.hold, desk }
}

function reflections(renderer: T.WebGLRenderer) {
  const studio = new T.Scene()
  studio.background = new T.Color(0x424850)
  const card = new T.PlaneGeometry()
  function panel(x:number,y:number,z:number,w:number,h:number,color:number,intensity:number) {
    const light = new T.Mesh(card,new T.MeshBasicMaterial({
      color:new T.Color(color).multiplyScalar(intensity),toneMapped:false
    }))
    light.scale.set(w,h,1)
    light.position.set(x,y,z)
    light.lookAt(0,0,0)
    studio.add(light)
  }
  // Long skylight, warm ceiling strips and a cool reflection from the control room.
  panel(-3,4,1,4.5,1.6,0xffe4c9,3.4)
  panel(3,2,-2,1.1,3.2,0xc4deff,1.65)
  panel(0,3,-3,7,.26,0xffebcb,5.5)
  panel(0,1,4,5,.42,0xe0f0ff,1.9)
  panel(-3.5,.5,-1,.6,4,0xffc18a,2.8)
  const pmrem = new T.PMREMGenerator(renderer)
  const environment = pmrem.fromScene(studio,.012)
  pmrem.dispose()
  card.dispose()
  for (const light of studio.children) (light as T.Mesh<T.PlaneGeometry,T.MeshBasicMaterial>).material.dispose()
  return environment
}

function lighting(scene:T.Scene,renderer:T.WebGLRenderer):void{
  let environment = reflections(renderer)
  scene.environment = environment.texture
  scene.environmentIntensity=.7
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    environment.dispose()
    environment = reflections(renderer)
    scene.environment = environment.texture
  })
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFShadowMap
  const key=new T.DirectionalLight(0xfff2dc,1.54)
  key.position.set(-2.65,5.1,5.25)
  key.target.position.set(0,1.43,0)
  key.castShadow=true
  Object.assign(key.shadow.camera,{left:-3.15,right:3.15,top:2.2,bottom:-2.85,near:.1,far:12})
  key.shadow.camera.updateProjectionMatrix()
  key.shadow.bias=-.00018
  key.shadow.normalBias=.0023
  key.shadow.radius=4
  key.shadow.mapSize.set(2048,2048)
  const rim=new T.DirectionalLight(0xc0dbfe,1.02)
  rim.position.set(1,2,-2)
  const fill = new T.DirectionalLight(0xd2e5ff,.35)
  fill.position.set(2.5,2,3.9)
  scene.add(key,key.target,rim,fill,new T.HemisphereLight(0xe1edff,0xf5d2bf,.58))
}
