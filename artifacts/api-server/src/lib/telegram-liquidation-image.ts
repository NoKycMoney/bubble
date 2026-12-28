import sharp from "sharp";
import {
  TELEGRAM_CARD_COLORS,
  TELEGRAM_CARD_WIDTH,
  TELEGRAM_LIQUIDATION_CARD_HEIGHT,
} from "./telegram-card-colors";

export interface TelegramLiquidationImageInput {
  symbol: string;
  pair: string;
  turnoverRank24h: number | null;
  side: "long" | "short";
  priceUsd: number;
  priceUsdExact: string;
  notionalUsd: number;
  occurredAt: Date;
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function formatUsd(value: number): string {
  return `$${new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 2,
  }).format(value)}`;
}

function formatExactPrice(value: number, exactValue: string): string {
  const source = Number.isFinite(Number(exactValue)) && Number(exactValue) > 0
    ? exactValue
    : Math.abs(value).toString();
  const [coefficient, exponentValue] = source.toLowerCase().split("e");
  const fractionLength = coefficient.split(".")[1]?.length ?? 0;
  const fractionDigits = Math.max(
    0,
    Math.min(20, fractionLength - Number(exponentValue ?? 0)),
  );
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value);
}

function formatUtcTime(value: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZone: "UTC",
  }).format(value);
}

export async function renderTelegramLiquidationImage(
  event: TelegramLiquidationImageInput,
): Promise<Buffer> {
  const isShort = event.side === "short";
  const colors = TELEGRAM_CARD_COLORS;
  const accent = isShort ? colors.rise : colors.fall;
  const amount = formatUsd(event.notionalUsd);
  const price = formatExactPrice(event.priceUsd, event.priceUsdExact);
  const side = isShort ? "ШОРТА" : "ЛОНГА";
  const orderSide = isShort ? "BUY" : "SELL";
  const symbol = event.symbol.toUpperCase();
  const pair = event.pair.toUpperCase();
  const pairLabel = pair !== symbol
    ? `<tspan dx="12" fill="${colors.subtle}" font-size="22" font-weight="600">${escapeXml(pair)}</tspan>`
    : "";
  const orderSideLabel = `<tspan dx="12" fill="${colors.text}" font-size="36" font-weight="700">· ${escapeXml(orderSide)}</tspan>`;
  const title = `ЛИКВИДАЦИЯ ${side}`;
  const time = formatUtcTime(event.occurredAt);
  const amountFontSize = Math.max(36, Math.min(50, Math.floor(740 / Math.max(amount.length, 1))));
  const priceFontSize = Math.max(20, Math.min(36, Math.floor(440 / Math.max(price.length, 1))));

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${TELEGRAM_CARD_WIDTH}" height="${TELEGRAM_LIQUIDATION_CARD_HEIGHT}" viewBox="0 0 ${TELEGRAM_CARD_WIDTH} ${TELEGRAM_LIQUIDATION_CARD_HEIGHT}">
    <defs>
      <linearGradient id="card" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${colors.cardStart}"/>
        <stop offset="1" stop-color="${colors.cardEnd}"/>
      </linearGradient>
      <clipPath id="titleClip"><rect x="84" y="42" width="1050" height="55"/></clipPath>
      <clipPath id="assetClip"><rect x="84" y="104" width="1010" height="48"/></clipPath>
      <clipPath id="amountClip"><rect x="84" y="211" width="1040" height="62"/></clipPath>
      <clipPath id="priceClip"><rect x="84" y="368" width="340" height="46"/></clipPath>
    </defs>
    <rect width="${TELEGRAM_CARD_WIDTH}" height="${TELEGRAM_LIQUIDATION_CARD_HEIGHT}" fill="${colors.canvas}"/>
    <rect x="8" y="8" width="1184" height="434" rx="38" fill="url(#card)" stroke="${colors.cardBorder}" stroke-width="2"/>
    <rect x="24" y="24" width="1152" height="402" rx="29" fill="none" stroke="${colors.innerBorder}" stroke-width="2"/>
    <rect x="42" y="34" width="11" height="380" rx="6" fill="${accent}"/>
    <text x="84" y="82" clip-path="url(#titleClip)" fill="${accent}" font-family="Arial, Helvetica, sans-serif" font-size="42" font-weight="800" letter-spacing="1.5">${escapeXml(title)}</text>
    <text x="84" y="140" clip-path="url(#assetClip)" fill="${colors.text}" font-family="Arial, Helvetica, sans-serif" font-size="41" font-weight="700">${escapeXml(symbol)}${pairLabel}${orderSideLabel}</text>
    <text x="84" y="206" fill="${colors.subtle}" font-family="Arial, Helvetica, sans-serif" font-size="17" letter-spacing="2.5">РАЗМЕР ЛИКВИДАЦИИ</text>
    <text x="84" y="270" clip-path="url(#amountClip)" fill="${accent}" font-family="Arial, Helvetica, sans-serif" font-size="${amountFontSize}" font-weight="800">${escapeXml(amount)}</text>
    <line x1="84" y1="297" x2="1116" y2="297" stroke="${colors.divider}" stroke-width="2"/>
    <text x="84" y="342" fill="${colors.subtle}" font-family="Arial, Helvetica, sans-serif" font-size="18" letter-spacing="3">ЦЕНА</text>
    <text x="492" y="342" fill="${colors.subtle}" font-family="Arial, Helvetica, sans-serif" font-size="18" letter-spacing="3">ВРЕМЯ UTC</text>
    <text x="826" y="342" fill="${colors.subtle}" font-family="Arial, Helvetica, sans-serif" font-size="15" letter-spacing="1.5">РАНГ ОБОРОТА 24Ч</text>
    <text x="84" y="407" clip-path="url(#priceClip)" fill="${colors.text}" font-family="Arial, Helvetica, sans-serif" font-size="${priceFontSize}" font-weight="700">${escapeXml(price)}</text>
    <text x="492" y="407" fill="${colors.text}" font-family="Arial, Helvetica, sans-serif" font-size="${priceFontSize}" font-weight="700">${escapeXml(time)}</text>
    <text x="826" y="407" fill="${accent}" font-family="Arial, Helvetica, sans-serif" font-size="${priceFontSize}" font-weight="800">${event.turnoverRank24h === null ? "—" : `#${event.turnoverRank24h}`}</text>
  </svg>`;

  return sharp(Buffer.from(svg)).png().toBuffer();
}
