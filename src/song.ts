export const RATE = 24_000
export const MAX_VOICES = 4

export type Song = {
  title: string
  kind: 'demo' | 'audio' | 'midi' | 'score' | 'separated'
  acappella?: boolean
  recording?: { pcm: Blob }
  tracks: { name: string; left: Float32Array; right: Float32Array }[]
}
