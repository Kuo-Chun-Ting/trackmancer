import {
  createElement, Search, Plus, Mic, Link2, Headphones, RotateCcw, RotateCw, Upload, CircleHelp, Gauge, Repeat2,
  Pause, Play, Volume2, VolumeX, X, Lightbulb, Undo2, Download
} from 'lucide'

const icons = {
  search: Search, plus: Plus, mic: Mic, link: Link2, phones: Headphones, back: RotateCcw, forward: RotateCw, help: CircleHelp, speed: Gauge,
  upload: Upload, download: Download, reset: Undo2, loop: Repeat2, play: Play, pause: Pause,
  volume: Volume2, muted: VolumeX, close: X, bulb: Lightbulb
}

export function get<T extends HTMLElement = HTMLElement>(query: string, root: ParentNode = document): T {
  return root.querySelector<T>(query)!
}

export function setIcon(element: HTMLElement, name: keyof typeof icons): void {
  if (element.dataset.icon === name && element.querySelector('svg')) return
  const svg = createElement(icons[name])
  svg.setAttribute('aria-hidden', 'true')
  element.querySelector('svg')?.remove()
  element.dataset.icon = name
  element.prepend(svg)
}

export function initIcons(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>('[data-icon]').forEach(element =>
    setIcon(element, element.dataset.icon as keyof typeof icons)
  )
}

export function clock(seconds: number): string {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
}
