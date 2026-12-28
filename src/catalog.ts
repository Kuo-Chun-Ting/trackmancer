import { importSong } from './importer'
import { faithful, grace, silent } from './scores/open-hymnal'
import type { Song } from './song'

const scores = [
  { id: 'grace', title: '奇異恩典', english: 'Amazing Grace', data: grace },
  { id: 'silent', title: '平安夜', english: 'Silent Night', data: silent },
  { id: 'faithful', title: '齊來崇拜', english: 'O Come, All Ye Faithful', data: faithful }
]
const voices = ['女高音', '女低音', '男高音', '男低音']

export const catalog = scores.map(({ id, title, english }) => ({ id, title, english }))

export async function loadScore(id: string): Promise<Song> {
  const score = scores.find(entry => entry.id === id)
  if (!score) throw new Error('找不到這首曲子，請從曲庫重新選取。')

  const bytes = Uint8Array.from(atob(score.data), char => char.charCodeAt(0))
  const song = await importSong([new File([bytes], score.title + '.mid')])
  song.tracks.forEach((track, index) => { track.name = voices[index] })
  return { ...song, kind: 'score' }
}
