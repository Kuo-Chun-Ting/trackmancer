import './mixExtras.css'
import { createElement, Headphones, RotateCcw, X } from 'lucide'
import type { Channel } from './audio'
import { mixGains } from './mix'
import { get } from './ui'

export function createMixer(remix: () => void) {
  const trigger = get<HTMLButtonElement>('#mixTools')
  const panel = createPanel(trigger)
  const volume = get<HTMLInputElement>('#vocalLevel')
  const percent = get<HTMLOutputElement>('#vocalPercent')
  const summary = get('#soloStatus')
  const all = get<HTMLButtonElement>('#soloAll')
  const reset = get<HTMLButtonElement>('#reset')
  let channels: Channel[] = []
  let solo: number | null = null
  let choices: HTMLButtonElement[] = []
  let demo = false

  function load(parts: Channel[], isDemo: boolean): void {
    channels = parts
    solo = null
    demo = isDemo
    volume.value = '100'
    get('#vocalGroup').hidden = parts[0].id !== 0 || parts.length < 3
    choices = parts.map((channel, index) => {
      const button = soloButton(channel, channel.id)
      button.className = 'solo'
      button.onclick = () => choose(solo === index ? null : index)
      return button
    })
    all.parentElement!.replaceChildren(all, ...choices)
  }

  all.onclick = () => choose(null)
  volume.oninput = remix
  reset.onclick = resetMix

  function choose(next: number | null): void {
    solo = next
    remix()
  }

  function resetMix(): void {
    for (const channel of channels) channel.volume = channel.lastVolume = channel.defaultVolume
    volume.value = '100'
    choose(null)
  }

  function apply(): number[] {
    const vocals = volume.valueAsNumber / 100
    const backing = channels[0].id === 0 ? 0 : -1
    const parts = channels.map(c => ({volume: c.volume, muted: !c.volume}))
    const gains = mixGains(parts, solo, volume.valueAsNumber, backing)
    channels.forEach((channel, i) => {
      // Animation uses the local gain before headroom, independent of track count.
      channel.gain = gains[i] * channels.length
      choices[i].setAttribute('aria-pressed', String(i === solo))
      const row = document.getElementById('mute' + channel.id)?.parentElement
      row?.classList.toggle('soloed', i === solo)
      row?.classList.toggle('excluded', (solo !== null && i !== solo) || (i !== backing && !vocals))
    })
    all.setAttribute('aria-pressed', String(solo === null))
    percent.value = volume.value + '%'
    volume.setAttribute('aria-valuetext', percent.value)
    volume.parentElement!.style.setProperty('--gain', String(vocals))
    const status = describeMix(solo, channels, percent.value)
    summary.textContent = status
    trigger.setAttribute('aria-description', status)
    trigger.classList.toggle('mixActive', solo !== null || vocals < 1)
    reset.disabled = solo === null && vocals === 1 && channels.every(c => c.volume === c.defaultVolume)
    // The demonstration stems have already been mastered as a set.
    return demo ? channels.map(c => c.gain) : gains
  }

  return { load, apply }
}

function describeMix(solo: number | null, channels: Channel[], level: string): string {
  if (solo === null) return level === '0%' ? '已關閉全部人聲' : '保留各軌音量'
  const only = channels[solo].name
  if (!channels[solo].volume) return only + ' 為靜音'
  if (!channels[solo].gain) return '全部人聲音量為 0%'
  return '只聽' + only
}

function soloButton(channel: Channel, i: number): HTMLButtonElement {
  const button = document.createElement('button')
  button.id = 'solo' + i
  button.textContent = channel.label
  button.setAttribute('aria-label', '獨聽' + channel.name)
  return button
}

function createPanel(trigger: HTMLButtonElement): HTMLElement {
  const panel = document.createElement('section')
  panel.id = 'mixPanel'
  panel.popover = 'manual'
  panel.setAttribute('aria-labelledby', 'mixTitle')
  panel.innerHTML = `
    <div class="mixHeading">
      <h2 id="mixTitle">混音</h2>
      <button id="reset">重設混音</button>
      <button id="closeMix" popovertarget="mixPanel" popovertargetaction="hide" aria-label="關閉混音"></button>
    </div>
    <div id="vocalGroup">
    <div class="mixHeading">
      <label for="vocalLevel">全部人聲音量</label>
      <output id="vocalPercent" for="vocalLevel"></output>
    </div>
    <div class="track"><input id="vocalLevel" type="range" min="0" max="100" step="1" value="100"></div></div>
    <div class="mixHeading">
      <span id="soloTitle">獨聽</span>
      <span id="soloStatus" role="status"></span>
    </div>
    <div class="soloOptions" role="group" aria-labelledby="soloTitle">
      <button id="soloAll" aria-label="聆聽全部聲部">全部</button>
    </div>`
  panel.querySelector('#soloTitle')!.prepend(createElement(Headphones))
  panel.querySelector('#closeMix')!.append(createElement(X))
  panel.querySelector('#reset')!.prepend(createElement(RotateCcw))
  document.body.append(panel)
  trigger.popoverTargetElement = panel
  trigger.setAttribute('aria-controls', panel.id)
  trigger.setAttribute('aria-expanded', 'false')
  const align = (): void => {
    const rect = trigger.getBoundingClientRect()
    const mobile = document.body.dataset.controls === 'horizontal'
    const y = mobile ? Math.min(document.getElementById('booth')!.getBoundingClientRect().bottom + 6, innerHeight - 264) : rect.bottom + 6
    panel.style.top = Math.max(rect.bottom + 3, y) + 'px'
    panel.style.right = mobile ? Math.max(10,(innerWidth - 330) / 2)+'px' : '0px'
  }
  panel.addEventListener('beforetoggle', event => {
    const opening = (event as ToggleEvent).newState === 'open'
    trigger.setAttribute('aria-expanded', String(opening))
    if (opening) align()
  })
  document.addEventListener('pointerdown', event => {
    if (!panel.matches(':popover-open') || !(event.target instanceof Element)) return
    if (event.target.closest('#mixPanel,#mixTools')) return
    if (document.body.dataset.controls === 'desk' && event.target.closest('#mixer,#transport')) return
    panel.hidePopover()
  })
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && panel.matches(':popover-open')) {
      panel.hidePopover()
      trigger.focus()
    }
  })
  window.addEventListener('resize', () => {
    if (panel.matches(':popover-open')) align()
  })
  return panel
}
