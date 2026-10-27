import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { ArrowDownRight, ArrowLeft, ArrowUpRight, Clock3, Move, X } from 'lucide-react';
import {
  getGetMarketCoinHistoryQueryKey,
  useGetMarketCoinHistory,
} from '@workspace/api-client-react';
import type { Alert, GetMarketCoinHistoryParams, MarketCoin, MarketCoinHistoryPeriod } from '@workspace/api-client-react';

type BubbleModeProps = {
  coins: MarketCoin[];
  range: number;
  liquidations: Alert[];
  marketLoading: boolean;
  liquidationsLoading: boolean;
  onClose: () => void;
};

type BubblePosition = { x: number; y: number };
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

function BubbleMode({ coins, range, liquidations, marketLoading, liquidationsLoading, onClose }: BubbleModeProps) {
  const visibleCoins = useMemo(
    () => [...coins].filter(coin => coin.rank <= range).sort((a, b) => a.rank - b.rank),
    [coins, range],
  );
  const liquidationItems = useMemo(
    () => liquidations.filter(alert => alert.kind === 'liquidation').sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime()),
    [liquidations],
  );
  const [selected, setSelected] = useState<MarketCoin | null>(null);
  const [period, setPeriod] = useState<MarketCoinHistoryPeriod>('1d');
  const [positions, setPositions] = useState<Record<number, BubblePosition>>({});
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  const columns = Math.max(4, Math.min(14, Math.floor(viewportWidth / 92)));
  const rowHeight = 78;
  const fieldHeight = Math.max(500, Math.ceil(visibleCoins.length / columns) * rowHeight + 8);
  const fieldRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressClickUntilRef = useRef(0);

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

  const setInitialPositions = useCallback(() => {
    const field = fieldRef.current;
    if (!field) return;
    const { width, height } = field.getBoundingClientRect();
    if (!width || !height) return;
    setPositions(current => {
      const next = { ...current };
      visibleCoins.forEach((coin, index) => {
        const radius = bubbleSize(coin, visibleCoins.length) / 2;
        if (next[coin.rank]) {
          next[coin.rank] = {
            x: Math.max(radius, Math.min(width - radius, next[coin.rank].x)),
            y: Math.max(radius, Math.min(height - radius, next[coin.rank].y)),
          };
          return;
        }
        const column = index % columns;
        const row = Math.floor(index / columns);
        next[coin.rank] = {
          x: (column + 0.5) * (width / columns),
          y: row * rowHeight + rowHeight / 2,
        };
      });
      return next;
    });
  }, [columns, rowHeight, visibleCoins]);

  useEffect(() => {
    setInitialPositions();
    window.addEventListener('resize', setInitialPositions);
    return () => window.removeEventListener('resize', setInitialPositions);
  }, [setInitialPositions]);

  useEffect(() => {
    const handleResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();
    return () => { document.body.style.overflow = previousOverflow; };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (selected) setSelected(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, selected]);

  const clampPosition = (rank: number, x: number, y: number) => {
    const field = fieldRef.current;
    if (!field) return { x, y };
    const coin = visibleCoins.find(item => item.rank === rank);
    const radius = coin ? bubbleSize(coin, visibleCoins.length) / 2 : 45;
    const rect = field.getBoundingClientRect();
    return {
      x: Math.max(radius, Math.min(rect.width - radius, x)),
      y: Math.max(radius, Math.min(rect.height - radius, y)),
    };
  };

  const handlePointerDown = (event: PointerEvent<HTMLButtonElement>, coin: MarketCoin) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const current = positions[coin.rank] ?? { x: 0, y: 0 };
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
    const rect = fieldRef.current?.getBoundingClientRect();
    if (!rect) return;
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

  const handlePointerUp = (event: PointerEvent<HTMLButtonElement>, coin: MarketCoin) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (!drag.moved) return;
    const elapsed = Math.max(16, performance.now() - drag.lastAt);
    const vx = drag.velocityX || (event.clientX - drag.lastX) / elapsed;
    const vy = drag.velocityY || (event.clientY - drag.lastY) / elapsed;
    const distance = Math.min(72, Math.hypot(vx, vy) * 125);
    const magnitude = Math.hypot(vx, vy) || 1;
    const current = positions[coin.rank] ?? drag.origin;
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

  return (
    <section className="bubble-mode" aria-label="Режим карты рынка" role="dialog" aria-modal="true">
      <header className="bubble-topbar">
        <div className="bubble-brand">
          <span className="bubble-brand-mark"><span /></span>
          <div><span className="bubble-eyebrow">CRYPTO BUBBL · MARKET MAP</span><h1>{selected ? selected.symbol : 'Карта рынка'}</h1></div>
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
            <div className="bubble-empty"><span className="bubble-empty-orbit" /><strong>{marketLoading ? 'Загружаем рынок…' : 'Пока нет активов для карты'}</strong><p>{marketLoading ? 'Получаем список монет и их изменения.' : 'Рыночные данные появятся здесь после загрузки.'}</p></div>
          ) : (
            <div className="bubble-field-scroll" role="region" aria-label={`Карта ${visibleCoins.length} активов`}>
              <div ref={fieldRef} className={`bubble-field${visibleCoins.length > 200 ? ' is-dense' : ''}`} style={{ height: fieldHeight }}>
                {visibleCoins.map(coin => {
                  const position = positions[coin.rank];
                  const positive = coin.change24h >= 0;
                  const size = bubbleSize(coin, visibleCoins.length);
                  return (
                    <button
                      key={`${coin.symbol}-${coin.rank}`}
                      type="button"
                      className={`market-bubble ${positive ? 'is-up' : 'is-down'}`}
                      style={{
                        width: size,
                        height: size,
                        left: position?.x ?? '50%',
                        top: position?.y ?? '50%',
                        transform: 'translate(-50%, -50%)',
                      }}
                      onPointerDown={event => handlePointerDown(event, coin)}
                      onPointerMove={handlePointerMove}
                      onPointerUp={event => handlePointerUp(event, coin)}
                      onPointerCancel={() => { dragRef.current = null; }}
                      onClick={() => {
                        if (performance.now() < suppressClickUntilRef.current) return;
                        setSelected(coin);
                      }}
                      aria-label={`${coin.name}, ${coin.symbol}, ранг ${coin.rank}, изменение за 24 часа ${signedPercent(coin.change24h)}. Нажмите, чтобы открыть график; перетащите для перемещения.`}
                      title={`${coin.name} · ${signedPercent(coin.change24h)}`}
                    >
                      <span className="market-bubble-glint" />
                      <span className="market-bubble-rank">#{coin.rank}</span>
                      <strong>{coin.symbol}</strong>
                      <span className="market-bubble-change">{signedPercent(coin.change24h)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <footer className="bubble-map-footer"><span>РАЗМЕР · КАПИТАЛИЗАЦИЯ</span><span><i className="legend-up" /> Рост <i className="legend-down" /> Падение</span><span>ДВИЖЕНИЕ · 24Ч</span></footer>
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
