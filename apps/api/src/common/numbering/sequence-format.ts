export function formatSequence(prefix: string, year: number, seq: number) {
  return `${prefix}-${year}-${String(seq).padStart(4, "0")}`;
}
