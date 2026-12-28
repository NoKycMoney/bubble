import sharp from "sharp";
import type { MarketHistoryPeriod } from "./market-data";
import {
  TELEGRAM_CARD_COLORS,
  TELEGRAM_CARD_HEIGHT,
  TELEGRAM_CARD_WIDTH,
} from "./telegram-card-colors";

export interface TelegramSignalImageInput {
  symbol: string;
  futuresSymbol: string;
  rank: number | null;
  priceUsd: number | null;
  changePct: number;
  changePeriod: MarketHistoryPeriod;
  occurredAt: Date;
}

const periodLabels: Record<MarketHistoryPeriod, string> = {
  "15m": "15 мин",
  "1h": "1 ч",
  "4h": "4 ч",
  "1d": "24 ч",
  "1w": "7 дней",
};

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function formatPrice(value: number | null): string {
  if (value === null) return "Цена не указана";
  return `$${value.toLocaleString("en-US", { maximumFractionDigits: 8 })}`;
}

function formatSignalTime(value: Date): string {
  return new Intl.DateTimeFormat("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(value);
}

export async function renderTelegramSignalImage(
  signal: TelegramSignalImageInput,
): Promise<Buffer> {
  const rising = signal.changePct >= 0;
  const colors = TELEGRAM_CARD_COLORS;
  const accent = rising ? colors.rise : colors.fall;
  const iconFill = rising ? colors.riseIcon : colors.fallIcon;
  const pillFill = rising ? colors.risePill : colors.fallPill;
  const period = `за ${periodLabels[signal.changePeriod]}`;
  const symbol = signal.symbol.trim().toUpperCase();
  const futuresSymbol = signal.futuresSymbol.trim().toUpperCase();
  const pairLabel = futuresSymbol && futuresSymbol !== symbol
    ? `<tspan dx="14" fill="${colors.subtle}" font-size="26" font-weight="600">${escapeXml(futuresSymbol)}</tspan>`
    : "";
  const rank = signal.rank === null ? "Ранг: —" : `Ранг: #${signal.rank}`;
  const details = `${rank}   ·   ${formatPrice(signal.priceUsd)}   ·   ${period}`;
  const time = formatSignalTime(signal.occurredAt);
  const changeText = `${rising ? "↑ +" : "↓ −"}${Math.abs(signal.changePct).toFixed(2)}%`;
  const arrowPath = rising
    ? "M73 155 L111 117 L135 141 L177 99 M153 99 H177 V123"
    : "M73 99 L111 137 L135 113 L177 155 M153 155 H177 V131";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${TELEGRAM_CARD_WIDTH}" height="${TELEGRAM_CARD_HEIGHT}" viewBox="0 0 ${TELEGRAM_CARD_WIDTH} ${TELEGRAM_CARD_HEIGHT}">
    <defs>
      <linearGradient id="card" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${colors.cardStart}"/>
        <stop offset="1" stop-color="${colors.cardEnd}"/>
      </linearGradient>
      <clipPath id="titleClip"><rect x="226" y="91" width="615" height="58"/></clipPath>
      <clipPath id="detailsClip"><rect x="226" y="164" width="765" height="42"/></clipPath>
    </defs>
    <rect width="1200" height="270" fill="${colors.canvas}"/>
    <rect x="8" y="8" width="1184" height="254" rx="38" fill="url(#card)" stroke="${colors.cardBorder}" stroke-width="2"/>
    <rect x="8" y="50" width="13" height="170" rx="7" fill="${accent}"/>
    <circle cx="120" cy="135" r="77" fill="${iconFill}"/>
    <path d="${arrowPath}" fill="none" stroke="${colors.text}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
    <text x="226" y="70" fill="${colors.label}" font-family="Arial, Helvetica, sans-serif" font-size="28">Движение цены</text>
    <text x="226" y="137" clip-path="url(#titleClip)" fill="${colors.text}" font-family="Arial, Helvetica, sans-serif" font-size="39" font-weight="700">${escapeXml(symbol)}${pairLabel}</text>
    <text x="226" y="194" clip-path="url(#detailsClip)" fill="${colors.muted}" font-family="Arial, Helvetica, sans-serif" font-size="25">${escapeXml(details)}</text>
    <rect x="867" y="95" width="276" height="68" rx="34" fill="${pillFill}" stroke="${accent}" stroke-opacity=".2" stroke-width="2"/>
    <text x="1005" y="140" text-anchor="middle" fill="${accent}" font-family="Arial, Helvetica, sans-serif" font-size="36" font-weight="700">${escapeXml(changeText)}</text>
    <text x="1143" y="217" text-anchor="end" fill="${colors.subtle}" font-family="Arial, Helvetica, sans-serif" font-size="24">${escapeXml(time)}</text>
  </svg>`;

  return sharp(Buffer.from(svg)).png().toBuffer();
}
