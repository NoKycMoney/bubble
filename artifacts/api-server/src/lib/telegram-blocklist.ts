const blockedTelegramUserIds = new Set([
  "8633986347",
  "7034133345",
]);

export function isTelegramUserBlocked(userId: string | number): boolean {
  return blockedTelegramUserIds.has(String(userId));
}
