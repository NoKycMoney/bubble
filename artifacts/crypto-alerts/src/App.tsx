import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { Activity, ArrowDownRight, ArrowUpRight, Bell, Check, ChevronDown, CircleAlert, Clock3, Coins, Play, Send, ShieldCheck, SlidersHorizontal, Square, TrendingUp } from 'lucide-react';
import { Alert, AlertSettings } from '@workspace/api-client-react';
import type { GetMarketCoinMovementsParams, MarketCoin } from '@workspace/api-client-react';
import BubbleMode from '@/components/BubbleMode';
import { getRankRangeBounds, RANK_RANGES, rankRangeLabel, rankRangeOptionLabel, type RankRange } from '@/lib/rank-range';
import {
  getGetAlertSettingsQueryKey,
  getGetAlertsDashboardQueryKey,
  getGetMarketCoinMovementsQueryKey,
  getGetMarketCoinsQueryKey,
  getGetTelegramStatusQueryKey,
  getListAlertsQueryKey,
  useGetAlertSettings,
  useGetAlertsDashboard,
  useGetMarketCoinMovements,
  useGetMarketCoins,
  useGetTelegramStatus,
  useHealthCheck,
  useListAlerts,
  useUpdateAlertSettings,
  setAuthTokenGetter,
} from '@workspace/api-client-react';

const queryClient = new QueryClient();
declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        initData: string;
        ready: () => void;
        expand: () => void;
      };
    };
  }
}

setAuthTokenGetter(() => {
  if (typeof window === 'undefined') return null;
  return window.Telegram?.WebApp?.initData || null;
});

const BOT_USERNAME = 'cryptobubbl_bot';
type TablePeriod = GetMarketCoinMovementsParams['period'];
type MovementPeriod = Exclude<TablePeriod, '1d'>;
type ChangeSortMode = 'marketCap' | 'gainToLoss' | 'lossToGain';
type MovementChangeMaps = Record<MovementPeriod, Map<number, number | null>>;
const TABLE_PERIODS: { value: TablePeriod; label: string; column: string }[] = [
  { value: '15m', label: '15 мин', column: '15М' },
  { value: '1h', label: '1 час', column: '1Ч' },
  { value: '4h', label: '4 часа', column: '4Ч' },
  { value: '1d', label: '1 день', column: '24Ч' },
  { value: '1w', label: '7 дней', column: '7Д' },
];
const PERIOD_MILLISECONDS: Record<TablePeriod, number> = {
  '15m': 15 * 60_000,
  '1h': 60 * 60_000,
  '4h': 4 * 60 * 60_000,
  '1d': 24 * 60 * 60_000,
  '1w': 7 * 24 * 60 * 60_000,
};
function getChangeForPeriod(coin: Pick<MarketCoin, 'rank' | 'change24h'>, period: TablePeriod, changes: MovementChangeMaps) {
  return period === '1d' ? coin.change24h : changes[period].get(coin.rank);
}
const blankSettings: AlertSettings = {
  rankLimit: 100,
  changePeriod: '1d',
  changeThresholdFromPct: 10,
  changeThresholdToPct: 100,
  minLiquidationUsd: 100000,
  watchPrice: true,
  watchLiquidations: true,
  telegramAlertsEnabled: false,
  updatedAt: '',
};

function currency(value?: number | null, compact = false) {
  if (value == null || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('ru-RU', {
    style: 'currency', currency: 'USD', maximumFractionDigits: value < 1 ? 5 : 2,
    notation: compact ? 'compact' : 'standard',
  }).format(value);
}
function number(value?: number | null) {
  if (value == null || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(value);
}
function time(value?: string) {
  if (!value) return '—';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? '—' : new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' }).format(parsed);
}
function relative(value?: string) {
  if (!value) return 'ожидаем данные';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return 'ожидаем данные';
  return `обновлено в ${new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' }).format(parsed)}`;
}
function Direction({ value }: { value?: number | null }) {
  if (value == null || !Number.isFinite(value)) return <span className="change neutral">—</span>;
  const positive = (value ?? 0) >= 0;
  return <span className={`change ${positive ? 'positive' : 'negative'}`}>{positive ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}{`${positive ? '+' : ''}${number(value)}%`}</span>;
}
function SkeletonRows() {
  return <div className="skeleton-list" aria-label="Загрузка рынка">{Array.from({ length: 5 }, (_, i) => <div className="skeleton-row" key={i}><i /><i /><i /><i /></div>)}</div>;
}
function CoinMark({ image, symbol }: { image: string; symbol: string }) {
  const [failed, setFailed] = useState(false);
  return image && !failed
    ? <img className="coin-mark" src={image} alt="" onError={() => setFailed(true)} />
    : <span className="coin-fallback">{symbol.slice(0, 1)}</span>;
}
function AlertRow({ alert }: { alert: Alert }) {
  const priceAlert = alert.kind === 'price';
  const rise = (alert.changePct ?? 0) >= 0;
  const periodLabel = TABLE_PERIODS.find(period => period.value === alert.changePeriod)?.label;
  return <article className="feed-row" data-testid={`alert-row-${alert.id}`}>
    <span className={`feed-icon ${priceAlert ? 'price' : 'liquidation'}`}>{priceAlert ? <TrendingUp size={16} /> : <Activity size={16} />}</span>
    <div className="feed-main">
      <div className="feed-head"><strong>{priceAlert ? alert.symbol : 'Ликвидация'} <span className="feed-name">{priceAlert ? alert.name : alert.symbol}</span></strong><time className="mono">{time(alert.occurredAt)}</time></div>
      <p>{priceAlert ? <>{rise ? 'Рост' : 'Падение'} на <b className={rise ? 'positive-text' : 'negative-text'}>{alert.changePct == null ? '—' : `${rise ? '+' : ''}${number(alert.changePct)}%`}</b>{periodLabel ? ` за ${periodLabel}` : ''} · {currency(alert.priceUsd)}</> : <>{alert.direction || 'Крупная позиция'} · <b>{currency(alert.notionalUsd, true)}</b></>}</p>
      <div className="feed-meta"><span>Ранг #{alert.rank ?? '—'}</span><span className={alert.telegramSent ? 'sent' : 'not-sent'}>{alert.telegramSent ? <><Check size={12} /> Telegram</> : <><Clock3 size={12} /> только приложение</>}</span></div>
    </div>
  </article>;
}
function LiquidationTableRow({ alert }: { alert: Alert }) {
  const longLiquidation = (alert.direction ?? '').toLowerCase().includes('лонгов');
  return <tr data-testid={`liquidation-row-${alert.id}`}>
    <td><div className="liquidation-asset"><strong>{alert.symbol}</strong><small>Ранг #{alert.rank ?? '—'}</small></div></td>
    <td><span className={`liquidation-side ${longLiquidation ? 'long' : 'short'}`}>{alert.direction || 'Фьючерсный рынок'}</span></td>
    <td className="mono liquidation-value">{currency(alert.notionalUsd, true)}</td>
    <td className="mono liquidation-time">{time(alert.occurredAt)}</td>
    <td><span className={`liquidation-delivery ${alert.telegramSent ? 'sent' : 'pending'}`}>{alert.telegramSent ? 'Telegram' : 'Приложение'}</span></td>
  </tr>;
}
function AppHome() {
  const queryClient = useQueryClient();
  const [range, setRange] = useState<RankRange>(100);
  const [draft, setDraft] = useState<AlertSettings>(blankSettings);
  const [savedNotice, setSavedNotice] = useState(false);
  const [bubbleMode, setBubbleMode] = useState(false);
  const [sortMode, setSortMode] = useState<ChangeSortMode>('marketCap');
  const [sortPeriod, setSortPeriod] = useState<TablePeriod>('1d');
  const [liquidationPeriod, setLiquidationPeriod] = useState<TablePeriod>('1d');
  const [periodMenuOpen, setPeriodMenuOpen] = useState(false);
  const market = useGetMarketCoins({ range }, { query: { refetchInterval: 30_000 } });
  const movementRange = range as GetMarketCoinMovementsParams['range'];
  const params15m: GetMarketCoinMovementsParams = { range: movementRange, period: '15m' };
  const params1h: GetMarketCoinMovementsParams = { range: movementRange, period: '1h' };
  const params4h: GetMarketCoinMovementsParams = { range: movementRange, period: '4h' };
  const params1w: GetMarketCoinMovementsParams = { range: movementRange, period: '1w' };
  const movements15m = useGetMarketCoinMovements(params15m, { query: {
    enabled: !bubbleMode && sortPeriod === '15m',
    queryKey: getGetMarketCoinMovementsQueryKey(params15m),
    staleTime: 60_000,
    refetchInterval: 30_000,
  } });
  const movements1h = useGetMarketCoinMovements(params1h, { query: {
    enabled: !bubbleMode && sortPeriod === '1h',
    queryKey: getGetMarketCoinMovementsQueryKey(params1h),
    staleTime: 60_000,
    refetchInterval: 30_000,
  } });
  const movements4h = useGetMarketCoinMovements(params4h, { query: {
    enabled: !bubbleMode && sortPeriod === '4h',
    queryKey: getGetMarketCoinMovementsQueryKey(params4h),
    staleTime: 60_000,
    refetchInterval: 30_000,
  } });
  const movements1w = useGetMarketCoinMovements(params1w, { query: {
    enabled: !bubbleMode && sortPeriod === '1w',
    queryKey: getGetMarketCoinMovementsQueryKey(params1w),
    staleTime: 60_000,
    refetchInterval: 30_000,
  } });
  const dashboard = useGetAlertsDashboard({ query: { refetchInterval: 30_000 } });
  const alerts = useListAlerts({ limit: 100 }, { query: { refetchInterval: 15_000 } });
  const settings = useGetAlertSettings();
  const telegram = useGetTelegramStatus({ query: { refetchInterval: 30_000 } });
  const health = useHealthCheck({ query: { refetchInterval: 30_000 } });
  const updateSettings = useUpdateAlertSettings();
  const connected = telegram.data?.connected ?? dashboard.data?.telegramConnected ?? false;

  useEffect(() => {
    if (settings.data) {
      const normalizedSettings = {
        ...settings.data,
        rankLimit: settings.data.rankLimit === 500 ? 1000 : settings.data.rankLimit,
      };
      setDraft(normalizedSettings);
      setRange(normalizedSettings.rankLimit as RankRange);
      setSortPeriod(normalizedSettings.changePeriod);
      const hasCustomPriceFilter = normalizedSettings.changePeriod !== '1d'
        || normalizedSettings.changeThresholdFromPct !== 10
        || normalizedSettings.changeThresholdToPct !== 100;
      setSortMode(hasCustomPriceFilter ? 'gainToLoss' : 'marketCap');
    }
  }, [settings.data]);

  const patch = <K extends keyof AlertSettings>(key: K, value: AlertSettings[K]) => {
    setDraft(current => ({ ...current, [key]: value }));
    setSavedNotice(false);
  };
  const persistSettings = (telegramAlertsEnabled: boolean, showSavedMessage: boolean) => {
    setSavedNotice(false);
    updateSettings.mutate({ data: {
      rankLimit: draft.rankLimit,
      changePeriod: draft.changePeriod,
      changeThresholdFromPct: Number(draft.changeThresholdFromPct),
      changeThresholdToPct: Number(draft.changeThresholdToPct),
      minLiquidationUsd: Number(draft.minLiquidationUsd),
      watchPrice: draft.watchPrice,
      watchLiquidations: draft.watchLiquidations,
      telegramAlertsEnabled,
    } }, {
      onSuccess: result => {
        const normalizedSettings = {
          ...result,
          rankLimit: result.rankLimit === 500 ? 1000 : result.rankLimit,
        };
        setDraft(normalizedSettings);
        setRange(normalizedSettings.rankLimit as RankRange);
        setSavedNotice(showSavedMessage);
        void queryClient.invalidateQueries({ queryKey: getGetAlertSettingsQueryKey() });
        void queryClient.invalidateQueries({ queryKey: getGetAlertsDashboardQueryKey() });
        void queryClient.invalidateQueries({ queryKey: getGetMarketCoinsQueryKey({ range: normalizedSettings.rankLimit }) });
        void queryClient.invalidateQueries({ queryKey: getListAlertsQueryKey() });
        void queryClient.invalidateQueries({ queryKey: getGetTelegramStatusQueryKey() });
      },
    });
  };
  const save = () => persistSettings(draft.telegramAlertsEnabled, true);
  const toggleTelegramAlerts = () => {
    if (!connected && !draft.telegramAlertsEnabled) return;
    persistSettings(!draft.telegramAlertsEnabled, false);
  };
  const marketCoins = market.data?.coins ?? [];
  const rangeBounds = getRankRangeBounds(range);
  const visibleMarketCoins = useMemo(
    () => marketCoins.filter(coin => coin.rank >= rangeBounds.start && coin.rank <= rangeBounds.end),
    [marketCoins, rangeBounds.end, rangeBounds.start],
  );
  const changes15mByRank = useMemo(
    () => new Map(movements15m.data?.coins.map(coin => [coin.rank, coin.changePct]) ?? []),
    [movements15m.data?.coins],
  );
  const changes1hByRank = useMemo(
    () => new Map(movements1h.data?.coins.map(coin => [coin.rank, coin.changePct]) ?? []),
    [movements1h.data?.coins],
  );
  const changes4hByRank = useMemo(
    () => new Map(movements4h.data?.coins.map(coin => [coin.rank, coin.changePct]) ?? []),
    [movements4h.data?.coins],
  );
  const changes1wByRank = useMemo(
    () => new Map(movements1w.data?.coins.map(coin => [coin.rank, coin.changePct]) ?? []),
    [movements1w.data?.coins],
  );
  const changesByPeriod = useMemo<MovementChangeMaps>(() => ({
    '15m': changes15mByRank,
    '1h': changes1hByRank,
    '4h': changes4hByRank,
    '1w': changes1wByRank,
  }), [changes15mByRank, changes1hByRank, changes4hByRank, changes1wByRank]);
  const activeMovementQuery = sortPeriod === '15m'
    ? movements15m
    : sortPeriod === '1h'
      ? movements1h
      : sortPeriod === '4h'
        ? movements4h
        : sortPeriod === '1w'
          ? movements1w
          : null;
  const tableCoins = useMemo(() => {
    if (sortMode === 'marketCap') return visibleMarketCoins;
    return visibleMarketCoins.filter(coin => {
      const change = getChangeForPeriod(coin, sortPeriod, changesByPeriod);
      return change != null
        && Math.abs(change) >= draft.changeThresholdFromPct
        && Math.abs(change) <= draft.changeThresholdToPct;
    }).sort((a, b) => {
      const aChange = getChangeForPeriod(a, sortPeriod, changesByPeriod);
      const bChange = getChangeForPeriod(b, sortPeriod, changesByPeriod);
      const aHasChange = typeof aChange === 'number' && Number.isFinite(aChange);
      const bHasChange = typeof bChange === 'number' && Number.isFinite(bChange);
      if (aHasChange !== bHasChange) return aHasChange ? -1 : 1;
      if (!aHasChange || !bHasChange) return a.rank - b.rank;
      return (sortMode === 'gainToLoss' ? bChange - aChange : aChange - bChange) || a.rank - b.rank;
    });
  }, [changesByPeriod, draft.changeThresholdFromPct, draft.changeThresholdToPct, sortMode, sortPeriod, visibleMarketCoins]);
  const recentAlerts = alerts.data ?? [];
  const priceAlerts = recentAlerts.filter(alert => alert.kind === 'price').slice(0, 12);
  const recentLiquidations = recentAlerts.filter(alert => alert.kind === 'liquidation');
  const visibleLiquidations = useMemo(() => {
    const cutoff = Date.now() - PERIOD_MILLISECONDS[liquidationPeriod];
    return recentLiquidations.filter(alert => {
      const occurredAt = new Date(alert.occurredAt).getTime();
      return Number.isFinite(occurredAt) && occurredAt >= cutoff;
    });
  }, [liquidationPeriod, recentLiquidations]);
  const dash = dashboard.data;
  const selectedTablePeriod = TABLE_PERIODS.find(period => period.value === sortPeriod) ?? TABLE_PERIODS[0];
  const thresholdInvalid = draft.changeThresholdFromPct < 0.1
    || draft.changeThresholdFromPct > 100
    || draft.changeThresholdToPct < 0.1
    || draft.changeThresholdToPct > 100
    || draft.changeThresholdFromPct > draft.changeThresholdToPct
    || draft.minLiquidationUsd < 1000;
  const telegramToggleDisabled = updateSettings.isPending || !settings.data || (!draft.telegramAlertsEnabled && (!connected || thresholdInvalid));
  const nextSortMode = sortMode === 'marketCap' ? 'gainToLoss' : sortMode === 'gainToLoss' ? 'lossToGain' : 'marketCap';
  const sortActionLabel = sortMode === 'marketCap'
    ? `Сначала рост, затем падение за ${selectedTablePeriod.label}`
    : sortMode === 'gainToLoss'
      ? `Сначала падение, затем рост за ${selectedTablePeriod.label}`
      : 'Вернуться к сортировке по капитализации';

  return <div className="page-shell">
    {bubbleMode && <BubbleMode
      coins={visibleMarketCoins}
      range={range}
      liquidations={visibleLiquidations}
      marketLoading={market.isLoading}
      liquidationsLoading={alerts.isLoading}
      onRangeChange={value => {
        const nextRange = value as RankRange;
        setRange(nextRange);
        patch('rankLimit', nextRange);
      }}
      onClose={() => setBubbleMode(false)}
    />}
    <header className="topbar">
      <div className="brand"><div className="brand-mark"><img src="/cryptobubbl-logo.webp" alt="" /></div><div><div className="brand-name">Crypto<span>Bubbl</span></div><small>@{BOT_USERNAME}</small></div></div>
      <div className="topbar-right">
        <div className={`connection-pill ${connected ? 'online' : 'offline'}`} data-testid="status-telegram">
          <span className="status-dot" />{telegram.isLoading ? 'Проверяем Telegram' : connected ? `Telegram${telegram.data?.botUsername ? ` · @${telegram.data.botUsername}` : ' подключён'}` : 'Telegram не подключён'}
        </div>
        <span className={`api-health ${health.isError ? 'health-error' : ''}`} title={health.isError ? 'Сервер недоступен' : 'Статус API'}><span />{health.isLoading ? 'связь…' : health.isError ? 'нет связи' : 'система активна'}</span>
      </div>
    </header>
    <main className="main-wrap">
      <section className="content-grid">
        <div className="market-column">
          <section className="panel market-panel rise-in">
            <div className="section-heading market-heading">
              <div><span className="section-kicker">ОБЗОР АКТИВОВ</span><h2>Рынок</h2><p className="subline">{market.data ? relative(market.data.updatedAt) : 'Цены и динамика за 24 часа'}</p></div>
              <div className="market-actions">
                <button className="bubble-mode-launch" type="button" onClick={() => setBubbleMode(true)} data-testid="button-bubble-mode">
                  <span className="bubble-launch-mark" aria-hidden="true"><i /><i /><i /></span>
                  <span>Режим Bubble</span>
                </button>
                <button className={`market-live-toggle${draft.telegramAlertsEnabled ? ' running' : ''}`} type="button" disabled={telegramToggleDisabled} aria-pressed={draft.telegramAlertsEnabled} aria-label={draft.telegramAlertsEnabled ? 'Остановить отправку сигналов в Telegram' : 'Запустить отправку сигналов в Telegram'} title={!connected && !draft.telegramAlertsEnabled ? 'Подключите Telegram, чтобы включить отправку' : draft.telegramAlertsEnabled ? 'Остановить отправку сигналов в Telegram' : 'Запустить отправку сигналов в Telegram'} data-testid="button-telegram-alerts-toggle" onClick={toggleTelegramAlerts}>
                  {draft.telegramAlertsEnabled ? <Square size={13} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
                  <span>{draft.telegramAlertsEnabled ? 'Стоп' : 'Старт'}</span>
                </button>
              </div>
            </div>
            <div className="range-bar"><div className="range-label">РАНГ АКТИВОВ</div><div className="range-options" role="group" aria-label="Диапазон ранга">{RANK_RANGES.map(value => <button key={value} type="button" className={`range-option ${range === value ? 'selected' : ''}`} onClick={() => { setRange(value); patch('rankLimit', value); }} data-testid={`button-range-${value}`}>{rankRangeOptionLabel(value)}</button>)}</div><button className={`change-sort-button${sortMode !== 'marketCap' ? ' active' : ''}`} type="button" aria-pressed={sortMode !== 'marketCap'} aria-label={sortActionLabel} title={sortActionLabel} onClick={() => setSortMode(nextSortMode)} data-testid="button-sort-changes"><TrendingUp size={14} className={sortMode === 'lossToGain' ? 'sort-icon reverse' : 'sort-icon'} /><span>Изменения</span></button></div>
            <div className="table-timeframes" role="group" aria-label="Период изменения для сортировки">
              {TABLE_PERIODS.map(period => <button key={period.value} type="button" className={`table-timeframe${sortPeriod === period.value ? ' selected' : ''}`} aria-pressed={sortPeriod === period.value} title={period.value === '1d' ? '24 часа' : period.label} onClick={() => { setSortPeriod(period.value); patch('changePeriod', period.value); setSortMode('gainToLoss'); }} data-testid={`button-table-period-${period.value}`}>{period.label}</button>)}
            </div>
            {market.isError ? <QueryError text="Не удалось загрузить список активов." retry={() => void market.refetch()} /> : market.isLoading || (sortMode !== 'marketCap' && Boolean(activeMovementQuery?.isLoading)) ? <SkeletonRows /> : activeMovementQuery?.isError && sortMode !== 'marketCap' ? <QueryError text="Не удалось загрузить изменения за выбранный период." retry={() => void activeMovementQuery.refetch()} /> : tableCoins.length === 0 ? <EmptyState title={sortMode === 'marketCap' ? 'Активы пока не найдены' : 'Нет активов в выбранном диапазоне'} detail={sortMode === 'marketCap' ? 'Список появится после получения рыночных данных.' : `Нет изменений от ${number(draft.changeThresholdFromPct)}% до ${number(draft.changeThresholdToPct)}% за ${selectedTablePeriod.label}.`} /> :
              <div className="coin-table-wrap" role="region" aria-label={`Таблица активов. Период изменения: ${selectedTablePeriod.label}.`} tabIndex={0}><table className="coin-table"><thead><tr><th>АКТИВ</th><th>ЦЕНА</th><th>{selectedTablePeriod.column}</th><th className="cap-col"><span className="cap-heading-full">КАПИТАЛИЗАЦИЯ</span><span className="cap-heading-short">КАПИТАЛИЗ.</span></th></tr></thead><tbody>{tableCoins.map(coin => <tr key={`${coin.symbol}-${coin.rank}`} data-testid={`market-coin-${coin.symbol}-${coin.rank}`}><td><div className="asset-cell"><span className="rank mono">{coin.rank}</span><CoinMark image={coin.image} symbol={coin.symbol} /><span className="asset-title"><b>{coin.name}</b><small>{coin.symbol}</small></span></div></td><td className="mono price-cell">{currency(coin.priceUsd)}</td><td><Direction value={getChangeForPeriod(coin, sortPeriod, changesByPeriod)} /></td><td className="mono cap-cell">{coin.marketCapUsd > 0 ? currency(coin.marketCapUsd, true) : '—'}</td></tr>)}</tbody></table></div>}
            <div className="market-foot"><span><span className="live-dot" /> ДАННЫЕ РЫНКА</span><span>{market.data ? `${tableCoins.length} активов · ранг ${rankRangeLabel(range)}` : `Ранг ${rankRangeLabel(range)}`}</span></div>
          </section>
          <section className="panel feed-panel rise-in">
            <div className="section-heading feed-heading"><div><span className="section-kicker">ПОСЛЕДНИЕ СОБЫТИЯ</span><h2>Сигналы цены</h2></div><span className="feed-count mono">{alerts.data ? `${priceAlerts.length.toString().padStart(2, '0')}` : '—'} <small>ЗАПИСЕЙ</small></span></div>
            {alerts.isError ? <QueryError text="Не удалось получить ленту сигналов." retry={() => void alerts.refetch()} /> : alerts.isLoading ? <div className="feed-loading">{Array.from({ length: 3 }, (_, i) => <div className="feed-skeleton" key={i} />)}</div> : priceAlerts.length === 0 ? <EmptyState title="Ценовых сигналов пока нет" detail="Когда рынок пересечёт ваши пороги, отчёт появится здесь и в Telegram." /> : <div className="feed-list">{priceAlerts.map(alert => <AlertRow key={alert.id} alert={alert} />)}</div>}
            <div className="feed-footer"><span>Ценовые отчёты доступны в Telegram и приложении</span><Send size={14} /></div>
          </section>
        </div>

        <aside className="settings-column">
          <section className="panel settings-panel rise-in">
            <div className="section-heading"><div><span className="section-kicker">НАСТРОЙКИ</span><h2>Порог сигнала</h2></div><div className="settings-period-control">
              <button className="settings-icon" type="button" aria-label="Выбрать период ценового сигнала" aria-haspopup="menu" aria-expanded={periodMenuOpen} onClick={() => setPeriodMenuOpen(open => !open)} data-testid="button-alert-period">
                <SlidersHorizontal size={17} />
              </button>
              {periodMenuOpen && <div className="period-menu" role="menu" aria-label="Период изменения цены">{TABLE_PERIODS.map(period => <button key={period.value} type="button" role="menuitemradio" aria-checked={draft.changePeriod === period.value} className={draft.changePeriod === period.value ? 'selected' : ''} onClick={() => { patch('changePeriod', period.value); setSortPeriod(period.value); setSortMode('gainToLoss'); setPeriodMenuOpen(false); }} data-testid={`button-alert-period-${period.value}`}>{period.label}{draft.changePeriod === period.value && <Check size={14} />}</button>)}</div>}
            </div></div>
            {settings.isError && <QueryError text="Настройки не загружены. Можно изменить значения и сохранить." retry={() => void settings.refetch()} />}
            {settings.isLoading ? <div className="settings-skeleton"><i /><i /><i /><i /></div> : <div className="settings-form">
              <div className="field-block"><div className="field-top"><label>Изменение цены</label><span className="field-context">за {TABLE_PERIODS.find(period => period.value === draft.changePeriod)?.label ?? '1 день'}</span></div><div className="threshold-range">
                <label className="threshold-endpoint"><span>От</span><div className="input-shell"><input aria-label="Изменение цены от" type="number" min="0.1" max="100" step="0.1" value={draft.changeThresholdFromPct} onChange={event => { patch('changeThresholdFromPct', Number(event.target.value)); setSortMode('gainToLoss'); }} data-testid="input-price-threshold-from" /><span>%</span></div></label>
                <label className="threshold-endpoint"><span>До</span><div className="input-shell"><input aria-label="Изменение цены до" type="number" min="0.1" max="100" step="0.1" value={draft.changeThresholdToPct} onChange={event => { patch('changeThresholdToPct', Number(event.target.value)); setSortMode('gainToLoss'); }} data-testid="input-price-threshold-to" /><span>%</span></div></label>
              </div><p className="field-help">Сигнал при росте или падении в заданном диапазоне</p>{draft.changeThresholdFromPct > draft.changeThresholdToPct && <p className="save-error" role="alert">Значение «От» не может быть больше значения «До».</p>}</div>
              <div className="rule-separator" />
              <ToggleRow title="Движение цены" detail={`${rankRangeLabel(range)} · ${TABLE_PERIODS.find(period => period.value === draft.changePeriod)?.label ?? '1 день'} · ±${number(draft.changeThresholdFromPct)}–${number(draft.changeThresholdToPct)}%`} checked={draft.watchPrice} onChange={value => patch('watchPrice', value)} testId="toggle-price-watch" />
            </div>}
          </section>
        </aside>
      </section>
      <section className="metrics-grid metrics-grid-compact rise-in" aria-label="Сводка рынка">
        <Metric icon={<Coins size={16} />} label="Активов в радаре" value={market.data ? number(visibleMarketCoins.length) : '—'} extra={`ранг ${rankRangeLabel(range)}`} loading={market.isLoading} />
        <Metric icon={<Bell size={16} />} label="Сигналов сегодня" value={dash ? number(dash.alertsToday) : '—'} extra="за календарный день UTC" loading={dashboard.isLoading} />
        <Metric icon={<ShieldCheck size={16} />} label="Активные правила" value={dash ? number(dash.activeRules) : '—'} extra="условия мониторинга" loading={dashboard.isLoading} />
        <Metric icon={<TrendingUp size={16} />} label="BTC за 24 часа" value={dash ? <Direction value={dash.bitcoinChangePct} /> : '—'} extra={dash ? `капитализация ${currency(dash.totalMarketCapUsd, true)}` : 'глобальный рынок'} loading={dashboard.isLoading} />
      </section>
      {dashboard.isError && <QueryError text="Не удалось загрузить сводку рынка." retry={() => void dashboard.refetch()} />}
      <section className="panel liquidation-panel rise-in">
        <div className="section-heading feed-heading"><div><span className="section-kicker">ФЬЮЧЕРСНЫЙ РЫНОК</span><h2>Крупные ликвидации</h2></div><span className="feed-count mono">{alerts.data ? `${visibleLiquidations.length.toString().padStart(2, '0')}` : '—'} <small>СОБЫТИЙ</small></span></div>
        {alerts.isError ? <QueryError text="Не удалось получить отчёты о ликвидациях." retry={() => void alerts.refetch()} /> : alerts.isLoading ? <div className="feed-loading">{Array.from({ length: 2 }, (_, i) => <div className="feed-skeleton" key={i} />)}</div> : visibleLiquidations.length === 0 ? <EmptyState title="Крупных ликвидаций пока нет" detail={`Нет событий за ${TABLE_PERIODS.find(period => period.value === liquidationPeriod)?.label ?? '1 день'}.`} /> : <div className="liquidation-table-wrap"><table className="liquidation-table" data-testid="table-liquidations"><thead><tr><th>АКТИВ</th><th>НАПРАВЛЕНИЕ</th><th>НОМИНАЛ</th><th>ВРЕМЯ</th><th>ОТЧЁТ</th></tr></thead><tbody>{visibleLiquidations.map(alert => <LiquidationTableRow key={alert.id} alert={alert} />)}</tbody></table></div>}
        <div className="liquidation-settings">
          <div className="section-heading"><div><span className="section-kicker">ПАРАМЕТРЫ МОНИТОРИНГА</span><h2>Настройки ликвидаций</h2></div></div>
          <div className="field-block"><div className="field-top"><label htmlFor="liquidation">Минимум ликвидации</label><span className="field-context">номинал</span></div><div className="input-shell"><span className="currency-prefix">$</span><input id="liquidation" type="number" min="1000" step="1000" value={draft.minLiquidationUsd} onChange={event => patch('minLiquidationUsd', Number(event.target.value))} data-testid="input-liquidation-minimum" /><span className="input-unit">USD</span></div><p className="field-help">Учитывать только позиции выше этого уровня</p></div>
          <ToggleRow title="Крупные ликвидации" detail={`От ${currency(draft.minLiquidationUsd, true)}`} checked={draft.watchLiquidations} onChange={value => patch('watchLiquidations', value)} testId="toggle-liquidation-watch" />
          <button className="save-button" type="button" disabled={updateSettings.isPending || !settings.data || thresholdInvalid} onClick={save} data-testid="button-save-settings">
            {updateSettings.isPending ? <><span className="button-loader" /> Сохраняем</> : savedNotice ? <><Check size={16} /> Сохранено</> : <>Сохранить правила <ChevronDown size={16} className="save-arrow" /></>}
          </button>
          {updateSettings.isError && <p className="save-error" role="alert">Не удалось сохранить настройки. Проверьте соединение и попробуйте снова.</p>}
          {savedNotice && <p className="save-success" role="status">Настройки обновлены. Сигналы будут приходить по новым правилам.</p>}
          {draft.updatedAt && <p className="settings-updated">Последнее изменение: {relative(draft.updatedAt)}</p>}
        </div>
        <div className="table-timeframes liquidation-timeframes" role="group" aria-label="Период крупных ликвидаций">
          {TABLE_PERIODS.map(period => <button key={period.value} type="button" className={`table-timeframe${liquidationPeriod === period.value ? ' selected' : ''}`} aria-pressed={liquidationPeriod === period.value} onClick={() => setLiquidationPeriod(period.value)} data-testid={`button-liquidation-period-${period.value}`}>{period.label}</button>)}
        </div>
        <div className="feed-footer"><span>Отчёты доступны в Telegram и приложении</span><Send size={14} /></div>
      </section>
    </main>
  </div>;
}
function Metric({ icon, label, value, extra, loading }: { icon: ReactNode; label: string; value: ReactNode; extra: string; loading: boolean }) {
  return <div className="metric panel" data-testid={`metric-${label}`}><div className="metric-top"><span className="metric-icon">{icon}</span><span>{label}</span></div><div className="metric-value">{loading ? <span className="metric-skeleton" /> : value}</div><div className="metric-extra">{extra}</div></div>;
}
function ToggleRow({ title, detail, checked, onChange, testId }: { title: string; detail: string; checked: boolean; onChange: (value: boolean) => void; testId: string }) {
  return <div className="toggle-row"><div><b>{title}</b><small>{detail}</small></div><button type="button" className={`switch ${checked ? 'on' : ''}`} role="switch" aria-checked={checked} aria-label={title} onClick={() => onChange(!checked)} data-testid={testId}><span /></button></div>;
}
function QueryError({ text, retry }: { text: string; retry: () => void }) {
  return <div className="query-error"><CircleAlert size={17} /><span>{text}</span><button type="button" onClick={retry} data-testid="button-retry">Повторить</button></div>;
}
function EmptyState({ title, detail }: { title: string; detail: string }) {
  return <div className="empty-state"><div className="empty-glyph"><Activity size={20} /></div><b>{title}</b><p>{detail}</p></div>;
}
function App() {
  useEffect(() => {
    window.Telegram?.WebApp?.ready();
    window.Telegram?.WebApp?.expand();
  }, []);
  return <QueryClientProvider client={queryClient}><AppHome /></QueryClientProvider>;
}
export default App;
