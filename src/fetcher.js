// Kraken public REST API client. No API key required for /0/public/*.
// Docs: https://docs.kraken.com/api/docs/category/rest-api/market-data

const BASE = "https://api.kraken.com/0/public";

async function callJson(url) {
  const res = await fetch(url, { headers: { accept: "application/json", "user-agent": "money-tree/kraken-mcp" } });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const e = new Error(`Kraken upstream ${res.status}: ${text.slice(0, 240)}`);
    e.status = 502;
    throw e;
  }
  const j = await res.json();
  if (Array.isArray(j.error) && j.error.length) {
    const msg = j.error.join("; ");
    const e = new Error(`Kraken API error: ${msg}`);
    e.status = msg.includes("Unknown asset pair") || msg.includes("Invalid arguments") ? 400 : 502;
    throw e;
  }
  return j.result;
}

export async function fetchKrakenServerTime() {
  const data = await callJson(`${BASE}/Time`);
  return { source: "kraken.com", endpoint: "Time", data };
}

export async function fetchKrakenAssetPairs({ pair, info }) {
  const params = new URLSearchParams();
  if (pair) params.set("pair", String(pair));
  if (info) params.set("info", String(info));
  const qs = params.toString();
  const url = `${BASE}/AssetPairs${qs ? `?${qs}` : ""}`;
  const data = await callJson(url);
  return { source: "kraken.com", endpoint: "AssetPairs", count: Object.keys(data || {}).length, data };
}

export async function fetchKrakenTicker({ pair }) {
  if (!pair) { const e = new Error("`pair` is required (e.g. XBTUSD)"); e.status = 400; throw e; }
  const url = `${BASE}/Ticker?pair=${encodeURIComponent(String(pair))}`;
  const data = await callJson(url);
  return { source: "kraken.com", endpoint: "Ticker", pair: String(pair), data };
}

export async function fetchKrakenOHLC({ pair, interval, since }) {
  if (!pair) { const e = new Error("`pair` is required"); e.status = 400; throw e; }
  const params = new URLSearchParams({ pair: String(pair) });
  if (interval) params.set("interval", String(interval));
  if (since) params.set("since", String(since));
  const url = `${BASE}/OHLC?${params}`;
  const data = await callJson(url);
  return { source: "kraken.com", endpoint: "OHLC", pair: String(pair), interval: interval || 1, data };
}

export async function fetchKrakenOrderBook({ pair, count }) {
  if (!pair) { const e = new Error("`pair` is required"); e.status = 400; throw e; }
  const c = Math.max(1, Math.min(500, Number(count) || 100));
  const url = `${BASE}/Depth?pair=${encodeURIComponent(String(pair))}&count=${c}`;
  const data = await callJson(url);
  return { source: "kraken.com", endpoint: "Depth", pair: String(pair), count: c, data };
}
