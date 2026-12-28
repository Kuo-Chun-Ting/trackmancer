import { expect, test } from '@playwright/test'
import { mixGains } from '../src/mix'

test('test_mixGains_when_part_is_muted_then_other_gains_are_unchanged', () => {
  // Arrange
  const parts = [70, 0, 30, 100].map(volume => ({ volume, muted: false }))

  // Act
  const before = mixGains(parts, null)
  parts[3].muted = true
  const after = mixGains(parts, null)

  // Assert
  expect(before).toEqual([0.175, 0, 0.075, 0.25])
  expect(after).toEqual([0.175, 0, 0.075, 0])
  expect(parts[3].volume).toBe(100)
})

test('test_mixGains_when_solo_is_silent_then_nothing_leaks_through', () => {
  // Arrange
  const parts = [{ volume: 85, muted: true }, { volume: 0, muted: false }, { volume: 90, muted: false }]

  // Act
  const muted = mixGains(parts, 0)
  const zero = mixGains(parts, 1)

  // Assert
  expect(muted).toEqual([0, 0, 0])
  expect(zero).toEqual([0, 0, 0])
})
