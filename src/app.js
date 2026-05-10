import { Hono } from "hono";
import { paymentMiddleware } from "x402-hono";
import { paidCallsCapture, mountPaidCallsAdmin } from "./paid-calls.js";
import { createFacilitatorConfig } from "@coinbase/x402";
import { fetchKrakenAssetPairs, fetchKrakenOHLC, fetchKrakenOrderBook, fetchKrakenServerTime, fetchKrakenTicker } from "./fetcher.js";
import { mcpHandler, mcpInfoHandler } from "./mcp.js";

import agentCard from "./static/.well-known/agent-card.json" with { type: "json" };
import mcpManifest from "./static/.well-known/mcp.json" with { type: "json" };
import aiPlugin from "./static/.well-known/ai-plugin.json" with { type: "json" };
import openapiYaml from "./static/openapi.yaml";
import agentDiscoveryHtml from "./static/agent-discovery.html";

const PAY_TO = process.env.PAY_TO_ADDRESS;
const NETWORK = process.env.X402_NETWORK || "base";
const FACILITATOR_URL = process.env.X402_FACILITATOR_URL;
const CDP_API_KEY_ID = process.env.CDP_API_KEY_ID;
const CDP_API_KEY_SECRET = process.env.CDP_API_KEY_SECRET;

const FACILITATOR =
  CDP_API_KEY_ID && CDP_API_KEY_SECRET
    ? createFacilitatorConfig(CDP_API_KEY_ID, CDP_API_KEY_SECRET)
    : FACILITATOR_URL
    ? { url: FACILITATOR_URL }
    : undefined;

const SERVICE_SLUG = "kraken-mcp";
const PRICE_BY_PATH = {
  "/v1/server_time": 10000,
  "/v1/asset_pairs": 10000,
  "/v1/ticker": 10000,
  "/v1/ohlc": 20000,
  "/v1/order_book": 20000,
};

const app = new Hono();

app.get("/healthz", (c) =>
  c.json({
    ok: true,
    service: "kraken-mcp",
    sources: ["Kraken REST API (public)"],
  })
);

// Discovery surfaces — UNPAID. Mounted before the paywall.
app.get("/.well-known/agent-card.json", (c) => c.json(agentCard));
app.get("/.well-known/mcp.json", (c) => c.json(mcpManifest));
app.get("/.well-known/ai-plugin.json", (c) => c.json(aiPlugin));
app.get("/openapi.yaml", (c) =>
  c.text(openapiYaml, 200, { "content-type": "application/yaml" })
);
app.get("/agent-discovery", (c) => c.html(agentDiscoveryHtml));

// MCP transport — unpaid (catalog discovery).
app.get("/mcp", mcpInfoHandler);
app.post("/mcp", mcpHandler);

app.get("/", (c) =>
  c.json({
    service: "kraken-mcp",
    version: "0.1.0",
    description: "Pay-per-call MCP for Kraken's public REST API (server time, asset pairs, tickers, OHLC candles, order book \u2014 no API key for public endpoints). USDC on Base via x402.",
    source: { name: "Kraken REST API (public)", url: "https://docs.kraken.com/api/docs/category/rest-api/market-data", docs: "https://docs.kraken.com/api/docs/category/rest-api/market-data" },
    endpoints: {
      "POST /v1/server_time": { price: "$0.01", network: NETWORK, source: "Kraken REST API (public)" },
      "POST /v1/asset_pairs": { price: "$0.01", network: NETWORK, source: "Kraken REST API (public)" },
      "POST /v1/ticker": { price: "$0.01", network: NETWORK, source: "Kraken REST API (public)" },
      "POST /v1/ohlc": { price: "$0.02", network: NETWORK, source: "Kraken REST API (public)" },
      "POST /v1/order_book": { price: "$0.02", network: NETWORK, source: "Kraken REST API (public)" }
    },
    pay_to: PAY_TO || null,
    repo: "https://github.com/sebastiancoombs/kraken-mcp",
  })
);

if (PAY_TO) {
  app.use(
    paymentMiddleware(
      PAY_TO,
      {
        "POST /v1/server_time": {
          price: "$0.01",
          network: NETWORK,
          config: {
            description: "Kraken server time (unixtime + RFC1123). Useful for time-skew checks before signing private requests. /0/public/Time. $0.01.",
            discoverable: true,
            inputSchema: {
              bodyType: "json",
              bodyFields: {

              },
            },
          },
        },
        "POST /v1/asset_pairs": {
          price: "$0.01",
          network: NETWORK,
          config: {
            description: "Tradeable asset pairs metadata (base/quote, lot decimals, fees, margin status, ordermin). /0/public/AssetPairs. $0.01.",
            discoverable: true,
            inputSchema: {
              bodyType: "json",
              bodyFields: {
              pair: { type: "string", description: "Comma-separated pair codes (e.g. XBTUSD,ETHUSD); omit for all", example: "XBTUSD,ETHUSD" },
              info: { type: "string", description: "Filter info: info|leverage|fees|margin", example: "info" },
              },
            },
          },
        },
        "POST /v1/ticker": {
          price: "$0.01",
          network: NETWORK,
          config: {
            description: "Real-time ticker (ask/bid/last/volume/vwap/trades/low/high/open) for one or more pairs. /0/public/Ticker. $0.01.",
            discoverable: true,
            inputSchema: {
              bodyType: "json",
              bodyFields: {
              pair: { type: "string", description: "Comma-separated pair codes (e.g. XBTUSD,ETHUSD)", example: "XBTUSD" },
              },
            },
          },
        },
        "POST /v1/ohlc": {
          price: "$0.02",
          network: NETWORK,
          config: {
            description: "OHLC candle series for a pair at a given interval (1,5,15,30,60,240,1440,10080,21600 min). /0/public/OHLC. $0.02.",
            discoverable: true,
            inputSchema: {
              bodyType: "json",
              bodyFields: {
              pair: { type: "string", description: "Single pair code (e.g. XBTUSD)", example: "XBTUSD" },
              interval: { type: "integer", description: "Candle interval in minutes (1,5,15,30,60,240,1440,10080,21600)", example: 60 },
              since: { type: "integer", description: "Return committed OHLC since this id (optional, for incremental)", example: 0 },
              },
            },
          },
        },
        "POST /v1/order_book": {
          price: "$0.02",
          network: NETWORK,
          config: {
            description: "Top-of-book bids+asks snapshot for a pair (default 100 levels each side). /0/public/Depth. $0.02.",
            discoverable: true,
            inputSchema: {
              bodyType: "json",
              bodyFields: {
              pair: { type: "string", description: "Single pair code", example: "XBTUSD" },
              count: { type: "integer", description: "Max levels per side (1\u2013500)", example: 100 },
              },
            },
          },
        },
      },
      FACILITATOR
    )
  );
  app.use(paidCallsCapture({ service: SERVICE_SLUG, priceByPath: PRICE_BY_PATH }));
  console.log(
    `[startup] facilitator=${
      CDP_API_KEY_ID && CDP_API_KEY_SECRET
        ? "coinbase-cdp"
        : FACILITATOR_URL || "x402.org-default"
    }`
  );
} else {
  console.warn("[startup] PAY_TO_ADDRESS not set — running in UNPAID mode.");
}

app.post("/v1/server_time", async (c) => {
  let body;
  try { body = await c.req.json(); } catch { body = {}; }
  const {  } = body || {};
  try {
    const out = await fetchKrakenServerTime({  });
    return c.json(out);
  } catch (err) {
    const status = err.status || 500;
    return c.json({ error: "fetchKrakenServerTime_failed", message: String(err.message || err) }, status);
  }
});

app.post("/v1/asset_pairs", async (c) => {
  let body;
  try { body = await c.req.json(); } catch { body = {}; }
  const { pair, info } = body || {};
  try {
    const out = await fetchKrakenAssetPairs({ pair, info });
    return c.json(out);
  } catch (err) {
    const status = err.status || 500;
    return c.json({ error: "fetchKrakenAssetPairs_failed", message: String(err.message || err) }, status);
  }
});

app.post("/v1/ticker", async (c) => {
  let body;
  try { body = await c.req.json(); } catch { body = {}; }
  const { pair } = body || {};
  try {
    const out = await fetchKrakenTicker({ pair });
    return c.json(out);
  } catch (err) {
    const status = err.status || 500;
    return c.json({ error: "fetchKrakenTicker_failed", message: String(err.message || err) }, status);
  }
});

app.post("/v1/ohlc", async (c) => {
  let body;
  try { body = await c.req.json(); } catch { body = {}; }
  const { pair, interval, since } = body || {};
  try {
    const out = await fetchKrakenOHLC({ pair, interval, since });
    return c.json(out);
  } catch (err) {
    const status = err.status || 500;
    return c.json({ error: "fetchKrakenOHLC_failed", message: String(err.message || err) }, status);
  }
});

app.post("/v1/order_book", async (c) => {
  let body;
  try { body = await c.req.json(); } catch { body = {}; }
  const { pair, count } = body || {};
  try {
    const out = await fetchKrakenOrderBook({ pair, count });
    return c.json(out);
  } catch (err) {
    const status = err.status || 500;
    return c.json({ error: "fetchKrakenOrderBook_failed", message: String(err.message || err) }, status);
  }
});

mountPaidCallsAdmin(app);

export { app };
