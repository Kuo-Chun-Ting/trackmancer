import backing from './assets/backing.flac?inline'
import ab from './assets/voices-ab.flac?inline'
import cd from './assets/voices-cd.flac?inline'
import { analyzeVoice } from './levels'
import { RATE, type Song } from './song'

export type Channel = {
  id: number
  label: string
  name: string
  trackName?: string
  readonly defaultVolume: number
  volume: number
  gain: number
  lastVolume: number
  rms: Float32Array
  levels: Float32Array
  peaks: Float32Array
}


export function analyzeSong(song: Song): Channel[] {
  const hasBacking = song.kind === 'demo' || song.kind === 'separated'
  return song.tracks.map(({ name, left, right }, index) => {
    const id = hasBacking ? index : index + 1
    const volume = song.kind === 'demo' ? [65,90,80,75,75][id] : 80
    const label = id ? String(id).padStart(2,'0') : song.acappella ? '其他' : '伴奏'
    const trackName = song.kind === 'audio' || song.kind === 'midi' ? name : undefined
    return { id, name, label, trackName, volume, defaultVolume: volume, lastVolume: volume, gain: volume / 100, ...analyzeVoice(left, right) }
  })
}

export async function demoSong(): Promise<Song> {
  const decoder = new OfflineAudioContext(2, 1, RATE)
  const groups = await Promise.all([
    loadGroup(decoder, backing, ['人聲伴奏']),
    loadGroup(decoder, ab, ['人聲 1', '人聲 2']),
    loadGroup(decoder, cd, ['人聲 3', '人聲 4']),
  ])
  const tracks = groups.flat()
  if (tracks.some(track => track.left.length !== tracks[0].left.length)) {
    throw new Error('合唱錄音長度不一致。')
  }

  return { title: 'How Long Choir', kind: 'demo', tracks }
}

async function loadGroup(decoder: OfflineAudioContext, file: string, names: string[]): Promise<Song['tracks']> {
  const response = await fetch(file)
  if (!response.ok) throw new Error('無法載入合唱錄音。')
  const recording = await decoder.decodeAudioData(await response.arrayBuffer())
  if (recording.numberOfChannels !== names.length) throw new Error('錄音聲部數量不符。')
  return names.map((name, i) => {
    const left = recording.getChannelData(i).slice()
    return { name, left, right: left.slice() }
  })
}
