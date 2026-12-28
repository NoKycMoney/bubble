import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  Clock3,
  Send,
} from "lucide-react";
import type {
  LiquidationEvent,
  LiquidationSettings,
} from "@workspace/api-client-react";
import { LocalizedTree, type AppLanguage } from "@/lib/i18n";
import { ALL_ASSETS_RANGE, parseRankInput } from "@/lib/rank-range";
import {
  getGetLiquidationSettingsQueryKey,
  getListLiquidationsQueryKey,
  updateLiquidationSettings,
  useGetMarketCoins,
  useGetLiquidationSettings,
  useListLiquidations,
  useUpdateLiquidationSettings,
} from "@workspace/api-client-react";
const LIQUIDATION_TOPS = [10, 100, 200, 400, 700] as const;

const PERIODS: { value: LiquidationSettings["period"]; label: string }[] = [
  { value: "15m", label: "15 мин" },
  { value: "1h", label: "1 час" },
  { value: "4h", label: "4 часа" },
  { value: "1d", label: "1 день" },
  { value: "1w", label: "7 дней" },
];

type SettingsDraft = Pick<
  LiquidationSettings,
  | "period"
  | "rankFrom"
  | "rankLimit"
  | "manualRangeEnabled"
  | "allRangeFromUsd"
  | "allRangeToUsd"
  | "largeRangeFromUsd"
  | "largeRangeToUsd"
  | "smallRangeFromUsd"
  | "smallRangeToUsd"
  | "watchLiquidations"
  | "deliveryFilters"
>;
type EventFilter = "all" | "large" | "small";
type ThresholdTab = EventFilter;
type RangeFromKey = "allRangeFromUsd" | "largeRangeFromUsd" | "smallRangeFromUsd";
type RangeToKey = "allRangeToUsd" | "largeRangeToUsd" | "smallRangeToUsd";
type RangeInputKey = RangeFromKey | RangeToKey;
type SaveState = "saved" | "pending" | "saving" | "error";

const THRESHOLD_TABS: {
  id: ThresholdTab;
  label: string;
  fromKey: RangeFromKey;
  toKey: RangeToKey;
}[] = [
  { id: "all", label: "Все", fromKey: "allRangeFromUsd", toKey: "allRangeToUsd" },
  { id: "large", label: "Крупные", fromKey: "largeRangeFromUsd", toKey: "largeRangeToUsd" },
  { id: "small", label: "Небольшие", fromKey: "smallRangeFromUsd", toKey: "smallRangeToUsd" },
];

const DEFAULT_SETTINGS: SettingsDraft = {
  period: "1d",
  rankFrom: 1,
  rankLimit: 100,
  manualRangeEnabled: false,
  allRangeFromUsd: 2_000,
  allRangeToUsd: 10_000_000,
  largeRangeFromUsd: 10_000,
  largeRangeToUsd: 10_000_000,
  smallRangeFromUsd: 2_000,
  smallRangeToUsd: 10_000,
  watchLiquidations: false,
  deliveryFilters: ["large"],
};

function withoutLeadingZeros(value: string) {
  return value.replace(/^0+(?=\d)/, "").replace(/^0+(?=\.)/, "0");
}

function settingsDraft(settings: LiquidationSettings): SettingsDraft {
  return {
    period: settings.period,
    rankFrom: settings.rankFrom,
    rankLimit: settings.rankLimit,
    manualRangeEnabled: settings.manualRangeEnabled,
    allRangeFromUsd: settings.allRangeFromUsd,
    allRangeToUsd: settings.allRangeToUsd,
    largeRangeFromUsd: settings.largeRangeFromUsd,
    largeRangeToUsd: settings.largeRangeToUsd,
    smallRangeFromUsd: settings.smallRangeFromUsd,
    smallRangeToUsd: settings.smallRangeToUsd,
    watchLiquidations: settings.watchLiquidations,
    deliveryFilters: settings.deliveryFilters,
  };
}

function rangeInputValues(settings: SettingsDraft): Record<RangeInputKey, string> {
  return {
    allRangeFromUsd: String(settings.allRangeFromUsd),
    allRangeToUsd: String(settings.allRangeToUsd),
    largeRangeFromUsd: String(settings.largeRangeFromUsd),
    largeRangeToUsd: String(settings.largeRangeToUsd),
    smallRangeFromUsd: String(settings.smallRangeFromUsd),
    smallRangeToUsd: String(settings.smallRangeToUsd),
  };
}

function parseRangeAmount(value: string): number | null {
  if (value.trim() === "") return null;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : null;
}

function settingsFingerprint(settings: SettingsDraft): string {
  return JSON.stringify(settings);
}

function usd(value: number, language: AppLanguage): string {
  return new Intl.NumberFormat(language === "en" ? "en-US" : "ru-RU", {
    style: "currency",
    currency: "USD",
    notation: value >= 100_000 ? "compact" : "standard",
    maximumFractionDigits: value < 1 ? 5 : 2,
  }).format(value);
}

function assetPriceUsd(value: number, exactValue: string | null, language: AppLanguage): string {
  if (!exactValue) return usd(value, language);
  const [coefficient, exponentValue] = exactValue.toLowerCase().split("e");
  const fractionLength = coefficient.split(".")[1]?.length ?? 0;
  const fractionDigits = Math.max(
    0,
    Math.min(20, fractionLength - Number(exponentValue ?? 0)),
  );
  return new Intl.NumberFormat(language === "en" ? "en-US" : "ru-RU", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value);
}

function signalTime(value: string, language: AppLanguage): string {
  const time = new Date(value);
  if (Number.isNaN(time.getTime())) return "—";
  return new Intl.DateTimeFormat(language === "en" ? "en-US" : "ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(time);
}

function LiquidationRow({ event, language }: { event: LiquidationEvent; language: AppLanguage }) {
  const isLong = event.side === "long";
  const Icon = isLong ? ArrowDownRight : ArrowUpRight;
  return <LocalizedTree language={language}><article
      className={`liquidation-row ${isLong ? "long-liquidation" : "short-liquidation"}`}
      data-testid={`liquidation-row-${event.id}`}
    >
      <span className="liquidation-icon" aria-hidden="true">
        <Icon size={17} />
      </span>
      <div className="liquidation-main">
        <div className="liquidation-head">
          <strong>
            {event.symbol} <span>{event.name}</span>
          </strong>
          <b className="liquidation-size">{usd(event.notionalUsd, language)}</b>
        </div>
        <p>
          Ликвидация {isLong ? "лонгов" : "шортов"} · цена {assetPriceUsd(event.priceUsd, event.priceUsdExact, language)}
        </p>
        <div className="liquidation-meta">
          <span>Ранг #{event.rank}</span>
          <span className="liquidation-time">
            <Clock3 size={12} />
            {signalTime(event.occurredAt, language)}
          </span>
        </div>
      </div>
    </article></LocalizedTree>;
}

export default function LiquidationDashboard({ language }: { language: AppLanguage }) {
  const queryClient = useQueryClient();
  const marketQuery = useGetMarketCoins(
    { range: 1000 },
    { query: { staleTime: 60_000, refetchInterval: 60_000 } },
  );
  const marketPairCount = Math.max(1, marketQuery.data?.totalPairs ?? 2000);
  const settingsQuery = useGetLiquidationSettings();
  const eventsQuery = useListLiquidations({
    query: {
      enabled: settingsQuery.isSuccess,
      refetchInterval: 30_000,
    },
  });
  const { mutate: saveSettings } = useUpdateLiquidationSettings();
  const [draft, setDraft] = useState<SettingsDraft>(DEFAULT_SETTINGS);
  const [rangeInputs, setRangeInputs] = useState<Record<RangeInputKey, string>>(() => rangeInputValues(DEFAULT_SETTINGS));
  const [rankFromInput, setRankFromInput] = useState(String(DEFAULT_SETTINGS.rankFrom));
  const [rankToInput, setRankToInput] = useState(String(DEFAULT_SETTINGS.rankLimit));
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [eventFilter, setEventFilter] = useState<EventFilter>("all");
  const [thresholdTab, setThresholdTab] = useState<ThresholdTab>("all");
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [savedNotice, setSavedNotice] = useState(false);
  const savedFingerprint = useRef<string | null>(null);
  const saveTimer = useRef<number | null>(null);
  const closeSaveFingerprint = useRef<string | null>(null);
  const rankToInputFocusedRef = useRef(false);
  const draftRef = useRef(draft);
  const manualRangeInvalid = draft.manualRangeEnabled && THRESHOLD_TABS.some((tab) => {
    const from = parseRangeAmount(rangeInputs[tab.fromKey]);
    const to = parseRangeAmount(rangeInputs[tab.toKey]);
    return from === null ||
      from < 0 ||
      to === null ||
      to <= from;
  });
  const activeThreshold = THRESHOLD_TABS.find((tab) => tab.id === thresholdTab)!;
  const activeThresholdName = language === "en"
    ? { all: "All", large: "Large", small: "Small" }[thresholdTab]
    : activeThreshold.label;
  const activeThresholdFromInput = rangeInputs[activeThreshold.fromKey];
  const activeThresholdToInput = rangeInputs[activeThreshold.toKey];
  const activeThresholdFrom = parseRangeAmount(activeThresholdFromInput);
  const activeThresholdTo = parseRangeAmount(activeThresholdToInput);
  const deliveryRangeSummary = draft.deliveryFilters.map((filter) => {
    const tab = THRESHOLD_TABS.find((item) => item.id === filter)!;
    const from = draft.manualRangeEnabled
      ? draft[tab.fromKey]
      : DEFAULT_SETTINGS[tab.fromKey];
    const to = draft.manualRangeEnabled
      ? draft[tab.toKey]
      : DEFAULT_SETTINGS[tab.toKey];
    const label = language === "en"
      ? { all: "All", large: "Large", small: "Small" }[filter]
      : tab.label;
    return `${label} — ${usd(from, language)}–${usd(to, language)}`;
  }).join(" · ");
  const displayRankTo = draft.rankLimit === 2000 ? marketPairCount : draft.rankLimit;
  const parsedRankFrom = parseRankInput(rankFromInput);
  const parsedRankTo = parseRankInput(rankToInput);
  const rankRangeInvalid = parsedRankFrom === null
    || parsedRankTo === null
    || parsedRankFrom < 1
    || parsedRankTo < parsedRankFrom;
  const settingsInvalid = manualRangeInvalid || rankRangeInvalid;
  const settingsInvalidRef = useRef(settingsInvalid);
  draftRef.current = draft;
  settingsInvalidRef.current = settingsInvalid;

  useEffect(() => {
    if (settingsLoaded || !settingsQuery.data) return;
    const initial = settingsDraft(settingsQuery.data);
    setDraft(initial);
    setRangeInputs(rangeInputValues(initial));
    setRankFromInput(String(initial.rankFrom));
    setRankToInput(String(initial.rankLimit === ALL_ASSETS_RANGE ? marketPairCount : initial.rankLimit));
    savedFingerprint.current = settingsFingerprint(initial);
    setSettingsLoaded(true);
  }, [settingsLoaded, settingsQuery.data]);

  useEffect(() => {
    if (draft.rankLimit === ALL_ASSETS_RANGE && !rankToInputFocusedRef.current) {
      setRankToInput(String(marketPairCount));
    }
  }, [draft.rankLimit, marketPairCount]);

  const saveDraftNow = useCallback(() => {
    if (settingsInvalid) return;
    const settingsBeingSaved = draft;
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    setSaveState("saving");
    saveSettings(
      { data: draft },
      {
        onSuccess: (saved) => {
          const normalized = settingsDraft(saved);
          const draftStillMatchesSaved = settingsFingerprint(draftRef.current) === settingsFingerprint(settingsBeingSaved);
          savedFingerprint.current = settingsFingerprint(normalized);
          queryClient.setQueryData(
            getGetLiquidationSettingsQueryKey(),
            saved,
          );
          void queryClient.invalidateQueries({
            queryKey: getListLiquidationsQueryKey(),
          });
          setSaveState(draftStillMatchesSaved ? "saved" : "pending");
          setSavedNotice(draftStillMatchesSaved);
        },
        onError: () => {
          setSaveState("error");
          setSavedNotice(false);
        },
      },
    );
  }, [draft, queryClient, saveSettings, settingsInvalid]);

  useEffect(() => {
    if (!settingsLoaded || !settingsQuery.data || settingsInvalid) return;
    const fingerprint = settingsFingerprint(draft);
    if (fingerprint === savedFingerprint.current) {
      setSaveState("saved");
      setSavedNotice(true);
      return;
    }
    setSaveState("pending");
    const timer = window.setTimeout(() => {
      saveTimer.current = null;
      saveDraftNow();
    }, 450);
    saveTimer.current = timer;
    return () => {
      window.clearTimeout(timer);
      if (saveTimer.current === timer) saveTimer.current = null;
    };
  }, [draft, saveDraftNow, settingsInvalid, settingsLoaded, settingsQuery.data]);

  useEffect(() => {
    const flushSettingsBeforeClose = () => {
      const snapshot = draftRef.current;
      if (
        !settingsLoaded ||
        !settingsQuery.data ||
        settingsInvalidRef.current
      ) return;
      const fingerprint = settingsFingerprint(snapshot);
      if (
        fingerprint === savedFingerprint.current ||
        fingerprint === closeSaveFingerprint.current
      ) return;
      closeSaveFingerprint.current = fingerprint;
      if (saveTimer.current !== null) {
        window.clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      void updateLiquidationSettings(snapshot, { keepalive: true })
        .then((saved) => {
          savedFingerprint.current = settingsFingerprint(settingsDraft(saved));
          queryClient.setQueryData(getGetLiquidationSettingsQueryKey(), saved);
        })
        .catch(() => {
          closeSaveFingerprint.current = null;
        });
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") flushSettingsBeforeClose();
    };
    window.addEventListener("pagehide", flushSettingsBeforeClose);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("pagehide", flushSettingsBeforeClose);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [queryClient, settingsLoaded, settingsQuery.data]);

  const visibleEvents = useMemo(() => {
    const events = eventsQuery.data?.events ?? [];
    return events.filter((event) => {
      if (eventFilter === "large") return event.isLarge;
      if (eventFilter === "small") return event.isSmall;
      return event.isAllRange;
    });
  }, [eventFilter, eventsQuery.data?.events]);

  const updateDraft = <K extends keyof SettingsDraft>(
    key: K,
    value: SettingsDraft[K],
  ) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setSavedNotice(false);
    if (key === "rankFrom") setRankFromInput(String(value));
    if (key === "rankLimit") {
      setRankToInput(String(value === ALL_ASSETS_RANGE ? marketPairCount : value));
    }
  };
  const updateRankRange = (rankFrom: number, rankLimit: number) => {
    setDraft((current) => ({ ...current, rankFrom, rankLimit }));
    setSavedNotice(false);
    setRankFromInput(String(rankFrom));
    setRankToInput(String(rankLimit === ALL_ASSETS_RANGE ? marketPairCount : rankLimit));
  };

  const toggleDeliveryFilter = (filter: EventFilter) => {
    const isSelected = draft.deliveryFilters.includes(filter);
    if (isSelected && draft.deliveryFilters.length === 1) return;
    const deliveryFilters = isSelected
      ? draft.deliveryFilters.filter((item) => item !== filter)
      : [...draft.deliveryFilters, filter];
    updateDraft("deliveryFilters", deliveryFilters);
  };

  const saveStatusText = settingsInvalid
    ? "Проверьте диапазон, чтобы сохранить"
    : saveState === "pending"
    ? "Изменения сохраняются…"
    : saveState === "saving"
      ? "Сохраняем настройки…"
      : saveState === "error"
        ? "Не удалось сохранить настройки"
        : settingsQuery.data?.updatedAt
          ? `Сохранено: ${signalTime(settingsQuery.data.updatedAt, language)}`
          : "Настройки сохраняются автоматически";

  return <LocalizedTree language={language}><div className="liquidations-page">
      <section className="panel liquidation-settings-panel">
        <div className="section-heading">
          <div>
            <span className="section-kicker">НАСТРОЙКИ</span>
            <h2>Настройка сигналов о ликвидации</h2>
          </div>
        </div>

        {settingsQuery.isError && (
          <div className="query-error" role="alert">
            <span>Не удалось загрузить настройки ликвидаций.</span>
            <button type="button" onClick={() => void settingsQuery.refetch()}>
              Повторить
            </button>
          </div>
        )}

        <div className="liquidation-setting-block">
          <div className="liquidation-field-heading">
            <strong>Период ликвидаций</strong>
            <span>за {PERIODS.find((period) => period.value === draft.period)?.label}</span>
          </div>
          <div
            className="liquidation-periods"
            role="group"
            aria-label="Период ликвидаций"
          >
            {PERIODS.map((period) => (
              <button
                key={period.value}
                type="button"
                className={draft.period === period.value ? "selected" : ""}
                aria-pressed={draft.period === period.value}
                onClick={() => updateDraft("period", period.value)}
                data-testid={`button-liquidation-period-${period.value}`}
              >
                {period.label}
              </button>
            ))}
          </div>
        </div>

        <div className="liquidation-setting-block">
          <div className="liquidation-field-heading">
            <strong>Какие активы отслеживать</strong>
            <span>по рангу капитализации</span>
          </div>
          <div
            className="liquidation-ranges"
            role="group"
            aria-label="Диапазон ранга для ликвидаций"
          >
            <button
              type="button"
              className={draft.rankFrom === 1 && draft.rankLimit === 2000 ? "selected" : ""}
              aria-pressed={draft.rankFrom === 1 && draft.rankLimit === 2000}
              disabled={!marketQuery.data?.totalPairs}
              onClick={() => updateRankRange(1, 2000)}
              data-testid="button-liquidation-rank-all"
            >
              Все
            </button>
            {LIQUIDATION_TOPS.map((range) => (
              <button
                key={range}
                type="button"
                className={draft.rankFrom === 1 && draft.rankLimit === range ? "selected" : ""}
                aria-pressed={draft.rankFrom === 1 && draft.rankLimit === range}
                onClick={() => updateRankRange(1, range)}
                data-testid={`button-liquidation-rank-${range}`}
              >
                ТОП-{range}
              </button>
            ))}
          </div>
          <p className="liquidation-setting-help">
            {draft.rankFrom === 1 && draft.rankLimit === ALL_ASSETS_RANGE
              ? `Сейчас выбраны все пары: ранги 1–${displayRankTo} из ${marketPairCount}.`
              : `Сейчас выбраны ранги ${draft.rankFrom}–${displayRankTo} из ${marketPairCount} пар.`}
          </p>
          <div className="rank-range-editor" role="group" aria-label="Диапазон ранга для ликвидаций">
            <label className="rank-range-field" htmlFor="liquidation-rank-from">
              <span>От, ранг</span>
              <input
                id="liquidation-rank-from"
                type="text"
                inputMode="numeric"
                maxLength={4}
                pattern="[0-9]*"
                value={rankFromInput}
                aria-invalid={rankRangeInvalid}
                onChange={(event) => {
                  const text = event.currentTarget.value;
                  setRankFromInput(text);
                  setSavedNotice(false);
                  const value = parseRankInput(text);
                  if (value === null || value < 1) return;
                  updateDraft("rankFrom", value);
                }}
                data-testid="input-liquidation-rank-from"
              />
            </label>
            <label className="rank-range-field" htmlFor="liquidation-rank-to">
              <span>До, ранг</span>
              <input
                id="liquidation-rank-to"
                type="text"
                inputMode="numeric"
                maxLength={4}
                pattern="[0-9]*"
                value={rankToInput}
                aria-invalid={rankRangeInvalid}
                onFocus={() => { rankToInputFocusedRef.current = true; }}
                onBlur={() => { rankToInputFocusedRef.current = false; }}
                onChange={(event) => {
                  const text = event.currentTarget.value;
                  setRankToInput(text);
                  setSavedNotice(false);
                  const value = parseRankInput(text);
                  if (value === null || value < 1) return;
                  updateDraft("rankLimit", value);
                }}
                data-testid="input-liquidation-rank-to"
              />
            </label>
            {rankRangeInvalid && (
              <p className="rank-range-error" role="alert">
                Укажите ранг «От» не выше ранга «До» и в пределах списка.
              </p>
            )}
          </div>
        </div>

        <div className="liquidation-watch-row">
          <div>
            <strong>Размер ликвидаций</strong>
            <p>
              {draft.manualRangeEnabled
                ? "Диапазоны настраиваются отдельно для каждой вкладки; можно указать любую сумму."
                : "По умолчанию: все — $2 000–$10 000 000, крупные — $10 000–$10 000 000, небольшие — $2 000–$10 000."}
            </p>
          </div>
          <button
            type="button"
            className={`switch ${draft.manualRangeEnabled ? "on" : ""}`}
            role="switch"
            aria-checked={draft.manualRangeEnabled}
            aria-label="Настроить диапазон вручную"
            onClick={() => updateDraft("manualRangeEnabled", !draft.manualRangeEnabled)}
            data-testid="toggle-liquidation-manual-range"
          >
            <span />
          </button>
        </div>
        {draft.manualRangeEnabled && (
          <>
            <div
              className="liquidation-kind-filters liquidation-range-tabs"
              role="tablist"
              aria-label="Вкладки порогов ликвидаций"
            >
              {THRESHOLD_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  className={`${tab.id}${thresholdTab === tab.id ? " active" : ""}`}
                  aria-selected={thresholdTab === tab.id}
                  onClick={() => setThresholdTab(tab.id)}
                  data-testid={`button-liquidation-threshold-${tab.id}`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <p className="liquidation-setting-help">
              {language === "en"
                ? `${activeThresholdName} manual range: ${activeThresholdFrom === null ? "—" : usd(activeThresholdFrom, language)}–${activeThresholdTo === null ? "—" : usd(activeThresholdTo, language)}.`
                : `Ручной диапазон «${activeThresholdName}»: от ${activeThresholdFrom === null ? "—" : usd(activeThresholdFrom, language)} до ${activeThresholdTo === null ? "—" : usd(activeThresholdTo, language)}.`}
            </p>
            <div className="liquidation-range-editor">
            <label
              className="liquidation-range-field"
              htmlFor={`liquidation-range-${thresholdTab}-from`}
            >
              <span>От, USD</span>
              <div className="liquidation-amount-input">
                <span>$</span>
                <input
                  id={`liquidation-range-${thresholdTab}-from`}
                  type="number"
                  min={0}
                  max={1_000_000_000_000}
                  step="any"
                  value={activeThresholdFromInput}
                  aria-invalid={manualRangeInvalid}
                  onChange={(event) => {
                    const input = event.currentTarget;
                    const normalized = withoutLeadingZeros(input.value);
                    if (normalized !== input.value) input.value = normalized;
                    setRangeInputs((current) => ({ ...current, [activeThreshold.fromKey]: normalized }));
                    setSavedNotice(false);
                    const amount = parseRangeAmount(normalized);
                    if (amount !== null) updateDraft(activeThreshold.fromKey, amount);
                  }}
                  data-testid={`input-liquidation-range-${thresholdTab}-from`}
                />
              </div>
            </label>
            <label
              className="liquidation-range-field"
              htmlFor={`liquidation-range-${thresholdTab}-to`}
            >
              <span>До, USD</span>
              <div className="liquidation-amount-input">
                <span>$</span>
                <input
                  id={`liquidation-range-${thresholdTab}-to`}
                  type="number"
                  min={activeThresholdFrom ?? 0}
                  max={1_000_000_000_000}
                  step="any"
                  value={activeThresholdToInput}
                  aria-invalid={manualRangeInvalid}
                  onChange={(event) => {
                    const input = event.currentTarget;
                    const normalized = withoutLeadingZeros(input.value);
                    if (normalized !== input.value) input.value = normalized;
                    setRangeInputs((current) => ({ ...current, [activeThreshold.toKey]: normalized }));
                    setSavedNotice(false);
                    const amount = parseRangeAmount(normalized);
                    if (amount !== null) updateDraft(activeThreshold.toKey, amount);
                  }}
                  data-testid={`input-liquidation-range-${thresholdTab}-to`}
                />
              </div>
            </label>
            </div>
            {manualRangeInvalid && (
              <p className="liquidation-range-error" role="alert">
                Во всех вкладках укажите неотрицательную сумму «От» и сумму «До» выше неё.
              </p>
            )}
          </>
        )}

        <div className="liquidation-watch-row">
          <div>
            <div className="liquidation-delivery-heading">
              <Send size={15} aria-hidden="true" />
              <strong>Ликвидации для отправки</strong>
            </div>
            <p>
              Отметьте один или несколько типов. Для отправки должны быть включены оба переключателя.
            </p>
          </div>
          <button
            type="button"
            className={`switch ${draft.watchLiquidations ? "on" : ""}`}
            role="switch"
            aria-checked={draft.watchLiquidations}
            aria-label="Отправлять ликвидации в Telegram"
            onClick={() => updateDraft("watchLiquidations", !draft.watchLiquidations)}
            data-testid="toggle-liquidation-watch"
          >
            <span />
          </button>
        </div>
        <div className="liquidation-delivery-type">
          <span className="liquidation-delivery-label">Тип отправки в Telegram</span>
          <div
            className="liquidation-kind-filters liquidation-delivery-filters"
            role="group"
            aria-label="Типы отправки в Telegram"
            data-testid="liquidation-delivery-filters"
          >
            {THRESHOLD_TABS.map((tab) => {
              const isSelected = draft.deliveryFilters.includes(tab.id);
              return (
                <button
                  key={tab.id}
                  type="button"
                  className={`${tab.id}${isSelected ? " active" : ""}`}
                  role="checkbox"
                  aria-checked={isSelected}
                  onClick={() => toggleDeliveryFilter(tab.id)}
                  data-testid={`button-liquidation-delivery-${tab.id}`}
                >
                  {isSelected && <Check size={14} strokeWidth={2.5} aria-hidden="true" />}
                  {tab.label}
                </button>
              );
            })}
          </div>
          <p className="liquidation-setting-help liquidation-delivery-summary" role="status">
            {language === "en"
              ? `Telegram will send: ${deliveryRangeSummary}. Change these ranges in the matching tabs above.`
              : `Сейчас в Telegram выбрано: ${deliveryRangeSummary}. Измените эти диапазоны в соответствующих вкладках выше.`}
          </p>
        </div>
        <button
          type="button"
          className="save-button liquidation-save-button"
          onClick={saveDraftNow}
          disabled={!settingsLoaded || saveState === "saving" || manualRangeInvalid}
          data-testid="button-save-liquidation-settings"
        >
          {saveState === "saving" ? "Сохраняем…" : savedNotice ? "Сохранено" : "Сохранить правила"}
          {savedNotice ? <Check size={18} aria-hidden="true" /> : <ChevronRight size={18} aria-hidden="true" />}
        </button>
        <p
          className={`liquidation-save-status autosave-${saveState}`}
          role="status"
          aria-live="polite"
        >
          {saveStatusText}
        </p>
      </section>

      <section className="panel liquidation-feed-panel">
        <div className="section-heading feed-heading">
          <div>
            <span className="section-kicker">BINANCE USDⓈ-M FUTURES</span>
            <h2>Ликвидации</h2>
          </div>
          <span className="feed-count mono">
            {(visibleEvents.length).toString().padStart(2, "0")}
            <small> СОБЫТИЙ</small>
          </span>
        </div>
        <div
          className="liquidation-kind-filters"
          role="group"
          aria-label="Фильтр размера ликвидации"
        >
          <button
            type="button"
            className={`all${eventFilter === "all" ? " active" : ""}`}
            aria-pressed={eventFilter === "all"}
            onClick={() => setEventFilter("all")}
            data-testid="button-liquidation-filter-all"
          >
            Все
          </button>
          <button
            type="button"
            className={`large${eventFilter === "large" ? " active" : ""}`}
            aria-pressed={eventFilter === "large"}
            onClick={() => setEventFilter("large")}
            data-testid="button-liquidation-filter-large"
          >
            Крупные
          </button>
          <button
            type="button"
            className={`small${eventFilter === "small" ? " active" : ""}`}
            aria-pressed={eventFilter === "small"}
            onClick={() => setEventFilter("small")}
            data-testid="button-liquidation-filter-small"
          >
            Небольшие
          </button>
        </div>
        <div
          className="liquidation-results"
          role="region"
          aria-label="События ликвидаций"
          aria-busy={eventsQuery.isLoading}
          tabIndex={0}
        >
          {eventsQuery.isError ? (
            <div className="query-error" role="alert">
              <span>Не удалось загрузить ликвидации.</span>
              <button type="button" onClick={() => void eventsQuery.refetch()}>
                Повторить
              </button>
            </div>
          ) : eventsQuery.isLoading ? (
            <div className="feed-loading">
              {Array.from({ length: 4 }, (_, index) => (
                <div className="feed-skeleton" key={index} />
              ))}
            </div>
          ) : visibleEvents.length === 0 ? (
            <div className="empty-state">
              <div className="empty-glyph">
                <Activity size={20} />
              </div>
              <b>
                {eventFilter === "large"
                  ? "Крупных ликвидаций пока нет"
                  : eventFilter === "small"
                    ? "Небольших ликвидаций пока нет"
                    : "Ликвидаций за период пока нет"}
              </b>
              <p>
                {eventsQuery.data?.streamConnected
                  ? "События поступают в реальном времени; история накапливается после запуска мониторинга."
                  : "Подключаемся к потоку Binance Futures. События появятся после подключения."}
              </p>
            </div>
          ) : (
            <div className="liquidation-list">
              {visibleEvents.map((event) => (
                <LiquidationRow key={event.id} event={event} language={language} />
              ))}
            </div>
          )}
        </div>
        <div className="liquidation-feed-footer">
          <span>
            <span
              className={`live-dot ${eventsQuery.data?.streamConnected ? "" : "offline"}`}
            />
            {eventsQuery.data?.streamConnected
              ? "ПОТОК BINANCE ПОДКЛЮЧЁН"
              : "ПОДКЛЮЧЕНИЕ К BINANCE"}
          </span>
          <span>
            {PERIODS.find((period) => period.value === draft.period)?.label} · ранги{" "}
            {draft.rankFrom}–{displayRankTo} из {marketPairCount}
          </span>
        </div>
      </section>
    </div></LocalizedTree>;
}
