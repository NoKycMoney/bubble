import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { ArrowDownRight, ArrowLeft, ArrowUpRight, Check, ChevronDown, Clock3, X } from 'lucide-react';
import {
  getGetMarketCoinHistoryQueryKey,
  getGetMarketCoinMovementsQueryKey,
  useGetMarketCoinHistory,
  useGetMarketCoinMovements,
} from '@workspace/api-client-react';
import type {
  GetMarketCoinHistoryParams,
  GetMarketCoinMovementsParams,
  MarketCoin,
  MarketCoinHistoryPeriod,
  MarketMovementCoin,
} from '@workspace/api-client-react';
import { ALL_ASSETS_RANGE, getRankRangeBounds, marketQueryRange, RANK_RANGES, rankRangeLabel, TOP_RANK_LIMITS, type TopRankLimit } from '@/lib/rank-range';
import { LocalizedTree, type AppLanguage } from '@/lib/i18n';

type BubbleModeProps = {
  language: AppLanguage;
  coins: MarketCoin[];
  rankFrom: number;
  rankTo: number;
  totalPairs: number;
  topRankLimit: TopRankLimit | null;
  marketLoading: boolean;
  period: MarketCoinHistoryPeriod;
  sortMode: 'marketCap' | 'gainToLoss' | 'lossToGain';
  feedFilter: 'all' | 'growth' | 'fall';
  changeThresholdFromPct: number;
  changeThresholdToPct: number;
  onRangeChange: (range: number) => void;
  onTopRankChange: (limit: TopRankLimit | null) => void;
  onPeriodChange: (period: MarketCoinHistoryPeriod) => void;
  onFeedFilterChange: (filter: 'all' | 'growth' | 'fall') => void;
  onThresholdsApply: (fromPct: number, toPct: number) => void;
  onClose: () => void;
};

type BubblePosition = { x: number; y: number };
type BubbleLayout = BubblePosition & {
  coin: MarketMovementCoin;
  size: number;
  intensity: number;
  driftX: number;
  driftY: number;
  duration: number;
  delay: number;
};
type DragState = {
  pointerId: number;
  rank: number;
  startX: number;
  startY: number;
  origin: BubblePosition;
  lastX: number;
  lastY: number;
  lastAt: number;
  velocityX: number;
  velocityY: number;
  moved: boolean;
};

const PERIODS: { value: MarketCoinHistoryPeriod; label: string }[] = [
  { value: '15m', label: '15 мин' },
  { value: '1h', label: '1 час' },
  { value: '4h', label: '4 часа' },
  { value: '1d', label: '1 день' },
  { value: '1w', label: '7 дней' },
];
function signedPercent(value: number, language: AppLanguage) {
  const locale = language === 'en' ? 'en-US' : 'ru-RU';
  return `${value >= 0 ? '+' : ''}${new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value)}%`;
}

function priceFormat(value: number, language: AppLanguage) {
  return new Intl.NumberFormat(language === 'en' ? 'en-US' : 'ru-RU', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: value < 0.0001 ? 10 : value < 0.01 ? 8 : value < 1 ? 6 : 2,
  }).format(value);
}

function withoutLeadingZeros(value: string) {
  return value.replace(/^0+(?=\d)/, '').replace(/^0+(?=\.)/, '0');
}

function seededUnit(value: number, salt: number) {
  const raw = Math.sin((value + salt) * 12.9898) * 43758.5453;
  return raw - Math.floor(raw);
}

function BubbleLogo({ image, symbol, compact }: { image: string; symbol: string; compact: boolean }) {
  const [imageFailed, setImageFailed] = useState(false);
  return (
    <span className={`market-bubble-logo-wrap${compact ? ' compact' : ''}`} aria-hidden="true">
      {image && !imageFailed
        ? <img className="market-bubble-logo" src={image} alt="" onError={() => setImageFailed(true)} />
        : <span className="market-bubble-logo-fallback">{symbol.slice(0, 1)}</span>}
    </span>
  );
}

function BubbleMode({
  language,
  coins,
  rankFrom,
  rankTo,
  totalPairs,
  topRankLimit,
  marketLoading,
  period,
  sortMode,
  feedFilter,
  changeThresholdFromPct,
  changeThresholdToPct,
  onRangeChange,
  onTopRankChange,
  onPeriodChange,
  onFeedFilterChange,
  onThresholdsApply,
  onClose,
}: BubbleModeProps) {
  const rankBounds = topRankLimit === null ? { start: rankFrom, end: rankTo } : { start: 1, end: topRankLimit };
  const rangeMenuLabel = topRankLimit === null ? `Ранг ${rankFrom}–${rankTo}` : `ТОП-${topRankLimit}`;
  const rankRangeMatches = (value: number) => {
    if (topRankLimit !== null) return false;
    const bounds = getRankRangeBounds(value, totalPairs);
    return rankFrom === bounds.start && rankTo === bounds.end;
  };
  const rankedCoins = useMemo(
    () => [...coins].filter(coin => coin.rank >= rankBounds.start && coin.rank <= rankBounds.end).sort((a, b) => a.rank - b.rank),
    [coins, rankBounds.end, rankBounds.start],
  );
  const [selected, setSelected] = useState<MarketCoin | null>(null);
  const [rangeMenuOpen, setRangeMenuOpen] = useState(false);
  const [thresholdDraftFrom, setThresholdDraftFrom] = useState(changeThresholdFromPct);
  const [thresholdDraftTo, setThresholdDraftTo] = useState(changeThresholdToPct);
  const [appliedThresholds, setAppliedThresholds] = useState<{ from: number; to: number } | null>(
    () => sortMode === 'marketCap'
      ? null
      : { from: changeThresholdFromPct, to: changeThresholdToPct },
  );
  const [positions, setPositions] = useState<Record<number, BubblePosition>>({});
  const [fieldSize, setFieldSize] = useState({ width: 0, height: 0 });
  const [draggingRank, setDraggingRank] = useState<number | null>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const rangeButtonRef = useRef<HTMLButtonElement>(null);
  const rangeMenuRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressClickUntilRef = useRef(0);
  const appliedPeriodRef = useRef(period);
  const parentThresholdsRef = useRef({
    from: changeThresholdFromPct,
    to: changeThresholdToPct,
  });

  useEffect(() => {
    const periodChanged = appliedPeriodRef.current !== period;
    const thresholdsChanged =
      parentThresholdsRef.current.from !== changeThresholdFromPct ||
      parentThresholdsRef.current.to !== changeThresholdToPct;
    if (!periodChanged && !thresholdsChanged) return;
    appliedPeriodRef.current = period;
    parentThresholdsRef.current = {
      from: changeThresholdFromPct,
      to: changeThresholdToPct,
    };
    setThresholdDraftFrom(changeThresholdFromPct);
    setThresholdDraftTo(changeThresholdToPct);
    setAppliedThresholds(periodChanged && sortMode === 'marketCap'
      ? null
      : { from: changeThresholdFromPct, to: changeThresholdToPct });
  }, [changeThresholdFromPct, changeThresholdToPct, period, sortMode]);

  const movementParams: GetMarketCoinMovementsParams = {
    range: marketQueryRange(topRankLimit === null ? rankTo : topRankLimit) as GetMarketCoinMovementsParams['range'],
    period,
  };
  const movementQuery = useGetMarketCoinMovements(movementParams, {
    query: {
      enabled: !selected && period !== '1d',
      queryKey: getGetMarketCoinMovementsQueryKey(movementParams),
      staleTime: 60_000,
      refetchInterval: 90_000,
    },
  });
  const visibleCoins: MarketMovementCoin[] = useMemo(() => {
    const periodCoins = period === '1d'
      ? rankedCoins.map(coin => ({ ...coin, changePct: coin.change24h }))
      : (movementQuery.data?.coins ?? []).filter(coin => coin.rank >= rankBounds.start && coin.rank <= rankBounds.end);
    return periodCoins.filter(coin => {
      const change = coin.changePct;
      if (feedFilter === 'growth' && (change == null || change <= 0)) return false;
      if (feedFilter === 'fall' && (change == null || change >= 0)) return false;
      if (appliedThresholds) {
        if (change == null) return false;
        const magnitude = Math.abs(change);
        if (magnitude < appliedThresholds.from || magnitude > appliedThresholds.to) return false;
      }
      return true;
    });
  }, [
    appliedThresholds,
    feedFilter,
    movementQuery.data?.coins,
    period,
    rankBounds.end,
    rankBounds.start,
    rankedCoins,
    sortMode,
  ]);
  const movementLoading = period === '1d' ? marketLoading : movementQuery.isLoading;
  const movementHasError = period !== '1d' && movementQuery.isError;

  const bubbleLayouts = useMemo<BubbleLayout[]>(() => {
    const count = visibleCoins.length;
    const { width, height } = fieldSize;
    if (!count || width <= 0 || height <= 0) return [];

    const columns = Math.max(1, Math.ceil(Math.sqrt((count * width) / height)));
    const rows = Math.ceil(count / columns);
    const cellWidth = width / columns;
    const cellHeight = height / rows;
    const cellSize = Math.min(cellWidth, cellHeight);
    const maximumDiameter = Math.max(24, Math.min(cellSize * 1.65, Math.min(width, height) * 0.36));
    const minimumDiameter = Math.min(maximumDiameter, count > 200 ? 26 : 34);
    const maximumChange = Math.max(
      ...visibleCoins.map(coin => Math.abs(coin.changePct ?? 0)),
      0,
    );
    const shuffledCellByRank = new Map(
      [...visibleCoins]
        .sort((a, b) => seededUnit(a.rank, 7) - seededUnit(b.rank, 7))
        .map((coin, index) => [coin.rank, index]),
    );

    return visibleCoins.map((coin, index) => {
      const magnitude = Math.abs(coin.changePct ?? 0);
      const intensity = maximumChange > 0
        ? Math.log1p(magnitude) / Math.log1p(maximumChange)
        : 0;
      const size = minimumDiameter + intensity * (maximumDiameter - minimumDiameter);
      const cell = shuffledCellByRank.get(coin.rank) ?? index;
      const column = cell % columns;
      const row = Math.floor(cell / columns);
      const radius = size / 2;
      const maxDriftX = Math.max(0, Math.min(cellWidth * 0.24, (width - size) / 2 - 2));
      const maxDriftY = Math.max(0, Math.min(cellHeight * 0.24, (height - size) / 2 - 2));
      const xJitter = (seededUnit(coin.rank, 1) - 0.5) * cellWidth * 0.34;
      const yJitter = (seededUnit(coin.rank, 2) - 0.5) * cellHeight * 0.34;
      const x = Math.max(radius + maxDriftX + 2, Math.min(width - radius - maxDriftX - 2, (column + 0.5) * cellWidth + xJitter));
      const y = Math.max(radius + maxDriftY + 2, Math.min(height - radius - maxDriftY - 2, (row + 0.5) * cellHeight + yJitter));
      const driftX = (seededUnit(coin.rank, 3) < 0.5 ? -1 : 1)
        * maxDriftX * (0.7 + seededUnit(coin.rank, 8) * 0.3);
      const driftY = (seededUnit(coin.rank, 4) < 0.5 ? -1 : 1)
        * maxDriftY * (0.7 + seededUnit(coin.rank, 9) * 0.3);
      const duration = 11 + seededUnit(coin.rank, 5) * 13;

      return {
        coin,
        x,
        y,
        size,
        intensity,
        driftX,
        driftY,
        duration,
        delay: -seededUnit(coin.rank, 6) * duration,
      };
    });
  }, [fieldSize, visibleCoins]);
  const bubbleLayoutsByRank = useMemo(
    () => new Map(bubbleLayouts.map(layout => [layout.coin.rank, layout])),
    [bubbleLayouts],
  );
  const bubbleLayersByRank = useMemo(() => {
    const strongestLast = [...bubbleLayouts].sort((a, b) =>
      Math.abs(a.coin.changePct ?? 0) - Math.abs(b.coin.changePct ?? 0)
      || b.coin.rank - a.coin.rank,
    );
    return new Map(strongestLast.map((layout, index) => [layout.coin.rank, index + 1]));
  }, [bubbleLayouts]);

  const historyParams: GetMarketCoinHistoryParams = {
    rank: selected?.rank ?? 1,
    period,
  };
  const history = useGetMarketCoinHistory(historyParams, {
    query: {
      enabled: Boolean(selected),
      queryKey: getGetMarketCoinHistoryQueryKey(historyParams),
      staleTime: 30_000,
    },
  });

  useEffect(() => {
    const field = fieldRef.current;
    if (!field || selected) return;
    const updateSize = () => {
      const rect = field.getBoundingClientRect();
      setFieldSize(current => current.width === rect.width && current.height === rect.height
        ? current
        : { width: rect.width, height: rect.height });
    };
    const observer = new ResizeObserver(updateSize);
    observer.observe(field);
    updateSize();
    return () => observer.disconnect();
  }, [selected, visibleCoins.length]);

  useEffect(() => {
    setPositions({});
  }, [period, rankFrom, rankTo, topRankLimit]);

  useEffect(() => {
    if (!rangeMenuOpen) return;
    const handleOutsidePointer = (event: globalThis.PointerEvent) => {
      const target = event.target as Node;
      if (
        !rangeButtonRef.current?.contains(target) &&
        !rangeMenuRef.current?.contains(target)
      ) {
        setRangeMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutsidePointer);
    return () => document.removeEventListener('pointerdown', handleOutsidePointer);
  }, [rangeMenuOpen]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();
    return () => { document.body.style.overflow = previousOverflow; };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (rangeMenuOpen) setRangeMenuOpen(false);
        else if (selected) setSelected(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, rangeMenuOpen, selected]);

  const clampPosition = (rank: number, x: number, y: number) => {
    const radius = (bubbleLayoutsByRank.get(rank)?.size ?? 16) / 2;
    return {
      x: Math.max(radius, Math.min(fieldSize.width - radius, x)),
      y: Math.max(radius, Math.min(fieldSize.height - radius, y)),
    };
  };

  const pushFromBubble = (
    current: Record<number, BubblePosition>,
    draggedRank: number,
    target: BubblePosition,
  ): Record<number, BubblePosition> => {
    const next: Record<number, BubblePosition> = {};
    for (const layout of bubbleLayouts) {
      const rank = layout.coin.rank;
      const point = current[rank] ?? layout;
      next[rank] = clampPosition(rank, point.x, point.y);
    }

    const bucketSize = Math.max(12, ...bubbleLayouts.map(layout => layout.size));
    const buckets = new Map<string, Set<number>>();
    const bucketKey = (point: BubblePosition) =>
      `${Math.floor(point.x / bucketSize)}:${Math.floor(point.y / bucketSize)}`;
    const addToBucket = (rank: number, point: BubblePosition) => {
      const key = bucketKey(point);
      const bucket = buckets.get(key) ?? new Set<number>();
      bucket.add(rank);
      buckets.set(key, bucket);
    };
    const moveRank = (rank: number, point: BubblePosition) => {
      const previous = next[rank];
      const oldKey = bucketKey(previous);
      const oldBucket = buckets.get(oldKey);
      oldBucket?.delete(rank);
      if (oldBucket?.size === 0) buckets.delete(oldKey);
      next[rank] = point;
      addToBucket(rank, point);
    };

    for (const layout of bubbleLayouts) {
      addToBucket(layout.coin.rank, next[layout.coin.rank]);
    }
    moveRank(draggedRank, clampPosition(draggedRank, target.x, target.y));

    const queue = [draggedRank];
    const visitCount = new Map<number, number>();
    const maxVisits = Math.max(1, bubbleLayouts.length * 3);
    for (let cursor = 0; cursor < queue.length && cursor < maxVisits; cursor++) {
      const sourceRank = queue[cursor];
      const sourceVisits = visitCount.get(sourceRank) ?? 0;
      if (sourceVisits >= 3) continue;
      visitCount.set(sourceRank, sourceVisits + 1);
      const sourceLayout = bubbleLayoutsByRank.get(sourceRank);
      const sourcePoint = next[sourceRank];
      if (!sourceLayout || !sourcePoint) continue;

      const sourceBucketX = Math.floor(sourcePoint.x / bucketSize);
      const sourceBucketY = Math.floor(sourcePoint.y / bucketSize);
      const nearbyRanks: number[] = [];
      for (let y = sourceBucketY - 1; y <= sourceBucketY + 1; y++) {
        for (let x = sourceBucketX - 1; x <= sourceBucketX + 1; x++) {
          nearbyRanks.push(...(buckets.get(`${x}:${y}`) ?? []));
        }
      }

      for (const otherRank of nearbyRanks) {
        if (otherRank === sourceRank || otherRank === draggedRank) continue;
        const otherLayout = bubbleLayoutsByRank.get(otherRank);
        const otherPoint = next[otherRank];
        if (!otherLayout || !otherPoint) continue;

        const minimumDistance = (sourceLayout.size + otherLayout.size) * 0.4;
        const dx = otherPoint.x - sourcePoint.x;
        const dy = otherPoint.y - sourcePoint.y;
        const distance = Math.hypot(dx, dy);
        if (distance >= minimumDistance) continue;

        const angle = distance > 0.01
          ? Math.atan2(dy, dx)
          : ((sourceRank * 37 + otherRank * 19) % 360) * (Math.PI / 180);
        const pushDistance = minimumDistance - distance + 0.5;
        const angleOffsets = [0, 0.65, -0.65, 1.3, -1.3, 2];
        let bestPoint = otherPoint;
        let bestDistance = distance;
        for (const offset of angleOffsets) {
          const candidate = clampPosition(
            otherRank,
            otherPoint.x + Math.cos(angle + offset) * pushDistance,
            otherPoint.y + Math.sin(angle + offset) * pushDistance,
          );
          const candidateDistance = Math.hypot(
            candidate.x - sourcePoint.x,
            candidate.y - sourcePoint.y,
          );
          if (candidateDistance > bestDistance) {
            bestPoint = candidate;
            bestDistance = candidateDistance;
          }
          if (candidateDistance >= minimumDistance) break;
        }

        if (bestDistance > distance + 0.25) {
          moveRank(otherRank, bestPoint);
          queue.push(otherRank);
          continue;
        }

        if (sourceRank === draggedRank) {
          const safeSource = clampPosition(
            draggedRank,
            otherPoint.x - Math.cos(angle) * minimumDistance,
            otherPoint.y - Math.sin(angle) * minimumDistance,
          );
          if (Math.hypot(safeSource.x - otherPoint.x, safeSource.y - otherPoint.y) >= minimumDistance) {
            moveRank(draggedRank, safeSource);
            queue.push(draggedRank);
          }
        }
      }
    }

    return next;
  };

  const handlePointerDown = (event: PointerEvent<HTMLButtonElement>, coin: MarketMovementCoin) => {
    if (event.button !== 0) return;
    const layout = bubbleLayoutsByRank.get(coin.rank);
    if (!layout) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const fieldRect = fieldRef.current?.getBoundingClientRect();
    const visualPositions: Record<number, BubblePosition> = {};
    if (fieldRect && fieldRef.current) {
      fieldRef.current.querySelectorAll<HTMLElement>('.bubble-anchor[data-rank]').forEach(anchor => {
        const rank = Number(anchor.dataset.rank);
        const rect = anchor.getBoundingClientRect();
        if (Number.isFinite(rank)) {
          visualPositions[rank] = {
            x: rect.left - fieldRect.left + rect.width / 2,
            y: rect.top - fieldRect.top + rect.height / 2,
          };
        }
      });
    }
    const current = visualPositions[coin.rank] ?? positions[coin.rank] ?? { x: layout.x, y: layout.y };
    setPositions(visualPositions);
    setDraggingRank(coin.rank);
    dragRef.current = {
      pointerId: event.pointerId,
      rank: coin.rank,
      startX: event.clientX,
      startY: event.clientY,
      origin: current,
      lastX: event.clientX,
      lastY: event.clientY,
      lastAt: performance.now(),
      velocityX: 0,
      velocityY: 0,
      moved: false,
    };
  };

  const handlePointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) > 7) drag.moved = true;
    if (!drag.moved) return;
    if (!fieldSize.width || !fieldSize.height) return;
    const point = clampPosition(drag.rank, drag.origin.x + dx, drag.origin.y + dy);
    setPositions(current => pushFromBubble(current, drag.rank, point));
    const now = performance.now();
    const elapsed = Math.max(1, now - drag.lastAt);
    drag.velocityX = (event.clientX - drag.lastX) / elapsed;
    drag.velocityY = (event.clientY - drag.lastY) / elapsed;
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    drag.lastAt = now;
  };

  const handlePointerUp = (event: PointerEvent<HTMLButtonElement>, coin: MarketMovementCoin) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDraggingRank(null);
    if (!drag.moved) return;
    const elapsed = Math.max(16, performance.now() - drag.lastAt);
    const vx = drag.velocityX || (event.clientX - drag.lastX) / elapsed;
    const vy = drag.velocityY || (event.clientY - drag.lastY) / elapsed;
    const distance = Math.min(72, Math.hypot(vx, vy) * 125);
    const magnitude = Math.hypot(vx, vy) || 1;
    const current = positions[coin.rank] ?? bubbleLayoutsByRank.get(coin.rank) ?? drag.origin;
    const target = clampPosition(coin.rank, current.x + (vx / magnitude) * distance, current.y + (vy / magnitude) * distance);
    setPositions(currentPositions => pushFromBubble(currentPositions, coin.rank, target));
    suppressClickUntilRef.current = performance.now() + 300;
  };

  const chartPoints = useMemo(() => {
    const points = history.data?.points ?? [];
    return points
      .map(point => ({ time: new Date(point.timestamp).getTime(), price: point.priceUsd }))
      .filter(point => Number.isFinite(point.time) && Number.isFinite(point.price))
      .sort((a, b) => a.time - b.time);
  }, [history.data]);

  const chartGeometry = useMemo(() => {
    if (!chartPoints.length) return null;
    const values = chartPoints.map(point => point.price);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const spread = max - min || Math.abs(max) * 0.001 || 1;
    const xMin = chartPoints[0].time;
    const xMax = chartPoints[chartPoints.length - 1].time || xMin + 1;
    const coords = chartPoints.map((point, index) => ({
      x: 8 + ((point.time - xMin) / (xMax - xMin || 1)) * 684,
      y: 220 - ((point.price - (min - spread * 0.12)) / (spread * 1.24)) * 198,
      source: point,
      index,
    }));
    const line = coords.map((point, index) => `${index ? 'L' : 'M'} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(' ');
    return { coords, line, area: `${line} L 692 232 L 8 232 Z`, min, max };
  }, [chartPoints]);

  const dateRange = chartPoints.length
    ? `${new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(chartPoints[0].time)} — ${new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(chartPoints[chartPoints.length - 1].time)}`
    : '';

  const errorStatus = typeof history.error === 'object' && history.error !== null && 'status' in history.error
    ? (history.error as { status?: unknown }).status
    : undefined;
  const unsupported = errorStatus === 404;
  const movementPeriodLabel = PERIODS.find(item => item.value === period)?.label ?? 'выбранный период';
  return <LocalizedTree language={language}><section className="bubble-mode" aria-label="Режим карты рынка" role="dialog" aria-modal="true">
      <header className="bubble-topbar">
        <div className="bubble-brand">
          <span className="bubble-brand-mark"><img src="/cryptobubbl-logo.webp" alt="" /></span>
          <div><span className="bubble-eyebrow">CRYPTO BUBBL · MARKET MAP</span><h1>{selected ? selected.symbol : 'Карта рынка'}</h1></div>
        </div>
        <div className="bubble-range-picker">
          <button
            ref={rangeButtonRef}
            className="bubble-range-trigger"
            type="button"
            aria-haspopup="listbox"
            aria-expanded={rangeMenuOpen}
            aria-label={`Выбрать диапазон рангов, сейчас ${rangeMenuLabel}`}
            onClick={() => setRangeMenuOpen(open => !open)}
          >
            <span>{rangeMenuLabel}</span>
            <ChevronDown size={15} className={rangeMenuOpen ? 'is-open' : ''} />
          </button>
          {rangeMenuOpen && (
            <div ref={rangeMenuRef} className="bubble-range-menu" role="listbox" aria-label="Диапазон активов">
              <div className="bubble-range-menu-heading"><span>НАКОПИТЕЛЬНЫЙ ТОП</span><span>АКТИВОВ</span></div>
              {TOP_RANK_LIMITS.map(limit => (
                <button
                  key={`top-${limit}`}
                  type="button"
                  role="option"
                  aria-selected={topRankLimit === limit}
                  className={`bubble-range-option${topRankLimit === limit ? ' selected' : ''}`}
                  onClick={() => {
                    onTopRankChange(topRankLimit === limit ? null : limit);
                    setRangeMenuOpen(false);
                  }}
                >
                  <span className="bubble-range-radio" />
                  <strong>ТОП-{limit}</strong>
                  <span className="bubble-range-current">1–{limit}</span>
                </button>
              ))}
              <div className="bubble-range-menu-heading"><span>СТРАНИЦЫ</span><span>АКТИВОВ</span></div>
              {RANK_RANGES.map(value => {
                const bounds = getRankRangeBounds(value, totalPairs);
                const selected = rankRangeMatches(value);
                return (
                <button
                  key={value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`bubble-range-option${selected ? ' selected' : ''}`}
                  onClick={() => {
                    onTopRankChange(null);
                    onRangeChange(value);
                    setRangeMenuOpen(false);
                  }}
                >
                  <span className="bubble-range-radio" />
                  <strong>{rankRangeLabel(value)}</strong>
                  <span className="bubble-range-current">{value === ALL_ASSETS_RANGE ? 'Все' : bounds.end - bounds.start + 1}</span>
                </button>
                );
              })}
            </div>
          )}
        </div>
        <div className="bubble-top-actions">
          {selected && <button className="bubble-back" type="button" onClick={() => setSelected(null)} aria-label="Вернуться к карте"><ArrowLeft size={16} /><span>К карте</span></button>}
          <button ref={closeButtonRef} className="bubble-close" type="button" onClick={onClose} aria-label="Выключить Bubble и показать таблицы"><X size={18} /><span>Таблица</span></button>
        </div>
      </header>

      {!selected ? (
        <>
          <div className="bubble-filter-toolbar" aria-label="Фильтры рынка">
            <div className="bubble-filter-primary">
              <div className="bubble-direction-controls" role="group" aria-label="Направление изменения">
                <button className={`bubble-direction-button all${feedFilter === 'all' ? ' active' : ''}`} type="button" aria-pressed={feedFilter === 'all'} onClick={() => onFeedFilterChange('all')}>Все</button>
                <button className={`bubble-direction-button growth${feedFilter === 'growth' ? ' active' : ''}`} type="button" aria-pressed={feedFilter === 'growth'} onClick={() => onFeedFilterChange('growth')}><ArrowUpRight size={13} />Рост</button>
                <button className={`bubble-direction-button fall${feedFilter === 'fall' ? ' active' : ''}`} type="button" aria-pressed={feedFilter === 'fall'} onClick={() => onFeedFilterChange('fall')}><ArrowDownRight size={13} />Падение</button>
              </div>
            </div>
            <div className="bubble-threshold-row">
              <label className="bubble-threshold-field"><span>От</span><div><input aria-label="Изменение цены от" type="number" min="0" max="100" step="0.1" value={thresholdDraftFrom} onChange={event => { const input = event.currentTarget; const normalized = withoutLeadingZeros(input.value); if (normalized !== input.value) input.value = normalized; setThresholdDraftFrom(Number(normalized) || 0); }} /><b>%</b></div></label>
              <label className="bubble-threshold-field"><span>До</span><div><input aria-label="Изменение цены до" type="number" min="0.1" max="100" step="0.1" value={thresholdDraftTo} onChange={event => { const input = event.currentTarget; const normalized = withoutLeadingZeros(input.value); if (normalized !== input.value) input.value = normalized; setThresholdDraftTo(Number(normalized) || 0); }} /><b>%</b></div></label>
              <button
                className="bubble-filter-apply"
                type="button"
                title="Применить диапазон изменений"
                onClick={() => {
                  const from = Math.max(0, Math.min(100, Math.min(thresholdDraftFrom, thresholdDraftTo)));
                  const to = Math.max(from, Math.min(100, Math.max(thresholdDraftFrom, thresholdDraftTo)));
                  setThresholdDraftFrom(from);
                  setThresholdDraftTo(to);
                  setAppliedThresholds({ from, to });
                  onThresholdsApply(from, to);
                }}
                data-testid="button-apply-bubble-filter"
              >
                <Check size={13} /><span>Применить</span>
              </button>
            </div>
          </div>
          <div className="bubble-map-meta">
            <div><span className="bubble-live-dot" /> РАНГ {rangeMenuLabel}<span className="bubble-meta-divider" />{visibleCoins.length} АКТИВОВ</div>
          </div>
          {visibleCoins.length === 0 ? (
            <div className="bubble-empty">
              <span className="bubble-empty-orbit" />
              <strong>
                {movementLoading
                  ? period === '4h' ? 'Рассчитываем точные 4 часа…' : 'Загружаем изменения…'
                  : movementHasError ? 'Не удалось загрузить период' : 'Пока нет активов для карты'}
              </strong>
              <p>
                {movementLoading
                  ? period === '4h'
                    ? 'Получаем свечи активных USDT-M perpetual-контрактов Binance.'
                    : 'Получаем реальные изменения монет за выбранный период.'
                  : movementHasError
                    ? 'Проверьте соединение и попробуйте ещё раз.'
                    : 'Рыночные данные появятся здесь после загрузки.'}
              </p>
              {movementHasError && <button type="button" onClick={() => void movementQuery.refetch()}>Повторить</button>}
            </div>
          ) : (
            <div ref={fieldRef} className="bubble-field-scroll" role="region" aria-label={`Карта ${visibleCoins.length} активов`}>
              <div className={`bubble-field${draggingRank !== null ? ' is-dragging' : ''}`}>
                <span className="bubble-field-glow" />
                {bubbleLayouts.map(layout => {
                  const { coin, size } = layout;
                  const storedPosition = positions[coin.rank] ?? layout;
                  const radius = size / 2;
                  const x = Math.max(radius, Math.min(fieldSize.width - radius, storedPosition.x));
                  const y = Math.max(radius, Math.min(fieldSize.height - radius, storedPosition.y));
                  const change = coin.changePct;
                  const positive = change !== null && change >= 0;
                  const neutral = change === null;
                  const compact = size < 44;
                  const dot = size < 22;
                  const label = change === null ? 'нет данных' : signedPercent(change, language);
                  const motionStyle = {
                    left: x,
                    top: y,
                    width: size,
                    height: size,
                    '--drift-a': `translate(${layout.driftX}px, ${layout.driftY}px)`,
                    '--drift-b': `translate(${-layout.driftX * 0.7}px, ${layout.driftY * 0.35}px)`,
                    '--drift-c': `translate(${layout.driftX * 0.25}px, ${-layout.driftY}px)`,
                    '--drift-d': `translate(${-layout.driftX * 0.55}px, ${-layout.driftY * 0.5}px)`,
                    '--drift-duration': `${layout.duration}s`,
                    '--drift-delay': `${layout.delay}s`,
                    '--bubble-edge-opacity': `${0.16 + layout.intensity * 0.78}`,
                    '--bubble-halo-opacity': `${0.025 + layout.intensity * 0.2}`,
                  } as CSSProperties;
                  return (
                    <div
                      key={`${coin.symbol}-${coin.rank}`}
                      className={`bubble-anchor${draggingRank === coin.rank ? ' is-dragging' : ''}`}
                      data-rank={coin.rank}
                      style={{
                        ...motionStyle,
                        zIndex: draggingRank === coin.rank
                          ? bubbleLayouts.length + 10
                          : bubbleLayersByRank.get(coin.rank) ?? 1,
                      }}
                    >
                      <button
                        type="button"
                        className={`market-bubble${positive ? ' is-up' : neutral ? ' is-neutral' : ' is-down'}${compact ? ' is-compact' : ''}${dot ? ' is-dot' : ''}`}
                        onPointerDown={event => handlePointerDown(event, coin)}
                        onPointerMove={handlePointerMove}
                        onPointerUp={event => handlePointerUp(event, coin)}
                        onPointerCancel={() => { dragRef.current = null; setDraggingRank(null); }}
                        onClick={() => {
                          if (performance.now() < suppressClickUntilRef.current) return;
                          setSelected(coin);
                        }}
                        aria-label={`${coin.name}, ${coin.symbol}, ранг ${coin.rank}, изменение за ${movementPeriodLabel}: ${label}${neutral ? '. Пара для расчёта недоступна' : ''}. Нажмите, чтобы открыть график; перетащите для перемещения.`}
                        title={`${coin.name} · ${label} · ${movementPeriodLabel}`}
                      >
                        <span className="market-bubble-glint" />
                        <BubbleLogo image={coin.image} symbol={coin.symbol} compact={compact || dot} />
                        {!dot && <strong>{coin.symbol}</strong>}
                        {!compact && <span className="market-bubble-change">{label}</span>}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          <nav className="bubble-periods bubble-map-periods" aria-label="Период изменения на карте">
            {PERIODS.map(item => (
              <button
                key={item.value}
                type="button"
                className={period === item.value ? 'selected' : ''}
                aria-pressed={period === item.value}
                onClick={() => onPeriodChange(item.value)}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </>
      ) : (
        <div className="bubble-chart-view">
          <div className="bubble-chart-heading">
            <div className="bubble-chart-coin">
              <BubbleLogo image={selected.image} symbol={selected.symbol} compact={false} />
              <div><strong>{selected.name}</strong><small>РАНГ #{selected.rank} · {selected.symbol}</small></div>
            </div>
              <div className="bubble-current-price"><strong>{priceFormat(selected.priceUsd, language)}</strong><span className={selected.change24h >= 0 ? 'is-up-text' : 'is-down-text'}>{selected.change24h >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}{signedPercent(selected.change24h, language)} <small>24Ч</small></span></div>
          </div>

          <div className="bubble-chart-card">
            <div className="bubble-chart-caption"><div><span>ЦЕНА · USD</span><strong>{history.data?.points.length ? priceFormat(chartPoints[chartPoints.length - 1]?.price ?? selected.priceUsd, language) : priceFormat(selected.priceUsd, language)}</strong></div><span className="chart-exchange">{history.data?.exchange ? `${history.data.exchange} · ${history.data.quoteAsset}` : 'SPOT · USD'}</span></div>
            <div className="bubble-chart-area">
              {history.isLoading ? <div className="bubble-chart-status"><span className="bubble-chart-skeleton" /><span>Загружаем реальные свечи…</span></div>
                : history.isError ? <div className="bubble-chart-status chart-error"><strong>{unsupported ? 'Пара недоступна' : 'Не удалось загрузить график'}</strong><span>{unsupported ? 'Для этого актива нет поддерживаемой торговой пары на источнике данных.' : 'Проверьте соединение и попробуйте ещё раз.'}</span><button type="button" onClick={() => void history.refetch()}>Повторить</button></div>
                  : !chartGeometry ? <div className="bubble-chart-status"><strong>История пока недоступна</strong><span>Для выбранного периода нет точек цены.</span></div>
                    : <svg className="bubble-price-chart" viewBox="0 0 700 250" preserveAspectRatio="none" role="img" aria-label={`График цены ${selected.symbol}, ${PERIODS.find(item => item.value === period)?.label}`}>
                      <defs><linearGradient id="bubble-chart-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#12e88d" stopOpacity=".28" /><stop offset="100%" stopColor="#12e88d" stopOpacity="0" /></linearGradient></defs>
                      {[62, 118, 174, 230].map(y => <line key={y} x1="8" x2="692" y1={y} y2={y} className="chart-grid-line" />)}
                      <path d={chartGeometry.area} fill="url(#bubble-chart-fill)" />
                      <path d={chartGeometry.line} className="bubble-price-line" />
                      {chartGeometry.coords.length > 0 && <circle cx={chartGeometry.coords[chartGeometry.coords.length - 1].x} cy={chartGeometry.coords[chartGeometry.coords.length - 1].y} r="4" className="bubble-chart-endpoint" />}
                    </svg>}
            </div>
            {chartGeometry && !history.isLoading && !history.isError && <div className="bubble-chart-axis"><span>{priceFormat(chartGeometry.min, language)}</span><span>{dateRange}</span><span>{priceFormat(chartGeometry.max, language)}</span></div>}
            {history.data?.points.length ? <p className="bubble-chart-source"><Clock3 size={12} /> {history.data.exchange} · {history.data.quoteAsset} · данные свечей</p> : null}
          </div>
          <div className="bubble-periods" role="group" aria-label="Период графика">
            {PERIODS.map(item => <button key={item.value} type="button" className={period === item.value ? 'selected' : ''} aria-pressed={period === item.value} onClick={() => onPeriodChange(item.value)}>{item.label}</button>)}
          </div>
          <div className="bubble-chart-note">График построен по ценам реальных рыночных свечей. Стоимость может отличаться от агрегированной цены.</div>
        </div>
      )}
    </section></LocalizedTree>;
}

function bubbleSize(coin: MarketCoin, count = 1) {
  const cap = Math.max(coin.marketCapUsd, 0);
  const base = 72 + Math.min(56, Math.max(0, (Math.log10(cap || 1) - 7) * 7));
  const densityScale = count > 300 ? .42 : count > 100 ? .5 : count > 60 ? .6 : count > 35 ? .8 : count > 18 ? .88 : 1;
  const minimum = count > 300 ? 30 : count > 100 ? 34 : count > 60 ? 42 : count > 35 ? 48 : 52;
  const scaled = Math.max(minimum, base * densityScale);
  return Math.round(scaled);
}

export default BubbleMode;
