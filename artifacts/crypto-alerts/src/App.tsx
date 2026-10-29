import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { Activity, ArrowDownRight, ArrowUpRight, Bell, Check, ChevronDown, CircleAlert, Clock3, Coins, Globe, RotateCcw, Send, ShieldCheck, TrendingUp, UserRound, X } from 'lucide-react';
import { Alert, AlertSettings } from '@workspace/api-client-react';
import type { GetMarketCoinMovementsParams, MarketCoin } from '@workspace/api-client-react';
import BubbleMode from '@/components/BubbleMode';
import LiquidationDashboard from '@/components/LiquidationDashboard';
import { getRankRangeBounds, marketQueryRange, RANK_RANGES, rankRangeLabel, rankRangeOptionLabel, TOP_RANK_LIMITS, type RankRange, type TopRankLimit } from '@/lib/rank-range';
import { LocalizedTree, type AppLanguage } from '@/lib/i18n';
import {
  getGetAlertSettingsQueryKey,
  getGetAlertsDashboardQueryKey,
  getGetMarketCoinMovementsQueryKey,
  getGetMarketCoinsQueryKey,
  getGetTelegramStatusQueryKey,
  getGetUniqueIpCountQueryKey,
  getListAlertsQueryKey,
  useGetAlertSettings,
  useGetAlertsDashboard,
  useGetMarketCoinMovements,
  useGetMarketCoins,
  useGetTelegramStatus,
  useGetUniqueIpCount,
  useHealthCheck,
  useListAlerts,
  useUpdateAlertSettings,
  useTrackUniqueVisitor,
  updateAlertSettings,
  setAuthTokenGetter,
} from '@workspace/api-client-react';

const queryClient = new QueryClient();

setAuthTokenGetter(() => {
  if (typeof window === 'undefined') return null;
  return window.Telegram?.WebApp?.initData || null;
});

const LANGUAGE_STORAGE_KEY = 'crypto-alerts-language';
function initialLanguage(): AppLanguage {
  try {
    const requested = new URLSearchParams(window.location.search).get('lang');
    if (requested === 'ru' || requested === 'en') return requested;
    const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return saved === 'ru' || saved === 'en' ? saved : 'en';
  } catch {
    return 'en';
  }
}
function initialDashboardTab(): 'signals' | 'liquidations' {
  try {
    return new URLSearchParams(window.location.search).get('tab') === 'liquidations'
      ? 'liquidations'
      : 'signals';
  } catch {
    return 'signals';
  }
}
type TablePeriod = GetMarketCoinMovementsParams['period'];
type MovementPeriod = Exclude<TablePeriod, '1d'>;
type ChangeSortMode = 'marketCap' | 'gainToLoss' | 'lossToGain';
type MovementChangeMaps = Record<MovementPeriod, Map<number, number | null>>;
type PeriodThreshold = AlertSettings['changeThresholdsByPeriod'][TablePeriod];
type PeriodThresholdRange = Pick<PeriodThreshold, 'fromPct' | 'toPct'>;
const TABLE_PERIODS: { value: TablePeriod; label: string; column: string }[] = [
  { value: '15m', label: '15 мин', column: '15М' },
  { value: '1h', label: '1 час', column: '1Ч' },
  { value: '4h', label: '4 часа', column: '4Ч' },
  { value: '1d', label: '1 день', column: '24Ч' },
  { value: '1w', label: '7 дней', column: '7Д' },
];
const DEFAULT_THRESHOLDS_BY_PERIOD: AlertSettings['changeThresholdsByPeriod'] = {
  '15m': { fromPct: 0, toPct: 100, enabled: false },
  '1h': { fromPct: 0, toPct: 100, enabled: false },
  '4h': { fromPct: 0, toPct: 100, enabled: false },
  '1d': { fromPct: 10, toPct: 100, enabled: true },
  '1w': { fromPct: 0, toPct: 100, enabled: false },
};
function getChangeForPeriod(coin: Pick<MarketCoin, 'rank' | 'change24h'>, period: TablePeriod, changes: MovementChangeMaps) {
  return period === '1d' ? coin.change24h : changes[period].get(coin.rank);
}
const blankSettings: AlertSettings = {
  rankLimit: 100,
  changePeriod: '1d',
  changeSortMode: 'marketCap',
  changeThresholdFromPct: 10,
  changeThresholdToPct: 100,
  changeThresholdsByPeriod: DEFAULT_THRESHOLDS_BY_PERIOD,
  watchPrice: true,
  savePriceHistory: true,
  telegramAlertsEnabled: false,
  telegramDirection: 'both',
  updatedAt: '',
};
function settingsValues(settings: AlertSettings) {
  return JSON.stringify({
    rankLimit: settings.rankLimit,
    changePeriod: settings.changePeriod,
    changeSortMode: settings.changeSortMode,
    changeThresholdsByPeriod: settings.changeThresholdsByPeriod,
    watchPrice: settings.watchPrice,
    savePriceHistory: settings.savePriceHistory,
    telegramAlertsEnabled: settings.telegramAlertsEnabled,
    telegramDirection: settings.telegramDirection,
  });
}
function settingsInput(settings: AlertSettings) {
  const selectedThreshold = settings.changeThresholdsByPeriod[settings.changePeriod];
  return {
    rankLimit: settings.rankLimit,
    changePeriod: settings.changePeriod,
    changeSortMode: settings.changeSortMode,
    changeThresholdFromPct: Number(selectedThreshold.fromPct),
    changeThresholdToPct: Number(selectedThreshold.toPct),
    changeThresholdsByPeriod: settings.changeThresholdsByPeriod,
    watchPrice: selectedThreshold.enabled,
    savePriceHistory: settings.savePriceHistory,
    telegramAlertsEnabled: settings.telegramAlertsEnabled,
    telegramDirection: settings.telegramDirection,
  };
}

function currency(value?: number | null, compact = false, language: AppLanguage = 'ru') {
  if (value == null || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat(language === 'en' ? 'en-US' : 'ru-RU', {
    style: 'currency', currency: 'USD', maximumFractionDigits: value < 1 ? 5 : 2,
    notation: compact ? 'compact' : 'standard',
  }).format(value);
}
function number(value?: number | null, language: AppLanguage = 'ru') {
  if (value == null || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat(language === 'en' ? 'en-US' : 'ru-RU', { maximumFractionDigits: 2 }).format(value);
}
function withoutLeadingZeros(value: string) {
  return value.replace(/^0+(?=\d)/, '').replace(/^0+(?=\.)/, '0');
}
function relative(value?: string, language: AppLanguage = 'ru') {
  if (!value) return 'ожидаем данные';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return 'ожидаем данные';
  const locale = language === 'en' ? 'en-US' : 'ru-RU';
  return `${language === 'en' ? 'Updated at' : 'обновлено в'} ${new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(parsed)}`;
}
function signalTime(value?: string, language: AppLanguage = 'ru') {
  if (!value) return '—';
  const parsed = new Date(value);
  const locale = language === 'en' ? 'en-US' : 'ru-RU';
  return Number.isNaN(parsed.getTime())
    ? '—'
    : new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(parsed);
}
function Direction({ value, language }: { value?: number | null; language: AppLanguage }) {
  if (value == null || !Number.isFinite(value)) return <span className="change neutral">—</span>;
  const positive = (value ?? 0) >= 0;
  return <span className={`change ${positive ? 'positive' : 'negative'}`}>{positive ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}{`${positive ? '+' : ''}${number(value, language)}%`}</span>;
}
function SkeletonRows({ language }: { language: AppLanguage }) {
  return <LocalizedTree language={language}><div className="skeleton-list" aria-label="Загрузка рынка">{Array.from({ length: 5 }, (_, i) => <div className="skeleton-row" key={i}><i /><i /><i /><i /></div>)}</div></LocalizedTree>;
}
function CoinMark({ image, symbol }: { image: string; symbol: string }) {
  const [failed, setFailed] = useState(false);
  return image && !failed
    ? <img className="coin-mark" src={image} alt="" onError={() => setFailed(true)} />
    : <span className="coin-fallback">{symbol.slice(0, 1)}</span>;
}
function TelegramAvatar({ photoUrl }: { photoUrl: string | null }) {
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [photoUrl]);
  return <span className="telegram-user-avatar">
    {photoUrl && !imageFailed
      ? <img src={photoUrl} alt="" referrerPolicy="no-referrer" onError={() => setImageFailed(true)} />
      : <UserRound size={17} aria-hidden="true" />}
  </span>;
}
function AlertRow({ alert, language }: { alert: Alert; language: AppLanguage }) {
  const rise = (alert.changePct ?? 0) >= 0;
  const periodLabel = TABLE_PERIODS.find(period => period.value === alert.changePeriod)?.label;
  return <LocalizedTree language={language}><article className="feed-row" data-testid={`alert-row-${alert.id}`}>
    <span className="feed-icon price"><TrendingUp size={16} /></span>
    <div className="feed-main">
      <div className="feed-head"><strong>{alert.symbol} <span className="feed-name">{alert.name}</span></strong><span className={`feed-change ${alert.changePct == null ? 'neutral' : rise ? 'positive-text' : 'negative-text'}`} aria-label="Изменение цены">{alert.changePct == null ? '—' : `${rise ? '+' : ''}${number(alert.changePct, language)}%`}</span></div>
      <p>{rise ? 'Рост' : 'Падение'}{periodLabel ? ` за ${periodLabel}` : ''} · {currency(alert.priceUsd, false, language)}</p>
      <div className="feed-meta"><span>Ранг #{alert.rank ?? '—'}</span><span className="feed-time"><Clock3 size={12} />{signalTime(alert.occurredAt, language)}</span></div>
    </div>
  </article></LocalizedTree>;
}
function AppHome() {
  const queryClient = useQueryClient();
  const [language, setLanguage] = useState<AppLanguage>(initialLanguage);
  const visitorCount = useGetUniqueIpCount({ query: { refetchInterval: 30_000 } });
  const trackVisitor = useTrackUniqueVisitor({
    mutation: {
      onSuccess: result => queryClient.setQueryData(getGetUniqueIpCountQueryKey(), result),
    },
  });
  const visitorTracked = useRef(false);
  const [range, setRange] = useState<RankRange>(100);
  const [topRankLimit, setTopRankLimit] = useState<TopRankLimit | null>(null);
  const [rankInfoOpen, setRankInfoOpen] = useState(false);
  const [draft, setDraft] = useState<AlertSettings>(blankSettings);
  const [savedNotice, setSavedNotice] = useState(false);
  const [bubbleMode, setBubbleMode] = useState(false);
  const [telegramProfileOpen, setTelegramProfileOpen] = useState(false);
  const [dashboardTab, setDashboardTab] = useState<'signals' | 'liquidations'>(initialDashboardTab);
  const [sortMode, setSortMode] = useState<ChangeSortMode>('marketCap');
  const [sortPeriod, setSortPeriod] = useState<TablePeriod>('1d');
  const [feedFilter, setFeedFilter] = useState<'all' | 'growth' | 'fall'>('all');
  const [autoSaveState, setAutoSaveState] = useState<'saved' | 'pending' | 'saving' | 'error'>('saved');
  const settingsInitialized = useRef(false);
  const savedSettingsRef = useRef<AlertSettings>(blankSettings);
  const draftRef = useRef(draft);
  const skipAutoSaveOnce = useRef(false);
  const failedAutoSaveRef = useRef<string | null>(null);
  const closeSaveFingerprintRef = useRef<string | null>(null);
  const telegramProfileButtonRef = useRef<HTMLButtonElement | null>(null);
  const telegramProfileCloseRef = useRef<HTMLButtonElement | null>(null);
  draftRef.current = draft;
  useEffect(() => {
    document.documentElement.lang = language;
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
    } catch {
      // The selection remains active for this session if storage is unavailable.
    }
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('lang')) {
        url.searchParams.set('lang', language);
        window.history.replaceState(window.history.state, '', url);
      }
    } catch {
      // Keep the current route if URL updates are unavailable.
    }
  }, [language]);
  const marketRange = topRankLimit === null ? marketQueryRange(range) : 1000;
  const market = useGetMarketCoins({ range: marketRange }, { query: { refetchInterval: 30_000 } });
  const movementRange = marketRange as GetMarketCoinMovementsParams['range'];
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
    if (!telegramProfileOpen) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    telegramProfileCloseRef.current?.focus();

    const handleProfileKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setTelegramProfileOpen(false);
      } else if (event.key === 'Tab') {
        event.preventDefault();
        telegramProfileCloseRef.current?.focus();
      }
    };
    document.addEventListener('keydown', handleProfileKeyDown);
    return () => {
      document.removeEventListener('keydown', handleProfileKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, [telegramProfileOpen]);

  useEffect(() => {
    if (visitorTracked.current) return;
    visitorTracked.current = true;
    trackVisitor.mutate();
  }, [trackVisitor.mutate]);

  useEffect(() => {
    const flushSettingsBeforeClose = () => {
      if (!settingsInitialized.current) return;
      const snapshot = draftRef.current;
      const threshold = snapshot.changeThresholdsByPeriod[snapshot.changePeriod];
      const fingerprint = settingsValues(snapshot);
      if (
        threshold.fromPct < 0
        || threshold.toPct < 0.1
        || threshold.fromPct > threshold.toPct
        || threshold.toPct > 100
        || fingerprint === settingsValues(savedSettingsRef.current)
        || fingerprint === closeSaveFingerprintRef.current
      ) return;
      closeSaveFingerprintRef.current = fingerprint;
      void updateAlertSettings(settingsInput(snapshot), { keepalive: true }).catch(() => {
        closeSaveFingerprintRef.current = null;
      });
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushSettingsBeforeClose();
    };
    window.addEventListener('pagehide', flushSettingsBeforeClose);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushSettingsBeforeClose);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    if (settings.data) {
      const normalizedSettings = {
        ...settings.data,
        rankLimit: settings.data.rankLimit === 500 ? 1000 : settings.data.rankLimit,
      };
      const hasUnsavedChanges = settingsInitialized.current
        && settingsValues(draftRef.current) !== settingsValues(savedSettingsRef.current);
      savedSettingsRef.current = normalizedSettings;
      if (hasUnsavedChanges) return;
      skipAutoSaveOnce.current = true;
      setDraft(normalizedSettings);
      setRange(normalizedSettings.rankLimit as RankRange);
      setFeedFilter(normalizedSettings.telegramDirection === 'both' ? 'all' : normalizedSettings.telegramDirection);
      setSortPeriod(normalizedSettings.changePeriod);
      if (!settingsInitialized.current) {
        setSortMode(normalizedSettings.changeSortMode);
        settingsInitialized.current = true;
      }
    }
  }, [settings.data]);

  const patch = <K extends keyof AlertSettings>(key: K, value: AlertSettings[K]) => {
    setDraft(current => ({ ...current, [key]: value }));
    setSavedNotice(false);
  };
  const selectChangePeriod = (period: TablePeriod) => {
    setDraft(current => {
      const threshold = current.changeThresholdsByPeriod[period];
      return {
        ...current,
        changePeriod: period,
        changeSortMode: 'gainToLoss',
        changeThresholdFromPct: threshold.fromPct,
        changeThresholdToPct: threshold.toPct,
        watchPrice: threshold.enabled,
      };
    });
    setSortPeriod(period);
    setSortMode('gainToLoss');
    setSavedNotice(false);
  };
  const setPeriodThresholds = (period: TablePeriod, threshold: PeriodThreshold, activateFilter = true) => {
    setDraft(current => ({
      ...current,
      changeThresholdsByPeriod: {
        ...current.changeThresholdsByPeriod,
        [period]: threshold,
      },
      ...(activateFilter ? { changeSortMode: 'gainToLoss' as const } : {}),
      ...(current.changePeriod === period
        ? {
            changeThresholdFromPct: threshold.fromPct,
            changeThresholdToPct: threshold.toPct,
            watchPrice: threshold.enabled,
          }
        : {}),
    }));
    setSavedNotice(false);
    if (activateFilter) setSortMode('gainToLoss');
  };
  const updatePeriodThreshold = (period: TablePeriod, field: keyof PeriodThresholdRange, value: number) => {
    setPeriodThresholds(period, {
      ...draft.changeThresholdsByPeriod[period],
      [field]: value,
    });
  };
  const setCurrentPeriodEnabled = (enabled: boolean) => {
    setDraft(current => ({
      ...current,
      watchPrice: enabled,
      changeThresholdsByPeriod: {
        ...current.changeThresholdsByPeriod,
        [current.changePeriod]: {
          ...current.changeThresholdsByPeriod[current.changePeriod],
          enabled,
        },
      },
    }));
    setSavedNotice(false);
  };
  const persistSettings = (
    telegramAlertsEnabled: boolean,
    showSavedMessage: boolean,
    overrides: Partial<AlertSettings> = {},
    options: { baseSettings?: AlertSettings; preserveDraft?: boolean; autoSave?: boolean } = {},
  ) => {
    const settingsToSave = { ...(options.baseSettings ?? draft), ...overrides };
    setSavedNotice(false);
    updateSettings.mutate({ data: settingsInput({ ...settingsToSave, telegramAlertsEnabled }) }, {
      onSuccess: result => {
        const normalizedSettings = {
          ...result,
          rankLimit: result.rankLimit === 500 ? 1000 : result.rankLimit,
        };
        savedSettingsRef.current = normalizedSettings;
        failedAutoSaveRef.current = null;
        if (options.preserveDraft) {
          const draftStillMatchesSaved = settingsValues(draftRef.current) === settingsValues(settingsToSave);
          if (draftStillMatchesSaved) {
            skipAutoSaveOnce.current = true;
            setDraft(normalizedSettings);
            setRange(normalizedSettings.rankLimit as RankRange);
            setSortPeriod(normalizedSettings.changePeriod);
            setSortMode(normalizedSettings.changeSortMode);
            setFeedFilter(normalizedSettings.telegramDirection === 'both' ? 'all' : normalizedSettings.telegramDirection);
          }
          if (options.autoSave) {
            setAutoSaveState('saved');
            queryClient.setQueryData(getGetAlertSettingsQueryKey(), normalizedSettings);
            void queryClient.invalidateQueries({ queryKey: getGetAlertsDashboardQueryKey() });
            void queryClient.invalidateQueries({ queryKey: getListAlertsQueryKey() });
          }
          return;
        }
        setDraft(normalizedSettings);
        setRange(normalizedSettings.rankLimit as RankRange);
        setFeedFilter(normalizedSettings.telegramDirection === 'both' ? 'all' : normalizedSettings.telegramDirection);
        setSavedNotice(showSavedMessage);
        setAutoSaveState('saved');
        void queryClient.invalidateQueries({ queryKey: getGetAlertSettingsQueryKey() });
        void queryClient.invalidateQueries({ queryKey: getGetAlertsDashboardQueryKey() });
        void queryClient.invalidateQueries({ queryKey: getGetMarketCoinsQueryKey({ range: marketQueryRange(normalizedSettings.rankLimit) }) });
        void queryClient.invalidateQueries({ queryKey: getListAlertsQueryKey() });
        void queryClient.invalidateQueries({ queryKey: getGetTelegramStatusQueryKey() });
      },
      onError: () => {
        if (!options.preserveDraft) return;
        if (options.autoSave) {
          failedAutoSaveRef.current = settingsValues(settingsToSave);
          setAutoSaveState('error');
          return;
        }
        const savedDirection = savedSettingsRef.current.telegramDirection;
        setDraft(current => ({ ...current, telegramDirection: savedDirection }));
        setFeedFilter(savedDirection === 'both' ? 'all' : savedDirection);
      },
    });
  };
  const selectFeedFilter = (nextFilter: 'all' | 'growth' | 'fall') => {
    const telegramDirection = nextFilter === 'all' ? 'both' : nextFilter;
    if (feedFilter === nextFilter) return;
    setFeedFilter(nextFilter);
    patch('telegramDirection', telegramDirection);
    if (!settings.data) return;
    persistSettings(draft.telegramAlertsEnabled, false, { telegramDirection }, {
      baseSettings: draft,
      preserveDraft: true,
    });
  };
  useEffect(() => {
    if (!settings.data || !settingsInitialized.current || updateSettings.isPending) return;
    if (skipAutoSaveOnce.current) {
      skipAutoSaveOnce.current = false;
      return;
    }
    const snapshot = draft;
    const snapshotValues = settingsValues(snapshot);
    const threshold = snapshot.changeThresholdsByPeriod[snapshot.changePeriod];
    if (threshold.fromPct < 0 || threshold.toPct < 0.1 || threshold.fromPct > threshold.toPct || threshold.toPct > 100) {
      setAutoSaveState('pending');
      return;
    }
    if (snapshotValues === settingsValues(savedSettingsRef.current)) {
      setAutoSaveState('saved');
      return;
    }
    if (failedAutoSaveRef.current === snapshotValues) {
      setAutoSaveState('error');
      return;
    }
    setAutoSaveState('pending');
    const timer = window.setTimeout(() => {
      setAutoSaveState('saving');
      persistSettings(snapshot.telegramAlertsEnabled, false, {}, {
        baseSettings: snapshot,
        preserveDraft: true,
        autoSave: true,
      });
    }, 450);
    return () => window.clearTimeout(timer);
    }, [draft, settings.data, updateSettings.isPending]);
  const save = () => {
    failedAutoSaveRef.current = null;
    setSortPeriod(draft.changePeriod);
    persistSettings(draft.telegramAlertsEnabled, true);
  };
  const selectSortMode = (mode: ChangeSortMode) => {
    setSortMode(mode);
    patch('changeSortMode', mode);
  };
  const resetPriceChangeFilter = (period: TablePeriod = draft.changePeriod) => {
    setPeriodThresholds(period, {
      ...draft.changeThresholdsByPeriod[period],
      fromPct: 0,
      toPct: 100,
    }, false);
  };
  const toggleTelegramAlerts = () => {
    if (!connected && !draft.telegramAlertsEnabled) return;
    persistSettings(!draft.telegramAlertsEnabled, false);
  };
  const marketCoins = market.data?.coins ?? [];
  const rangeBounds = getRankRangeBounds(range);
  const tableRankLabel = topRankLimit === null ? rankRangeLabel(range) : `1–${topRankLimit}`;
  const visibleMarketCoins = useMemo(
    () => marketCoins.filter(coin => topRankLimit === null
      ? coin.rank >= rangeBounds.start && coin.rank <= rangeBounds.end
      : coin.rank <= topRankLimit),
    [marketCoins, rangeBounds.end, rangeBounds.start, topRankLimit],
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
  const selectedTableThresholds = draft.changeThresholdsByPeriod[sortPeriod];
  const tableCoins = useMemo(() => {
    if (sortMode === 'marketCap') return visibleMarketCoins;
    return visibleMarketCoins.filter(coin => {
      const change = getChangeForPeriod(coin, sortPeriod, changesByPeriod);
      return change != null
        && Math.abs(change) >= selectedTableThresholds.fromPct
        && Math.abs(change) <= selectedTableThresholds.toPct;
    }).sort((a, b) => {
      const aChange = getChangeForPeriod(a, sortPeriod, changesByPeriod);
      const bChange = getChangeForPeriod(b, sortPeriod, changesByPeriod);
      const aHasChange = typeof aChange === 'number' && Number.isFinite(aChange);
      const bHasChange = typeof bChange === 'number' && Number.isFinite(bChange);
      if (aHasChange !== bHasChange) return aHasChange ? -1 : 1;
      if (!aHasChange || !bHasChange) return a.rank - b.rank;
      return (sortMode === 'gainToLoss' ? bChange - aChange : aChange - bChange) || a.rank - b.rank;
    });
  }, [changesByPeriod, selectedTableThresholds.fromPct, selectedTableThresholds.toPct, sortMode, sortPeriod, visibleMarketCoins]);
  const priceAlerts = useMemo(() => {
    const recent = (alerts.data ?? []).filter(alert => alert.kind === 'price');
    const matching = recent.filter(alert => {
      if (alert.changePeriod !== sortPeriod || alert.changePct == null) return false;
      const magnitude = Math.abs(alert.changePct);
      if (magnitude < selectedTableThresholds.fromPct || magnitude > selectedTableThresholds.toPct) return false;
      return feedFilter === 'all'
        || (feedFilter === 'growth' && alert.changePct > 0)
        || (feedFilter === 'fall' && alert.changePct < 0);
    });
    if (feedFilter !== 'all') {
      matching.sort((a, b) => feedFilter === 'growth'
        ? (b.changePct ?? 0) - (a.changePct ?? 0)
        : (a.changePct ?? 0) - (b.changePct ?? 0));
    }
    return matching.slice(0, 12);
  }, [alerts.data, feedFilter, selectedTableThresholds.fromPct, selectedTableThresholds.toPct, sortPeriod]);
  const dash = dashboard.data;
  const selectedTablePeriod = TABLE_PERIODS.find(period => period.value === sortPeriod) ?? TABLE_PERIODS[0];
  const selectedSettingsThresholds = draft.changeThresholdsByPeriod[draft.changePeriod];
  const invalidThresholdPeriod = TABLE_PERIODS.find(({ value }) => {
    const threshold = draft.changeThresholdsByPeriod[value];
    return threshold.fromPct < 0
      || threshold.fromPct > 100
      || threshold.toPct < 0.1
      || threshold.toPct > 100
      || threshold.fromPct > threshold.toPct;
  });
  const thresholdInvalid = Boolean(invalidThresholdPeriod);
  const telegramToggleDisabled = updateSettings.isPending || !settings.data || (!draft.telegramAlertsEnabled && (!connected || thresholdInvalid));
  const nextSortMode = sortMode === 'marketCap' ? 'gainToLoss' : sortMode === 'gainToLoss' ? 'lossToGain' : 'marketCap';
  const sortActionLabel = sortMode === 'marketCap'
    ? `Сначала рост, затем падение за ${selectedTablePeriod.label}`
    : sortMode === 'gainToLoss'
      ? `Сначала падение, затем рост за ${selectedTablePeriod.label}`
      : 'Вернуться к сортировке по капитализации';
  const telegramProfile = telegram.data?.userProfile;
  const telegramDisplayName = telegramProfile
    ? [telegramProfile.firstName, telegramProfile.lastName].filter(Boolean).join(' ')
    : 'Пользователь Telegram';
  const telegramHandle = telegramProfile?.username
    ? `@${telegramProfile.username}`
    : telegramProfile
      ? 'аккаунт Telegram'
      : 'откройте приложение через Telegram';
  const visitorCountLabel = visitorCount.data?.uniqueIpCount.toLocaleString(language === 'en' ? 'en-US' : 'ru-RU') ?? '—';

  return <LocalizedTree language={language}><div className="page-shell">
    {bubbleMode && <BubbleMode
      language={language}
      coins={marketCoins}
      range={range}
      topRankLimit={topRankLimit}
      marketLoading={market.isLoading}
      period={sortPeriod}
      sortMode={sortMode}
      feedFilter={feedFilter}
      changeThresholdFromPct={selectedTableThresholds.fromPct}
      changeThresholdToPct={selectedTableThresholds.toPct}
      onRangeChange={value => {
        const nextRange = value as RankRange;
        setTopRankLimit(null);
        setRange(nextRange);
        patch('rankLimit', nextRange);
      }}
      onTopRankChange={setTopRankLimit}
      onPeriodChange={selectChangePeriod}
      onFeedFilterChange={selectFeedFilter}
       onThresholdsApply={(fromPct, toPct) => setPeriodThresholds(sortPeriod, {
         ...draft.changeThresholdsByPeriod[sortPeriod],
         fromPct,
         toPct,
       })}
      onClose={() => setBubbleMode(false)}
    />}
    <header className="topbar">
      <div className="brand"><div className="brand-mark"><img src="/cryptobubbl-logo.webp" alt="" /></div><div><div className="brand-name">Binance<span> Bubble</span></div><small>{dashboardTab === "liquidations" ? "BINANCE ЛИКВИДАЦИИ" : "BINANCE СИГНАЛЫ"}</small></div></div>
      <div className="topbar-right">
        <div className="language-switch" role="group" aria-label={language === 'ru' ? 'Язык интерфейса' : 'Interface language'}>
          <Globe size={14} aria-hidden="true" />
          <button
            type="button"
            aria-label={language === 'ru' ? 'Переключить язык на английский' : 'Switch language to Russian'}
            title={language === 'ru' ? 'Переключить на английский' : 'Switch to Russian'}
            onClick={() => setLanguage(language === 'ru' ? 'en' : 'ru')}
            data-testid="button-language-toggle"
          >
            {language.toUpperCase()}
          </button>
        </div>
        <button
          className="unique-ip-counter"
          title="Уникальные IP за всё время. Нажмите, чтобы открыть профиль Telegram."
          aria-label={`Открыть профиль Telegram. Уникальные IP-адреса: ${visitorCountLabel}`}
          aria-haspopup="dialog"
          aria-expanded={telegramProfileOpen}
          type="button"
          onClick={() => setTelegramProfileOpen(true)}
          data-testid="unique-ip-counter"
        >
          <UserRound size={17} aria-hidden="true" />
          <span>{visitorCountLabel}</span>
        </button>
        <button
          ref={telegramProfileButtonRef}
          className="telegram-user-badge"
          title={`${telegramDisplayName}${telegramProfile?.username ? ` · @${telegramProfile.username}` : ''}`}
          aria-label={`Пользователь Telegram: ${telegramDisplayName}${telegramProfile?.username ? `, @${telegramProfile.username}` : ''}`}
          aria-haspopup="dialog"
          aria-expanded={telegramProfileOpen}
          data-testid="telegram-user-profile"
          type="button"
          onClick={() => setTelegramProfileOpen(true)}
        >
          <TelegramAvatar photoUrl={telegramProfile?.photoUrl ?? null} />
        </button>
        <div
          className={`connection-pill ${connected ? 'online' : 'offline'}`}
          data-testid="status-telegram"
          role="status"
          aria-label={connected ? 'Telegram подключён' : 'Telegram не подключён'}
          title={connected ? 'Telegram подключён' : 'Telegram не подключён'}
        >
          <span className="status-dot" />
        </div>
        <span className={`api-health ${health.isError ? 'health-error' : ''}`} title={health.isError ? 'Сервер недоступен' : 'Статус API'}><span />{health.isLoading ? 'связь…' : health.isError ? 'нет связи' : 'система активна'}</span>
      </div>
    </header>
    {telegramProfileOpen && <div
      className="telegram-profile-backdrop"
      data-testid="telegram-profile-backdrop"
      onMouseDown={event => {
        if (event.target === event.currentTarget) setTelegramProfileOpen(false);
      }}
    >
      <section
        className="telegram-profile-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="telegram-profile-title"
        data-testid="telegram-profile-dialog"
      >
        <button
          ref={telegramProfileCloseRef}
          className="telegram-profile-close"
          type="button"
          aria-label="Закрыть профиль"
          onClick={() => setTelegramProfileOpen(false)}
        >
          <X size={21} aria-hidden="true" />
        </button>
        <div className="telegram-profile-summary">
          <TelegramAvatar photoUrl={telegramProfile?.photoUrl ?? null} />
          <div className="telegram-profile-copy">
            <span className="telegram-profile-eyebrow">TELEGRAM</span>
            <h2 id="telegram-profile-title">{telegramDisplayName}</h2>
            <p>{telegramHandle}</p>
          </div>
        </div>
        <div className="telegram-link-heading">
          <h3>Привязки аккаунта</h3>
          <span>{connected ? '1 из 1' : '0 из 1'}</span>
        </div>
        <div className={`telegram-link-card ${connected ? 'is-connected' : 'is-disconnected'}`}>
          <span className="telegram-link-icon"><Send size={24} aria-hidden="true" /></span>
          <div className="telegram-link-copy">
            <strong>Telegram</strong>
            <span>{connected ? '✓ Привязан' : 'Не подключён'}</span>
          </div>
          <span className="telegram-link-check" aria-label={connected ? 'Аккаунт привязан' : 'Аккаунт не привязан'}>
            {connected ? <Check size={20} aria-hidden="true" /> : <CircleAlert size={20} aria-hidden="true" />}
          </span>
        </div>
      </section>
    </div>}
    <main className="main-wrap">
      <nav className="dashboard-tabs" role="tablist" aria-label="Разделы мониторинга">
        <button
          type="button"
          role="tab"
          aria-selected={dashboardTab === 'signals'}
          aria-controls="signals-dashboard"
          className={dashboardTab === 'signals' ? 'active' : ''}
          onClick={() => setDashboardTab('signals')}
          data-testid="tab-signals"
        >
          Сигналы
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={dashboardTab === 'liquidations'}
          aria-controls="liquidations-dashboard"
          className={dashboardTab === 'liquidations' ? 'active' : ''}
          onClick={() => setDashboardTab('liquidations')}
          data-testid="tab-liquidations"
        >
          Ликвидации
        </button>
      </nav>
      {dashboardTab === 'signals' ? <div id="signals-dashboard" role="tabpanel" aria-labelledby="tab-signals">
      <section className="content-grid">
        <div className="market-column">
          <section className="panel market-panel rise-in">
            <div className="section-heading market-heading">
              <div><span className="section-kicker">ОБЗОР АКТИВОВ</span><h2>Рынок</h2><p className="subline">{market.data ? relative(market.data.updatedAt, language) : 'Цены и динамика за 24 часа'}</p></div>
              <div className="market-actions">
                <button className="bubble-mode-launch" type="button" onClick={() => setBubbleMode(true)} data-testid="button-bubble-mode">
                  <span className="bubble-launch-mark" aria-hidden="true"><i /><i /><i /></span>
                  <span>Режим Bubble</span>
                </button>
                <div className={`market-telegram-control${draft.telegramAlertsEnabled ? ' running' : ''}`}>
                  <span className="market-telegram-label"><Send size={11} />Отправка</span>
                  <button
                    className={`switch market-alert-switch${draft.telegramAlertsEnabled ? ' on' : ''}`}
                    type="button"
                    role="switch"
                    aria-checked={draft.telegramAlertsEnabled}
                    disabled={telegramToggleDisabled}
                    aria-label={draft.telegramAlertsEnabled ? 'Остановить отправку сигналов в Telegram' : 'Запустить отправку сигналов в Telegram'}
                    title={!connected && !draft.telegramAlertsEnabled ? 'Подключите Telegram, чтобы включить отправку' : draft.telegramAlertsEnabled ? 'Остановить отправку сигналов в Telegram' : 'Запустить отправку сигналов в Telegram'}
                    data-testid="button-telegram-alerts-toggle"
                    onClick={toggleTelegramAlerts}
                  >
                    <span />
                  </button>
                </div>
              </div>
            </div>
            <div className="rank-info-row">
              <button
                className="rank-info-trigger"
                type="button"
                aria-label="Информация о диапазоне ранга"
                aria-expanded={rankInfoOpen}
                aria-controls="rank-range-info"
                onClick={() => setRankInfoOpen(open => !open)}
                data-testid="button-rank-info"
              >
                i
              </button>
              {rankInfoOpen && (
                <div className="rank-info-card" id="rank-range-info" role="note" aria-label="Ранговые фильтры">
                  <strong>Ранговые фильтры</strong>
                  <strong>Накопительные ТОПы</strong>
                  <p>ТОП-100 — ранги 1–100; ТОП-200 — 1–200; ТОП-300 — 1–300; ТОП-400 — 1–400; ТОП-500 — 1–500.</p>
                  <strong>Диапазоны ранга</strong>
                  <p>Все — весь список; 100 — 1–100; 200 — 101–200; 300 — 201–300; 400 — 301–400; 500+ — 401 и выше. В Bubble те же фильтры.</p>
                </div>
              )}
            </div>
            <div className="top-rank-bar" role="group" aria-label="Накопительный диапазон ранга">
              {TOP_RANK_LIMITS.map(limit => <button key={limit} type="button" className={`top-rank-option${topRankLimit === limit ? ' selected' : ''}`} aria-pressed={topRankLimit === limit} aria-label={`ТОП-${limit}`} onClick={() => setTopRankLimit(current => current === limit ? null : limit)} data-testid={`button-top-rank-${limit}`}>ТОП-{limit}</button>)}
            </div>
            <div className="range-bar"><div className="range-label">РАНГ АКТИВОВ</div><div className="range-options" role="group" aria-label="Диапазон ранга">{RANK_RANGES.map(value => <button key={value} type="button" className={`range-option ${topRankLimit === null && range === value ? 'selected' : ''}`} onClick={() => { setTopRankLimit(null); setRange(value); patch('rankLimit', value); }} data-testid={`button-range-${value}`}>{rankRangeOptionLabel(value)}</button>)}</div><button className={`change-sort-button${sortMode !== 'marketCap' ? ' active' : ''}`} type="button" aria-pressed={sortMode !== 'marketCap'} aria-label={sortActionLabel} title={sortActionLabel} onClick={() => selectSortMode(nextSortMode)} data-testid="button-sort-changes"><TrendingUp size={14} className={sortMode === 'lossToGain' ? 'sort-icon reverse' : 'sort-icon'} /><span>Изменения</span></button></div>
            <div className="table-timeframes" role="group" aria-label="Период изменения для сортировки">
              {TABLE_PERIODS.map(period => <button key={period.value} type="button" className={`table-timeframe${sortPeriod === period.value ? ' selected' : ''}`} aria-pressed={sortPeriod === period.value} title={period.value === '1d' ? '24 часа' : period.label} onClick={() => selectChangePeriod(period.value)} data-testid={`button-table-period-${period.value}`}>{period.label}</button>)}
            </div>
            {market.isError ? <QueryError language={language} text="Не удалось загрузить список активов." retry={() => void market.refetch()} /> : market.isLoading || (sortMode !== 'marketCap' && Boolean(activeMovementQuery?.isLoading)) ? <SkeletonRows language={language} /> : activeMovementQuery?.isError && sortMode !== 'marketCap' ? <QueryError language={language} text="Не удалось загрузить изменения за выбранный период." retry={() => void activeMovementQuery.refetch()} /> : tableCoins.length === 0 ? <EmptyState title={sortMode === 'marketCap' ? 'Активы пока не найдены' : 'Нет активов в выбранном диапазоне'} detail={sortMode === 'marketCap' ? 'Список появится после получения рыночных данных.' : `Нет изменений от ${number(selectedTableThresholds.fromPct, language)}% до ${number(selectedTableThresholds.toPct, language)}% за ${selectedTablePeriod.label}.`} /> :
              <div className="coin-table-wrap" role="region" aria-label={`Таблица активов. Период изменения: ${selectedTablePeriod.label}.`} tabIndex={0}><table className="coin-table"><thead><tr><th>АКТИВ</th><th>ЦЕНА</th><th>{selectedTablePeriod.column}</th><th className="cap-col"><span className="cap-heading-full">КАПИТАЛИЗАЦИЯ</span><span className="cap-heading-short">КАПИТАЛИЗ.</span></th></tr></thead><tbody>{tableCoins.map(coin => <tr key={`${coin.symbol}-${coin.rank}`} data-testid={`market-coin-${coin.symbol}-${coin.rank}`}><td><div className="asset-cell"><span className="rank mono">{coin.rank}</span><CoinMark image={coin.image} symbol={coin.symbol} /><span className="asset-title"><b>{coin.name}</b><small>{coin.symbol}</small></span></div></td><td className="mono price-cell">{currency(coin.priceUsd, false, language)}</td><td><Direction value={getChangeForPeriod(coin, sortPeriod, changesByPeriod)} language={language} /></td><td className="mono cap-cell">{coin.marketCapUsd > 0 ? currency(coin.marketCapUsd, true, language) : '—'}</td></tr>)}</tbody></table></div>}
            <div className="market-foot"><span><span className="live-dot" /> ДАННЫЕ РЫНКА</span><span>{market.data ? `${tableCoins.length} активов · ранг ${tableRankLabel}` : `Ранг ${tableRankLabel}`}</span></div>
          </section>
          <section className="metrics-grid metrics-grid-dashboard rise-in" aria-label="Сводка рынка">
            <Metric icon={<Coins size={16} />} label="Активов в радаре" value={market.data ? number(visibleMarketCoins.length, language) : '—'} extra={`ранг ${tableRankLabel}`} loading={market.isLoading} />
            <Metric icon={<Bell size={16} />} label="Сигналов сегодня" value={dash ? number(dash.alertsToday, language) : '—'} extra="за календарный день UTC" loading={dashboard.isLoading} />
          </section>
          <section className="panel feed-panel rise-in">
            <div className="section-heading feed-heading">
              <div><span className="section-kicker">ПОСЛЕДНИЕ СОБЫТИЯ</span><h2>Сигналы цены</h2></div>
              <div className="feed-heading-side">
                <div className="feed-history-setting">
                  <span className="feed-history-copy"><span>Сохранить историю</span><small>за 24 часа</small></span>
                  <button
                    className={`feed-history-switch${draft.savePriceHistory ? ' on' : ''}`}
                    type="button"
                    role="switch"
                    aria-checked={draft.savePriceHistory}
                    aria-label="Сохранять историю сигналов за 24 часа"
                    title="Сохранять историю сигналов за 24 часа"
                    disabled={!settings.data || updateSettings.isPending}
                    onClick={() => patch('savePriceHistory', !draft.savePriceHistory)}
                    data-testid="toggle-price-history"
                  >
                    <span />
                  </button>
                </div>
                <span className="feed-count mono">{alerts.data ? `${priceAlerts.length.toString().padStart(2, '0')}` : '—'} <small>ЗАПИСЕЙ</small></span>
              </div>
            </div>
            <div className="feed-sort-controls" role="group" aria-label="Фильтр сигналов и направление отправки в Telegram">
              <button className={`feed-sort-button all${feedFilter === 'all' ? ' active' : ''}`} type="button" disabled={!settings.data || updateSettings.isPending} aria-pressed={feedFilter === 'all'} title="Показывать и отправлять в Telegram рост и падение" onClick={() => selectFeedFilter('all')} data-testid="button-feed-all">Все</button>
              <button className={`feed-sort-button growth${feedFilter === 'growth' ? ' active' : ''}`} type="button" disabled={!settings.data || updateSettings.isPending} aria-pressed={feedFilter === 'growth'} title="Показывать и отправлять в Telegram только рост" onClick={() => selectFeedFilter('growth')} data-testid="button-feed-growth"><ArrowUpRight size={15} />Рост</button>
              <button className={`feed-sort-button fall${feedFilter === 'fall' ? ' active' : ''}`} type="button" disabled={!settings.data || updateSettings.isPending} aria-pressed={feedFilter === 'fall'} title="Показывать и отправлять в Telegram только падение" onClick={() => selectFeedFilter('fall')} data-testid="button-feed-fall"><ArrowDownRight size={15} />Падение</button>
            </div>
            <div className="feed-results" role="region" aria-label="Результаты сигналов цены" aria-busy={alerts.isLoading} tabIndex={0}>
              {alerts.isError ? <QueryError language={language} text="Не удалось получить ленту сигналов." retry={() => void alerts.refetch()} /> : alerts.isLoading ? <div className="feed-loading">{Array.from({ length: 3 }, (_, i) => <div className="feed-skeleton" key={i} />)}</div> : priceAlerts.length === 0 ? <EmptyState title={feedFilter === 'all' ? 'Ценовых сигналов пока нет' : feedFilter === 'growth' ? 'Сигналов роста пока нет' : 'Сигналов падения пока нет'} detail={feedFilter === 'all' ? 'Когда рынок пересечёт ваши пороги, отчёт появится здесь и в Telegram.' : 'За выбранный период подходящих сигналов нет.'} /> : <div className="feed-list">{priceAlerts.map(alert => <AlertRow key={alert.id} alert={alert} language={language} />)}</div>}
            </div>
            <div className="feed-footer"><span>Ценовые отчёты доступны в Telegram и приложении</span><Send size={14} /></div>
          </section>
        </div>

        <aside className="settings-column">
          <section className="panel settings-panel rise-in">
            <div className="section-heading"><div><span className="section-kicker">НАСТРОЙКИ</span><h2>Порог сигнала</h2></div></div>
            {settings.isError && <QueryError language={language} text="Настройки не загружены. Можно изменить значения и сохранить." retry={() => void settings.refetch()} />}
            {settings.isLoading ? <div className="settings-skeleton"><i /><i /><i /><i /></div> : <div className="settings-form">
              <div className="field-block"><div className="field-top"><label>Изменение цены</label><span className="field-context">за {TABLE_PERIODS.find(period => period.value === draft.changePeriod)?.label ?? '1 день'}</span></div>
              <div className="table-timeframes settings-timeframes" role="group" aria-label="Период порога сигнала">
                {TABLE_PERIODS.map(period => {
                  const periodEnabled = draft.changeThresholdsByPeriod[period.value].enabled;
                  return <button key={period.value} type="button" className={`table-timeframe${draft.changePeriod === period.value ? ' selected' : ''}`} aria-pressed={draft.changePeriod === period.value} title={period.label} onClick={() => selectChangePeriod(period.value)} data-testid={`button-alert-period-${period.value}`} data-alert-enabled={periodEnabled}>
                    {period.label}<span className={`period-enabled-dot${periodEnabled ? ' is-enabled' : ''}`} aria-hidden="true" />
                  </button>;
                })}
              </div>
              <div className="price-filter-actions"><button className="reset-price-filter" type="button" onClick={() => resetPriceChangeFilter()} title="Сбросить только значения «От» и «До»" data-testid="button-reset-price-filter"><RotateCcw size={12} />Сброс</button></div>
              <div className="threshold-range">
                <label className="threshold-endpoint"><span>От</span><div className="input-shell"><input aria-label="Изменение цены от" type="number" min="0" max="100" step="0.1" value={selectedSettingsThresholds.fromPct} onChange={event => { const input = event.currentTarget; const normalized = withoutLeadingZeros(input.value); if (normalized !== input.value) input.value = normalized; updatePeriodThreshold(draft.changePeriod, 'fromPct', Number(normalized) || 0); }} data-testid="input-price-threshold-from" /><span>%</span></div></label>
                <label className="threshold-endpoint"><span>До</span><div className="input-shell"><input aria-label="Изменение цены до" type="number" min="0.1" max="100" step="0.1" value={selectedSettingsThresholds.toPct} onChange={event => { const input = event.currentTarget; const normalized = withoutLeadingZeros(input.value); if (normalized !== input.value) input.value = normalized; updatePeriodThreshold(draft.changePeriod, 'toPct', Number(normalized) || 0); }} data-testid="input-price-threshold-to" /><span>%</span></div></label>
              </div><p className="field-help">Порог и переключатель настраиваются отдельно для каждого периода</p>{invalidThresholdPeriod && <p className="save-error" role="alert">Проверьте диапазон процентов за период {invalidThresholdPeriod.label}.</p>}</div>
              <div className="rule-separator" />
              <ToggleRow title="Движение цены" detail={`${rankRangeLabel(range)} · ${TABLE_PERIODS.find(period => period.value === draft.changePeriod)?.label ?? '1 день'} · ±${number(selectedSettingsThresholds.fromPct, language)}–${number(selectedSettingsThresholds.toPct, language)}%`} checked={selectedSettingsThresholds.enabled} onChange={setCurrentPeriodEnabled} testId="toggle-price-watch" />
               <button className="save-button" type="button" disabled={updateSettings.isPending || !settings.data || thresholdInvalid} onClick={save} data-testid="button-save-settings">
                 {updateSettings.isPending ? <><span className="button-loader" /> Сохраняем</> : savedNotice ? <><Check size={16} /> Сохранено</> : <>Сохранить правила <ChevronDown size={16} className="save-arrow" /></>}
               </button>
               {updateSettings.isError && <p className="save-error" role="alert">Не удалось сохранить настройки. Проверьте соединение и попробуйте снова.</p>}
               {savedNotice && <p className="save-success" role="status">Настройки обновлены. Сигналы будут приходить по новым правилам.</p>}
                <p className={`settings-updated autosave-${autoSaveState}`} role="status" aria-live="polite">
                  {autoSaveState === 'pending' ? 'Изменения сохраняются…' : autoSaveState === 'saving' ? 'Сохраняем настройки…' : autoSaveState === 'error' ? 'Не удалось сохранить настройки автоматически' : draft.updatedAt ? `Сохранено: ${relative(draft.updatedAt)}` : 'Настройки сохраняются автоматически'}
                </p>
            </div>}
          </section>
        </aside>
      </section>
      {dashboard.isError && <QueryError language={language} text="Не удалось загрузить сводку рынка." retry={() => void dashboard.refetch()} />}
      </div> : <div id="liquidations-dashboard" role="tabpanel" aria-labelledby="tab-liquidations">
        <LiquidationDashboard language={language} />
      </div>}
    </main>
  </div></LocalizedTree>;
}
function Metric({ icon, label, value, extra, loading }: { icon: ReactNode; label: string; value: ReactNode; extra: string; loading: boolean }) {
  return <div className="metric panel" data-testid={`metric-${label}`}><div className="metric-top"><span className="metric-icon">{icon}</span><span>{label}</span></div><div className="metric-value">{loading ? <span className="metric-skeleton" /> : value}</div><div className="metric-extra">{extra}</div></div>;
}
function ToggleRow({ title, detail, checked, onChange, testId }: { title: string; detail: string; checked: boolean; onChange: (value: boolean) => void; testId: string }) {
  return <div className="toggle-row"><div><b>{title}</b><small>{detail}</small></div><button type="button" className={`switch ${checked ? 'on' : ''}`} role="switch" aria-checked={checked} aria-label={title} onClick={() => onChange(!checked)} data-testid={testId}><span /></button></div>;
}
function QueryError({ text, retry, language }: { text: string; retry: () => void; language: AppLanguage }) {
  return <LocalizedTree language={language}><div className="query-error"><CircleAlert size={17} /><span>{text}</span><button type="button" onClick={retry} data-testid="button-retry">Повторить</button></div></LocalizedTree>;
}
function EmptyState({ title, detail }: { title: string; detail: string }) {
  return <div className="empty-state"><div className="empty-glyph"><Activity size={20} /></div><b>{title}</b><p>{detail}</p></div>;
}
function App() {
  return <QueryClientProvider client={queryClient}><AppHome /></QueryClientProvider>;
}
export default App;
