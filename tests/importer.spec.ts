import { expect, test } from '@playwright/test'
import midi from '@tonejs/midi'
import { importSong } from '../src/importer'
import type { Song } from '../src/song'
import { vocalPcm, vocalWav } from './vocalFile'

// Invalid score metadata only. Every MIDI case stops before rendering.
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

function recording(name: string, seconds: number): File {
  return new File([new Uint8Array(vocalWav(seconds))], name, { type: 'audio/wav' })
}

test('test_importSong_when_recordings_differ_in_length_then_pads_only_the_shorter_track', async () => {
  // Arrange. Web Audio decoding itself runs in the browser tests.
  const files = [recording('重唱短段.wav', 2), recording('重唱長段.wav', 4)]
  class StubContext {
    async decodeAudioData(bytes: ArrayBuffer) {
      const samples = new Int16Array(bytes, 44)
      return {
        numberOfChannels: 2,
        length: samples.length / 2,
        copyFromChannel(destination: Float32Array, channel: number): void {
          for (let i = 0; i < samples.length / 2; i++) destination[i] = samples[i * 2 + channel] / 32768
        }
      }
    }
  }
  const previous = globalThis.OfflineAudioContext
  Object.assign(globalThis, { OfflineAudioContext: StubContext })
  try {
    // Act
    const song = await importSong(files)

    // Assert
    expect(song.kind).toBe('audio')
    expect(song.tracks.map(track => track.name)).toEqual(['重唱短段', '重唱長段'])
    const [short, long] = song.tracks
    const source = vocalPcm(4)
    const stop = source.length / 4
    for (const [index, side] of (['left', 'right'] as const).entries()) {
      expect(long[side]).toHaveLength(source.length / 2)
      expect(short[side]).toHaveLength(long[side].length)
      expect(long[side].every((sample, i) => sample === source[2 * i + index] / 32768)).toBe(true)
      expect(short[side].every((sample, i) => sample === (i < stop ? long[side][i] : 0))).toBe(true)
    }
  } finally {
    if (previous) globalThis.OfflineAudioContext = previous
    else Reflect.deleteProperty(globalThis, 'OfflineAudioContext')
  }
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
  const file = recording('人聲.wav', 2)
  const stub_largeFile = { size: 61 * 1024 ** 2 } as File

  // Act & Assert
  await expect(importSong([file])).rejects.toThrow('2 至 8 個聲部音檔')
  await expect(importSong(Array(9).fill(file))).rejects.toThrow('2 至 8 個聲部音檔')
  await expect(importSong([file, new File([], '合唱.mid')])).rejects.toThrow('單獨選取')
  await expect(importSong([stub_largeFile, stub_largeFile])).rejects.toThrow('120 MiB')
})

test('test_importSong_when_given_one_recording_then_passes_it_unchanged_to_separation', async () => {
  // Arrange
  const file = recording('真人重唱.wav', 8)
  const requests: File[] = []
  const stub_song: Song = { title: '真人重唱', kind: 'separated', tracks: [] }
  const mock_split = async (input: File): Promise<Song> => {
    requests.push(input)
    return stub_song
  }

  // Act
  const result = await importSong([file], mock_split)

  // Assert
  expect(requests).toHaveLength(1)
  expect(requests[0]).toBe(file)
  expect(result).toBe(stub_song)
})
