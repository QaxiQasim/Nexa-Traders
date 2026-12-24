export interface LiveArbitrageTrade {
  slot: number;
  id: string;
  executedAt: number;
  pair: string;
  buyEx: string;
  buyPrice: string;
  buyPriceNum: number;
  sellEx: string;
  sellPrice: string;
  sellPriceNum: number;
  spread: string;
  amount: string;
  amountNum: number;
  profit: string;
  profitNum: number;
  status: 'Completed';
  ping: string;
  pingNum: number;
}

export const TRADE_PAIRS = [
  'BTC/USDT',
  'ETH/USDT',
  'SOL/USDC',
  'BNB/USDT',
  'XRP/USDT',
  'ADA/USDT',
  'AVAX/USDC',
] as const;

export const TRADE_EXCHANGES = [
  'Binance',
  'Kraken',
  'OKX',
  'Bybit',
  'Coinbase',
  'MEXC',
  'KuCoin',
  'Bitget',
] as const;

export const FALLBACK_MARKET_PRICES: Record<string, number> = {
  'BTC/USDT': 96450.8,
  'ETH/USDT': 3450.4,
  'SOL/USDC': 198.2,
  'BNB/USDT': 672.6,
  'XRP/USDT': 1.484,
  'ADA/USDT': 0.882,
  'AVAX/USDC': 34.5,
};

// Fixed global UTC launch epoch so the bot runs continuously 24/7 across all sessions/devices
const BOT_EPOCH_MS = Date.UTC(2025, 0, 1, 0, 0, 0);
export const TRADE_INTERVAL_MS = 2000; // 1 trade every ~2s (continuous 24/7 execution)
export const TRADE_BUFFER_SIZE = 500;

// Deterministic fast PRNG (Mulberry32) seeded per slot
function createSlotRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function formatTradePrice(val: number): string {
  if (!val || Number.isNaN(val)) return '$0.00';
  if (val < 1) return `$${val.toFixed(4)}`;
  if (val < 10) return `$${val.toFixed(3)}`;
  return `$${val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function getSlotExecutedAt(slot: number): number {
  const rng = createSlotRng(slot * 2654435761 + 17);
  const jitterMs = Math.floor(rng() * 1400); // Organic sub-2s execution jitter
  return BOT_EPOCH_MS + slot * TRADE_INTERVAL_MS + jitterMs;
}

export function getLatestExecutedSlot(nowMs: number = Date.now()): number {
  const elapsed = Math.max(0, nowMs - BOT_EPOCH_MS);
  let slot = Math.floor(elapsed / TRADE_INTERVAL_MS);
  if (slot < 1) return 1;
  // Never emit a trade whose jittered timestamp is in the future
  if (getSlotExecutedAt(slot) > nowMs) {
    slot = Math.max(1, slot - 1);
  }
  return slot;
}

export function buildTradeForSlot(
  slot: number,
  liveMarketPrices: Record<string, number>,
  latestSlot: number,
  lockedPriceOverride?: number
): LiveArbitrageTrade {
  const rng = createSlotRng(slot * 1597334677 + 3812015801);

  const pair = TRADE_PAIRS[Math.floor(rng() * TRADE_PAIRS.length)];
  const bExIdx = Math.floor(rng() * TRADE_EXCHANGES.length);
  let sExIdx = Math.floor(rng() * TRADE_EXCHANGES.length);
  if (sExIdx === bExIdx) {
    sExIdx = (bExIdx + 1 + Math.floor(rng() * (TRADE_EXCHANGES.length - 1))) % TRADE_EXCHANGES.length;
  }

  const buyEx = TRADE_EXCHANGES[bExIdx];
  const sellEx = TRADE_EXCHANGES[sExIdx];

  const liveBase = liveMarketPrices[pair] || FALLBACK_MARKET_PRICES[pair] || 100;
  const ageSlots = Math.max(0, latestSlot - slot);

  let buyPriceNum: number;
  if (lockedPriceOverride && lockedPriceOverride > 0) {
    buyPriceNum = lockedPriceOverride;
  } else if (ageSlots === 0) {
    buyPriceNum = liveBase;
  } else {
    // Smooth, realistic micro-drift around live price for recent historical slots
    const driftWave =
      Math.sin(slot * 0.09) * 0.0018 +
      Math.cos(slot * 0.023) * 0.0012 -
      Math.min(ageSlots, TRADE_BUFFER_SIZE) * 0.000004;
    const rawHistorical = liveBase * (1 + driftWave);
    const decimals = pair.startsWith('XRP') || pair.startsWith('ADA') ? 4 : 2;
    buyPriceNum = parseFloat(rawHistorical.toFixed(decimals));
  }

  // Exact mathematical price difference per coin
  let diff = 0.01;
  if (pair.startsWith('XRP') || pair.startsWith('ADA')) {
    diff = parseFloat((0.005 + rng() * 0.015).toFixed(3));
  } else if (pair.startsWith('AVAX')) {
    diff = parseFloat((0.04 + rng() * 0.16).toFixed(2));
  } else if (pair.startsWith('SOL') || pair.startsWith('BNB')) {
    diff = parseFloat((0.15 + rng() * 0.45).toFixed(2));
  } else if (pair.startsWith('ETH')) {
    diff = parseFloat((0.5 + rng() * 1.5).toFixed(2));
  } else if (pair.startsWith('BTC')) {
    diff = parseFloat((1.2 + rng() * 3.8).toFixed(2));
  }

  const sellPriceNum = buyPriceNum + diff;
  const spreadPct = buyPriceNum > 0 ? parseFloat(((diff / buyPriceNum) * 100).toFixed(2)) : 0.05;
  const profitNum = diff;
  const amountNum = Math.floor(400 + rng() * 800);
  const pingNum = parseFloat((8 + rng() * 10).toFixed(1));
  const executedAt = getSlotExecutedAt(slot);

  return {
    slot,
    id: `NT-${100000 + slot}`,
    executedAt,
    pair,
    buyEx,
    buyPrice: formatTradePrice(buyPriceNum),
    buyPriceNum,
    sellEx,
    sellPrice: formatTradePrice(sellPriceNum),
    sellPriceNum,
    spread: `+${spreadPct.toFixed(2)}%`,
    amount: `$${amountNum.toLocaleString()}.00`,
    amountNum,
    profit: `+$${profitNum.toFixed(2)}`,
    profitNum,
    status: 'Completed',
    ping: `${pingNum.toFixed(1)}ms`,
    pingNum,
  };
}

export function buildContinuousTradeWindow(
  nowMs: number,
  liveMarketPrices: Record<string, number>,
  count: number = TRADE_BUFFER_SIZE
): LiveArbitrageTrade[] {
  const latestSlot = getLatestExecutedSlot(nowMs);
  const trades: LiveArbitrageTrade[] = [];
  for (let i = 0; i < count; i++) {
    const slot = latestSlot - i;
    if (slot < 1) break;
    trades.push(buildTradeForSlot(slot, liveMarketPrices, latestSlot));
  }
  return trades;
}

export function formatRelativeTime(executedAt: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - executedAt) / 1000));
  if (diffSec < 3) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

const UTC_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export function formatClockTime(executedAt: number): string {
  const d = new Date(executedAt);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss} UTC`;
}

export function formatFullDateTime(executedAt: number): string {
  const d = new Date(executedAt);
  const mon = UTC_MONTHS[d.getUTCMonth()];
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return `${mon} ${dd}, ${yyyy}, ${hh}:${mm}:${ss} UTC`;
}

export function computeContinuousKpis(trades: LiveArbitrageTrade[], nowMs: number) {
  const latestSlot = trades[0]?.slot ?? getLatestExecutedSlot(nowMs);
  // Smooth continuous 24h rolling baseline anchored to UTC clock so reloads never reset stats
  const dayPhase = ((nowMs % 86400000) / 86400000); // 0..1 across current UTC day
  const rollingVolBase = 142890420 + Math.sin(dayPhase * Math.PI * 2) * 3200000 + (latestSlot % 43200) * 142.35;
  const rollingProfitBase = 4180 + Math.sin(dayPhase * Math.PI * 2 + 0.7) * 420 + (latestSlot % 43200) * 0.048;

  let streamVol = 0;
  let streamProfit = 0;
  let totalPing = 0;

  for (const t of trades) {
    streamVol += t.amountNum;
    streamProfit += t.profitNum;
    totalPing += t.pingNum;
  }

  const avgLatency = trades.length ? (totalPing / trades.length).toFixed(1) : '12.4';
  const activeExecutions = 1824 + Math.round(Math.sin(latestSlot * 0.17) * 38 + Math.cos(latestSlot * 0.07) * 19);

  return {
    volume: rollingVolBase + streamVol,
    profit: rollingProfitBase + streamProfit,
    avgLatency,
    activeExecutions,
  };
}

