import './style.css'
import { initDeployment } from './api'
import './deck.css'
import './studio.css'
import './compact.css'
import { fader } from './console'
import { initLibrary, clipShortcut } from './library'
import { createMixer } from './mixer'
import { Player } from './player'
import { showSharing, practice } from './practice'
import type { Song } from './song'
import { initIcons } from './ui'
import { bindPlaybackShortcuts } from './shortcuts'
import { createElement, Volume2, VolumeX, ChevronDown, Maximize, Minimize, Scan, Clapperboard, Move,
  UsersRound, Plus, Scissors, SlidersHorizontal, Share2, CircleHelp } from 'lucide'
import { analyzeSong, demoSong, type Channel } from './audio'
import { buildStage } from './stage'
import { transport, drawWave } from './transport'
import type { Pose } from './performance'

declare const __LICENSES__: string
const compact = matchMedia('(max-width: 959px), (max-height: 619px), (orientation: portrait)')
const get=<T extends HTMLElement=HTMLElement>(id:string):T=>document.getElementById(id) as T
const status = get('status')
let channels: Channel[] = []
let voices: Channel[] = []
let backing: Channel | undefined
let stage: Awaited<ReturnType<typeof buildStage>> | undefined
let handle=0,last=0,until=0
let linked: number | undefined
let revision = 0
const player = new Player(() => {
  controls.update()
  if (player.playing) status.hidden = true
}, showError)
const controls = transport(player, wake)
const extras = createMixer(mix)

function showError(message: string): void {
  status.classList.add('retry')
  status.textContent = message
  status.hidden = false
}

function init(): void {
  for (const [key, icon] of Object.entries({add:Plus,cut:Scissors,mix:SlidersHorizontal,share:Share2,help:CircleHelp})) {
    document.querySelector('[data-action='+key+']')!.prepend(createElement(icon))
  }
  get('licenses').textContent = __LICENSES__
  document.querySelectorAll('.info').forEach(initIcons)
  const guide = get<HTMLDialogElement>('guide')
  get('help').onclick = () => guide.showModal()
  get('original').onclick = () => guide.close()
  get('share').onclick = () => {
    get('noExport').hidden = !get('sharing').hidden || !get('copy').hidden
    get<HTMLDialogElement>('shareDialog').showModal()
  }
  document.querySelector('.choice')!.append(createElement(ChevronDown))
  enableFullscreen()
  get('home').prepend(createElement(Scan))
  get('replay').prepend(createElement(Clapperboard))
  get('hint').prepend(createElement(Move))
  const deck = get('transport')
  deck.onpointerdown = () => {
    stage?.hold()
    wake()
    window.addEventListener('pointerup',wake,{once:true})
  }
  deck.onpointercancel=deck.onkeydown=deck.onkeyup=wake
  compact.onchange = arrange
  const observer = new ResizeObserver(resize)
  for (const id of ['booth', 'marks', 'mixer', 'wave']) observer.observe(get(id))
  initLibrary(load, () => player.pause(), () => void playDemo(true))
  bindPlaybackShortcuts(() => {
    if (get<HTMLDialogElement>('library').open) return clipShortcut()
    if (!player.duration || document.querySelector('dialog[open]')) return null
    return () => get('play').click()
  })
  void prepareRoom()
  if (!practice) void playDemo()
}

async function prepareRoom(): Promise<void> {
  const canvas = get<HTMLCanvasElement>('stage')
  try {
    const context = canvas.getContext('webgl2', {antialias:true, powerPreference:'high-performance'})
    if (context) {
      const room = await buildStage(canvas)
      room.bind(wake)
      const syncContext = () => {
        stage = context.isContextLost() ? undefined : room
        document.body.classList.toggle('flat', !stage)
        layout()
      }
      canvas.addEventListener('webglcontextlost', syncContext)
      canvas.addEventListener('webglcontextrestored', syncContext)
      syncContext()
      return
    }
  } catch (error) {
    console.warn('無法載入立體錄音室',error)
  }
  if (!stage) document.body.classList.add('flat')
  layout()
}

async function playDemo(start = false): Promise<void> {
  const request = ++revision
  player.pause()
  try {
    const song = await demoSong()
    if (revision !== request) return
    load(song)
    if (start) void player.play()
  } catch {
    if (revision === request) showError('無法載入示範曲，請按「加入歌曲」選取錄音。')
  }
}

function load(song: Song): void {
  revision++
  player.pause()
  showSharing(song)
  // Separation and export put the backing last. The console puts it first.
  const playback = song.kind === 'separated'
    ? { ...song, tracks: [song.tracks.at(-1)!, ...song.tracks.slice(0, -1)] }
    : song
  channels = analyzeSong(playback)
  backing = channels.find(c => !c.id)
  extras.load(channels, song.kind === 'demo')
  player.load(playback, channels.map(() => 0))
  controls.loadSelection()
  get('title').textContent = get('title').title = get('shareTitle').textContent = song.title
  get('kind').textContent = {demo:'真人和聲示範', midi:'MIDI', audio:'分軌錄音', score:'合成導唱', separated:'AI 分離'}[song.kind]
  get('estimate').hidden = song.kind !== 'separated'
  status.hidden = true
  voices = channels.filter(c => c.id)
  get('ensemble').replaceChildren(createElement(UsersRound), String(voices.length))
  layout()
}

function enableFullscreen():void {
  const full=get('full')
  full.hidden=!document.fullscreenEnabled
  full.append(createElement(Maximize))
  full.onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()
  document.onfullscreenchange=()=>{
    const exit=!!document.fullscreenElement
    full.replaceChildren(createElement(exit?Minimize:Maximize))
    full.title=exit?'退出全螢幕':'全螢幕'
    full.setAttribute('aria-label',full.title)
  }
}

function layout(): void {
  if (!channels.length) return
  const mixer = get('mixer')
  const marks = get('marks')
  document.body.dataset.count = String(voices.length)
  linkTrack()
  marks.replaceChildren(...voices.map(mark))
  mixer.replaceChildren()
  for (const c of channels) createControl(c, c.id, !stage, mixer)
  arrange()
  mix()
}

// Keep the same inputs and audio state across rotation, split view and zoom.
function arrange(): void {
  if (!channels.length) return
  const mixer = get('mixer')
  const transport = get('transport')
  const booth = get('booth')
  const mode = !stage ? 'horizontal' : compact.matches ? 'compact' : 'desk'
  document.body.dataset.controls = mode
  if (!stage) get('view').after(mixer, transport)
  else {
    if (mixer.parentElement !== booth) booth.append(mixer)
    if (mode === 'desk') booth.append(transport)
    else get('view').after(transport)
  }
  resize()
}

function createControl(channel: Channel, i: number, horizontalOnly: boolean, mixer: HTMLElement): void {
  const row = document.createElement('div')
  row.className = horizontalOnly ? 'channel' : 'strip'
  row.dataset.name = channel.name
  if (!i) row.classList.add('backing')
  // A continuous gesture to silence should restore the gain from before the drag.
  let startingVolume: number | undefined
  row.addEventListener('pointerdown', event => {
    linkTrack(i)
    if (event.target === slider) startingVolume = channel.volume || channel.lastVolume
  }, true)
  row.onpointerup = row.onpointercancel = row.onlostpointercapture = event => {
    startingVolume = undefined
    if (linked === i && (event.pointerType === 'touch' || !row.matches(':hover'))) linkTrack()
  }
  const adjust = (next: number): void => {
    if (next === channel.volume) return
    if (next === 0) channel.lastVolume = startingVolume ?? channel.volume
    channel.volume = next
    mix()
  }
  const mute = document.createElement('button')
  mute.id = 'mute' + i
  mute.className = 'mute'
  mute.setAttribute('aria-label', channel.name + ' 靜音')
  mute.onclick = () => adjust(channel.volume ? 0 : channel.lastVolume)
  const value = document.createElement('output')
  value.id = 'value' + i
  const slider = horizontalOnly ? horizontal(row, channel, i, mute, adjust) : fader(channel, {
    adjust,
    rail: () => stage!.desk.rail(i),
    hold: () => { stage!.hold(); wake() }
  })
  slider.id = 'level' + i
  slider.setAttribute('aria-label', channel.name + ' 音量')
  value.htmlFor.add(slider.id)
  if (!horizontalOnly) {
    mute.onpointerdown = () => { stage!.hold(); wake() }
    row.append(mute, slider)
  }
  for (const target of [mute, slider]) {
    target.onpointerenter = e => { if (e.pointerType !== 'touch') linkTrack(i) }
    target.onpointerleave = () => {
      if (linked === i && startingVolume === undefined) linkTrack()
    }
    target.onfocus = () => { if (target.matches(':focus-visible')) linkTrack(i) }
    target.addEventListener('keydown', () => linkTrack(i))
    target.onblur = () => {
      if (target === mute && target.matches(':hover')) return
      if (linked === i) linkTrack()
    }
  }
  row.append(value)
  mixer.append(row)
}

// Hover, keyboard and touch share one cue. It never changes the singing state.
function linkTrack(next?: number): void {
  if (next === linked) return
  const set = (i: number, on: boolean) => {
    stage?.desk.highlight(i, on)
    get('mute'+i).parentElement!.classList.toggle('linked', on)
    if (i) document.getElementById('mark'+i)?.classList.toggle('linked', on)
  }
  if (linked !== undefined) set(linked, false)
  linked = next
  if (linked !== undefined) set(linked, true)
  wake()
}

function horizontal(row: HTMLElement, channel: Channel, i: number, mute: HTMLButtonElement,
                    adjust: (next: number) => void): HTMLInputElement {
  const label = document.createElement('label')
  label.className = 'label'
  label.htmlFor = 'level' + i
  label.textContent = i ? '' : channel.label
  if (i) {
    const badge = document.createElement('b')
    badge.textContent = channel.label
    label.append(badge)
  }
  const track = document.createElement('div')
  track.className = 'track'
  const slider = document.createElement('input')
  slider.type = 'range'
  slider.oninput = () => adjust(slider.valueAsNumber)
  track.append(slider)
  row.append(mute, label, track)
  return slider
}

function mark(channel: Channel):HTMLDivElement{
  const label=document.createElement('div')
  label.id='mark'+channel.id
  label.className='mark'
  label.textContent=channel.label
  if (channel.trackName) {
    const name = document.createElement('b')
    name.className = 'trackName'
    name.textContent = channel.trackName
    label.append(name)
  }
  label.append(document.createElement('i'),document.createElement('span'))
  label.setAttribute('role','img')
  return label
}

function renderTrack(i:number,channel:Channel):void{
  const slider=get('level'+i)
  const mute=get('mute'+i)
  const level=channel.volume
  if(slider instanceof HTMLInputElement) slider.value=String(level)
  else slider.setAttribute('aria-valuenow',String(level))
  slider.setAttribute('aria-valuetext',level+'%')
  slider.parentElement!.style.setProperty('--gain',String(level/100))
  get('value'+i).textContent=level+'%'
  if (mute.getAttribute('aria-pressed') === String(level === 0)) return
  if (level) mute.removeAttribute('aria-description')
  else mute.setAttribute('aria-description', '恢復到 ' + channel.lastVolume + '%')
  mute.setAttribute('aria-pressed',String(level===0))
  mute.replaceChildren(createElement(level?Volume2:VolumeX))
  if (mute.closest('.strip')) {
    const name = document.createElement('b')
    name.textContent = channel.label
    mute.append(name)
  }
}


function mix():void {
  if (!channels.length) return
  player.mix(extras.apply())
  channels.forEach(channel => renderTrack(channel.id, channel))
  redrawWave()
}
function resize():void {
  if (!channels.length) return
  stage?.resize(voices, compact.matches, backing)
  redrawWave()
}
function redrawWave():void {
  drawWave(channels.map(c => c.peaks),channels.map(c => c.gain))
  wake()
}
function wake():void{
  until=performance.now()+1100
  if(!handle)handle=requestAnimationFrame(frame)
}

function frame(ms:number):void{

  const dt=last?Math.min(.18,(ms-last)*.001):.016
  const t=player.time
  controls.progress(t)
  const poses=voices.length && stage ? stage.draw(ms,t,dt,channels,voices,player.playing,player.outputLevel()) : []
  poses.forEach((pose,i)=>showMark(voices[i],pose))
  last=ms
  const moving=poses.some(p=>(!player.playing&&(p.mouth>0||p.energy>0||p.gesture>0)))
  handle=(player.playing||moving||stage?.moving()||ms<until)?requestAnimationFrame(frame):0
}
function showMark(channel:Channel,pose:Pose):void {
  const label=get('mark'+channel.id)
  if(label.dataset.state!==pose.state){
    const name={rest:'休止',muted:'靜音',singing:'演唱'}
    label.dataset.state=pose.state
    label.setAttribute('aria-label',channel.label+' · '+name[pose.state])
    label.querySelector('span')!.replaceChildren(pose.state==='muted'?createElement(VolumeX):name[pose.state])
  }
  label.style.setProperty('--energy',Math.round(pose.mouth*100)+'%')
}

void initDeployment(!!practice).then(init)
