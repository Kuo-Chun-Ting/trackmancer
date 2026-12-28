import type { Song } from './song'
import { mixGains, type Part } from './mix'
import { get, initIcons, setIcon } from './ui'

const voices = ['Soprano', 'Alto', 'Tenor', 'Bass']
const mixer = get('#mixer')
const template = get<HTMLTemplateElement>('#strip')

export function createMixer(names: string[], kind: Song['kind'], apply: (gains: number[]) => void): number[] {
  const demo = kind === 'demo' || kind === 'score'
  const group = get<HTMLInputElement>('#vocalLevel')
  get('#vocalGroup').hidden = kind !== 'separated' || names.length < 3
  group.value = '100'
  group.oninput = update
  const parts: Part[] = names.map(() => ({ volume: 80, muted: false }))
  let solo: number | null = null

  function update(): void {
    showGroupLevel()
    parts.forEach((part, i) => showLevel(rows[i], part, solo === i, solo !== null && solo !== i))
    apply(mixGains(parts, solo, group.valueAsNumber))
  }

  function showGroupLevel(): void {
    const value = group.value + '%'
    get('#vocalPercent').textContent = value
    group.style.setProperty('--value', value)
    group.setAttribute('aria-valuetext', value)
  }

  const rows = names.map((name, index) => {
    const row = template.content.firstElementChild!.cloneNode(true) as HTMLElement
    const part = parts[index]
    populateRow(row, name, index, demo)
    const fader = get<HTMLInputElement>('input', row)
    fader.oninput = () => {
      part.volume = fader.valueAsNumber
      part.muted = false
      update()
    }
    get('.mute', row).onclick = () => {
      part.muted = !part.muted
      update()
    }
    get('.solo', row).onclick = () => {
      solo = solo === index ? null : index
      update()
    }
    return row
  })

  mixer.replaceChildren(...rows)
  showGroupLevel()
  get('#reset').onclick = () => {
    parts.forEach(part => { part.volume = 80; part.muted = false })
    group.value = '100'
    solo = null
    update()
  }
  parts.forEach((part, i) => showLevel(rows[i], part, false, false))
  return mixGains(parts, solo)
}

function populateRow(row: HTMLElement, name: string, i: number, demo: boolean): void {
  initIcons(row)
  const caption = get('h3', row)
  caption.textContent = name
  caption.title = name
  get('.badge', row).textContent = demo ? voices[i][0] : String(i + 1)
  get('small', row).textContent = demo ? voices[i] : 'Track ' + String(i + 1).padStart(2, '0')
  get('input', row).setAttribute('aria-label', name + '音量')
  const mute = get('.mute', row)
  mute.setAttribute('aria-label', name + '靜音')
  mute.title = '靜音或解除靜音'
  get('.solo', row).setAttribute('aria-label', name + '獨聽')
}

function showLevel(row: HTMLElement, part: Part, solo: boolean, excluded: boolean): void {
  const fader = get<HTMLInputElement>('input', row)
  const mute = get('.mute', row)
  const value = part.volume + '%'
  fader.valueAsNumber = part.volume
  fader.style.setProperty('--value', value)
  fader.setAttribute('aria-valuetext', value)
  get('output', row).textContent = value
  row.classList.toggle('quiet', excluded || part.muted)
  get('.solo', row).setAttribute('aria-pressed', String(solo))
  mute.setAttribute('aria-pressed', String(part.muted))
  setIcon(mute, part.muted || !part.volume ? 'muted' : 'volume')
}
