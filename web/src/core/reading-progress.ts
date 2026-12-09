export function percentWithin(position: number, start: number, end: number): number | undefined {
  if (end <= start) return undefined
  return Math.max(0, Math.min(100, ((position - start) / (end - start)) * 100))
}
