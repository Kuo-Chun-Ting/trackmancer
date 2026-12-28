import { expect, test } from '@playwright/test'
import midi from '@tonejs/midi'
import { demoSong, importSong } from '../src/importer'
import { RATE } from '../src/song'

function scoreFile(durations: number[]): File {
  const score = new midi.Midi()
  score.addTrack()
  durations.forEach((duration, index) => {
    const track = score.addTrack()
    if (index === 0) track.name = String.fromCharCode(...new TextEncoder().encode('女高音'))
    track.addNote({ midi: 69 - index * 5, time: index / 2, duration, velocity: 0.8 })
  })
  return new File([new Uint8Array(score.toArray())], '練唱.MIDI')
}

test('test_importSong_when_voices_start_apart_then_renders_aligned_audible_tracks', async () => {
  // Arrange
  const score = scoreFile([1, 1])

  // Act
  const song = await importSong([score])

  // Assert
  expect(song.kind).toBe('midi')
  expect(song.title).toBe('練唱')
  expect(song.tracks.map(track => track.name)).toEqual(['女高音', '聲部 2'])
  const [first, second] = song.tracks
  expect(first.left.length).toBe(1.5 * RATE)
  expect(second.right.length).toBe(first.left.length)
  expect(first.left.subarray(0, RATE).some(value => value > 0.1)).toBe(true)
  expect(first.left.subarray(RATE).every(value => value === 0)).toBe(true)
  expect(second.right.subarray(0, RATE / 2).every(value => value === 0)).toBe(true)
  expect(second.right.subarray(RATE / 2).some(value => value > 0.1)).toBe(true)
})

test('test_importSong_when_midi_is_corrupt_then_describes_error_in_chinese', async () => {
  // Arrange
  const score = new File(['invalid'], '失敗.mid')

  // Act & Assert
  await expect(importSong([score])).rejects.toThrow('無法讀取「失敗.mid」')
})

test('test_importSong_when_midi_has_too_few_or_many_voices_then_rejects_score', async () => {
  // Arrange
  const scores = [scoreFile([1]), scoreFile(Array(9).fill(1))]

  // Act & Assert
  for (const file of scores) {
    await expect(importSong([file])).rejects.toThrow('MIDI 需要 2 至 8 個有音符的聲部')
  }
})

test('test_importSong_when_score_exceeds_per_track_or_padded_limit_then_refuses_render', async () => {
  // Arrange
  const longTrack = scoreFile([601, 1])
  const longAfterPadding = scoreFile([193, 1, 1, 1, 1, 1, 1, 1])

  // Act & Assert
  await expect(importSong([longTrack])).rejects.toThrow('每軌最長 600 秒')
  await expect(importSong([longAfterPadding])).rejects.toThrow('每軌最長 192 秒')
})

test('test_importSong_when_audio_selection_is_invalid_then_rejects_before_decoding', async () => {
  // Arrange
  const recording = new File([], '人聲.wav')
  const stub_largeFile = { size: 61 * 1024 ** 2 } as File

  // Act & Assert
  await expect(importSong([recording])).rejects.toThrow('2 至 8 個聲部音檔')
  await expect(importSong(Array(9).fill(recording))).rejects.toThrow('2 至 8 個聲部音檔')
  await expect(importSong([recording, scoreFile([1, 1])])).rejects.toThrow('單獨選取')
  await expect(importSong([stub_largeFile, stub_largeFile])).rejects.toThrow('120 MiB')
})

test('test_demoSong_when_opened_then_all_four_voices_have_distinct_finite_audio', () => {
  // Arrange
  const duration = 36 * RATE

  // Act
  const song = demoSong()

  // Assert
  expect(song.tracks.map(track => track.name)).toEqual(['女高音', '女低音', '男高音', '男低音'])
  const crossings = song.tracks.map(({ left, right }) => {
    expect(left.length).toBe(duration)
    expect(right.length).toBe(duration)
    expect(left.every(value => Math.abs(value) <= 1)).toBe(true)
    expect(left.some(value => value > 0.1)).toBe(true)
    return left.subarray(0, RATE / 2).reduce((n, v, i) => n + Number(v > 0 && left[i - 1] <= 0), 0)
  })
  expect(new Set(crossings).size).toBe(4)
})
