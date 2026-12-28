import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { getTelegramIdentity } from "./telegram-auth.ts";

const TEST_BOT_TOKEN = "telegram-auth-unit-test-token";

function createSignedInitData(user, botToken = TEST_BOT_TOKEN) {
  const params = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    query_id: "test-query",
    user: JSON.stringify(user),
  });
  const dataCheckString = [...params.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  const secretKey = createHmac("sha256", "WebAppData")
    .update(botToken)
    .digest();
  const hash = createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");
  params.set("hash", hash);
  return params.toString();
}

function createResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
    append() {},
  };
}

function withBotToken(callback) {
  const originalToken = process.env.TELEGRAM_BOT_TOKEN;
  process.env.TELEGRAM_BOT_TOKEN = TEST_BOT_TOKEN;
  try {
    callback();
  } finally {
    if (originalToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = originalToken;
  }
}

test("accepts valid Telegram initData and extracts the Telegram profile", () => {
  withBotToken(() => {
    const initData = createSignedInitData({
      id: 123456789,
      first_name: "Alex",
      last_name: "Example",
      username: "alex_example",
    });
    const req = {
      get: (name) => name.toLowerCase() === "authorization"
        ? `Bearer ${initData}`
        : undefined,
      headers: {},
    };
    const res = createResponse();

    assert.deepEqual(getTelegramIdentity(req, res), {
      userId: "123456789",
      profile: {
        firstName: "Alex",
        lastName: "Example",
        username: "alex_example",
        photoUrl: null,
      },
    });
    assert.equal(res.statusCode, 200);
  });
});

test("rejects Telegram initData after its signed user payload changes", () => {
  withBotToken(() => {
    const params = new URLSearchParams(createSignedInitData({
      id: 123456789,
      first_name: "Alex",
    }));
    params.set("user", JSON.stringify({ id: 987654321, first_name: "Other" }));
    const req = {
      get: (name) => name.toLowerCase() === "authorization"
        ? `Bearer ${params.toString()}`
        : undefined,
      headers: {},
    };
    const res = createResponse();

    assert.equal(getTelegramIdentity(req, res), null);
    assert.equal(res.statusCode, 401);
    assert.equal(res.body?.error, "Данные Telegram не прошли проверку.");
  });
});
