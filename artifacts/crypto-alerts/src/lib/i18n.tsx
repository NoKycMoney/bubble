import { cloneElement, isValidElement, type ReactNode } from "react";

export type AppLanguage = "ru" | "en";

const translations: Record<string, string> = {
  "Русский": "Russian",
  "Английский": "English",
  "Язык интерфейса": "Interface language",
  "BINANCE СИГНАЛЫ": "BINANCE SIGNALS",
  "BINANCE ЛИКВИДАЦИИ": "BINANCE LIQUIDATIONS",
  "ожидаем данные": "Waiting for data",
  "обновлено в ": "Updated at ",
  "Загрузка рынка": "Loading market data",
  "15 мин": "15 min",
  "1 час": "1 hour",
  "4 часа": "4 hours",
  "1 день": "1 day",
  "7 дней": "7 days",
  "15М": "15M",
  "1Ч": "1H",
  "4Ч": "4H",
  "24Ч": "24H",
  "7Д": "7D",
  "Изменение цены": "Price change",
  "Рост": "Growth",
  "Падение": "Fall",
  "рост": "growth",
  "падение": "fall",
  "Все активы": "All assets",
  "НАКОПИТЕЛЬНЫЙ ТОП": "CUMULATIVE TOP",
  "СТРАНИЦЫ": "PAGES",
  "Информация о диапазоне ранга": "Rank filter information",
  "Ранговые фильтры": "Rank filters",
  "Накопительные ТОПы": "Cumulative TOP filters",
  "Диапазоны ранга": "Rank ranges",
  "ТОП-100 — ранги 1–100; ТОП-200 — 1–200; ТОП-300 — 1–300; ТОП-400 — 1–400; ТОП-500 — 1–500.": "TOP-100 covers ranks 1–100; TOP-200 covers 1–200; TOP-300 covers 1–300; TOP-400 covers 1–400; TOP-500 covers 1–500.",
  "Все — весь список; 100 — 1–100; 200 — 101–200; 300 — 201–300; 400 — 301–400; 500+ — 401 и выше. В Bubble те же фильтры.": "All shows the full list; 100 selects 1–100; 200 selects 101–200; 300 selects 201–300; 400 selects 301–400; 500+ selects 401 and above. Bubble uses the same filters.",
  "Ранг": "Rank",
  "изменение": "change",
  "Ликвидация": "Liquidation",
  "лонгов": "longs",
  "шортов": "shorts",
  "событий": "events",
  "долларах": "USD",
  "Ранг #": "Rank #",
  "Сначала рост, затем падение": "Gainers first, then losers",
  "Сначала падение, затем рост": "Losers first, then gainers",
  " за ": " over ",
  "Вернуться к сортировке по капитализации": "Return to market-cap sort",
  "Пользователь Telegram": "Telegram user",
  "аккаунт Telegram": "Telegram account",
  "откройте приложение через Telegram": "Open the app in Telegram",
  "Уникальные IP за всё время. Нажмите, чтобы открыть профиль Telegram.": "Unique IPs all time. Click to open your Telegram profile.",
  "Открыть профиль Telegram. Уникальные IP-адреса:": "Open Telegram profile. Unique IP addresses:",
  "Telegram подключён": "Telegram connected",
  "Telegram не подключён": "Telegram not connected",
  "Сервер недоступен": "Server unavailable",
  "Статус API": "API status",
  "связь…": "connecting…",
  "нет связи": "offline",
  "система активна": "system online",
  "Закрыть профиль": "Close profile",
  "Привязки аккаунта": "Connected accounts",
  "1 из 1": "1 of 1",
  "0 из 1": "0 of 1",
  "✓ Привязан": "✓ Connected",
  "Не подключён": "Not connected",
  "Аккаунт привязан": "Account connected",
  "Аккаунт не привязан": "Account not connected",
  "Разделы мониторинга": "Monitoring sections",
  "Сигналы": "Signals",
  "Ликвидации": "Liquidations",
  "ОБЗОР АКТИВОВ": "ASSET OVERVIEW",
  "Рынок": "Market",
  "Цены и динамика за 24 часа": "Prices and 24-hour movement",
  "Режим Bubble": "Bubble mode",
  "Остановить отправку сигналов в Telegram": "Stop sending signals to Telegram",
  "Запустить отправку сигналов в Telegram": "Start sending signals to Telegram",
  "Подключите Telegram, чтобы включить отправку": "Connect Telegram to enable sending",
  "Стоп": "Stop",
  "Старт": "Start",
  "РАНГ АКТИВОВ": "ASSET RANK",
  "Диапазон ранга": "Rank range",
  "Изменения": "Changes",
  "Применить": "Apply",
  "Период изменения для сортировки": "Change period for sorting",
  "Изменение за": "Change over",
  "24 часа": "24 hours",
  "Активы пока не найдены": "No assets found yet",
  "Нет активов в выбранном диапазоне": "No assets in the selected range",
  "Список появится после получения рыночных данных.": "The list will appear when market data is available.",
  "Нет изменений от": "No changes from",
  "до": "to",
  "за ": "for ",
  "за выбранный период": "for the selected period",
  "Таблица активов. Период изменения:": "Asset table. Change period:",
  "АКТИВ": "ASSET",
  "ЦЕНА": "PRICE",
  "КАПИТАЛИЗАЦИЯ": "MARKET CAP",
  "КАПИТАЛИЗ.": "MARKET CAP",
  "ДАННЫЕ РЫНКА": "MARKET DATA",
  "активов": "assets",
  "ранг": "rank",
  "ПОСЛЕДНИЕ СОБЫТИЯ": "RECENT EVENTS",
  "Сигналы цены": "Price signals",
  "ЗАПИСЕЙ": "RECORDS",
  "Сохранить историю": "Save history",
  "за 24 часа": "for 24 hours",
  "Сохранять историю сигналов за 24 часа": "Save signal history for 24 hours",
  "Фильтр сигналов и направление отправки в Telegram": "Signal filter and Telegram delivery direction",
  "Показывать и отправлять в Telegram рост и падение": "Show and send both rising and falling signals to Telegram",
  "Показывать и отправлять в Telegram только рост": "Show and send only rising signals to Telegram",
  "Показывать и отправлять в Telegram только падение": "Show and send only falling signals to Telegram",
  "Все": "All",
  "Результаты сигналов цены": "Price signal results",
  "Не удалось загрузить список активов.": "Could not load the asset list.",
  "Не удалось загрузить изменения за выбранный период.": "Could not load changes for the selected period.",
  "Нет изменений": "No change",
  "Список активов пока не": "Asset list not available",
  "Не удалось получить ленту сигналов.": "Could not load the signal feed.",
  "Ценовых сигналов пока нет": "No price signals yet",
  "Сигналов роста пока нет": "No rising signals yet",
  "Сигналов падения пока нет": "No falling signals yet",
  "Когда рынок пересечёт ваши пороги, отчёт появится здесь и в Telegram.": "When the market crosses your thresholds, the alert will appear here and in Telegram.",
  "За выбранный период подходящих сигналов нет.": "There are no matching signals for the selected period.",
  "Ценовые отчёты доступны в Telegram и приложении": "Price reports are available in Telegram and the app",
  "НАСТРОЙКИ": "SETTINGS",
  "Порог сигнала": "Signal threshold",
  "Настройки не загружены. Можно изменить значения и сохранить.": "Settings did not load. You can change the values and save them.",
  "Период порога сигнала": "Signal threshold period",
  "Сбросить только значения «От» и «До»": "Reset only the From and To values",
  "Сброс": "Reset",
  "От": "From",
  "До": "To",
  "Порог и переключатель настраиваются отдельно для каждого периода": "The threshold and toggle are configured separately for each period",
  "Проверьте диапазон процентов за период": "Check the percentage range for",
  "Движение цены": "Price movement",
  "Сохраняем": "Saving",
  "Сохранено": "Saved",
  "Сохранить правила": "Save rules",
  "Не удалось сохранить настройки. Проверьте соединение и попробуйте снова.": "Could not save settings. Check your connection and try again.",
  "Настройки обновлены. Сигналы будут приходить по новым правилам.": "Settings updated. Signals will follow the new rules.",
  "Изменения сохраняются…": "Saving changes…",
  "Сохраняем настройки…": "Saving settings…",
  "Не удалось сохранить настройки автоматически": "Could not save settings automatically",
  "Настройки сохраняются автоматически": "Settings are saved automatically",
  "Сохранено:": "Saved:",
  "Сводка рынка": "Market summary",
  "Активов в радаре": "Assets monitored",
  "Сигналов сегодня": "Signals today",
  "за календарный день UTC": "per UTC calendar day",
  "Активные правила": "Active rules",
  "условия мониторинга": "monitoring conditions",
  "BTC за 24 часа": "BTC in 24 hours",
  "капитализация": "market cap",
  "глобальный рынок": "global market",
  "Не удалось загрузить сводку рынка.": "Could not load the market summary.",
  "Повторить": "Retry",
  "выбранный период": "selected period",
  "Пара для расчёта недоступна": "No trading pair is available for calculations",
  "Нажмите, чтобы открыть график; перетащите для перемещения.": "Tap to open the chart; drag to move.",
  " · цена ": " · price ",
  "Вернуться к карте": "Return to map",
  "К карте": "Map",
  "Выключить Bubble и показать таблицы": "Close Bubble and show tables",
  "Таблица": "Table",
  "Карта рынка": "Market map",
  "Режим карты рынка": "Market map mode",
  "Выбрать диапазон рангов, сейчас": "Select rank range, current",
  "Диапазон активов": "Asset range",
  "ДИАПАЗОН": "RANGE",
  "АКТИВОВ": "ASSETS",
  "Фильтры рынка": "Market filters",
  "Направление изменения": "Change direction",
  "Фильтр сигналов": "Signal filter",
  "Отслеживаются все активы из рейтинга Binance Futures.": "All assets in the Binance Futures ranking are tracked.",
  "Перетаскивайте монеты · нажмите для графика": "Drag coins · tap to open chart",
  "Рассчитываем точные 4 часа…": "Calculating the exact 4-hour change…",
  "Загружаем изменения…": "Loading changes…",
  "Не удалось загрузить период": "Could not load this period",
  "Пока нет активов для карты": "No assets to show on the map",
  "Получаем свечи активных USDT-M perpetual-контрактов Binance.": "Loading candles for active Binance USDT-M perpetual contracts.",
  "Получаем реальные изменения монет за выбранный период.": "Loading actual coin changes for the selected period.",
  "Проверьте соединение и попробуйте ещё раз.": "Check your connection and try again.",
  "Рыночные данные появятся здесь после загрузки.": "Market data will appear here once loaded.",
  "нет данных": "no data",
  "РАЗМЕР · СИЛА ИЗМЕНЕНИЯ": "SIZE · MOVE STRENGTH",
  "Нет данных": "No data",
  "24 Ч": "24H",
  "7 ДН": "7D",
  "Период изменения на карте": "Market map change period",
  "РАНГ #": "RANK #",
  "ЦЕНА · USD": "PRICE · USD",
  "Загружаем реальные свечи…": "Loading live market candles…",
  "Пара недоступна": "Trading pair unavailable",
  "Не удалось загрузить график": "Could not load the chart",
  "Для этого актива нет поддерживаемой торговой пары на источнике данных.": "No supported trading pair for this asset is available from the data source.",
  "История пока недоступна": "History is not available yet",
  "Для выбранного периода нет точек цены.": "There are no price points for the selected period.",
  "данные свечей": "candle data",
  "Период графика": "Chart period",
  "График построен по ценам реальных рыночных свечей. Стоимость может отличаться от агрегированной цены.": "This chart uses real market candle prices. They may differ from the aggregated price.",
  "Ликвидация лонгов · цена": "Long liquidation · price",
  "Ликвидация шортов · цена": "Short liquidation · price",
  "Настройка сигналов о ликвидации": "Liquidation signal settings",
  "Не удалось загрузить настройки ликвидаций.": "Could not load liquidation settings.",
  "Период ликвидаций": "Liquidation period",
  "Какие активы отслеживать": "Assets to track",
  "по рангу капитализации": "by market-cap rank",
  "Диапазон ранга для ликвидаций": "Liquidation rank range",
  "ТОП-": "TOP-",
  "Отслеживаются активы с рангом": "Tracking assets ranked",
  "по капитализации.": "by market cap.",
  "Размер ликвидаций": "Liquidation sizes",
  "По умолчанию: все — $2 000–$10 000 000, крупные — $10 000–$10 000 000, небольшие — $2 000–$10 000.": "Defaults: All — $2,000–$10,000,000; Large — $10,000–$10,000,000; Small — $2,000–$10,000.",
  "Порог «От» не может быть ниже $2 000. Настройте диапазон отдельно для каждой вкладки.": "The From threshold cannot be below $2,000. Set a separate range for each tab.",
  "Для вкладки «Все»: суммы от $2 000 до $10 000 000.": "For All: amounts from $2,000 to $10,000,000.",
  "Для вкладки «Крупные»: суммы от $10 000 до $10 000 000.": "For Large: amounts from $10,000 to $10,000,000.",
  "Для вкладки «Небольшие»: суммы от $2 000 до $10 000.": "For Small: amounts from $2,000 to $10,000.",
  "Настроить диапазон вручную": "Set range manually",
  "От, USD": "From, USD",
  "До, USD": "To, USD",
  "Во всех вкладках «От» должно быть не меньше $2 000, а «До» — выше «От».": "On every tab, From must be at least $2,000 and To must be higher than From.",
  "Автоматически рассчитывать порог для каждой монеты": "Calculate a threshold automatically for each coin",
  "Отправка": "Sending",
  "Ликвидации для отправки": "Liquidations to send",
  "Отметьте один или несколько типов. Для отправки должны быть включены оба переключателя.": "Select one or more types. Both switches must be enabled to send.",
  "Тип отправки в Telegram": "Telegram delivery type",
  "Типы отправки в Telegram": "Telegram delivery types",
  "Выберите тип событий. Отправка работает, когда включены оба переключателя.": "Choose which events to send. Delivery works when both switches are on.",
  "Отправлять ликвидации в Telegram": "Send liquidations to Telegram",
  "Какие ликвидации отправлять в Telegram": "Which liquidations to send to Telegram",
  "Отправлять крупные ликвидации в Telegram": "Send large liquidations to Telegram",
  "Крупные ликвидации отправляются в Telegram, когда включены оба переключателя отправки.": "Large liquidations are sent to Telegram when both delivery switches are on.",
  "Событий": "Events",
  "СОБЫТИЙ": "EVENTS",
  "Фильтр размера ликвидации": "Liquidation size filter",
  "Крупные": "Large",
  "Небольшие": "Small",
  "События ликвидаций": "Liquidation events",
  "Не удалось загрузить ликвидации.": "Could not load liquidations.",
  "Крупных ликвидаций пока нет": "No large liquidations yet",
  "Небольших ликвидаций пока нет": "No small liquidations yet",
  "Ликвидаций за период пока нет": "No liquidations for this period yet",
  "События поступают в реальном времени; история накапливается после запуска мониторинга.": "Events arrive in real time; history builds after monitoring starts.",
  "Подключаемся к потоку Binance Futures. События появятся после подключения.": "Connecting to the Binance Futures stream. Events will appear after connection.",
  "ПОТОК BINANCE ПОДКЛЮЧЁН": "BINANCE STREAM CONNECTED",
  "ПОДКЛЮЧЕНИЕ К BINANCE": "CONNECTING TO BINANCE",
};

const orderedTranslations = Object.entries(translations)
  .filter(([source]) => source.length > 1)
  .sort(([a], [b]) => b.length - a.length);

function preserveWhitespace(original: string, translated: string): string {
  const leading = original.match(/^\s*/)?.[0] ?? "";
  const trailing = original.match(/\s*$/)?.[0] ?? "";
  const end = trailing.length ? original.length - trailing.length : original.length;
  const core = original.slice(leading.length, end);
  return `${leading}${translated}${core === original ? "" : trailing}`;
}

function translateDynamic(text: string): string | undefined {
  let match = text.match(/^Нет изменений от (.+)% до (.+)% за (.+)\.$/);
  if (match) return `No movement from ${match[1]}% to ${match[2]}% over ${match[3]}.`;
  match = text.match(/^Таблица активов\. Период изменения: (.+)\.$/);
  if (match) return `Asset table. Change period: ${match[1]}.`;
  match = text.match(/^Отслеживаются активы с рангом (.+) по капитализации\.$/);
  if (match) {
    return match[1] === "Все активы"
      ? "Tracking all assets by market cap."
      : `Tracking assets ranked ${match[1]} by market cap.`;
  }
  match = text.match(/^Выбрать диапазон рангов, сейчас (.+)$/);
  if (match) return `Select rank range, currently ${translateText("en", match[1])}`;
  match = text.match(/^Карта (\d+) активов$/);
  if (match) return `Map of ${match[1]} assets`;
  match = text.match(/^График цены (.+), (.+)$/);
  if (match) return `Price chart for ${match[1]}, ${match[2]}`;
  match = text.match(/^Сохранено: (.+)$/);
  if (match) return `Saved: ${match[1]}`;
  match = text.match(/^Открыть профиль Telegram\. Уникальные IP-адреса: (.+)$/);
  if (match) return `Open Telegram profile. Unique IP addresses: ${match[1]}`;
  match = text.match(/^Пользователь Telegram: (.+)$/);
  if (match) return `Telegram user: ${match[1]}`;
  match = text.match(/^Ранг (.+)$/);
  if (match) return `Rank ${translateText("en", match[1])}`;
  return undefined;
}

export function translateText(language: AppLanguage, text: string): string {
  if (language === "ru") return text;
  const trimmed = text.trim();
  const dynamic = translateDynamic(trimmed);
  if (dynamic) return preserveWhitespace(text, dynamic);
  const exact = translations[trimmed];
  if (exact) return preserveWhitespace(text, exact);

  return orderedTranslations.reduce((output, [source, target]) => {
    if (/^[\p{L}\p{N}]+$/u.test(source)) {
      const escaped = source.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const pattern = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, "gu");
      return output.replace(pattern, (_match, prefix: string) => `${prefix}${target}`);
    }
    return output.replaceAll(source, target);
  }, text);
}

const TRANSLATABLE_PROPS = new Set([
  "aria-label",
  "alt",
  "detail",
  "extra",
  "label",
  "placeholder",
  "text",
  "title",
]);

function translateNode(node: ReactNode, language: AppLanguage): ReactNode {
  if (typeof node === "string") return translateText(language, node);
  if (Array.isArray(node)) {
    return node.map((child) => translateNode(child, language));
  }
  if (!isValidElement(node)) return node;

  const props = node.props as Record<string, unknown>;
  const nextProps: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(props)) {
    if (key === "children") {
      nextProps.children = translateNode(value as ReactNode, language);
    } else if (typeof value === "string" && TRANSLATABLE_PROPS.has(key)) {
      nextProps[key] = translateText(language, value);
    } else {
      nextProps[key] = value;
    }
  }
  return cloneElement(node, nextProps);
}

export function LocalizedTree({
  language,
  children,
}: {
  language: AppLanguage;
  children: ReactNode;
}) {
  return <>{translateNode(children, language)}</>;
}
