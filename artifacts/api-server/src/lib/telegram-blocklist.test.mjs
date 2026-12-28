import assert from "node:assert/strict";
import test from "node:test";
import { isTelegramUserBlocked } from "./telegram-blocklist.ts";

test("blocks the requested Telegram accounts", () => {
  assert.equal(isTelegramUserBlocked("8633986347"), true);
  assert.equal(isTelegramUserBlocked(7034133345), true);
});

test("does not block other Telegram accounts", () => {
  assert.equal(isTelegramUserBlocked("8819904983"), false);
  assert.equal(isTelegramUserBlocked("123456789"), false);
});
