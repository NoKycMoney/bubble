export const ALL_ASSETS_RANGE = 2000 as const;
export const TOP_RANK_LIMITS = [100, 200, 300, 400, 500] as const;
export type TopRankLimit = typeof TOP_RANK_LIMITS[number];
const PAGE_RANGES = [100, 200, 300, 400, 1000] as const;
export const RANK_RANGES = [ALL_ASSETS_RANGE, ...PAGE_RANGES] as const;
export type RankRange = typeof RANK_RANGES[number];

export function getRankRangeBounds(range: number) {
  if (range === ALL_ASSETS_RANGE) return { start: 1, end: 1000 };
  const index = PAGE_RANGES.indexOf(range as typeof PAGE_RANGES[number]);
  if (index === -1) return { start: 1, end: range };

  return {
    start: index === 0 ? 1 : PAGE_RANGES[index - 1] + 1,
    end: PAGE_RANGES[index],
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

export function marketQueryRange(range: number): typeof PAGE_RANGES[number] {
  if (range === 100 || range === 200 || range === 300 || range === 400 || range === 1000) {
    return range;
  }
  return 1000;
}
