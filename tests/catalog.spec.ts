import { expect, test } from '@playwright/test'
import { catalog, loadScore } from '../src/catalog'
import { RATE } from '../src/song'

test('test_loadScore_when_choosing_a_catalog_song_then_renders_the_full_four_part_score', async () => {
  // Arrange
  const scores = [
    { id: 'grace', title: '奇異恩典', english: 'Amazing Grace', seconds: 210.6 },
    { id: 'silent', title: '平安夜', english: 'Silent Night', seconds: 151.5 },
    { id: 'faithful', title: '齊來崇拜', english: 'O Come, All Ye Faithful', seconds: 329.75 }
  ]

  for (const { seconds, ...entry } of scores) {
    // Act
    const song = await loadScore(entry.id)

    // Assert
    expect(catalog).toContainEqual(entry)
    expect(song.title).toBe(entry.title)
    expect(song.kind).toBe('score')
    expect(song.tracks.map(track => track.name)).toEqual(['女高音', '女低音', '男高音', '男低音'])
    for (const track of song.tracks) {
      expect(track.left.length).toBe(seconds * RATE)
      expect(track.right.length).toBe(track.left.length)
      expect(track.left.some(sample => Math.abs(sample) > 0.1)).toBe(true)
    }
  }
})

test('test_loadScore_when_id_is_unknown_then_explains_how_to_select_another_song', async () => {
  // Arrange
  const unknown = 'not-in-catalog'

  // Act & Assert
  await expect(loadScore(unknown)).rejects.toThrow('找不到這首曲子，請從曲庫重新選取。')
})
