// Vercel Serverless Function: Unified Same-Origin Live Market Prices & Global UTC Server Clock
// Solves mobile ISP / regional geo-blocks and clock drift so Desktop, iOS, and Android
// always receive identical real-time spot prices and exact UTC timestamps.

const SYMBOL_TO_PAIR = {
  BTCUSDT: 'BTC/USDT',
  ETHUSDT: 'ETH/USDT',
  SOLUSDT: 'SOL/USDC',
  BNBUSDT: 'BNB/USDT',
  XRPUSDT: 'XRP/USDT',
  ADAUSDT: 'ADA/USDT',
  AVAXUSDT: 'AVAX/USDC',
};

const SYMBOLS_PARAM = encodeURIComponent(JSON.stringify(Object.keys(SYMBOL_TO_PAIR)));
const UPSTREAM_TIMEOUT_MS = 4500;

async function fetchJsonWithTimeout(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'NexaTraders-MarketFeed/1.0' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function parseBinance24hr(data) {
  if (!Array.isArray(data) || data.length === 0) return null;
  const prices = {};
  const meta = {};

  for (const item of data) {
    const pair = SYMBOL_TO_PAIR[item.symbol];
    if (!pair) continue;
    const price = parseFloat(item.lastPrice);
    if (!Number.isFinite(price) || price <= 0) continue;
    const changePct = parseFloat(item.priceChangePercent);
    const high = parseFloat(item.highPrice);
    const low = parseFloat(item.lowPrice);
    prices[pair] = price;
    meta[pair] = {
      changePct: Number.isFinite(changePct) ? changePct : undefined,
      high: Number.isFinite(high) ? high : undefined,
      low: Number.isFinite(low) ? low : undefined,
    };
  }

  return Object.keys(prices).length >= 5 ? { prices, meta } : null;
}

function parseBybitSpot(data) {
  const list = data?.result?.list;
  if (!Array.isArray(list) || list.length === 0) return null;
  const prices = {};
  const meta = {};

  for (const item of list) {
    const pair = SYMBOL_TO_PAIR[item.symbol];
    if (!pair) continue;
    const price = parseFloat(item.lastPrice);
    if (!Number.isFinite(price) || price <= 0) continue;
    const changePcnt = parseFloat(item.price24hPcnt);
    const high = parseFloat(item.highPrice24h);
    const low = parseFloat(item.lowPrice24h);
    prices[pair] = price;
    meta[pair] = {
      changePct: Number.isFinite(changePcnt) ? parseFloat((changePcnt * 100).toFixed(2)) : undefined,
      high: Number.isFinite(high) ? high : undefined,
      low: Number.isFinite(low) ? low : undefined,
    };
  }

  return Object.keys(prices).length >= 5 ? { prices, meta } : null;
}

function parseOkxSpot(data) {
  const list = data?.data;
  if (!Array.isArray(list) || list.length === 0) return null;
  const okxMap = {
    'BTC-USDT': 'BTC/USDT',
    'ETH-USDT': 'ETH/USDT',
    'SOL-USDT': 'SOL/USDC',
    'BNB-USDT': 'BNB/USDT',
    'XRP-USDT': 'XRP/USDT',
    'ADA-USDT': 'ADA/USDT',
    'AVAX-USDT': 'AVAX/USDC',
  };
  const prices = {};
  const meta = {};

  for (const item of list) {
    const pair = okxMap[item.instId];
    if (!pair) continue;
    const price = parseFloat(item.last);
    const open24h = parseFloat(item.open24h);
    if (!Number.isFinite(price) || price <= 0) continue;
    const high = parseFloat(item.high24h);
    const low = parseFloat(item.low24h);
    const changePct =
      Number.isFinite(open24h) && open24h > 0
        ? parseFloat((((price - open24h) / open24h) * 100).toFixed(2))
        : undefined;
    prices[pair] = price;
    meta[pair] = {
      changePct,
      high: Number.isFinite(high) ? high : undefined,
      low: Number.isFinite(low) ? low : undefined,
    };
  }

  return Object.keys(prices).length >= 5 ? { prices, meta } : null;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
  res.setHeader('Cache-Control', 'public, s-maxage=2, stale-while-revalidate=4');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const serverTime = Date.now();

  // 1. Primary: Binance global market-data mirror (not geo-blocked on cloud/mobile)
  const visionData = await fetchJsonWithTimeout(
    `https://data-api.binance.vision/api/v3/ticker/24hr?symbols=${SYMBOLS_PARAM}`
  );
  const parsedVision = parseBinance24hr(visionData);
  if (parsedVision) {
    return res.status(200).json({
      ok: true,
      source: 'binance-vision',
      serverTime,
      ...parsedVision,
    });
  }

  // 2. Fallback 1: Binance primary spot API
  const binanceData = await fetchJsonWithTimeout(
    `https://api.binance.com/api/v3/ticker/24hr?symbols=${SYMBOLS_PARAM}`
  );
  const parsedBinance = parseBinance24hr(binanceData);
  if (parsedBinance) {
    return res.status(200).json({
      ok: true,
      source: 'binance',
      serverTime,
      ...parsedBinance,
    });
  }

  // 3. Fallback 2: OKX public spot tickers
  const okxData = await fetchJsonWithTimeout('https://www.okx.com/api/v5/market/tickers?instType=SPOT');
  const parsedOkx = parseOkxSpot(okxData);
  if (parsedOkx) {
    return res.status(200).json({
      ok: true,
      source: 'okx',
      serverTime,
      ...parsedOkx,
    });
  }

  // 4. Fallback 3: Bybit public spot tickers
  const bybitData = await fetchJsonWithTimeout('https://api.bybit.com/v5/market/tickers?category=spot');
  const parsedBybit = parseBybitSpot(bybitData);
  if (parsedBybit) {
    return res.status(200).json({
      ok: true,
      source: 'bybit',
      serverTime,
      ...parsedBybit,
    });
  }

  return res.status(503).json({
    ok: false,
    serverTime,
    error: 'Upstream market feeds temporarily unavailable',
  });
}
