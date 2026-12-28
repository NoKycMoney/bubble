export const ALL_ASSETS_RANGE = 2000 as const;
export const TOP_RANK_LIMITS = [100, 200, 300, 400, 700] as const;
export type TopRankLimit = typeof TOP_RANK_LIMITS[number];
const PAGE_RANGES = [100, 200, 300, 400, 1000] as const;
export const RANK_RANGES = [ALL_ASSETS_RANGE, ...PAGE_RANGES] as const;
export type RankRange = typeof RANK_RANGES[number];

export function parseRankInput(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const rank = Number(value);
  return Number.isSafeInteger(rank) && rank <= ALL_ASSETS_RANGE ? rank : null;
}

export function getRankRangeBounds(range: number, totalPairs = 1000) {
  if (range === ALL_ASSETS_RANGE) return { start: 1, end: totalPairs };
  const index = PAGE_RANGES.indexOf(range as typeof PAGE_RANGES[number]);
  if (index === -1) return { start: 1, end: range };

  const maxRank = Math.max(1, totalPairs);
  const start = index === 0 ? 1 : PAGE_RANGES[index - 1] + 1;
  const end = Math.min(PAGE_RANGES[index], maxRank);
  return {
    start: Math.min(start, end),
    end,
  };
}

export function rankRangeLabel(range: number) {
  if (range === ALL_ASSETS_RANGE) return 'Все активы';
  if (range === 1000) return '400-500+';
  const { start, end } = getRankRangeBounds(range);
  return `${start}–${end}`;
}

export function rankRangeOptionLabel(range: number) {
  if (range === ALL_ASSETS_RANGE) return 'Все';
  return range === 1000 ? '500+' : String(range);
}

export function marketQueryRange(rankTo: number): number {
  return Math.max(1, Math.min(2000, Math.ceil(rankTo / 100) * 100));
}
