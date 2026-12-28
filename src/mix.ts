export type Part = { volume: number; muted: boolean }

export function mixGains(parts: Part[], solo: number | null): number[] {
  // Keep headroom constant so silencing a neighbour never turns up this part.
  return parts.map(({ volume, muted }, index) =>
    muted || (solo !== null && solo !== index) ? 0 : volume / (100 * parts.length)
  )
}
