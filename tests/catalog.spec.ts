import { expect, test } from '@playwright/test'
import { catalog, loadScore } from '../src/catalog'

test('test_catalog_when_listing_titles_then_exposes_only_bilingual_search_metadata', () => {
  // Arrange
  const entries = [
    { id: 'grace', title: '奇異恩典', english: 'Amazing Grace' },
    { id: 'silent', title: '平安夜', english: 'Silent Night' },
    { id: 'faithful', title: '齊來崇拜', english: 'O Come, All Ye Faithful' }
  ]

  // Act & Assert
  for (const entry of entries) expect(catalog).toContainEqual(entry)
})

test('test_loadScore_when_id_is_unknown_then_explains_how_to_select_another_song', async () => {
  // Arrange
  const unknown = 'not-in-catalog'

  // Act & Assert
  await expect(loadScore(unknown)).rejects.toThrow('找不到這首曲子，請從曲庫重新選取。')
})
