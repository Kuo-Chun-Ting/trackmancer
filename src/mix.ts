export type Part = { volume: number; muted: boolean }

export function mixGains(parts: Part[], solo: number | null, vocalPercent = 100, backing = parts.length - 1): number[] {
  // Keep headroom constant so silencing a neighbour never turns up this part.
  return parts.map(({ volume, muted }, index) => {
    if (muted || (solo !== null && solo !== index)) return 0
    const gain = volume / (100 * parts.length)
    return index === backing ? gain : gain * (vocalPercent / 100)
  })
}
