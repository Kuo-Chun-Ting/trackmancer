export const RATE = 24_000

export type Song = {
  title: string
  kind: 'demo' | 'audio' | 'midi' | 'score' | 'separated'
  recording?: { pcm: Blob; acappella: boolean }
  tracks: { name: string; left: Float32Array; right: Float32Array }[]
}
