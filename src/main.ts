import './style.css'
import { initLibrary } from './library'
import { createMixer } from './mixer'
import { Player } from './player'
import { showSharing } from './practice'
import type { Song } from './song'
import { get, initIcons, setIcon } from './ui'
import { initTimeline, loadWave, resetTimeline, updateTimeline } from './timeline'

declare const __LICENSES__: string
const play = get<HTMLButtonElement>('#play')
const speed = get<HTMLSelectElement>('#speed')
const notice = get('#notice')
const player = new Player(updatePlayer, showError)
let frame = 0

initIcons(document)
initTimeline(player)
initDialogs()
initPlayback()
initLibrary(load, () => player.pause())

function load(song: Song): void {
  get('#welcome').hidden = true
  get('#workbench').hidden = false
  showSharing(song)
  loadWave(song)
  const names = song.tracks.map(track => track.name)
  const gains = createMixer(names, song.kind === 'demo' || song.kind === 'score', values => player.mix(values))
  player.load(song, gains)
  get('#title').textContent = song.title
  get('#title').title = song.title
  get('#kind').textContent = { demo: '合成導唱', midi: 'MIDI', audio: '分軌錄音', score: '合成導唱', separated: 'AI 分離 · 實驗性' }[song.kind]
  speed.value = '1'
  get('#speedText').textContent = '1×'
  resetTimeline(player)
  get('#estimate').hidden = song.kind !== 'separated'
  notice.hidden = true
}

function initDialogs(): void {
  get('#licenses').textContent = __LICENSES__
  get('#help').onclick = () => get<HTMLDialogElement>('#guide').showModal()
  document.querySelectorAll<HTMLElement>('.close').forEach(button => {
    button.onclick = () => button.closest('dialog')!.close()
  })
}

function initPlayback(): void {
  play.onclick = toggle
  get('#back').onclick = () => player.seek(player.time - 5)
  get('#forward').onclick = () => player.seek(player.time + 5)
  speed.onchange = () => {
    player.setSpeed(Number(speed.value))
    get('#speedText').textContent = speed.value + '×'
  }
  document.addEventListener('keydown', event => {
    if (!player.duration || event.code !== 'Space' || event.repeat || document.querySelector('dialog[open]')) return
    if ((event.target as HTMLElement).closest('button, select, summary, input[type=search]')) return
    event.preventDefault()
    toggle()
  })
}

function toggle(): void {
  notice.hidden = true
  if (player.playing) player.pause()
  else void player.play()
}

function updatePlayer(): void {
  cancelAnimationFrame(frame)
  setIcon(play, player.playing ? 'pause' : 'play')
  play.setAttribute('aria-label', player.playing ? '暫停' : '播放')
  function tick(): void {
    updateTimeline(player)
    if (player.playing) frame = requestAnimationFrame(tick)
  }
  tick()
}

function showError(message: string): void {
  notice.hidden = false
  notice.textContent = message
}
