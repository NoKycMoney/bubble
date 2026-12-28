import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  getCoinLogo,
  isValidCoinPaprikaId,
} from "./coin-logo.ts";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test("accepts valid CoinPaprika identifiers and rejects URL input", () => {
  assert.equal(isValidCoinPaprikaId("btc-bitcoin"), true);
  assert.equal(isValidCoinPaprikaId("1000shib-shiba-inu"), true);
  assert.equal(isValidCoinPaprikaId("https://example.com/logo.png"), false);
  assert.equal(isValidCoinPaprikaId("../btc-bitcoin"), false);
  assert.equal(isValidCoinPaprikaId("btc"), false);
});

test("fetches a logo from the fixed CDN and reuses the cached image", async () => {
  let fetchCount = 0;
  globalThis.fetch = async (input) => {
    fetchCount += 1;
    assert.equal(
      String(input),
      "https://static.coinpaprika.com/coin/test-proxy-coin/logo.png",
    );
    return new Response(new Uint8Array([137, 80, 78, 71]), {
      status: 200,
      headers: { "content-type": "image/png" },
    });
  };

  const first = await getCoinLogo("test-proxy-coin");
  const second = await getCoinLogo("test-proxy-coin");

  assert.equal(first?.contentType, "image/png");
  assert.deepEqual([...first.data], [137, 80, 78, 71]);
  assert.deepEqual([...second.data], [137, 80, 78, 71]);
  assert.equal(fetchCount, 1);
});

test("rejects non-image responses", async () => {
  globalThis.fetch = async () =>
    new Response("not an image", {
      status: 200,
      headers: { "content-type": "text/html" },
    });

  assert.equal(await getCoinLogo("test-non-image-response"), null);
});
