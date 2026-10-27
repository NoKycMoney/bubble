import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { ArrowDownRight, ArrowLeft, ArrowUpRight, ChevronDown, Clock3, Move, X } from 'lucide-react';
import {
  getGetMarketCoinHistoryQueryKey,
  getGetMarketCoinMovementsQueryKey,
  useGetMarketCoinHistory,
  useGetMarketCoinMovements,
} from '@workspace/api-client-react';
import type {
  Alert,
  GetMarketCoinHistoryParams,
  GetMarketCoinMovementsParams,
  MarketCoin,
  MarketCoinHistoryPeriod,
  MarketMovementCoin,
} from '@workspace/api-client-react';

type BubbleModeProps = {
  coins: MarketCoin[];
  range: number;
  liquidations: Alert[];
  marketLoading: boolean;
  liquidationsLoading: boolean;
  onRangeChange: (range: number) => void;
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
  { value: '1w', label: '1 неделя' },
];
const RANGE_OPTIONS = [100, 200, 300, 500, 1000] as const;

const numberFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });

function signedPercent(value: number) {
  return `${value >= 0 ? '+' : ''}${numberFormat.format(value)}%`;
}

function priceFormat(value: number) {
  return new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: value < 0.0001 ? 10 : value < 0.01 ? 8 : value < 1 ? 6 : 2,
  }).format(value);
}

function compactCurrency(value?: number | null) {
  if (value == null || !Number.isFinite(value)) return '—';
  const amount = new Intl.NumberFormat('ru-RU', {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
  return `${amount} $`;
}

function alertTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function liquidationBubbleSize(alert: Alert, count: number) {
  const notional = Math.max(alert.notionalUsd ?? 0, 100_000);
  const scaled = 66 + Math.min(26, Math.max(0, (Math.log10(notional) - 5) * 7));
  return Math.round(Math.max(58, scaled - Math.max(0, count - 8) * 1.25));
}

function seededUnit(value: number, salt: number) {
  const raw = Math.sin((value + salt) * 12.9898) * 43758.5453;
  return raw - Math.floor(raw);
}

function BubbleMode({ coins, range, liquidations, marketLoading, liquidationsLoading, onRangeChange, onClose }: BubbleModeProps) {
  const rankedCoins = useMemo(
    () => [...coins].filter(coin => coin.rank <= range).sort((a, b) => a.rank - b.rank),
    [coins, range],
  );
  const liquidationItems = useMemo(
    () => liquidations.filter(alert => alert.kind === 'liquidation').sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime()),
    [liquidations],
  );
  const [selected, setSelected] = useState<MarketCoin | null>(null);
  const [period, setPeriod] = useState<MarketCoinHistoryPeriod>('1d');
  const [rangeMenuOpen, setRangeMenuOpen] = useState(false);
  const [positions, setPositions] = useState<Record<number, BubblePosition>>({});
  const [fieldSize, setFieldSize] = useState({ width: 0, height: 0 });
  const [draggingRank, setDraggingRank] = useState<number | null>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const rangeButtonRef = useRef<HTMLButtonElement>(null);
  const rangeMenuRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressClickUntilRef = useRef(0);

  const movementParams: GetMarketCoinMovementsParams = {
    range: range as GetMarketCoinMovementsParams['range'],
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
  const visibleCoins: MarketMovementCoin[] = useMemo(
    () => period === '1d'
      ? rankedCoins.map(coin => ({ ...coin, changePct: coin.change24h }))
      : movementQuery.data?.coins ?? [],
    [movementQuery.data?.coins, period, rankedCoins],
  );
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
    const maximumDiameter = Math.max(7, cellSize * 0.88);
    const minimumDiameter = Math.max(6, maximumDiameter * 0.48);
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
      const xJitter = (seededUnit(coin.rank, 1) - 0.5) * cellWidth * 0.1;
      const yJitter = (seededUnit(coin.rank, 2) - 0.5) * cellHeight * 0.1;
      const x = (column + 0.5) * cellWidth + xJitter;
      const y = (row + 0.5) * cellHeight + yJitter;
      const availableDrift = Math.max(0, (cellSize - size) / 2 - 1);
      const driftLimit = Math.min(5, availableDrift * 0.7);
      const driftX = (seededUnit(coin.rank, 3) * 2 - 1) * driftLimit;
      const driftY = (seededUnit(coin.rank, 4) * 2 - 1) * driftLimit;
      const duration = 14 + seededUnit(coin.rank, 5) * 12;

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
  }, [period, range]);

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

  const handlePointerDown = (event: PointerEvent<HTMLButtonElement>, coin: MarketMovementCoin) => {
    if (event.button !== 0) return;
    const layout = bubbleLayoutsByRank.get(coin.rank);
    if (!layout) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const current = positions[coin.rank] ?? { x: layout.x, y: layout.y };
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
    setPositions(current => ({ ...current, [drag.rank]: point }));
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
    setPositions(currentPositions => ({ ...currentPositions, [coin.rank]: target }));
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
    ? `${new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(chartPoints[0].time)} — ${new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(chartPoints[chartPoints.length - 1].time)}`
    : '';

  const errorStatus = typeof history.error === 'object' && history.error !== null && 'status' in history.error
    ? (history.error as { status?: unknown }).status
    : undefined;
  const unsupported = errorStatus === 404;
  const movementPeriodLabel = PERIODS.find(item => item.value === period)?.label ?? 'выбранный период';

  return (
    <section className="bubble-mode" aria-label="Режим карты рынка" role="dialog" aria-modal="true">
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
            aria-label={`Выбрать диапазон активов, сейчас топ ${range}`}
            onClick={() => setRangeMenuOpen(open => !open)}
          >
            <span>1 – {range}</span>
            <ChevronDown size={15} className={rangeMenuOpen ? 'is-open' : ''} />
          </button>
          {rangeMenuOpen && (
            <div ref={rangeMenuRef} className="bubble-range-menu" role="listbox" aria-label="Диапазон активов">
              <div className="bubble-range-menu-heading"><span>ДИАПАЗОН</span><span>АКТИВОВ</span></div>
              {RANGE_OPTIONS.map(value => (
                <button
                  key={value}
                  type="button"
                  role="option"
                  aria-selected={range === value}
                  className={`bubble-range-option${range === value ? ' selected' : ''}`}
                  onClick={() => {
                    onRangeChange(value);
                    setRangeMenuOpen(false);
                  }}
                >
                  <span className="bubble-range-radio" />
                  <strong>1 – {value}</strong>
                  {range === value && <span className="bubble-range-current">топ</span>}
                </button>
              ))}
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
          <div className="bubble-map-meta">
            <div><span className="bubble-live-dot" /> РАНГ ДО {range}<span className="bubble-meta-divider" />{visibleCoins.length} АКТИВОВ</div>
            <p><Move size={13} /> Перетаскивайте монеты · нажмите для графика</p>
          </div>
          <section className="liquidation-bubble-lane" aria-label="Крупные ликвидации">
            <div className="liquidation-bubble-heading"><span>КРУПНЫЕ ЛИКВИДАЦИИ</span><span>{liquidationsLoading ? 'обновляем…' : `${liquidationItems.length} событий`}</span></div>
            {liquidationsLoading && liquidationItems.length === 0
              ? <p className="liquidation-bubble-empty">Загружаем отчёты о ликвидациях…</p>
              : liquidationItems.length === 0
                ? <p className="liquidation-bubble-empty">Пока нет крупных ликвидаций</p>
                : <div className="liquidation-bubble-track">
                  {liquidationItems.map(alert => {
                    const longLiquidation = (alert.direction ?? '').toLowerCase().includes('лонгов');
                    const size = liquidationBubbleSize(alert, liquidationItems.length);
                    return <div
                      key={alert.id}
                      className={`liquidation-event-bubble ${longLiquidation ? 'is-long' : 'is-short'}`}
                      style={{ width: size, height: size }}
                      role="img"
                      aria-label={`${alert.symbol}: ${alert.direction || 'ликвидация'}, ${compactCurrency(alert.notionalUsd)}, ${alertTime(alert.occurredAt)}`}
                      title={`${alert.symbol} · ${alert.direction || 'Ликвидация'} · ${compactCurrency(alert.notionalUsd)} · ${alertTime(alert.occurredAt)}`}
                      data-testid={`liquidation-bubble-${alert.id}`}
                    >
                      <span className="liquidation-event-side">{longLiquidation ? 'ЛОНГ' : 'ШОРТ'}</span>
                      <strong>{alert.symbol}</strong>
                      <span className="liquidation-event-value">{compactCurrency(alert.notionalUsd)}</span>
                      <span className="liquidation-event-time">{alertTime(alert.occurredAt)}</span>
                    </div>;
                  })}
                </div>}
          </section>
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
                    ? 'Получаем минутные свечи Binance. Для монет без торговой пары будет нейтральный шарик.'
                    : 'Получаем реальные изменения монет за выбранный период.'
                  : movementHasError
                    ? 'Проверьте соединение и попробуйте ещё раз.'
                    : 'Рыночные данные появятся здесь после загрузки.'}
              </p>
              {movementHasError && <button type="button" onClick={() => void movementQuery.refetch()}>Повторить</button>}
            </div>
          ) : (
            <div ref={fieldRef} className="bubble-field-scroll" role="region" aria-label={`Карта ${visibleCoins.length} активов`}>
              <div className="bubble-field">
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
                  const compact = size < 34;
                  const dot = size < 20;
                  const label = change === null ? 'нет данных' : signedPercent(change);
                  const motionStyle = {
                    left: x,
                    top: y,
                    width: size,
                    height: size,
                    '--drift-a': `translate(${layout.driftX}px, ${layout.driftY}px)`,
                    '--drift-b': `translate(${-layout.driftY}px, ${layout.driftX}px)`,
                    '--drift-c': `translate(${-layout.driftX}px, ${-layout.driftY}px)`,
                    '--drift-d': `translate(${layout.driftY}px, ${-layout.driftX}px)`,
                    '--drift-duration': `${layout.duration}s`,
                    '--drift-delay': `${layout.delay}s`,
                    '--bubble-edge-opacity': `${0.16 + layout.intensity * 0.78}`,
                    '--bubble-halo-opacity': `${0.025 + layout.intensity * 0.2}`,
                  } as CSSProperties;
                  return (
                    <div
                      key={`${coin.symbol}-${coin.rank}`}
                      className={`bubble-anchor${draggingRank === coin.rank ? ' is-dragging' : ''}`}
                      style={motionStyle}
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
                        {!dot && coin.image && <img className="market-bubble-logo" src={coin.image} alt="" onError={event => { event.currentTarget.style.display = 'none'; }} />}
                        {!dot && <strong>{coin.symbol}</strong>}
                        {!compact && <span className="market-bubble-change">{label}</span>}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          <footer className="bubble-map-footer">
            <span>РАЗМЕР · СИЛА ИЗМЕНЕНИЯ</span>
            <span><i className="legend-up" /> Рост <i className="legend-down" /> Падение <i className="legend-neutral" /> Нет данных</span>
            <span>ПЕРИОД · {period === '1d' ? '24 Ч' : period === '1w' ? '7 ДН' : period.toUpperCase()}</span>
          </footer>
          <nav className="bubble-periods bubble-map-periods" aria-label="Период изменения на карте">
            {PERIODS.map(item => (
              <button
                key={item.value}
                type="button"
                className={period === item.value ? 'selected' : ''}
                aria-pressed={period === item.value}
                onClick={() => setPeriod(item.value)}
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
              {selected.image ? <img src={selected.image} alt="" onError={event => { event.currentTarget.style.visibility = 'hidden'; }} /> : <span>{selected.symbol.slice(0, 1)}</span>}
              <div><strong>{selected.name}</strong><small>РАНГ #{selected.rank} · {selected.symbol}</small></div>
            </div>
              <div className="bubble-current-price"><strong>{priceFormat(selected.priceUsd)}</strong><span className={selected.change24h >= 0 ? 'is-up-text' : 'is-down-text'}>{selected.change24h >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}{signedPercent(selected.change24h)} <small>24Ч</small></span></div>
          </div>

          <div className="bubble-chart-card">
            <div className="bubble-chart-caption"><div><span>ЦЕНА · USD</span><strong>{history.data?.points.length ? priceFormat(chartPoints[chartPoints.length - 1]?.price ?? selected.priceUsd) : priceFormat(selected.priceUsd)}</strong></div><span className="chart-exchange">{history.data?.exchange ? `${history.data.exchange} · ${history.data.quoteAsset}` : 'SPOT · USD'}</span></div>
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
            {chartGeometry && !history.isLoading && !history.isError && <div className="bubble-chart-axis"><span>{priceFormat(chartGeometry.min)}</span><span>{dateRange}</span><span>{priceFormat(chartGeometry.max)}</span></div>}
            {history.data?.points.length ? <p className="bubble-chart-source"><Clock3 size={12} /> {history.data.exchange} · {history.data.quoteAsset} · данные свечей</p> : null}
          </div>
          <div className="bubble-periods" role="group" aria-label="Период графика">
            {PERIODS.map(item => <button key={item.value} type="button" className={period === item.value ? 'selected' : ''} aria-pressed={period === item.value} onClick={() => setPeriod(item.value)}>{item.label}</button>)}
          </div>
          <div className="bubble-chart-note">График построен по ценам реальных рыночных свечей. Стоимость может отличаться от агрегированной цены.</div>
        </div>
      )}
    </section>
  );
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
