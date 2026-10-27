export const RANK_RANGES = [100, 200, 300, 400, 1000] as const;
export type RankRange = typeof RANK_RANGES[number];

export function getRankRangeBounds(range: number) {
  const index = RANK_RANGES.indexOf(range as RankRange);
  if (index === -1) return { start: 1, end: range };

  return {
    start: index === 0 ? 1 : RANK_RANGES[index - 1] + 1,
    end: range,
  };
}

export function rankRangeLabel(range: number) {
  if (range === 1000) return '400-500+';
  const { start, end } = getRankRangeBounds(range);
  return `${start}–${end}`;
}

export function rankRangeOptionLabel(range: number) {
  return range === 1000 ? '500+' : String(range);
}
