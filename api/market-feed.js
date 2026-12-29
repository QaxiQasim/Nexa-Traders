// Vercel Serverless Function: Unified Same-Origin Live Market Prices & Global UTC Server Clock
// Guarantees Desktop, iOS, and Android mobile networks always receive identical real-time spot prices,
// 24h metrics, and exact UTC server timestamps regardless of mobile carrier / regional Binance blocks.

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

function addPairAliases(prices, meta) {
  if (prices['SOL/USDC'] && !prices['SOL/USDT']) {
    prices['SOL/USDT'] = prices['SOL/USDC'];
    if (meta['SOL/USDC']) meta['SOL/USDT'] = meta['SOL/USDC'];
  }
  if (prices['AVAX/USDC'] && !prices['AVAX/USDT']) {
    prices['AVAX/USDT'] = prices['AVAX/USDC'];
    if (meta['AVAX/USDC']) meta['AVAX/USDT'] = meta['AVAX/USDC'];
  }
  return { prices, meta };
}

async function fetchJsonWithTimeout(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'NexaTraders-MarketFeed/2.0' },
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

  return Object.keys(prices).length >= 5 ? addPairAliases(prices, meta) : null;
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

  return Object.keys(prices).length >= 5 ? addPairAliases(prices, meta) : null;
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

  return Object.keys(prices).length >= 5 ? addPairAliases(prices, meta) : null;
}

function parseKrakenSpot(data) {
  const result = data?.result;
  if (!result || typeof result !== 'object') return null;
  const krakenMap = {
    XXBTZUSD: 'BTC/USDT',
    XETHZUSD: 'ETH/USDT',
    SOLUSD: 'SOL/USDC',
    BNBUSD: 'BNB/USDT',
    XXRPZUSD: 'XRP/USDT',
    ADAUSD: 'ADA/USDT',
    AVAXUSD: 'AVAX/USDC',
  };
  const prices = {};
  const meta = {};

  for (const [kKey, pair] of Object.entries(krakenMap)) {
    const item = result[kKey];
    if (!item) continue;
    const price = parseFloat(item.c?.[0]);
    const open = parseFloat(item.o);
    const high = parseFloat(item.h?.[1]);
    const low = parseFloat(item.l?.[1]);
    if (!Number.isFinite(price) || price <= 0) continue;
    const changePct =
      Number.isFinite(open) && open > 0
        ? parseFloat((((price - open) / open) * 100).toFixed(2))
        : undefined;
    prices[pair] = price;
    meta[pair] = {
      changePct,
      high: Number.isFinite(high) ? high : undefined,
      low: Number.isFinite(low) ? low : undefined,
    };
  }

  return Object.keys(prices).length >= 5 ? addPairAliases(prices, meta) : null;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
  // Browser never caches locally (max-age=0); Vercel CDN serves all desktop & mobile devices the exact same 2s fresh tick
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=2, stale-while-revalidate=3');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const serverTime = Date.now();

  // 1. Primary: Binance global market-data CDN mirror (not geo-blocked on cloud/mobile)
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

  // 2. Fallback 1: OKX public spot tickers (global cloud-friendly)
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

  // 3. Fallback 2: Kraken public spot tickers (US/EU/global cloud-friendly)
  const krakenData = await fetchJsonWithTimeout(
    'https://api.kraken.com/0/public/Ticker?pair=XBTUSD,ETHUSD,SOLUSD,BNBUSD,XRPUSD,ADAUSD,AVAXUSD'
  );
  const parsedKraken = parseKrakenSpot(krakenData);
  if (parsedKraken) {
    return res.status(200).json({
      ok: true,
      source: 'kraken',
      serverTime,
      ...parsedKraken,
    });
  }

  // 4. Fallback 3: Binance primary spot API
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

  // 5. Fallback 4: Bybit public spot tickers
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
