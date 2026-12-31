import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AnimatePresence, motion, type Variants } from 'framer-motion';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  BrainCircuit,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Copy,
  Cpu,
  Crown,
  Eye,
  EyeOff,
  FileCheck2,
  Gem,
  Globe2,
  Instagram,
  Layers,
  Linkedin,
  LockKeyhole,
  Mail,
  Menu,
  MessageCircle,
  Network,
  Play,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Twitter,
  Users,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { Link, Route, Switch, Router as WouterRouter, useLocation } from 'wouter';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { faqs, packages } from '@/data/content';
import NotFound from '@/pages/not-found';
import AboutPage from '@/pages/AboutPage';
import { UserDashboard } from '@/components/UserDashboard';
import { checkUserAccountExists, fetchProfileByReferralCode } from '@/lib/supabase';
import {
  completePasswordReset,
  establishServerOtpSession,
  generateOtpCode,
  sendOtpEmail,
  verifyLoginCredentials,
  verifyResetPasswordOtp,
} from '@/lib/otpService';
import { AdminLoginPage } from '@/components/admin/AdminLoginPage';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { SeoHead } from '@/components/SeoHead';
import {
  buildContinuousTradeWindow,
  buildTradeForSlot,
  FALLBACK_MARKET_PRICES,
  formatClockTime,
  formatFullDateTime,
  formatRelativeTime,
  formatTradePrice,
  getLatestExecutedSlot,
  TRADE_BUFFER_SIZE,
  type LiveArbitrageTrade,
} from '@/lib/liveTradesEngine';
import { useLiveMarketFeed } from '@/lib/liveMarketStore';

const queryClient = new QueryClient();

const reveal: Variants = {
  hidden: { opacity: 0, y: 22 },
  show: { opacity: 1, y: 0, transition: { duration: 0.65, ease: [0.22, 1, 0.36, 1] as const } },
};
const stagger: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.08 } } };

function Reveal({ children, className = '', delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  return <motion.div initial="hidden" whileInView="show" viewport={{ once: true, margin: '-60px' }} variants={reveal} transition={{ delay }} className={className}>{children}</motion.div>;
}

function Logo({ compact = false, className = '' }: { compact?: boolean; className?: string }) {
  return (
    <Link href="/" className={`inline-flex items-center shrink-0 transition-opacity hover:opacity-95 ${className}`} data-testid="link-logo">
      <img
        src="/logo.png?v=4"
        alt="Nexa Trades Logo"
        className={compact ? 'h-9 sm:h-10 w-auto max-w-[165px] object-contain' : 'h-9 sm:h-11 w-auto max-w-[155px] sm:max-w-[190px] object-contain'}
      />
    </Link>
  );
}

function ButtonLink({ href, children, variant = 'primary', className = '', onClick }: { href: string; children: ReactNode; variant?: 'primary' | 'outline' | 'ghost'; className?: string; onClick?: () => void }) {
  const styles = variant === 'primary'
    ? 'bg-[#F7A600] text-[#0D0E10] hover:bg-[#FFB800] font-sans'
    : variant === 'outline'
      ? 'border border-[#F7A600] bg-transparent text-[#F7A600] hover:bg-[#F7A600]/10 hover:border-[#FFB800] font-sans'
      : 'text-[#A6A8B0] hover:bg-[#24262B] hover:text-white font-sans';
  return <Link href={href} onClick={onClick} className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-all duration-200 ${styles} ${className}`} data-testid={`link-${href.replace(/\W/g, '')}`}>{children}</Link>;
}

function SectionHeading({ eyebrow, title, copy, align = 'left' }: { eyebrow?: string; title: string; copy?: string; align?: 'left' | 'center' }) {
  return (
    <div className={`max-w-2xl ${align === 'center' ? 'mx-auto text-center' : ''}`}>
      {eyebrow && <div className={`mb-2.5 sm:mb-3.5 flex items-center gap-2 font-sans text-[11px] sm:text-xs font-semibold uppercase tracking-[0.15em] text-primary ${align === 'center' ? 'justify-center' : ''}`}><span className="h-px w-5 sm:w-6 bg-primary/70" />{eyebrow}</div>}
      <h2 className="font-display text-balance text-[1.65rem] font-bold leading-[1.15] tracking-[-0.035em] text-foreground sm:text-4xl lg:text-5xl">{title}</h2>
      {copy && <p className="mt-3 sm:mt-4 text-sm sm:text-base lg:text-lg leading-relaxed text-muted-foreground/90">{copy}</p>}
    </div>
  );
}

function Navbar() {
  const [location] = useLocation();
  const [open, setOpen] = useState(false);
  const [user, setUser] = useState<{ name: string; email: string } | null>(null);

  useEffect(() => {
    const checkAuth = () => {
      const email = localStorage.getItem('nexa_user_email');
      const name = localStorage.getItem('nexa_user_name');
      if (email) {
        setUser({ name: name || 'Trader', email });
      } else {
        setUser(null);
      }
    };
    checkAuth();
    window.addEventListener('storage', checkAuth);
    return () => window.removeEventListener('storage', checkAuth);
  }, [location]);

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {}
    localStorage.removeItem('nexa_auth_user');
    localStorage.removeItem('nexa_user_name');
    localStorage.removeItem('nexa_user_email');
    setUser(null);
    setOpen(false);
    window.location.href = '/login';
  };

  const nav = [['/trades', 'Arbitrage Live Trades'], ['/packages', 'Packages'], ['/dashboard', 'Dashboard'], ['/about', 'About Us'], ['/contact', 'Contact']];
  return (
    <header className="sticky top-0 z-50 border-b border-[#303136] bg-[#17181C]/95 backdrop-blur-xl">
      <div className="mx-auto flex h-16 sm:h-[72px] max-w-7xl items-center justify-between px-4 sm:px-5 lg:px-8">
        <Logo />
        <nav className="hidden items-center gap-1 md:flex" aria-label="Primary navigation">
          {nav.map(([href, label]) => <Link key={href} href={href} className={`rounded-lg px-3.5 py-2 text-sm transition-colors duration-200 ${location === href ? 'bg-[#F7A600]/12 text-[#F7A600] font-semibold' : 'text-[#A6A8B0] hover:bg-[#24262B] hover:text-white'}`} data-testid={`link-nav-${label.toLowerCase().replace(' ', '-')}`}>{label}</Link>)}
        </nav>
        <div className="hidden items-center gap-3 md:flex font-sans text-xs">
          {user ? (
            <div className="flex items-center gap-2">
              <ButtonLink href="/dashboard" className="px-4 bg-[#F7A600] text-[#0D0E10] hover:bg-[#FFB800] font-bold flex items-center gap-1.5">
                Dashboard ({user.name.split(' ')[0]}) <ArrowUpRight size={14} />
              </ButtonLink>
              <button
                onClick={handleLogout}
                className="rounded-lg border border-[#F6465D]/45 bg-[#F6465D]/10 px-3 py-2 text-xs font-semibold text-[#F6465D] hover:bg-[#F6465D]/20 transition-colors duration-200 flex items-center gap-1"
                title="Log out of account"
              >
                Logout
              </button>
            </div>
          ) : (
            <>
              <ButtonLink href="/login" variant="outline" className="px-3.5 py-2">Sign in</ButtonLink>
              <ButtonLink href="/register" className="px-4 py-2">Open an account <ArrowUpRight size={15} /></ButtonLink>
            </>
          )}
        </div>
        <div className="flex items-center gap-2 md:hidden">
          {user ? (
            <ButtonLink href="/dashboard" className="px-3 py-1.5 text-xs font-bold">
              Dashboard
            </ButtonLink>
          ) : (
            <ButtonLink href="/login" variant="outline" className="px-3 py-1.5 text-xs">
              Sign in
            </ButtonLink>
          )}
          <button className="rounded-lg border border-[#303136] bg-[#1C1D21] p-2 text-white hover:border-[#F7A600]/50 hover:text-[#F7A600] transition-colors" onClick={() => setOpen((v) => !v)} aria-label="Toggle navigation" data-testid="button-toggle-navigation">
            {open ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>
      <AnimatePresence>
        {open && <motion.nav initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden border-t border-[#303136] bg-[#17181C] px-4 pb-5 md:hidden">
          <div className="flex flex-col gap-1 pt-3">
            {nav.map(([href, label]) => (
              <Link
                key={href}
                href={href}
                onClick={() => setOpen(false)}
                className={`rounded-lg px-3.5 py-3 text-sm font-medium transition-colors duration-200 ${
                  location === href
                    ? 'bg-[#F7A600]/12 text-[#F7A600] border border-[#F7A600]/30 font-semibold'
                    : 'text-[#A6A8B0] hover:bg-[#24262B] hover:text-white'
                }`}
                data-testid={`link-mobile-${label.toLowerCase().replace(' ', '-')}`}
              >
                {label}
              </Link>
            ))}
            {user ? (
              <div className="mt-3 flex gap-2 border-t border-[#303136] pt-4 font-sans text-xs">
                <ButtonLink href="/dashboard" onClick={() => setOpen(false)} className="flex-1 py-3">Dashboard ({user.name.split(' ')[0]})</ButtonLink>
                <button
                  onClick={handleLogout}
                  className="flex-1 rounded-lg border border-[#F6465D]/45 bg-[#F6465D]/10 py-3 text-xs font-semibold text-[#F6465D] hover:bg-[#F6465D]/20 transition-colors"
                >
                  Logout
                </button>
              </div>
            ) : (
              <div className="mt-3 flex gap-2 border-t border-[#303136] pt-4">
                <ButtonLink href="/login" variant="outline" onClick={() => setOpen(false)} className="flex-1 py-3">Sign in</ButtonLink>
                <ButtonLink href="/register" onClick={() => setOpen(false)} className="flex-1 py-3">Get started</ButtonLink>
              </div>
            )}
          </div>
        </motion.nav>}
      </AnimatePresence>
    </header>
  );
}

function Footer() {
  const [email, setEmail] = useState('');
  const [subscribed, setSubscribed] = useState(false);
  const submit = (event: React.FormEvent) => { event.preventDefault(); if (email.trim()) setSubscribed(true); };
  return (
    <footer className="border-t border-[#303136] bg-[#17181C]">
      <div className="mx-auto grid max-w-7xl gap-8 sm:gap-12 px-4 sm:px-5 py-10 sm:py-16 lg:grid-cols-[1.2fr_.8fr_.8fr_1.5fr] lg:px-8">
        <div><Logo /><p className="mt-4 sm:mt-5 max-w-xs text-sm leading-6 text-[#A6A8B0]">Market intelligence for people who want their capital to think in probabilities.</p><div className="mt-5 sm:mt-6 flex gap-2"><a href="https://twitter.com" target="_blank" rel="noreferrer" className="rounded-lg border border-[#303136] bg-[#1C1D21] p-2.5 sm:p-2 text-[#A6A8B0] hover:border-[#F7A600] hover:text-[#F7A600] transition-colors" data-testid="link-social-twitter"><Twitter size={15} /></a><a href="https://linkedin.com" target="_blank" rel="noreferrer" className="rounded-lg border border-[#303136] bg-[#1C1D21] p-2.5 sm:p-2 text-[#A6A8B0] hover:border-[#F7A600] hover:text-[#F7A600] transition-colors" data-testid="link-social-linkedin"><Linkedin size={15} /></a><a href="https://instagram.com" target="_blank" rel="noreferrer" className="rounded-lg border border-[#303136] bg-[#1C1D21] p-2.5 sm:p-2 text-[#A6A8B0] hover:border-[#F7A600] hover:text-[#F7A600] transition-colors" data-testid="link-social-instagram"><Instagram size={15} /></a></div></div>
        <div className="grid grid-cols-2 gap-6 lg:contents">
          <div><p className="font-sans text-[11px] sm:text-[10px] font-semibold uppercase tracking-[.18em] text-[#F7A600]">Explore</p><div className="mt-3.5 sm:mt-4 flex flex-col gap-3 text-sm text-[#A6A8B0]"><Link href="/about" className="hover:text-white transition-colors" data-testid="link-footer-about">About Us</Link><Link href="/packages" className="hover:text-white transition-colors" data-testid="link-footer-packages">Packages</Link><Link href="/contact" className="hover:text-white transition-colors" data-testid="link-footer-contact">Support</Link></div></div>
          <div><p className="font-sans text-[11px] sm:text-[10px] font-semibold uppercase tracking-[.18em] text-[#F7A600]">Legal</p><div className="mt-3.5 sm:mt-4 flex flex-col gap-3 text-sm text-[#A6A8B0]"><Link href="/privacy" className="hover:text-white transition-colors" data-testid="link-footer-privacy">Privacy policy</Link><a href="mailto:legal@nexatraders.com" className="hover:text-white transition-colors" data-testid="link-footer-legal">Legal desk</a><a href="mailto:hello@nexatraders.com" className="hover:text-white transition-colors break-all" data-testid="link-footer-email">hello@nexatraders.com</a></div></div>
        </div>
        <div><p className="font-sans text-[11px] sm:text-[10px] font-semibold uppercase tracking-[.18em] text-[#F7A600]">Signal letter</p><p className="mt-3 sm:mt-4 text-sm leading-6 text-[#A6A8B0]">One considered market note each week. No noise, no referral bait.</p>{subscribed ? <div className="mt-4 sm:mt-5 flex items-center gap-2 rounded-lg border border-[#20B26C]/35 bg-[#20B26C]/10 p-3 text-sm text-[#20B26C]"><Check size={16} />You’re on the list.</div> : <form onSubmit={submit} className="mt-4 sm:mt-5 flex gap-2"><input value={email} onChange={(e) => setEmail(e.target.value)} type="email" required placeholder="you@domain.com" className="min-w-0 flex-1 rounded-lg border border-[#303136] bg-[#0D0E10] px-3 py-2.5 text-sm text-white outline-none placeholder:text-[#92959F] focus:border-[#F7A600]" aria-label="Email address" data-testid="input-footer-email" /><button type="submit" className="rounded-lg bg-[#F7A600] px-3.5 text-[#0D0E10] hover:bg-[#FFB800] transition-colors" aria-label="Subscribe" data-testid="button-footer-subscribe"><Send size={16} /></button></form>}</div>
      </div>
      <div className="mx-auto flex max-w-7xl flex-col gap-1.5 border-t border-[#303136] px-4 sm:px-5 py-4 sm:py-5 text-[11px] text-[#92959F] sm:flex-row sm:items-center sm:justify-between lg:px-8"><span>© 2024 NexaTraders. Built for the signal, not the spectacle.</span><span className="font-sans">Not financial advice. Digital assets carry risk.</span></div>
    </footer>
  );
}

function LiveChart({ compact = false, currentPrice }: { compact?: boolean; currentPrice?: number }) {
  const base = [34, 38, 36, 43, 41, 47, 45, 52, 50, 57, 55, 60, 58, 67, 63, 70, 68, 75, 71, 78, 82, 79, 86, 89];
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => setTick((v) => v + 1), 1500);
    return () => window.clearInterval(id);
  }, []);

  const points = base
    .map((value, i) => `${(i / (base.length - 1)) * 100},${100 - value - ((tick + i) % 4 === 0 ? 2 : 0)}`)
    .join(' ');

  const displayPrice = currentPrice ? formatPrice(currentPrice) : '$64,250.80';
  const highAxis = currentPrice ? formatPrice(currentPrice * 1.04) : '$68.4K';
  const lowAxis = currentPrice ? formatPrice(currentPrice * 0.96) : '$64.0K';

  return (
    <div className={`relative ${compact ? 'h-28' : 'h-64'}`} data-testid="chart-live-exchange">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
        <defs>
          <linearGradient id="chartFill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#F7A600" stopOpacity=".28" />
            <stop offset="1" stopColor="#F7A600" stopOpacity="0" />
          </linearGradient>
        </defs>
        <polygon points={`0,100 ${points} 100,100`} fill="url(#chartFill)" />
        <polyline points={points} fill="none" stroke="#F7A600" strokeWidth="1.6" vectorEffect="non-scaling-stroke" className="chart-draw" />
        <line x1="0" y1="72" x2="100" y2="72" stroke="rgba(255,255,255,.12)" strokeDasharray="2 3" vectorEffect="non-scaling-stroke" />
      </svg>
      {!compact && (
        <>
          <span className="absolute left-0 top-[26%] font-sans text-[10px] text-muted-foreground">{highAxis}</span>
          <span className="absolute bottom-[4%] left-0 font-sans text-[10px] text-muted-foreground">{lowAxis}</span>
          <span className="absolute right-0 top-[8%] font-sans text-[11px] font-bold text-primary animate-pulse-signal">
            {displayPrice}
          </span>
        </>
      )}
    </div>
  );
}

function formatPrice(val: number) {
  if (!val || isNaN(val)) return '$0.00';
  if (val < 1) return `$${val.toFixed(4)}`;
  return `$${val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function ExchangeTicker() {
  const { prices: livePrices, meta: liveMeta, hasLivePrices } = useLiveMarketFeed();

  const rows = [
    { pair: 'BTC / USDT', rawPair: 'BTC/USDT', route: 'Binance → Kraken' },
    { pair: 'ETH / USDT', rawPair: 'ETH/USDT', route: 'OKX → Coinbase' },
    { pair: 'SOL / USDC', rawPair: 'SOL/USDC', route: 'Bybit → Kraken' },
    { pair: 'BNB / USDT', rawPair: 'BNB/USDT', route: 'Uniswap → Binance' },
    { pair: 'XRP / USDT', rawPair: 'XRP/USDT', route: 'MEXC → Bitget' },
    { pair: 'ADA / USDT', rawPair: 'ADA/USDT', route: 'KuCoin → Binance' },
    { pair: 'AVAX / USDT', rawPair: 'AVAX/USDT', route: 'Bitstamp → HTX' },
  ];

  return (
    <div className="overflow-hidden border-y border-[#303136] bg-[#17181C]">
      <div className="animate-ticker flex min-w-max">
        {[...rows, ...rows, ...rows].map((item, index) => {
          const priceVal = livePrices[item.rawPair];
          const formatted = hasLivePrices && priceVal ? formatPrice(priceVal) : 'Syncing...';
          const changePct = liveMeta[item.rawPair]?.changePct;
          const hasChg = typeof changePct === 'number' && Number.isFinite(changePct);
          const isUp = !hasChg || changePct >= 0;
          return (
            <div key={`${item.pair}-${index}`} className="flex items-center gap-4 border-r border-border/70 px-6 py-3 font-sans text-[11px]">
              <span className="h-2 w-2 rounded-full bg-accent animate-pulse-signal" />
              <span className="font-bold text-foreground">{item.pair}</span>
              <span className="font-bold text-primary tabular-nums">{formatted}</span>
              {hasChg && (
                <span className={`font-semibold tabular-nums ${isUp ? 'text-accent' : 'text-[#F6465D]'}`}>
                  {isUp ? '+' : ''}{changePct.toFixed(2)}%
                </span>
              )}
              <span className="text-muted-foreground/70">{item.route}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ScanPanel({ activePair, setActivePair }: { activePair: string; setActivePair: (p: string) => void }) {
  const [scans, setScans] = useState(1405);
  const [executing, setExecuting] = useState(false);
  const [execStep, setExecStep] = useState(0);
  const [activeTab] = useState<'chart' | 'orderbook' | 'risk'>('chart');

  const { prices: livePrices } = useLiveMarketFeed();

  useEffect(() => {
    const id = window.setInterval(() => {
      setScans((v) => v + Math.floor(Math.random() * 3 + 1));
    }, 2400);
    return () => window.clearInterval(id);
  }, []);

  const pairData: Record<string, { spread: string; confidence: string; defaultPrice: number; from: string; to: string; profit: string }> = {
    'BTC/USDT': { spread: '2.84%', confidence: '97.4%', defaultPrice: FALLBACK_MARKET_PRICES['BTC/USDT'], from: 'Binance', to: 'Kraken', profit: '+$2.40' },
    'ETH/USDT': { spread: '1.72%', confidence: '96.1%', defaultPrice: FALLBACK_MARKET_PRICES['ETH/USDT'], from: 'OKX', to: 'Coinbase', profit: '+$1.65' },
    'SOL/USDC': { spread: '4.18%', confidence: '98.9%', defaultPrice: FALLBACK_MARKET_PRICES['SOL/USDC'], from: 'Bybit', to: 'Kraken', profit: '+$0.85' },
    'BNB/USDT': { spread: '3.05%', confidence: '95.8%', defaultPrice: FALLBACK_MARKET_PRICES['BNB/USDT'], from: 'Uniswap', to: 'Binance', profit: '+$1.10' },
  };

  const currentInfo = pairData[activePair] || pairData['BTC/USDT'];
  const currentPrice = livePrices[activePair] || currentInfo.defaultPrice;

  const [lastRouteResult, setLastRouteResult] = useState<{
    from: string;
    to: string;
    bPrice: string;
    sPrice: string;
    profit: string;
  } | null>(null);

  const triggerExecution = () => {
    setExecuting(true);
    setExecStep(1);

    // Real-Time execution simulation using instant live market price
    const bPriceNum = currentPrice;
    const spreadPct = 0.0004 + Math.random() * 0.0008;
    const rawDiff = bPriceNum * spreadPct;
    const diff = Math.min(4.85, Math.max(0.01, rawDiff));
    const sPriceNum = bPriceNum + diff;
    const netProfit = (sPriceNum - bPriceNum).toFixed(2);

    const routeInfo = {
      from: currentInfo.from,
      to: currentInfo.to,
      bPrice: formatPrice(bPriceNum),
      sPrice: formatPrice(sPriceNum),
      profit: `+$${netProfit}`,
    };

    setLastRouteResult(routeInfo);

    window.setTimeout(() => setExecStep(2), 500);
    window.setTimeout(() => setExecStep(3), 1100);
    window.setTimeout(() => {
      setExecuting(false);
      setExecStep(0);
    }, 2000);
  };

  return (
    <div className="relative overflow-hidden rounded-2xl border border-primary/40 bg-[#17181C] p-4 shadow-[0_0_90px_rgba(247,166,0,0.18)] sm:p-6" data-testid="panel-live-scanner">
      <div className="absolute inset-0 grid-fade opacity-60" />
      <div className="relative">
        {/* Pair Selector Tabs */}
        <div className="mt-2 sm:mt-4 flex items-center justify-between border-b border-border/60 pb-3">
          <div className="grid w-full grid-cols-4 gap-1 p-1 rounded-xl bg-secondary/50 border border-[#303136] backdrop-blur-md sm:inline-flex sm:w-auto sm:flex-wrap sm:gap-1.5">
            {Object.keys(pairData).map((pair) => (
              <button
                key={pair}
                onClick={() => setActivePair(pair)}
                className={`rounded-lg px-1.5 py-1.5 sm:px-3 sm:py-1 font-sans text-[10px] sm:text-xs uppercase tracking-wide transition-all duration-200 truncate ${
                  activePair === pair
                    ? 'bg-primary text-primary-foreground font-semibold shadow-md shadow-primary/20'
                    : 'text-muted-foreground hover:text-foreground hover:bg-white/5'
                }`}
                data-testid={`button-pair-${pair.replace('/', '-')}`}
              >
                <span className="sm:hidden">{pair.split('/')[0]}</span>
                <span className="hidden sm:inline">{pair}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-[1fr_auto] items-end gap-2">
          <div className="min-w-0">
            <p className="font-sans text-[10px] uppercase tracking-[.15em] text-muted-foreground">Arbitrage Spread Edge</p>
            <p className="mt-1.5 text-2xl font-extrabold tracking-[-.04em] tabular-nums text-foreground sm:text-5xl">
              {currentInfo.spread.split('%')[0]}<span className="text-lg sm:text-xl text-primary">%</span>
            </p>
            <p className="mt-1 flex items-center gap-1 text-[11px] sm:text-xs text-accent truncate">
              <ArrowUpRight size={13} className="shrink-0" />
              <strong className="text-foreground shrink-0">{activePair}</strong>
              <span className="truncate">({currentInfo.from} → {currentInfo.to})</span>
            </p>
          </div>
          <div className="shrink-0 rounded-lg border border-accent/30 bg-accent/10 px-2.5 py-1.5 sm:px-3 sm:py-2 text-right">
            <span className="block font-sans text-[9px] uppercase text-muted-foreground">Execution Prob</span>
            <span className="font-sans text-sm sm:text-base font-bold text-accent">{currentInfo.confidence}</span>
          </div>
        </div>

        {/* Live Interactive Tab Content */}
        <div className="mt-5">
          {activeTab === 'chart' && <LiveChart currentPrice={currentPrice} />}
          {activeTab === 'orderbook' && (
            <div className="h-64 rounded-lg border border-border/80 bg-secondary/30 p-3 font-sans text-[10px]">
              <div className="flex justify-between border-b border-border/60 pb-1.5 text-muted-foreground font-bold">
                <span>BUY SIDE ({currentInfo.from})</span>
                <span>SELL SIDE ({currentInfo.to})</span>
              </div>
              <div className="mt-3 space-y-2">
                <div className="flex justify-between text-accent font-semibold">
                  <span>{formatPrice(currentPrice * 0.9998)} (1.84 {activePair.split('/')[0]})</span>
                  <span>{formatPrice(currentPrice * 1.0003)} (2.10 {activePair.split('/')[0]})</span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>{formatPrice(currentPrice * 0.9995)} (4.12 {activePair.split('/')[0]})</span>
                  <span>{formatPrice(currentPrice * 1.0006)} (1.45 {activePair.split('/')[0]})</span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>{formatPrice(currentPrice * 0.9991)} (0.95 {activePair.split('/')[0]})</span>
                  <span>{formatPrice(currentPrice * 1.0010)} (3.80 {activePair.split('/')[0]})</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Live Interactive Execution Controller */}
        <div className="mt-4 flex flex-col gap-2 border-t border-border/70 pt-4">
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2">
            <button
              onClick={triggerExecution}
              disabled={executing}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 font-sans text-xs font-bold text-primary-foreground transition-all duration-200 hover:brightness-110 active:scale-95 disabled:opacity-50 shadow-md shadow-primary/20"
              data-testid="button-simulate-route"
            >
              <Zap size={14} className={executing ? 'animate-bounce text-primary-foreground' : ''} />
              {executing ? `Executing Step 0${execStep}/03...` : `Execute Live ${activePair} Route`}
            </button>

            {executing ? (
              <span className="animate-pulse font-sans text-[10px] text-accent font-semibold">
                ⚡ Locking Orderbook @ {formatPrice(currentPrice)}
              </span>
            ) : lastRouteResult ? (
              <span className="font-sans text-[10px] text-accent font-bold">
                ✓ Executed @ {lastRouteResult.bPrice} → {lastRouteResult.sPrice} ({lastRouteResult.profit} Net Profit)
              </span>
            ) : null}
          </div>

          {/* Interactive Micro-Step Telemetry Bar */}
          {executing && (
            <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="mt-2 rounded-lg border border-accent/40 bg-accent/10 p-2.5 font-sans text-[10px]">
              <div className="flex items-center justify-between text-accent font-bold">
                <span>{execStep === 1 ? 'Step 01: Orderbook Lock' : execStep === 2 ? 'Step 02: 14ms Route Match' : 'Step 03: Yield Settled'}</span>
                <span>{execStep * 33}%</span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                <div className="h-full bg-accent transition-all duration-500" style={{ width: `${execStep * 33}%` }} />
              </div>
            </motion.div>
          )}
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 border-t border-border/70 pt-4">
          <div className="min-w-0">
            <span className="block font-sans text-[9px] uppercase text-muted-foreground">Exchanges</span>
            <span className="mt-1 block text-xs sm:text-sm font-semibold text-foreground truncate">18 venues</span>
          </div>
          <div className="min-w-0">
            <span className="block font-sans text-[9px] uppercase text-muted-foreground">Scanned</span>
            <span className="mt-1 block text-xs sm:text-sm font-semibold text-foreground truncate">{scans.toLocaleString()}</span>
          </div>
          <div className="min-w-0">
            <span className="block font-sans text-[9px] uppercase text-muted-foreground">Avg Latency</span>
            <span className="mt-1 block text-xs sm:text-sm font-semibold text-primary">14 ms</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function AiTradingBotHeroBg({ activePair }: { activePair: string }) {
  const [hoveredNode, setHoveredNode] = useState<string | null>(null);

  const nodes = [
    { id: 'binance', name: 'Binance', x: 280, y: 220, price: '$71,842.09', spread: '+0.34%', vol: '$28.4M' },
    { id: 'kraken', name: 'Kraken', x: 740, y: 160, price: '$72,052.49', spread: '+0.29%', vol: '$18.2M' },
    { id: 'bybit', name: 'Bybit', x: 1220, y: 260, price: '$71,810.15', spread: '+0.41%', vol: '$22.6M' },
    { id: 'coinbase', name: 'Coinbase', x: 420, y: 680, price: '$71,990.00', spread: '+0.18%', vol: '$15.9M' },
    { id: 'okx', name: 'OKX', x: 920, y: 720, price: '$71,830.80', spread: '+0.32%', vol: '$19.4M' },
    { id: 'uniswap', name: 'Uniswap', x: 1540, y: 620, price: '$72,110.00', spread: '+0.55%', vol: '$14.1M' },
  ];

  const hoveredData = nodes.find((n) => n.id === hoveredNode);

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden select-none z-0" data-testid="bg-interactive-arbitrage-map">
      {/* Ambient Gold & Emerald Radial Spotlights */}
      <div className="absolute -left-20 top-1/4 h-[600px] w-[600px] rounded-full bg-[radial-gradient(circle,rgba(247,166,0,0.15)_0%,rgba(32,178,108,0.04)_40%,transparent_70%)] blur-3xl" />
      <div className="absolute right-[5%] top-10 h-[650px] w-[750px] rounded-full bg-[radial-gradient(circle,rgba(247,166,0,0.12)_0%,transparent_75%)] blur-3xl" />

      {/* Interactive Exchange Arbitrage Network Graph Backdrop */}
      <div className="absolute inset-0 opacity-55 sm:opacity-75 transition-opacity duration-700">
        <svg className="h-full w-full" viewBox="0 0 1920 1080" fill="none" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="arbitrageBeam" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#F7A600" stopOpacity="0.9" />
              <stop offset="50%" stopColor="#20B26C" stopOpacity="0.8" />
              <stop offset="100%" stopColor="#FFB800" stopOpacity="0.9" />
            </linearGradient>

            <filter id="neonBeamGlow" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Connected Liquid Arbitrage Pathways between Exchanges */}
          <g stroke="url(#arbitrageBeam)" filter="url(#neonBeamGlow)">
            {/* Binance -> Kraken */}
            <path d="M 280 220 L 740 160" strokeWidth="2.5" strokeDasharray="10 6" className="chart-draw" />
            {/* Kraken -> Bybit */}
            <path d="M 740 160 L 1220 260" strokeWidth="2" opacity="0.6" />
            {/* Binance -> Coinbase */}
            <path d="M 280 220 L 420 680" strokeWidth="2" opacity="0.5" />
            {/* Kraken -> OKX */}
            <path d="M 740 160 L 920 720" strokeWidth="3" strokeDasharray="12 6" className="chart-draw" />
            {/* Bybit -> Uniswap */}
            <path d="M 1220 260 L 1540 620" strokeWidth="2.5" strokeDasharray="8 4" opacity="0.8" />
            {/* OKX -> Uniswap */}
            <path d="M 920 720 L 1540 620" strokeWidth="2" opacity="0.6" />
          </g>

          {/* Interactive Exchange Nodes */}
          {nodes.map((node) => {
            const isHovered = hoveredNode === node.id;
            return (
              <g
                key={node.id}
                transform={`translate(${node.x}, ${node.y})`}
                className="pointer-events-auto cursor-pointer"
                onMouseEnter={() => setHoveredNode(node.id)}
                onMouseLeave={() => setHoveredNode(null)}
              >
                {/* Node Outer Pulsing Ring */}
                <circle r={isHovered ? '28' : '22'} fill="none" stroke="#F7A600" strokeWidth="1.5" strokeDasharray="4 2" className="animate-spin-slow opacity-70" />
                {/* Node Inner Core */}
                <circle r={isHovered ? '16' : '12'} fill={isHovered ? '#FFB800' : '#17181C'} stroke="#F7A600" strokeWidth="2.5" />
                {/* Node Label Badge */}
                <rect x="-45" y="24" width="90" height="24" rx="5" fill="#17181C" stroke="#F7A600" strokeWidth="1" strokeOpacity="0.6" />
                <text x="0" y="40" textAnchor="middle" fontFamily="JetBrains Mono, monospace" fontSize="10" fontWeight="700" fill="#F7A600">
                  {node.name}
                </text>
              </g>
            );
          })}
        </svg>

        {/* Interactive Hover Card Tooltip overlay for Exchange Nodes */}
        {hoveredData && (
          <div
            className="pointer-events-none absolute rounded-xl border border-primary/60 bg-[#17181C]/95 p-3 font-sans shadow-[0_10px_30px_rgba(247,166,0,0.16)] backdrop-blur-md transition-all duration-200 z-20"
            style={{ left: `${(hoveredData.x / 1920) * 100}%`, top: `${(hoveredData.y / 1080) * 100 - 10}%` }}
          >
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="font-bold text-primary">{hoveredData.name} Node</span>
              <span className="text-[9px] text-accent">● Live 12ms</span>
            </div>
            <div className="mt-2 text-[10px] space-y-1 text-muted-foreground">
              <div>Price: <strong className="text-foreground">{hoveredData.price}</strong></div>
              <div>Spread: <strong className="text-accent">{hoveredData.spread}</strong></div>
              <div>24h Vol: <strong className="text-primary">{hoveredData.vol}</strong></div>
            </div>
          </div>
        )}
      </div>

      {/* Smooth Dark Vignette & Edge Blurs */}
      <div className="absolute inset-0 bg-gradient-to-t from-background via-transparent to-background/80" />
      <div className="absolute inset-0 bg-gradient-to-r from-background/90 via-transparent to-background/90" />
    </div>
  );
}

function ExchangeLogoIcon({ name }: { name: string }) {
  switch (name) {
    case 'Binance':
      return (
        <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="#F0B90B">
          <path d="M12 2L6.5 7.5L9.3 10.3L12 7.6L14.7 10.3L17.5 7.5L12 2ZM3 11L5.8 13.8L3 16.6L0.2 13.8L3 11ZM21 11L23.8 13.8L21 16.6L18.2 13.8L21 11ZM12 11.2L14.6 13.8L12 16.4L9.4 13.8L12 11.2ZM12 20.2L9.3 17.5L6.5 20.3L12 22.8L17.5 20.3L14.7 17.5L12 20.2Z" />
        </svg>
      );
    case 'Coinbase':
      return (
        <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="#0052FF">
          <circle cx="12" cy="12" r="10" />
          <rect x="8" y="8" width="8" height="8" rx="2" fill="#0b0e11" />
        </svg>
      );
    case 'OKX':
      return (
        <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="#FFFFFF">
          <rect x="2" y="2" width="6" height="6" rx="1" />
          <rect x="16" y="2" width="6" height="6" rx="1" />
          <rect x="9" y="9" width="6" height="6" rx="1" />
          <rect x="2" y="16" width="6" height="6" rx="1" />
          <rect x="16" y="16" width="6" height="6" rx="1" />
        </svg>
      );
    case 'MEXC':
      return (
        <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="#00B894">
          <path d="M2 18L7 6L12 13L17 6L22 18H17.5L14.5 11L12 15L9.5 11L6.5 18H2Z" />
        </svg>
      );
    case 'Bitget':
      return (
        <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="#00F0FF">
          <path d="M12 2L2 12H9V22L19 12H12V2Z" />
        </svg>
      );
    case 'Bybit':
      return (
        <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="#F7A600">
          <path d="M4 4H10C13.3 4 16 6.7 16 10C16 11.8 15.2 13.4 13.9 14.5C15.8 15.6 17 17.6 17 20H11C11 17.8 9.2 16 7 16H4V20H4V4ZM7 12H10C11.1 12 12 11.1 12 10C12 8.9 11.1 8 10 8H7V12Z" />
        </svg>
      );
    case 'KuCoin':
      return (
        <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="#00E676">
          <path d="M4 4V20H8V14L14 20H19L12 13L19 4H14L8 10V4H4Z" />
        </svg>
      );
    case 'Bitrue':
      return (
        <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="#1E88E5">
          <path d="M4 4H14C17.3 4 20 6.7 20 10C20 12.2 18.8 14.1 17 15.1V15.2C19.3 16.1 21 18.4 21 21H15C15 18.8 13.2 17 11 17H4V4ZM10 11H13C14.1 11 15 10.1 15 9C15 7.9 14.1 7 13 7H10V11Z" />
        </svg>
      );
    case 'Kraken':
      return (
        <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="#5741D9">
          <path d="M12 2C6.5 2 2 6.5 2 12C2 17.5 6.5 22 12 22C17.5 22 22 17.5 22 12C22 6.5 17.5 2 12 2ZM16 16L12 12L16 8V16ZM8 8L12 12L8 16V8Z" />
        </svg>
      );
    case 'Uniswap':
      return (
        <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="#FF007A">
          <path d="M12 2C8 6 4 10 4 15C4 19.4 7.6 23 12 23C16.4 23 20 19.4 20 15C20 10 16 6 12 2ZM12 19C9.8 19 8 17.2 8 15C8 12.8 10.5 9.5 12 7.7C13.5 9.5 16 12.8 16 15C16 17.2 14.2 19 12 19Z" />
        </svg>
      );
    case 'Bitstamp':
      return (
        <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="#00B050">
          <path d="M6 3H14C17.3 3 20 5.7 20 9C20 11.2 18.8 13.1 17 14.1C19.3 15.1 21 17.4 21 20H13C13 17.8 11.2 16 9 16H6V3ZM11 11H13C14.1 11 15 10.1 15 9C15 7.9 14.1 7 13 7H11V11Z" />
        </svg>
      );
    case 'Bitfinex':
      return (
        <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="#008080">
          <path d="M12 2L4 7V17L12 22L20 17V7L12 2ZM12 6L16 8.5V13.5L12 16L8 13.5V8.5L12 6Z" />
        </svg>
      );
    case 'HTX':
    case 'Huobi':
      return (
        <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="#1890FF">
          <path d="M12 2C10 6 7 9 7 13C7 16.9 10.1 20 14 20C17.9 20 21 16.9 21 13C21 7 15 4 12 2ZM14 17C12.3 17 11 15.7 11 14C11 12.5 12.5 10.5 14 9C15.5 10.5 17 12.5 17 14C17 15.7 15.7 17 14 17Z" />
        </svg>
      );
    default:
      return (
        <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="#F7A600">
          <circle cx="12" cy="12" r="8" />
        </svg>
      );
  }
}

function ExchangesIntegratedSection() {
  const [activeExchange, setActiveExchange] = useState<string | null>(null);

  const exchangeList = [
    { name: 'Binance', type: 'CEX', status: 'Online', ping: '12ms', pairs: '420+', badge: 'Top Tier' },
    { name: 'OKX', type: 'CEX', status: 'Online', ping: '14ms', pairs: '310+', badge: 'Top Tier' },
    { name: 'MEXC', type: 'CEX', status: 'Online', ping: '18ms', pairs: '290+', badge: 'CEX' },
    { name: 'Bitget', type: 'CEX', status: 'Online', ping: '16ms', pairs: '210+', badge: 'CEX' },
    { name: 'Bybit', type: 'CEX', status: 'Online', ping: '15ms', pairs: '350+', badge: 'Top Tier' },
    { name: 'KuCoin', type: 'CEX', status: 'Online', ping: '19ms', pairs: '280+', badge: 'CEX' },
    { name: 'Bitrue', type: 'CEX', status: 'Online', ping: '22ms', pairs: '190+', badge: 'CEX' },
    { name: 'Kraken', type: 'CEX', status: 'Online', ping: '13ms', pairs: '260+', badge: 'Top Tier' },
    { name: 'Uniswap', type: 'DEX', status: 'Online', ping: '8ms', pairs: '500+', badge: 'DeFi DEX' },
    { name: 'Coinbase', type: 'CEX', status: 'Online', ping: '11ms', pairs: '240+', badge: 'Top Tier' },
    { name: 'Bitstamp', type: 'CEX', status: 'Online', ping: '17ms', pairs: '140+', badge: 'CEX' },
    { name: 'Bitfinex', type: 'CEX', status: 'Online', ping: '16ms', pairs: '180+', badge: 'CEX' },
    { name: 'HTX', type: 'CEX', status: 'Online', ping: '20ms', pairs: '230+', badge: 'CEX' },
  ];

  return (
    <section className="border-y border-[#303136] bg-[#17181C] py-10 sm:py-14 lg:py-20" data-testid="section-exchanges-integrated">
      <div className="mx-auto max-w-7xl px-4 sm:px-5 lg:px-8">
        {/* Layout Exactly Matching User Reference Screenshot 1 & 3 */}
        <Reveal>
          <div className="flex flex-col gap-6 sm:gap-8 lg:flex-row lg:items-center lg:justify-between">
            {/* Left Header Title */}
            <div className="shrink-0 text-center lg:text-left lg:w-64">
              <h3 className="font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                Exchanges Integrated
              </h3>
              <p className="mt-1 text-xs text-muted-foreground">Direct low-latency API connections</p>
            </div>

            {/* Middle Scrolling Logos Ticker Strip with Authentic SVG Logos & Names */}
            <div className="relative min-w-0 flex-1 overflow-hidden rounded-2xl border border-border/80 bg-card/60 py-3.5 px-4 backdrop-blur-md">
              <div className="animate-ticker flex items-center gap-6 min-w-max">
                {[...exchangeList, ...exchangeList].map((ex, idx) => (
                  <div
                    key={`${ex.name}-${idx}`}
                    onMouseEnter={() => setActiveExchange(ex.name)}
                    onMouseLeave={() => setActiveExchange(null)}
                    className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2 transition-all duration-300 ${
                      activeExchange === ex.name
                        ? 'border-primary bg-primary/10 shadow-[0_0_20px_rgba(247,166,0,0.2)]'
                        : 'border-border/60 bg-secondary/40 hover:border-primary/50'
                    }`}
                  >
                    <ExchangeLogoIcon name={ex.name} />
                    <span className="font-display text-sm font-semibold text-foreground">{ex.name}</span>
                    <span className="h-1.5 w-1.5 rounded-full bg-accent animate-pulse-signal" />
                  </div>
                ))}
              </div>
            </div>

            {/* Right Side Stat Counters */}
            <div className="grid grid-cols-3 gap-2 border-t border-border/70 pt-5 sm:flex sm:shrink-0 sm:items-center sm:justify-between sm:gap-8 sm:pt-6 lg:border-t-0 lg:pt-0">
              <div className="text-center sm:text-left">
                <p className="text-xl font-extrabold tracking-[-.04em] text-foreground sm:text-4xl">
                  1,500<span className="text-primary">+</span>
                </p>
                <p className="mt-1 font-sans text-[10px] sm:text-[11px] uppercase tracking-wider text-muted-foreground">Market Pairs</p>
              </div>

              <div className="hidden sm:block h-10 w-px bg-border/80" />

              <div className="text-center sm:text-left border-x border-border/60 px-2 sm:border-x-0 sm:px-0">
                <p className="text-xl font-extrabold tracking-[-.04em] text-foreground sm:text-4xl">
                  1,100<span className="text-accent">+</span>
                </p>
                <p className="mt-1 font-sans text-[10px] sm:text-[11px] uppercase tracking-wider text-muted-foreground">Coins</p>
              </div>

              <div className="hidden sm:block h-10 w-px bg-border/80" />

              <div className="text-center sm:text-left">
                <p className="text-xl font-extrabold tracking-[-.04em] text-foreground sm:text-4xl">
                  18<span className="text-primary">+</span>
                </p>
                <p className="mt-1 font-sans text-[10px] sm:text-[11px] uppercase tracking-wider text-muted-foreground">Exchanges</p>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

function WhatIsCryptoArbitrageSection() {
  const [selectedPair, setSelectedPair] = useState<string>('BTC/USDT');
  const [status, setStatus] = useState<'scanning' | 'detected'>('scanning');
  const [activeStep] = useState<number | null>(null);
  const [hoveredTarget, setHoveredTarget] = useState<string | null>(null);

  // Unified real-time market feed (same-origin /api/market-feed — matches desktop & mobile 1:1)
  const { prices: livePrices } = useLiveMarketFeed();

  // Dynamically calculate Market A (Binance), Market B (Bybit), and Net Edge from live price
  const current = useMemo(() => {
    const priceA = livePrices[selectedPair] || FALLBACK_MARKET_PRICES['BTC/USDT'];
    const spreadPctMap: Record<string, number> = {
      'BTC/USDT': 0.15,
      'ETH/USDT': 0.43,
      'SOL/USDT': 0.25,
      'BNB/USDT': 0.40,
    };
    const spreadPct = spreadPctMap[selectedPair] || 0.20;
    const priceB = priceA * (1 + spreadPct / 100);
    const diff = priceB - priceA;
    const feePct = -0.04;
    const netPct = spreadPct + feePct;

    const decimals = 2;

    return {
      exA: {
        price: `$${priceA.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`,
        bid: `$${(priceA * 0.99995).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`,
        ask: `$${priceA.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`,
        volume: selectedPair === 'BTC/USDT' ? '$420.8M' : selectedPair === 'ETH/USDT' ? '$180.4M' : selectedPair === 'SOL/USDT' ? '$95.6M' : '$62.1M',
      },
      exB: {
        price: `$${priceB.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`,
        bid: `$${(priceB * 0.99995).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`,
        ask: `$${priceB.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`,
        volume: selectedPair === 'BTC/USDT' ? '$390.2M' : selectedPair === 'ETH/USDT' ? '$165.1M' : selectedPair === 'SOL/USDT' ? '$88.3M' : '$58.7M',
      },
      spread: `+$${diff.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      gross: `${spreadPct.toFixed(2)}%`,
      fee: `${feePct.toFixed(2)}%`,
      net: `${netPct.toFixed(2)}%`,
    };
  }, [selectedPair, livePrices]);

  useEffect(() => {
    setStatus('scanning');
    const timer1 = setTimeout(() => {
      setStatus('detected');
    }, 1200);

    return () => clearTimeout(timer1);
  }, [selectedPair, activeStep]);

  return (
    <section className="relative overflow-hidden border-t border-border bg-[#0D0E10] py-14 sm:py-20 lg:py-28" data-testid="section-what-is-arbitrage">
      <div className="absolute inset-0 bg-[linear-gradient(to_right,#F7A6000D_1px,transparent_1px),linear-gradient(to_bottom,#F7A6000D_1px,transparent_1px)] bg-[size:4rem_4rem] [mask-image:radial-gradient(ellipse_80%_70%_at_50%_50%,#000_80%,transparent_100%)] opacity-70" />
      <div className="absolute left-1/2 top-1/2 h-[500px] w-[500px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(247,166,0,0.18)_0%,rgba(32,178,108,0.04)_50%,transparent_75%)] blur-3xl pointer-events-none transition-all duration-700" />

      <div className="relative mx-auto max-w-7xl px-4 sm:px-5 lg:px-8">
        <Reveal>
          <div className="text-center max-w-3xl mx-auto">
            <h2 className="text-[1.7rem] font-extrabold tracking-[-0.035em] text-foreground sm:text-4xl lg:text-5xl leading-[1.14]">
              What Is Crypto Arbitrage?
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
              Price differences happen across crypto markets. Our arbitrage engine identifies qualified opportunities across exchanges and evaluates them in real time.
            </p>
          </div>
        </Reveal>

        <Reveal delay={0.08}>
          <div className="mt-7 sm:mt-10 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-3 sm:gap-4 border-b border-border/60 pb-4 sm:pb-5">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3 w-full sm:w-auto">
              <span className="font-sans text-[11px] sm:text-xs font-medium text-muted-foreground uppercase tracking-wider">Select Market Pair:</span>
              <div className="grid grid-cols-4 sm:inline-flex items-center gap-1 sm:gap-1.5 p-1 rounded-xl bg-secondary/50 border border-[#303136] backdrop-blur-md">
                {['BTC/USDT', 'ETH/USDT', 'SOL/USDT', 'BNB/USDT'].map((pair) => (
                  <button
                    key={pair}
                    onClick={() => setSelectedPair(pair)}
                    className={`rounded-lg px-2 py-1.5 sm:px-3.5 font-sans text-[11px] sm:text-xs font-semibold transition-all duration-200 truncate ${
                      selectedPair === pair
                        ? 'bg-primary text-primary-foreground shadow-md shadow-primary/20'
                        : 'text-muted-foreground hover:text-foreground hover:bg-white/5'
                    }`}
                    data-testid={`button-pair-${pair.replace('/', '-')}`}
                  >
                    <span className="sm:hidden">{pair.split('/')[0]}</span>
                    <span className="hidden sm:inline">{pair}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </Reveal>

        <Reveal delay={0.14}>
          <div className="relative mt-6 sm:mt-10 rounded-2xl sm:rounded-3xl border border-[#F7A600]/45 bg-[#0A0B0D] px-3.5 py-6 sm:px-8 sm:py-10 lg:px-10 lg:py-11 shadow-[0_0_65px_rgba(247,166,0,0.09)]">
            {/* Clipped Decorative Layer: Top Specular Rim, Radial Glow & Bottom Golden Particle Waves */}
            <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl" aria-hidden="true">
              {/* Top Specular Gold Hairline */}
              <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#F7A600]/75 to-transparent" />
              {/* Center Top Ambient Orange Glow */}
              <div className="absolute -top-16 left-1/2 -translate-x-1/2 h-56 w-[460px] rounded-full bg-[#F7A600]/12 blur-[85px]" />
              {/* Subtle Corner Warmth */}
              <div className="absolute bottom-0 left-0 h-36 w-72 rounded-full bg-[#F7A600]/8 blur-[70px]" />
              <div className="absolute bottom-0 right-0 h-36 w-72 rounded-full bg-[#F7A600]/8 blur-[70px]" />

              {/* Sweeping Golden Particle-Wave Horizon (Bottom Edge) */}
              <svg
                viewBox="0 0 1200 120"
                preserveAspectRatio="none"
                className="absolute inset-x-0 bottom-0 h-20 sm:h-28 w-full opacity-80"
              >
                <defs>
                  <linearGradient id="nexaWaveGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#F7A600" stopOpacity="0.12" />
                    <stop offset="22%" stopColor="#F7A600" stopOpacity="0.75" />
                    <stop offset="50%" stopColor="#F7A600" stopOpacity="0.18" />
                    <stop offset="78%" stopColor="#F7A600" stopOpacity="0.75" />
                    <stop offset="100%" stopColor="#F7A600" stopOpacity="0.12" />
                  </linearGradient>
                  <linearGradient id="nexaWaveSoft" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#FFB800" stopOpacity="0.05" />
                    <stop offset="25%" stopColor="#FFB800" stopOpacity="0.45" />
                    <stop offset="50%" stopColor="#FFB800" stopOpacity="0.08" />
                    <stop offset="75%" stopColor="#FFB800" stopOpacity="0.45" />
                    <stop offset="100%" stopColor="#FFB800" stopOpacity="0.05" />
                  </linearGradient>
                </defs>
                {/* Layered Dotted Particle Wave Strands */}
                <path d="M0,74 C110,110 210,36 330,72 C450,108 540,94 600,90 C660,86 760,108 880,68 C995,30 1095,104 1200,66" fill="none" stroke="url(#nexaWaveGrad)" strokeWidth="2.2" strokeDasharray="2 7" strokeLinecap="round" />
                <path d="M0,84 C115,116 218,46 338,80 C455,112 545,98 600,95 C660,92 765,112 885,76 C1000,40 1100,110 1200,76" fill="none" stroke="url(#nexaWaveGrad)" strokeWidth="1.9" strokeDasharray="2 6" strokeLinecap="round" />
                <path d="M0,94 C120,122 225,58 345,88 C460,116 548,104 600,101 C660,98 770,116 890,85 C1005,52 1105,116 1200,86" fill="none" stroke="url(#nexaWaveSoft)" strokeWidth="1.6" strokeDasharray="1.8 6.5" strokeLinecap="round" />
                <path d="M0,104 C128,124 232,70 352,96 C468,120 552,110 600,107 C660,104 776,120 896,94 C1012,64 1110,120 1200,96" fill="none" stroke="url(#nexaWaveSoft)" strokeWidth="1.4" strokeDasharray="1.5 7" strokeLinecap="round" />
                <path d="M0,64 C105,100 202,26 322,64 C442,102 536,88 600,84 C664,80 755,102 874,60 C990,22 1090,94 1200,58" fill="none" stroke="url(#nexaWaveSoft)" strokeWidth="1.3" strokeDasharray="1.5 8" strokeLinecap="round" />
              </svg>

              {/* Connecting Golden Circuit Traces & Directional Flow Arrows (Desktop) */}
              <svg
                viewBox="0 0 1200 220"
                preserveAspectRatio="none"
                className="hidden lg:block absolute inset-x-0 top-[28px] h-[196px] w-full"
              >
                <defs>
                  <linearGradient id="circuitBusLeft" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#F7A600" stopOpacity="0.7" />
                    <stop offset="100%" stopColor="#FFB800" stopOpacity="1" />
                  </linearGradient>
                  <linearGradient id="circuitBusRight" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#FFB800" stopOpacity="1" />
                    <stop offset="100%" stopColor="#F7A600" stopOpacity="0.7" />
                  </linearGradient>
                  <filter id="circuitGlow" x="-20%" y="-20%" width="140%" height="140%">
                    <feGaussianBlur stdDeviation="2.5" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                </defs>

                {/* LEFT CIRCUIT CLUSTER (Market A -> Arbitrage Engine) */}
                {/* Fine upper branch */}
                <path d="M290,74 L375,74 L405,48 L470,48" fill="none" stroke="#F7A600" strokeOpacity="0.38" strokeWidth="1.2" />
                <circle cx="318" cy="74" r="2.2" fill="#F7A600" opacity="0.8" />
                <circle cx="445" cy="48" r="2.4" fill="#FFB800" filter="url(#circuitGlow)" />
                {/* Fine middle-upper branch */}
                <path d="M350,94 L402,94 L426,74 L495,74" fill="none" stroke="#F7A600" strokeOpacity="0.3" strokeWidth="1" />
                {/* Main glowing power bus with flow arrow -> */}
                <path d="M356,118 L400,118 L428,96 L515,96" fill="none" stroke="url(#circuitBusLeft)" strokeWidth="2.2" filter="url(#circuitGlow)" />
                <polygon points="462,89 476,96 462,103 465,96" fill="#FFB800" filter="url(#circuitGlow)" />
                {/* Fine lower branches */}
                <path d="M356,144 L412,144 L434,124 L505,124" fill="none" stroke="#F7A600" strokeOpacity="0.35" strokeWidth="1.1" />
                <circle cx="408" cy="144" r="2" fill="#F7A600" opacity="0.75" />
                <path d="M360,166 L422,166 L448,144 L510,144" fill="none" stroke="#F7A600" strokeOpacity="0.22" strokeWidth="1" />

                {/* RIGHT CIRCUIT CLUSTER (Arbitrage Engine -> Market B) */}
                {/* Fine upper branch */}
                <path d="M730,48 L795,48 L825,74 L910,74" fill="none" stroke="#F7A600" strokeOpacity="0.38" strokeWidth="1.2" />
                <circle cx="755" cy="48" r="2.4" fill="#FFB800" filter="url(#circuitGlow)" />
                <circle cx="882" cy="74" r="2.2" fill="#F7A600" opacity="0.8" />
                {/* Fine middle-upper branch */}
                <path d="M705,74 L774,74 L798,94 L850,94" fill="none" stroke="#F7A600" strokeOpacity="0.3" strokeWidth="1" />
                {/* Main glowing power bus with flow arrow -> */}
                <path d="M685,96 L772,96 L800,118 L844,118" fill="none" stroke="url(#circuitBusRight)" strokeWidth="2.2" filter="url(#circuitGlow)" />
                <polygon points="738,89 752,96 738,103 741,96" fill="#FFB800" filter="url(#circuitGlow)" />
                {/* Fine lower branches */}
                <path d="M695,124 L766,124 L788,144 L844,144" fill="none" stroke="#F7A600" strokeOpacity="0.35" strokeWidth="1.1" />
                <circle cx="792" cy="144" r="2" fill="#F7A600" opacity="0.75" />
                <path d="M690,144 L752,144 L778,166 L840,166" fill="none" stroke="#F7A600" strokeOpacity="0.22" strokeWidth="1" />
              </svg>
            </div>

            <div className="relative z-10 grid gap-6 lg:grid-cols-[1fr_1.18fr_1fr] lg:gap-10 items-center">

              {/* LEFT — EXCHANGE A (BINANCE) */}
              <div
                onMouseEnter={() => setHoveredTarget('exA')}
                onMouseLeave={() => setHoveredTarget(null)}
                className={`relative rounded-2xl border bg-gradient-to-b from-[#1B1712]/95 via-[#131417]/95 to-[#0E0F12]/95 p-5 sm:p-6 transition-all duration-300 ${
                  activeStep === 0 || hoveredTarget === 'exA'
                    ? 'border-[#F7A600]/85 shadow-[0_0_34px_rgba(247,166,0,0.22)] ring-1 ring-[#F7A600]/45'
                    : 'border-[#F7A600]/50 shadow-[0_0_24px_rgba(247,166,0,0.1)] hover:border-[#F7A600]/75'
                }`}
              >
                <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#F7A600]/80 to-transparent" />

                <div className="flex items-center justify-between border-b border-white/10 pb-3.5">
                  <div className="flex items-center gap-2.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#20B26C] shadow-[0_0_10px_rgba(32,178,108,0.8)] animate-pulse-signal" />
                    <span className="font-sans text-xs font-extrabold uppercase tracking-wider text-[#20B26C]">MARKET A</span>
                  </div>
                  <span className="font-sans text-xs font-bold uppercase tracking-wider text-white/90">BINANCE</span>
                </div>

                <div className="mt-4 sm:mt-5">
                  <span className="font-sans text-xs font-medium text-[#A6A8B0]">{selectedPair}</span>
                  <div className="mt-1.5 font-sans text-[26px] sm:text-[34px] font-extrabold text-white tracking-tight tabular-nums leading-none">
                    {current.exA.price}
                  </div>
                </div>

                <div className="mt-5 pt-3.5 border-t border-white/10 font-sans text-xs text-[#A6A8B0] space-y-2">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span>Bid: <strong className="text-white font-bold tabular-nums">{current.exA.bid}</strong></span>
                    <span className="text-white/20" aria-hidden="true">|</span>
                    <span>Ask: <strong className="text-white font-bold tabular-nums">{current.exA.ask}</strong></span>
                  </div>
                  <div>
                    Liquidity: <strong className="text-[#20B26C] font-bold">High</strong>
                  </div>
                </div>

                {hoveredTarget === 'exA' && (
                  <div className="hidden sm:block absolute -top-20 left-1/2 -translate-x-1/2 w-48 rounded-xl border border-[#F7A600] bg-[#1C1D21] p-2.5 font-sans text-[10px] text-white shadow-2xl z-30 pointer-events-none animate-in fade-in zoom-in-95">
                    <div className="font-bold text-[#F7A600]">BINANCE CONNECTED</div>
                    <div>Pair: {selectedPair}</div>
                    <div>Price: {current.exA.price}</div>
                    <div>24H Vol: {current.exA.volume}</div>
                    <div className="text-[#20B26C]">Status: Active Stream</div>
                  </div>
                )}
              </div>

              {/* CENTER — SEAMLESS ARBITRAGE ENGINE REACTOR & LIVE SPREAD CARD */}
              <div
                onMouseEnter={() => setHoveredTarget('engine')}
                onMouseLeave={() => setHoveredTarget(null)}
                className="relative flex flex-col items-center justify-center text-center"
              >
                {/* 3D Metallic Arbitrage Engine Turbine Core (Blends Seamlessly into Dark Frame) */}
                <div className="relative z-10 flex items-center justify-center w-36 h-36 sm:w-48 sm:h-48 mx-auto">
                  <img
                    src="/arbitrage-engine-core.png?v=2"
                    alt="Arbitrage Engine Core"
                    loading="lazy"
                    decoding="async"
                    className={`w-full h-full object-contain mix-blend-screen [mask-image:radial-gradient(circle_at_center,black_66%,transparent_98%)] [-webkit-mask-image:radial-gradient(circle_at_center,black_66%,transparent_98%)] select-none pointer-events-none transition-all duration-500 ${
                      status === 'scanning' ? 'opacity-80 scale-[0.98] animate-pulse' : 'opacity-100 scale-100'
                    }`}
                  />
                </div>

                {/* Pill Status Badge */}
                <div className="relative z-10 -mt-1 inline-flex items-center justify-center rounded-full border border-[#F7A600]/60 bg-[#17130D]/95 px-5 py-1.5 shadow-[0_0_22px_rgba(247,166,0,0.16)] font-sans text-[11px] sm:text-xs font-extrabold tracking-[0.12em] uppercase">
                  {status === 'scanning' ? (
                    <span className="inline-flex items-center gap-2 text-[#A6A8B0] animate-pulse">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#F7A600] animate-ping" />
                      SCANNING MARKETS...
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-2 text-[#F7A600] drop-shadow-[0_0_10px_rgba(247,166,0,0.45)]">
                      <Zap size={14} className="text-[#F7A600] fill-[#F7A600]" />
                      OPPORTUNITY DETECTED
                    </span>
                  )}
                </div>

                {/* Glowing Golden Flare Seam Between Pill & Metrics Card */}
                <div className="relative z-20 mt-2.5 -mb-px flex w-full items-center justify-center pointer-events-none" aria-hidden="true">
                  <div className="h-[2px] w-44 bg-gradient-to-r from-transparent via-[#FFB800] to-transparent" />
                  <div className="absolute h-4 w-28 rounded-full bg-[#F7A600]/55 blur-md" />
                </div>

                {/* Live Arbitrage Spread Calculation Card */}
                <div
                  className={`relative z-10 w-full rounded-2xl border bg-gradient-to-b from-[#1D1812]/95 via-[#141518]/95 to-[#0F1013]/95 px-4 sm:px-5 py-1.5 font-sans transition-all duration-300 overflow-hidden ${
                    activeStep === 1 || hoveredTarget === 'engine'
                      ? 'border-[#F7A600]/90 shadow-[0_0_36px_rgba(247,166,0,0.22)]'
                      : 'border-[#F7A600]/60 shadow-[0_0_24px_rgba(247,166,0,0.12)]'
                  }`}
                >
                  <div className="flex justify-between items-center py-2.5 border-b border-white/10">
                    <span className="text-[11px] font-medium uppercase tracking-wide text-white/85">PRICE DIFFERENCE</span>
                    <strong className="text-[15px] font-extrabold text-white tabular-nums">
                      {status === 'scanning' ? '+$0.00' : current.spread}
                    </strong>
                  </div>

                  <div className="flex justify-between items-center py-2.5 border-b border-white/10">
                    <span className="text-[11px] font-medium uppercase tracking-wide text-white/85">GROSS SPREAD</span>
                    <strong className="text-[15px] font-extrabold text-white tabular-nums">
                      {status === 'scanning' ? '0.00%' : current.gross}
                    </strong>
                  </div>

                  <div className="flex justify-between items-center py-2.5 border-b border-white/10">
                    <span className="text-xs font-medium text-white/85">Estimated Fees</span>
                    <span className="text-sm font-semibold text-[#F6465D] tabular-nums">{current.fee}</span>
                  </div>

                  <div className="flex justify-between items-center py-2.5">
                    <span className="text-[13px] font-bold text-[#F7A600]">Net Potential Edge</span>
                    <span className="text-[15px] font-extrabold text-[#F7A600] tabular-nums">
                      {status === 'scanning' ? '0.00%' : current.net}
                    </span>
                  </div>
                </div>

                {hoveredTarget === 'engine' && (
                  <div className="hidden sm:block absolute -top-20 left-1/2 -translate-x-1/2 w-52 rounded-xl border border-[#F7A600] bg-[#1C1D21] p-2.5 font-sans text-[10px] text-white shadow-2xl z-30 pointer-events-none animate-in fade-in zoom-in-95">
                    <div className="font-bold text-[#F7A600]">HFT ENGINE ACTIVE</div>
                    <div>• Monitoring 30+ exchanges</div>
                    <div>• Comparing tick orderbooks</div>
                    <div>• Evaluating net slippage</div>
                    <div>• Auto Risk Boundary checks</div>
                  </div>
                )}
              </div>

              {/* RIGHT — EXCHANGE B (BYBIT) */}
              <div
                onMouseEnter={() => setHoveredTarget('exB')}
                onMouseLeave={() => setHoveredTarget(null)}
                className={`relative rounded-2xl border bg-gradient-to-b from-[#1B1712]/95 via-[#131417]/95 to-[#0E0F12]/95 p-5 sm:p-6 transition-all duration-300 ${
                  activeStep === 2 || hoveredTarget === 'exB'
                    ? 'border-[#F7A600]/85 shadow-[0_0_34px_rgba(247,166,0,0.22)] ring-1 ring-[#F7A600]/45'
                    : 'border-[#F7A600]/50 shadow-[0_0_24px_rgba(247,166,0,0.1)] hover:border-[#F7A600]/75'
                }`}
              >
                <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#F7A600]/80 to-transparent" />

                <div className="flex items-center justify-between border-b border-white/10 pb-3.5">
                  <div className="flex items-center gap-2.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#F7A600] shadow-[0_0_10px_rgba(247,166,0,0.8)] animate-pulse-signal" />
                    <span className="font-sans text-xs font-extrabold uppercase tracking-wider text-[#F7A600]">MARKET B</span>
                  </div>
                  <span className="font-sans text-xs font-bold uppercase tracking-wider text-white/90">BYBIT</span>
                </div>

                <div className="mt-4 sm:mt-5">
                  <span className="font-sans text-xs font-medium text-[#A6A8B0]">{selectedPair}</span>
                  <div className="mt-1.5 font-sans text-[26px] sm:text-[34px] font-extrabold text-white tracking-tight tabular-nums leading-none">
                    {current.exB.price}
                  </div>
                </div>

                <div className="mt-5 pt-3.5 border-t border-white/10 font-sans text-xs text-[#A6A8B0] space-y-2">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span>Bid: <strong className="text-white font-bold tabular-nums">{current.exB.bid}</strong></span>
                    <span className="text-white/20" aria-hidden="true">|</span>
                    <span>Ask: <strong className="text-white font-bold tabular-nums">{current.exB.ask}</strong></span>
                  </div>
                  <div>
                    Liquidity: <strong className="text-[#20B26C] font-bold">High</strong>
                  </div>
                </div>

                {hoveredTarget === 'exB' && (
                  <div className="hidden sm:block absolute -top-20 left-1/2 -translate-x-1/2 w-48 rounded-xl border border-[#F7A600] bg-[#1C1D21] p-2.5 font-sans text-[10px] text-white shadow-2xl z-30 pointer-events-none animate-in fade-in zoom-in-95">
                    <div className="font-bold text-[#F7A600]">BYBIT CONNECTED</div>
                    <div>Pair: {selectedPair}</div>
                    <div>Price: {current.exB.price}</div>
                    <div>24H Vol: {current.exB.volume}</div>
                    <div className="text-[#20B26C]">Status: Active Stream</div>
                  </div>
                )}
              </div>

            </div>
          </div>
        </Reveal>

      </div>
    </section>
  );
}

function Home() {
  const [activeFaq, setActiveFaq] = useState(0);
  const [activePair, setActivePair] = useState('BTC/USDT');

  const processSteps: { number: string; title: string; copy: string; icon: LucideIcon }[] = [
    { number: '01', title: 'Observe', copy: 'A live market engine monitors spreads, liquidity, fees, and exchange conditions across global markets.', icon: Eye },
    { number: '02', title: 'Qualify', copy: 'Our intelligence engine analyzes market discrepancies and identifies opportunities that meet defined trading criteria.', icon: BrainCircuit },
    { number: '03', title: 'Execute', copy: 'When an opportunity meets the required conditions, the execution engine acts with speed and precision.', icon: Zap },
  ];

  return (
    <div>
      <section className="relative overflow-hidden border-b border-border/70">
        <AiTradingBotHeroBg activePair={activePair} />
        <div className="absolute inset-0 grid-fade opacity-70" />
        <div className="relative mx-auto grid max-w-7xl items-center gap-8 sm:gap-12 lg:gap-14 px-4 sm:px-5 pb-12 pt-10 sm:pb-20 sm:pt-16 lg:grid-cols-[1.05fr_.95fr] lg:px-8 lg:pb-28 lg:pt-24">
          <motion.div initial="hidden" animate="show" variants={stagger}>
            <motion.h1 variants={reveal} className="font-display max-w-3xl text-balance text-[2.1rem] font-extrabold leading-[1.08] tracking-[-0.035em] text-foreground sm:text-5xl lg:text-[5.5rem] lg:leading-[1.04]">
              Capture Arbitrage Edge<br />
              <span className="text-primary font-bold">across global markets</span><br />
              at machine speed.
            </motion.h1>
            <motion.p variants={reveal} className="mt-4 sm:mt-6 max-w-xl text-sm sm:text-base lg:text-lg leading-relaxed text-muted-foreground/90">
              NexaTraders continuously scans cross-exchange liquidity, detects micro price gaps between 18+ venues, and routes trades automatically with sub-14ms precision.
            </motion.p>
            <motion.div variants={reveal} className="mt-6 sm:mt-8 flex flex-col sm:flex-row sm:flex-wrap gap-3">
              <ButtonLink href="/packages" className="w-full sm:w-auto py-3 sm:py-2.5">
                Explore packages <ArrowRight size={15} />
              </ButtonLink>
              <ButtonLink href="/trades" variant="outline" className="w-full sm:w-auto py-3 sm:py-2.5">
                <Play size={14} /> See live engine in action
              </ButtonLink>
            </motion.div>
          </motion.div>
          <motion.div initial={{ opacity: 0, scale: 0.96, y: 18 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.2 }} className="lg:pt-3">
            <ScanPanel activePair={activePair} setActivePair={setActivePair} />
          </motion.div>
        </div>
        <ExchangeTicker />
      </section>

      <main>
        <section className="mx-auto max-w-7xl px-4 sm:px-5 py-10 sm:py-20 lg:px-8 lg:py-28">
          <div className="grid grid-cols-3 gap-3 border-b border-border pb-10 sm:gap-0 sm:pb-16 sm:divide-x sm:divide-border">
            <Reveal className="rounded-xl border border-border/70 bg-card/40 p-3 sm:rounded-none sm:border-0 sm:bg-transparent sm:p-0 sm:px-8 sm:first:pl-0">
              <p className="font-sans text-[9px] sm:text-[10px] uppercase tracking-[.14em] sm:tracking-[.18em] text-muted-foreground">Capital routed</p>
              <p className="mt-2 sm:mt-3 text-xl sm:text-4xl font-semibold tracking-[-.04em] tabular-nums">$1.5M</p>
              <p className="mt-1 sm:mt-2 text-[11px] sm:text-sm text-accent">↑ 18.6% QTD</p>
            </Reveal>
            <Reveal className="rounded-xl border border-border/70 bg-card/40 p-3 sm:rounded-none sm:border-0 sm:bg-transparent sm:p-0 sm:px-8" delay={.08}>
              <p className="font-sans text-[9px] sm:text-[10px] uppercase tracking-[.14em] sm:tracking-[.18em] text-muted-foreground">Latency</p>
              <p className="mt-2 sm:mt-3 text-xl sm:text-4xl font-semibold tracking-[-.04em] tabular-nums">42<span className="text-xs sm:text-xl text-primary">ms</span></p>
              <p className="mt-1 sm:mt-2 text-[11px] sm:text-sm text-muted-foreground">tick to signal</p>
            </Reveal>
            <Reveal className="rounded-xl border border-border/70 bg-card/40 p-3 sm:rounded-none sm:border-0 sm:bg-transparent sm:p-0 sm:px-8 sm:pr-0" delay={.16}>
              <p className="font-sans text-[9px] sm:text-[10px] uppercase tracking-[.14em] sm:tracking-[.18em] text-muted-foreground">Markets</p>
              <p className="mt-2 sm:mt-3 text-xl sm:text-4xl font-semibold tracking-[-.04em] tabular-nums">18</p>
              <p className="mt-1 sm:mt-2 text-[11px] sm:text-sm text-muted-foreground">24/7 venues</p>
            </Reveal>
          </div>
        </section>

        <section className="mx-auto max-w-7xl px-4 sm:px-5 pb-14 sm:pb-24 lg:px-8 lg:pb-32"><div className="grid gap-8 sm:gap-14 lg:grid-cols-[.8fr_1.2fr]"><Reveal><SectionHeading title="Turn Market Price Differences Into Automated Opportunities." copy="Our automated crypto arbitrage technology continuously monitors market differences across supported exchanges and identifies potential arbitrage opportunities." /><div className="mt-6 sm:mt-8"><ButtonLink href="/about" variant="outline" className="w-full sm:w-auto">Our operating principles <ArrowRight size={15} /></ButtonLink></div></Reveal><motion.div initial="hidden" whileInView="show" viewport={{ once: true, margin: '-60px' }} variants={stagger} className="grid gap-3">{processSteps.map(({ number, title, copy, icon: Icon }) => <motion.div key={number} variants={reveal} className="group flex gap-3.5 sm:gap-5 rounded-xl border border-border bg-card/60 p-4 sm:p-5 hover-lift"><span className="font-sans text-xs font-semibold text-primary pt-0.5">{number}</span><span className="grid h-9 w-9 sm:h-10 sm:w-10 shrink-0 place-items-center rounded-lg bg-secondary text-primary"><Icon size={18} /></span><div className="min-w-0 flex-1"><h3 className="text-base sm:text-lg font-semibold tracking-[-.02em]">{title}</h3><p className="mt-1 text-xs sm:text-sm leading-relaxed text-muted-foreground">{copy}</p></div><ArrowUpRight size={15} className="hidden sm:block ml-auto shrink-0 text-muted-foreground/40 transition-transform group-hover:-translate-y-1 group-hover:translate-x-1 group-hover:text-primary" /></motion.div>)}</motion.div></div></section>

        {/* New Exchanges Integrated Section (Placed directly below The Loop section) */}
        <ExchangesIntegratedSection />

        {/* Interactive "What Is Crypto Arbitrage?" Section */}
        <WhatIsCryptoArbitrageSection />

        <section className="border-y border-border bg-[#17181C]"><div className="mx-auto grid max-w-7xl gap-8 sm:gap-12 px-4 sm:px-5 py-14 sm:py-20 lg:grid-cols-[.9fr_1.1fr] lg:px-8 lg:py-28"><Reveal><SectionHeading title="See the market thinking in real time." copy="The dashboard is designed to answer the useful questions: what moved, what changed, and why did the engine choose this route?" /></Reveal><Reveal delay={.12}><div className="overflow-hidden rounded-2xl border border-primary/30 bg-[#17181C] p-1.5 sm:p-3 shadow-[0_0_50px_rgba(247,166,0,0.16)] backdrop-blur-xl"><div className="relative overflow-hidden rounded-xl border border-border/80 bg-black aspect-video"><video src="/trade-recording.mp4" autoPlay loop muted playsInline className="h-full w-full object-cover rounded-xl shadow-2xl pointer-events-none" data-testid="video-trade-recording" /></div></div></Reveal></div></section>

        <section className="relative overflow-hidden w-full py-14 sm:py-20 lg:py-28" data-testid="section-built-underneath"><AiArbitrageInteractiveFullBg /><div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-5 lg:px-8"><Reveal><SectionHeading title="Fast where it matters. Quiet where it should be." copy="The infrastructure is purpose-built for a market that changes between one refresh and the next." /></Reveal><div className="mt-8 sm:mt-12 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"><Reveal delay={.04}><Feature icon={Network} title="18 venues" copy="One connected view across the exchanges that matter." /></Reveal><Reveal delay={.1}><Feature icon={Cpu} title="42ms decisions" copy="Low-latency scoring from raw tick to clear action." /></Reveal><Reveal delay={.16}><Feature icon={LockKeyhole} title="Bounded access" copy="Permissions and limits are part of every strategy." /></Reveal><Reveal delay={.22}><Feature icon={FileCheck2} title="Readable audit" copy="A reason attached to every meaningful decision." /></Reveal></div></div></section>

        <section className="border-y border-[#303136] bg-[#17181C]"><div className="mx-auto grid max-w-7xl gap-8 sm:gap-12 px-4 sm:px-5 py-14 sm:py-20 lg:grid-cols-[1.1fr_.9fr] lg:items-center lg:px-8 lg:py-28"><Reveal><div className="relative rounded-2xl border border-[#303136] bg-[#1C1D21] p-5 sm:p-8 lg:p-10 shadow-lg overflow-hidden group hover:border-[#F7A600]/45 transition-colors duration-200"><div className="absolute top-0 right-0 w-56 h-56 bg-[#F7A600]/8 rounded-full blur-3xl -translate-y-1/2 translate-x-1/2 pointer-events-none" /><h3 className="text-xl font-bold tracking-tight text-white sm:text-3xl lg:text-4xl leading-snug sm:leading-tight">One Asset. Multiple Markets.<br /><span className="text-[#F7A600] font-extrabold">One Intelligent Engine.</span></h3><p className="mt-3 sm:mt-4 text-sm leading-relaxed text-[#A6A8B0] max-w-xl">Crypto markets operate across multiple venues, creating temporary price differences. Arbitrage technology monitors these differences and evaluates whether an opportunity meets defined trading conditions.</p><div className="my-6 sm:my-8 h-px bg-[#303136]" /><div className="flex flex-wrap items-center gap-4"><ButtonLink href="/register" variant="outline" className="w-full sm:w-auto font-sans text-xs py-3 sm:py-2.5">Open an Account →</ButtonLink></div></div></Reveal><Reveal delay={.12}><SectionHeading eyebrow="Security, not theatre" title="Your controls are part of the strategy." copy="We believe the most trustworthy automation is legible. Every package is built around clear permissions, visible boundaries, and a human-readable history." /></Reveal></div></section>

        <section className="mx-auto max-w-4xl px-4 sm:px-5 py-14 sm:py-20 lg:py-28"><Reveal><SectionHeading eyebrow="Questions, answered" title="The short version." align="center" /></Reveal><div className="mt-8 sm:mt-10 divide-y divide-border border-y border-border">{faqs.map(([question, answer], index) => <Reveal key={question} delay={index * .04}><div><button onClick={() => setActiveFaq(activeFaq === index ? -1 : index)} className="flex w-full items-center justify-between gap-4 sm:gap-6 py-4 sm:py-5 text-left" data-testid={`button-faq-${index}`}><span className="text-sm sm:text-base font-medium leading-snug">{question}</span><ChevronDown size={17} className={`shrink-0 text-muted-foreground transition-transform ${activeFaq === index ? 'rotate-180 text-primary' : ''}`} /></button><AnimatePresence initial={false}>{activeFaq === index && <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden"><p className="max-w-2xl pb-4 sm:pb-5 text-xs sm:text-sm leading-relaxed text-muted-foreground">{answer}</p></motion.div>}</AnimatePresence></div></Reveal>)}</div><div className="mt-7 sm:mt-8 text-center"><ButtonLink href="/contact" variant="outline" className="w-full sm:w-auto">Ask a different question <MessageCircle size={15} /></ButtonLink></div></section>

      </main>
    </div>
  );
}

function Feature({ icon: Icon, title, copy }: { icon: typeof Globe2; title: string; copy: string }) {
  return <div className="hover-lift rounded-xl border border-border bg-card/60 p-5"><span className="grid h-9 w-9 place-items-center rounded-lg bg-primary/10 text-primary"><Icon size={17} /></span><h3 className="mt-5 font-semibold">{title}</h3><p className="mt-2 text-sm leading-6 text-muted-foreground">{copy}</p></div>;
}

function PageIntro({ eyebrow, title, copy }: { eyebrow: string; title: string; copy: string }) {
  return <section className="relative overflow-hidden border-b border-border"><div className="absolute inset-0 grid-fade opacity-60" /><div className="relative mx-auto max-w-7xl px-5 pb-16 pt-16 lg:px-8 lg:pb-24 lg:pt-24"><Reveal><SectionHeading eyebrow={eyebrow} title={title} copy={copy} /></Reveal></div></section>;
}

function AiArbitrageInteractiveFullBg() {
  const [mousePos, setMousePos] = useState({ x: 50, y: 50 });
  const [pulse, setPulse] = useState(0);
  const [activeNode, setActiveNode] = useState<string | null>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      setPulse((p) => (p + 1) % 100);
    }, 70);
    return () => clearInterval(timer);
  }, []);

  const sideNodes = [
    // Left side margin nodes
    { id: 'binance', name: 'Binance Spot Hub', pos: 'left-[2.5%] top-[15%]', ping: '12ms', rateLabel: 'Rate', rate: '1,842 ops/s' },
    { id: 'neural', name: 'Arbitrage Signal Matrix', pos: 'left-[2%] top-[45%]', ping: '8ms', rateLabel: 'Spread', rate: '+2.84%' },
    { id: 'risk', name: 'Automated Risk Guard', pos: 'left-[3%] bottom-[15%]', ping: '0ms', rateLabel: 'Protection', rate: '100% Active' },

    // Right side margin nodes
    { id: 'kraken', name: 'Kraken Liquidity Pool', pos: 'right-[2.5%] top-[18%]', ping: '14ms', rateLabel: 'Spread', rate: '+0.48%' },
    { id: 'bybit', name: 'Bybit Execution Router', pos: 'right-[2%] top-[48%]', ping: '11ms', rateLabel: 'Slippage', rate: '0.00%' },
    { id: 'vault', name: 'Instant Settlement Vault', pos: 'right-[3%] bottom-[18%]', ping: '16ms', rateLabel: 'Routed', rate: '$142.8M' },
  ];

  return (
    <div
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const x = ((e.clientX - rect.left) / rect.width) * 100;
        const y = ((e.clientY - rect.top) / rect.height) * 100;
        setMousePos({ x, y });
      }}
      className="absolute inset-0 w-full overflow-hidden select-none pointer-events-auto z-0 bg-[#0D0E10]"
      data-testid="bg-ai-arbitrage-full-interactive"
    >
      {/* 1. Dynamic Full-Screen Cursor Spotlight */}
      <div
        className="pointer-events-none absolute h-[750px] w-[750px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(247,166,0,0.16)_0%,rgba(32,178,108,0.08)_40%,transparent_75%)] blur-3xl transition-all duration-150"
        style={{ left: `${mousePos.x}%`, top: `${mousePos.y}%` }}
      />

      {/* 2. Full-Width Cyber Neural Grid */}
      <div className="absolute inset-0 bg-[linear-gradient(to_right,#F7A60014_1px,transparent_1px),linear-gradient(to_bottom,#F7A60014_1px,transparent_1px)] bg-[size:4rem_4rem] [mask-image:radial-gradient(ellipse_90%_80%_at_50%_50%,#000_80%,transparent_100%)] opacity-80" />

      {/* 3. Glowing Center Ambient Flares anchored behind cards */}
      <div className="absolute left-1/2 top-1/2 h-[600px] w-[900px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(247,166,0,0.16)_0%,rgba(32,178,108,0.07)_50%,transparent_80%)] blur-3xl pointer-events-none" />

      {/* 4. Interactive Floating Telemetry Nodes in Left & Right Side Margins */}
      {sideNodes.map((node) => {
        const isActive = activeNode === node.id;
        return (
          <div
            key={node.id}
            onMouseEnter={() => setActiveNode(node.id)}
            onMouseLeave={() => setActiveNode(null)}
            className={`absolute hidden xl:block cursor-pointer transition-all duration-300 ${node.pos} ${
              isActive ? 'scale-105 z-30' : 'hover:scale-102 z-20'
            }`}
          >
            <div className={`rounded-2xl border p-4 font-sans text-xs backdrop-blur-2xl transition-all duration-200 shadow-xl ${
              isActive
                ? 'border-primary/70 bg-[#1C1D21]/95 text-foreground shadow-[0_0_35px_rgba(247,166,0,0.16)]'
                : 'border-[#303136] bg-[#1C1D21]/85 text-muted-foreground hover:border-white/25 hover:text-foreground'
            }`}>
              <div className="flex items-center gap-2.5 font-bold text-xs text-foreground">
                <span className={`h-2.5 w-2.5 rounded-full ${isActive ? 'bg-emerald-400 shadow-[0_0_10px_#20B26C] animate-pulse' : 'bg-primary'}`} />
                {node.name}
              </div>
              <div className="mt-2.5 flex items-center justify-between gap-4 text-[11px]">
                <span className="text-muted-foreground">{node.rateLabel}: <strong className="text-foreground font-semibold">{node.rate}</strong></span>
                <span className="px-2 py-0.5 rounded-md bg-[#20B26C]/10 text-[#20B26C] font-semibold border border-[#20B26C]/20 text-[10px]">{node.ping}</span>
              </div>
              {isActive && (
                <div className="mt-2.5 border-t border-[#303136] pt-2 text-[10px] text-[#20B26C] font-semibold flex items-center gap-1 animate-pulse">
                  ✓ Connected to HFT Execution Router
                </div>
              )}
            </div>
          </div>
        );
      })}

      {/* 5. Full-Width SVG Laser Network connecting side margins to center */}
      <svg className="absolute inset-0 h-full w-full opacity-70" preserveAspectRatio="xMidYMid slice" viewBox="0 0 1920 1080">
        <defs>
          <linearGradient id="fullLaserGradient" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#F7A600" stopOpacity="0.9" />
            <stop offset="50%" stopColor="#20B26C" stopOpacity="0.8" />
            <stop offset="100%" stopColor="#FFB800" stopOpacity="0.9" />
          </linearGradient>

          <filter id="laserGlow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Laser Beams Spanning Across Screen */}
        <g stroke="url(#fullLaserGradient)" strokeWidth="2" fill="none" filter="url(#laserGlow)">
          {/* Left Margin to Center Cards */}
          <path d="M 80 180 Q 480 120, 960 280 T 1840 180" strokeDasharray="12 6" className="chart-draw" />
          <path d="M 60 500 Q 480 420, 960 480 T 1860 500" strokeDasharray="10 5" opacity="0.75" />
          <path d="M 100 860 Q 600 960, 960 800 T 1820 860" strokeDasharray="14 6" opacity="0.85" />
        </g>

        {/* Traveling Signal Light Particles across full width */}
        <circle cx={60 + (pulse * 18.5) % 1800} cy={180 + Math.sin(pulse * 0.1) * 35} r="5" fill="#FFB800" filter="url(#laserGlow)" />
        <circle cx={1860 - (pulse * 17.5) % 1800} cy={860 - Math.sin(pulse * 0.1) * 30} r="5" fill="#20B26C" filter="url(#laserGlow)" />
        <circle cx={100 + (pulse * 16.5) % 1700} cy={500 + Math.cos(pulse * 0.1) * 25} r="4" fill="#F7A600" filter="url(#laserGlow)" />
      </svg>
    </div>
  );
}

function PackagesPage() {
  const [, setLocation] = useLocation();
  const [selectedTier, setSelectedTier] = useState<string>('Rise');
  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [modalTier, setModalTier] = useState<string>('Rise');

  const modalTierData = useMemo(() => packages.find((p) => p.name === modalTier) || packages[3] || packages[0], [modalTier]);

  const openTerminalModal = (tierName: string) => {
    setModalTier(tierName);
    setSelectedTier(tierName);
    setModalOpen(true);
  };

  const flagshipSolutions = [
    {
      num: '01',
      eyebrow: '01 / SPOT MARKETPLACE',
      title: 'Spot Marketplace',
      desc1: 'Continuously scan 25+ exchanges in real time to find the true best bid and ask.',
      desc2: 'Execute trades at optimal lowest buy and highest sell price across all liquidity sources.',
      tags: ['25+ Exchanges', 'Best Bid & Ask'],
      actionLabel: 'Explore live feed',
      actionTarget: '/trades',
      visual: 'spot' as const,
      image: '/solution-spot-marketplace.png',
      imageAlt: '3D Multi-Exchange Spot Order-Book & Liquidity Hub',
      icon: Network,
    },
    {
      num: '02',
      eyebrow: '02 / ARBITRAGE BOT',
      title: 'Arbitrage BOT',
      desc1: 'Market-neutral spread execution across multiple Crypto Exchanges with institutional-grade risk controls.',
      desc2: 'Ensures balanced exposure and efficient arbitrage across all liquidity sources.',
      tags: ['Market-Neutral', 'Risk Controls'],
      actionLabel: 'View live executions',
      actionTarget: '/trades',
      visual: 'bot' as const,
      image: '/solution-arbitrage-bot.png',
      imageAlt: '3D Autonomous Arbitrage Bot Spread Execution Core',
      icon: Cpu,
    },
    {
      num: '03',
      eyebrow: '03 / AI PERPETUAL FUTURES',
      title: 'AI Perpetual Futures',
      desc1: 'One-tap protection (MarginOn) with smart entries and live risk control.',
      desc2: 'AI-driven probability scoring with confidence indicators before every order.',
      tags: ['MarginOn Protection', 'Probability Scoring', 'Live Risk Control'],
      actionLabel: 'Choose a plan',
      actionTarget: '#package-cards',
      visual: 'futures' as const,
      image: '/solution-ai-futures.png',
      imageAlt: '3D AI Perpetual Futures Prediction Chart with MarginOn Shield',
      icon: BrainCircuit,
    },
  ];

  const transactionFlowSteps = [
    {
      step: '01',
      title: 'Create Account',
      desc: 'Register your Nexa account',
      image: '/flow-step-01.png',
      target: '/register',
    },
    {
      step: '02',
      title: 'Choose Subscription',
      desc: 'Select your preferred plan',
      image: '/flow-step-02.png',
      target: '#package-cards',
    },
    {
      step: '03',
      title: 'Deposit Amount',
      desc: 'Fund your wallet with USDT',
      image: '/flow-step-03.png',
      target: '/dashboard',
    },
    {
      step: '04',
      title: 'Purchase Subscription',
      desc: 'Activate your selected plan',
      image: '/flow-step-04.png',
      target: '#package-cards',
    },
    {
      step: '05',
      title: 'Complete KYC',
      desc: 'Verify your identity',
      image: '/flow-step-05.png',
      target: '/dashboard',
    },
    {
      step: '06',
      title: 'Trading & Daily ROI Credit',
      desc: 'Trading rewards, subject to conditions',
      image: '/flow-step-06.png',
      target: '/trades',
    },
  ];

  return (
    <div className="relative overflow-hidden bg-[#0D0E10] text-foreground font-sans">
      {/* 1. HERO SECTION */}
      <section className="relative overflow-hidden border-b border-[#303136] bg-gradient-to-b from-[#0D0E10] via-[#17181C] to-[#0D0E10] pt-14 pb-12 sm:pt-24 sm:pb-20 lg:pt-32 lg:pb-28">
        {/* Glowing Background Light Ring / Vortex */}
        <div className="absolute top-[-120px] left-1/2 -translate-x-1/2 w-[900px] sm:w-[1200px] h-[600px] sm:h-[750px] bg-[radial-gradient(ellipse_at_center,rgba(247,166,0,0.22)_0%,rgba(247,166,0,0.12)_45%,transparent_85%)] blur-[95px] pointer-events-none rounded-full" />
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#F7A6000D_1px,transparent_1px),linear-gradient(to_bottom,#F7A6000D_1px,transparent_1px)] bg-[size:3rem_3rem] opacity-50 pointer-events-none" />

        <div className="relative z-10 mx-auto max-w-[1500px] px-4 sm:px-5 lg:px-8 text-center">
          <Reveal>
            {/* Main Headline */}
            <h1 className="text-[1.95rem] font-extrabold tracking-tight text-foreground sm:text-5xl lg:text-7xl leading-[1.1] max-w-5xl mx-auto">
              Choose Your Arbitrage Trading Plan
            </h1>
            
            {/* Subheadline */}
            <p className="mx-auto mt-4 sm:mt-6 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
              Flexible subscription plans built for intelligent crypto trading and automated digital asset growth.
            </p>

            {/* Hero CTAs */}
            <div className="mt-7 sm:mt-9 flex flex-col sm:flex-row sm:flex-wrap items-center justify-center gap-3 sm:gap-4 font-sans">
              <button
                onClick={() => {
                  document.getElementById('package-cards')?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="w-full sm:w-auto justify-center rounded-xl sm:rounded-2xl bg-[#F7A600] hover:bg-[#FFB800] px-6 sm:px-8 py-3.5 sm:py-4 font-sans text-sm font-bold text-primary-foreground shadow-lg shadow-primary/25 transition-all hover:scale-105 hover:shadow-xl hover:shadow-primary/40 flex items-center gap-2"
                data-testid="button-hero-view-packages"
              >
                View Packages <ArrowRight size={16} />
              </button>
              <button
                onClick={() => setLocation('/register')}
                className="w-full sm:w-auto justify-center rounded-xl sm:rounded-2xl border border-[#303136] bg-white/[0.05] px-6 sm:px-8 py-3.5 sm:py-4 font-sans text-sm font-semibold text-foreground backdrop-blur-md transition-all hover:bg-white/10 hover:border-primary/60 flex items-center gap-2"
                data-testid="button-hero-open-account"
              >
                Open an account <ArrowUpRight size={15} />
              </button>
            </div>
          </Reveal>
        </div>
      </section>

      {/* 2. PACKAGE OVERVIEW (6 SUBSCRIPTION PLANS CARDS) */}
      <section id="package-cards" className="relative overflow-hidden w-full py-14 sm:py-24 lg:py-28 bg-[#0D0E10]" data-testid="section-packages">
        <div className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 w-[780px] h-[340px] bg-[#F7A600]/[0.05] blur-[150px] rounded-full" />

        <div className="relative z-10 mx-auto max-w-[1180px] px-4 sm:px-6 lg:px-8">
          <Reveal>
            <div className="text-center max-w-2xl mx-auto mb-10 sm:mb-14">
              <h2 className="text-[1.75rem] font-extrabold tracking-tight text-foreground sm:text-4xl lg:text-5xl">
                Subscription Plans
              </h2>
              <p className="mt-2.5 sm:mt-3 text-sm text-muted-foreground sm:text-base">
                Choose the plan that fits your trading strategy and account level.
              </p>
            </div>
          </Reveal>

          {/* 6 INSTITUTIONAL DARK-GOLD CARDS (3×2 SYMMETRICAL GRID ON DESKTOP) */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6 items-stretch">
            {packages.map((tier) => {
              const isSelected = selectedTier === tier.name;
              const isRise = tier.name === 'Rise';
              const isSupreme = tier.name === 'Supreme';

              return (
                <Reveal key={tier.name} className="h-full">
                  <div
                    onClick={() => openTerminalModal(tier.name)}
                    className={`group relative flex h-full cursor-pointer flex-col justify-between overflow-hidden rounded-2xl p-6 sm:p-7 transition-all duration-300 font-sans ${
                      isRise
                        ? 'border border-[#F7A600]/80 bg-gradient-to-b from-[#1C1D21] via-[#17181C] to-[#0D0E10] shadow-[0_20px_50px_-28px_rgba(247,166,0,0.22)] hover:-translate-y-1 hover:border-[#FFB800]'
                        : isSupreme
                        ? 'border border-[#F7A600]/40 bg-gradient-to-b from-[#1C1D21] via-[#17181C] to-[#0D0E10] shadow-[0_18px_44px_-28px_rgba(247,166,0,0.16)] hover:-translate-y-1 hover:border-[#F7A600]/75'
                        : isSelected
                        ? 'border border-[#F7A600]/60 bg-gradient-to-b from-[#1C1D21] via-[#17181C] to-[#0D0E10] hover:-translate-y-1'
                        : 'border border-[#303136] bg-gradient-to-b from-[#17181C] via-[#17181C] to-[#0D0E10] hover:-translate-y-1 hover:border-[#F7A600]/45 hover:from-[#1C1D21] hover:via-[#17181C] hover:to-[#0D0E10]'
                    }`}
                    data-testid={`card-tier-${tier.name.toLowerCase()}`}
                  >
                    {/* Subtle Top Specular Hairline */}
                    <div
                      className={`pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent ${
                        isRise ? 'via-[#FFB800]/75' : isSupreme ? 'via-[#F7A600]/45' : 'via-white/15'
                      } to-transparent`}
                    />

                    <div>
                      {/* Card Header: Square Gold Icon + Title & Subtitle */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3.5">
                          <div
                            className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl border transition-colors duration-300 ${
                              isRise
                                ? 'border-[#F7A600]/45 bg-[#F7A600]/12 text-[#F7A600]'
                                : isSupreme
                                ? 'border-[#F7A600]/35 bg-[#F7A600]/10 text-[#F7A600]'
                                : 'border-[#303136] bg-white/[0.03] text-[#F7A600]/90 group-hover:border-[#F7A600]/35 group-hover:bg-[#F7A600]/10'
                            }`}
                          >
                            {tier.name === 'Spark' && <Zap size={19} strokeWidth={1.75} />}
                            {tier.name === 'Boost' && <Layers size={19} strokeWidth={1.75} />}
                            {tier.name === 'Pulse' && <Sparkles size={19} strokeWidth={1.75} />}
                            {tier.name === 'Rise' && <TrendingUp size={19} strokeWidth={1.75} />}
                            {tier.name === 'Titan' && <Gem size={19} strokeWidth={1.75} />}
                            {tier.name === 'Supreme' && <Crown size={19} strokeWidth={1.75} />}
                          </div>
                          <div>
                            <h3 className="text-[19px] font-semibold tracking-tight text-white/95 leading-snug">
                              {tier.name}
                            </h3>
                            <p className="mt-0.5 text-xs text-white/45 leading-snug">
                              {tier.tagline}
                            </p>
                          </div>
                        </div>

                        {isRise && (
                          <span className="shrink-0 rounded-full border border-[#F7A600]/35 bg-[#F7A600]/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#F7A600]">
                            Popular
                          </span>
                        )}
                        {isSupreme && (
                          <span className="shrink-0 rounded-full border border-[#F7A600]/30 bg-[#F7A600]/[0.08] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#F7A600]/90">
                            VIP
                          </span>
                        )}
                      </div>

                      {/* Gold Account Amount */}
                      <div className="mt-7">
                        <div className="flex items-baseline gap-2">
                          <span className="text-[2.35rem] sm:text-[2.55rem] font-semibold tracking-tight text-[#F7A600] leading-none tabular-nums">
                            {tier.amount.replace('$', '')}
                          </span>
                          <span className="text-xs font-semibold uppercase tracking-[0.12em] text-[#F7A600]/80">
                            USDT
                          </span>
                        </div>
                        <p className="mt-2.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/40">
                          ACCOUNT AMOUNT
                        </p>
                      </div>

                      {/* Hairline Divider */}
                      <div className="my-6 h-px bg-white/[0.07]" />

                      {/* Clean Institutional Key-Value Specs */}
                      <div className="space-y-3.5 text-[13px]">
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-white/55">Daily ROI</span>
                          <span className="font-medium text-[#F7A600] tabular-nums">{tier.daily}</span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-white/55">Monthly Rate</span>
                          <span className="font-medium text-[#F7A600] tabular-nums">{tier.monthlyRate}</span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-white/55">Total ROI</span>
                          <span className="font-medium text-[#F7A600] tabular-nums">{tier.roi}</span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-white/55">Total return</span>
                          <span className="font-medium text-white/90 tabular-nums">{tier.returnAmount}</span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-white/55">Activity in your dashboard</span>
                          <Check size={14} className="text-[#F7A600]" />
                        </div>
                      </div>
                    </div>

                    {/* Full-Width CTA Button */}
                    <div className="mt-7">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          openTerminalModal(tier.name);
                        }}
                        className={`w-full rounded-xl py-3 px-4 text-[13px] font-semibold transition-all duration-200 flex items-center justify-center gap-2 ${
                          isRise
                            ? 'bg-[#F7A600] hover:bg-[#FFB800] text-[#0D0E10] shadow-[0_8px_24px_-6px_rgba(247,166,0,0.22)] hover:brightness-105'
                            : 'border border-white/[0.1] bg-white/[0.025] text-[#F7A600] hover:border-[#F7A600]/55 hover:bg-[#F7A600]/[0.09] hover:text-[#FFB800]'
                        }`}
                        data-testid={`button-choose-plan-${tier.name.toLowerCase()}`}
                      >
                        <span>Choose {tier.name}</span>
                        <ArrowRight size={14} className="transition-transform duration-200 group-hover:translate-x-0.5" />
                      </button>
                    </div>
                  </div>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. FLAGSHIP SOLUTIONS */}
      <section className="relative overflow-hidden border-t border-[#303136] bg-[#0D0E10] py-16 sm:py-24 lg:py-28 font-sans">
        <div className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[900px] h-[420px] bg-[#F7A600]/[0.045] blur-[160px] rounded-full" />

        <div className="relative z-10 mx-auto max-w-[1180px] px-4 sm:px-6 lg:px-8">
          <Reveal>
            <div className="text-center max-w-2xl mx-auto mb-10 sm:mb-14">
              <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#F7A600]/85">
                Core Trading Infrastructure
              </p>
              <h2 className="mt-2.5 text-[1.75rem] font-extrabold tracking-tight text-foreground sm:text-4xl lg:text-5xl">
                Flagship Solutions
              </h2>
              <p className="mt-3 text-sm text-white/50 sm:text-base">
                Institutional-grade execution engines engineered for liquidity routing, market-neutral arbitrage, and AI-guided risk control.
              </p>
            </div>
          </Reveal>

          {/* 2-UP + PANORAMIC BENTO GRID */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6 items-stretch">
            {flagshipSolutions.map((sol) => {
              const Icon = sol.icon;
              const isPanoramic = sol.visual === 'futures';

              const handleSolutionAction = () => {
                if (sol.actionTarget.startsWith('#')) {
                  document.getElementById(sol.actionTarget.slice(1))?.scrollIntoView({ behavior: 'smooth' });
                } else {
                  setLocation(sol.actionTarget);
                }
              };

              return (
                <Reveal key={sol.num} className={`h-full ${isPanoramic ? 'lg:col-span-2' : ''}`}>
                  <div className="group relative flex h-full flex-col justify-between overflow-hidden rounded-2xl border border-[#303136] bg-gradient-to-br from-[#1C1D21] via-[#17181C] to-[#0D0E10] p-6 sm:p-8 transition-all duration-200 hover:border-[#F7A600]/50">
                    {/* Top Specular Hairline */}
                    <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/[0.14] to-transparent group-hover:via-[#F7A600]/45 transition-colors duration-300" />
                    {/* Subtle Ambient Glow Behind Right Artwork */}
                    <div className="pointer-events-none absolute -bottom-16 -right-12 h-56 w-56 rounded-full bg-[#F7A600]/[0.07] blur-[75px] transition-opacity duration-500 group-hover:opacity-100 opacity-70" />

                    {/* Header Row: Gold Outline Icon + Eyebrow Tag */}
                    <div className="relative z-10 flex items-center justify-between gap-4">
                      <div className="text-[#F7A600] transition-transform duration-300 group-hover:scale-105">
                        <Icon size={23} strokeWidth={1.65} />
                      </div>
                      <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/35">
                        {sol.eyebrow}
                      </span>
                    </div>

                    {/* Main Split Area: Editorial Copy Left + Studio 3D Visual Right */}
                    <div
                      className={`relative z-10 mt-6 flex flex-col justify-between gap-6 ${
                        isPanoramic ? 'md:flex-row md:items-center md:gap-8' : 'sm:flex-row sm:items-center sm:gap-5'
                      }`}
                    >
                      {/* Copy & Links Column */}
                      <div className={`flex flex-col justify-between ${isPanoramic ? 'md:max-w-[50%]' : 'sm:max-w-[54%]'}`}>
                        <div>
                          <h3 className="text-[21px] sm:text-2xl font-semibold tracking-tight text-white/95 leading-snug">
                            {sol.title}
                          </h3>
                          <p className="mt-3 text-[13px] sm:text-sm leading-relaxed text-white/55">
                            {sol.desc1}
                          </p>
                          <p className="mt-2.5 text-[13px] sm:text-sm leading-relaxed text-white/45">
                            {sol.desc2}
                          </p>
                        </div>

                        {/* Bottom Reference-Style Gold Meta Tags & Interactive CTA */}
                        <div className="mt-7 flex flex-col items-start gap-2.5 text-xs font-medium">
                          <div className="flex flex-wrap items-center gap-y-1.5">
                            {sol.tags.map((tag, tIdx) => (
                              <span key={tag} className="inline-flex items-center">
                                <span className="text-[#F7A600]/80">{tag}</span>
                                {tIdx < sol.tags.length - 1 && (
                                  <span className="mx-2.5 h-3 w-px bg-white/15" aria-hidden="true" />
                                )}
                              </span>
                            ))}
                          </div>
                          <button
                            type="button"
                            onClick={handleSolutionAction}
                            className="inline-flex items-center gap-1.5 text-[#F7A600] hover:text-[#FFB800] transition-colors"
                          >
                            <span>{sol.actionLabel}</span>
                            <ArrowUpRight size={13} className="transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                          </button>
                        </div>
                      </div>

                      {/* Bespoke Studio 3D Dark-Gold Visual (Seamlessly Blended) */}
                      <div
                        className={`relative flex shrink-0 items-center justify-center ${
                          sol.image.endsWith('.png') ? 'overflow-visible p-1' : 'overflow-hidden'
                        } ${
                          isPanoramic
                            ? 'w-full md:w-[390px] lg:w-[460px] aspect-[16/10]'
                            : 'w-[220px] sm:w-[225px] md:w-[242px] mx-auto sm:mx-0 aspect-square'
                        }`}
                      >
                        <img
                          src={sol.image}
                          alt={sol.imageAlt}
                          loading="lazy"
                          decoding="async"
                          className={
                            sol.image.endsWith('.png')
                              ? 'h-full w-full object-contain drop-shadow-[0_14px_26px_rgba(0,0,0,0.65)] transition-transform duration-500 ease-out group-hover:scale-[1.055] select-none pointer-events-none'
                              : 'h-full w-full object-contain mix-blend-lighten [mask-image:radial-gradient(ellipse_78%_78%_at_center,black_60%,transparent_100%)] [-webkit-mask-image:radial-gradient(ellipse_78%_78%_at_center,black_60%,transparent_100%)] transition-transform duration-500 ease-out group-hover:scale-[1.045] select-none pointer-events-none'
                          }
                        />
                      </div>
                    </div>
                  </div>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* 7. TRANSACTION FLOW */}
      <section className="relative overflow-hidden border-t border-[#303136] bg-[#0D0E10] py-20 sm:py-24 lg:py-28 font-sans">
        <div className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[960px] h-[340px] bg-[#F7A600]/[0.045] blur-[150px] rounded-full" />

        <div className="relative z-10 mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-8">
          <Reveal>
            <div className="text-center max-w-2xl mx-auto mb-12 sm:mb-16">
              <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#F7A600]/85">
                How It Works
              </p>
              <h2 className="mt-2.5 text-3xl font-extrabold tracking-tight text-white sm:text-4xl lg:text-5xl">
                Transaction Flow
              </h2>
            </div>
          </Reveal>

          {/* 6-Step Interactive 3D Flow */}
          <div className="relative grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-5 lg:gap-7 items-stretch">
            {transactionFlowSteps.map((s, idx) => {
              const handleStepClick = () => {
                if (s.target.startsWith('#')) {
                  document.getElementById(s.target.slice(1))?.scrollIntoView({ behavior: 'smooth' });
                } else {
                  setLocation(s.target);
                }
              };

              return (
                <Reveal key={s.step} className="relative h-full">
                  <button
                    type="button"
                    onClick={handleStepClick}
                    className="group relative flex h-full w-full flex-col items-center rounded-2xl border border-[#2E3036] bg-gradient-to-b from-[#1D1E21] via-[#16171A] to-[#111215] px-3 pt-3 pb-4 sm:px-4 sm:pt-4 sm:pb-6 text-center shadow-[0_12px_32px_rgba(0,0,0,0.45)] transition-all duration-300 hover:-translate-y-1 hover:border-[#F7A600]/65 hover:shadow-[0_14px_36px_rgba(247,166,0,0.14)] overflow-hidden"
                  >
                    {/* Top Specular Hairline */}
                    <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/20 to-transparent group-hover:via-[#F7A600]/65 transition-colors duration-300" />

                    {/* Bespoke 3D Glossy Step Icon */}
                    <div className="relative flex h-20 sm:h-28 w-full items-center justify-center">
                      <img
                        src={s.image}
                        alt={s.title}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full max-w-[130px] sm:max-w-[148px] object-contain [mask-image:radial-gradient(ellipse_88%_86%_at_center,black_66%,transparent_100%)] [-webkit-mask-image:radial-gradient(ellipse_88%_86%_at_center,black_66%,transparent_100%)] transition-transform duration-300 group-hover:scale-[1.07] select-none pointer-events-none"
                      />
                    </div>

                    {/* Solid Orange Step Badge */}
                    <div className="mt-1.5 sm:mt-2 grid h-7 w-7 sm:h-8 sm:w-8 shrink-0 place-items-center rounded-full bg-[#F7A600] text-[11px] sm:text-xs font-extrabold text-[#0D0E10] shadow-[0_0_16px_rgba(247,166,0,0.35)] transition-transform duration-300 group-hover:scale-105">
                      {s.step}
                    </div>

                    {/* Title & Subtitle */}
                    <h3 className="mt-2.5 sm:mt-3.5 text-[13px] sm:text-[15px] font-bold text-white leading-snug tracking-tight">
                      {s.title}
                    </h3>
                    <p className="mt-1 sm:mt-1.5 text-[11px] sm:text-xs text-[#A6A8B0] leading-relaxed">
                      {s.desc}
                    </p>
                  </button>

                  {/* Connecting Orange Arrow Between Adjacent Cards (Desktop) */}
                  {idx < transactionFlowSteps.length - 1 && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none hidden lg:flex items-center justify-center absolute -right-[23px] top-1/2 -translate-y-1/2 z-20 text-[#F7A600]"
                    >
                      <ArrowRight size={18} strokeWidth={2.5} />
                    </div>
                  )}
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>



      {/* TERMINAL DETAIL MODAL */}
      <AnimatePresence>
        {modalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/85 p-3 sm:p-4 backdrop-blur-xl overflow-y-auto"
            onClick={() => setModalOpen(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 20 }}
              transition={{ duration: 0.3 }}
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-xl max-h-[90dvh] overflow-y-auto rounded-2xl border border-[#303136] bg-[#1C1D21] p-5 sm:p-8 shadow-2xl font-sans"
            >
              {/* Close Button */}
              <button
                onClick={() => setModalOpen(false)}
                className="absolute right-5 top-5 grid h-8 w-8 place-items-center rounded-full border border-[#303136] bg-white/5 text-muted-foreground hover:text-foreground hover:border-primary"
                data-testid="button-modal-close"
              >
                <X size={16} />
              </button>

              {/* Top Live Tier Switcher Tabs */}
              <div className="flex flex-wrap gap-1.5 border-b border-[#303136] pb-4 pr-8">
                {packages.map((p) => (
                  <button
                    key={p.name}
                    onClick={() => setModalTier(p.name)}
                    className={`rounded-lg border px-3 py-1.5 text-[10px] font-bold uppercase transition-all ${
                      modalTier === p.name
                        ? 'border-primary bg-primary/20 text-primary shadow-sm'
                        : 'border-[#303136] bg-white/5 text-muted-foreground hover:border-primary/40'
                    }`}
                    data-testid={`modal-tab-${p.name.toLowerCase()}`}
                  >
                    {p.name}
                  </button>
                ))}
              </div>

              {/* Selected Tier Title */}
              <div className="mt-6 flex items-baseline justify-between">
                <div>
                  <span className="text-[10px] uppercase text-muted-foreground tracking-widest">SELECTED PLAN</span>
                  <h3 className="text-3xl font-extrabold text-foreground">{modalTierData.name.toUpperCase()}</h3>
                </div>
                <div className="text-right">
                  <span className="text-3xl font-black text-primary">{modalTierData.amount}</span>
                  {modalTierData.featured && (
                    <div className="text-[9px] font-bold uppercase text-accent">● MOST SELECTED</div>
                  )}
                </div>
              </div>

              {/* Detailed Breakdown */}
              <div className="mt-6 space-y-3 rounded-2xl border border-[#303136] bg-white/[0.03] p-5 text-xs">
                <div className="flex justify-between items-center border-b border-[#303136] pb-2">
                  <span className="text-muted-foreground">TOTAL ROI</span>
                  <strong className="text-sm font-extrabold text-primary">{modalTierData.roi}</strong>
                </div>
                <div className="flex justify-between items-center border-b border-[#303136] pb-2">
                  <span className="text-muted-foreground">TOTAL RETURN</span>
                  <strong className="text-foreground font-bold">{modalTierData.returnAmount}</strong>
                </div>
                <div className="flex justify-between items-center border-b border-[#303136] pb-2">
                  <span className="text-muted-foreground">DAILY ROI</span>
                  <span className="font-bold text-primary">{modalTierData.daily}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground">MONTHLY RATE</span>
                  <span className="font-bold text-primary">{modalTierData.monthlyRate}</span>
                </div>
              </div>

              {/* Modal Actions */}
              <div className="mt-8 flex flex-col sm:flex-row gap-3">
                <button
                  onClick={() => {
                    setModalOpen(false);
                    const loggedInEmail = localStorage.getItem('nexa_user_email');
                    if (loggedInEmail) {
                      try {
                        localStorage.setItem('nexa_pending_buy_plan', modalTierData.name);
                      } catch (e) {}
                      setLocation('/dashboard');
                    } else {
                      setLocation('/login');
                    }
                  }}
                  className="flex-1 rounded-xl bg-primary py-3.5 px-4 text-xs font-bold uppercase tracking-wider text-primary-foreground shadow-[0_0_20px_rgba(247,166,0,0.16)] hover:bg-[#FFB800]"
                  data-testid="button-modal-proceed"
                >
                  Proceed to Activation →
                </button>
                <button
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-[#303136] bg-white/5 py-3.5 px-5 text-xs font-semibold uppercase tracking-wider text-foreground hover:border-primary/50 hover:bg-primary/10 hover:text-primary"
                  data-testid="button-modal-close-action"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}



function ContactPage() {
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [selectedTopic, setSelectedTopic] = useState('Understanding Arbitrage Packages');
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);

  const handleCopy = (email: string) => {
    try {
      navigator.clipboard.writeText(email);
      setCopiedEmail(email);
      setTimeout(() => setCopiedEmail(null), 2000);
    } catch (e) {}
  };

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoading(true);
    setTimeout(() => {
      setLoading(false);
      setSent(true);
    }, 400);
  };

  return (
    <div className="min-h-screen bg-[#0D0E10] text-foreground font-sans selection:bg-primary selection:text-primary-foreground pb-20">
      
      {/* 🚀 1. HERO HEADER */}
      <section className="relative overflow-hidden border-b border-border/60 bg-gradient-to-b from-[#0D0E10] via-[#0D0E10] to-[#0D0E10] py-10 sm:py-12 lg:py-16">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[700px] h-[300px] bg-primary/10 blur-[100px] pointer-events-none rounded-full" />

        <div className="relative z-10 mx-auto max-w-5xl px-4 sm:px-5 text-center lg:px-8">
          <span className="font-sans text-xs font-semibold text-primary uppercase tracking-wider block mb-2">
            Support Desk
          </span>
          <h1 className="text-2xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-foreground">
            How can our team help you?
          </h1>
          <p className="mt-3 text-sm text-muted-foreground max-w-lg mx-auto leading-relaxed">
            Reach out directly or send a message to our support desk and our team will respond promptly.
          </p>
        </div>
      </section>

      {/* 📬 2. MAIN CONTENT CONTAINER */}
      <section className="mx-auto max-w-6xl px-4 sm:px-5 py-8 sm:py-10 lg:py-16 lg:px-8 space-y-10 sm:space-y-12">

        {/* Grid Layout: Left Channels + Right Form */}
        <div className="grid gap-8 sm:gap-10 lg:grid-cols-[1fr_1.4fr] items-start">
          
          {/* Left Column: Direct Info */}
          <div className="space-y-6 font-sans">
            <div>
              <h3 className="text-xl font-bold text-foreground">Get in touch</h3>
              <p className="mt-1 text-xs sm:text-sm text-muted-foreground leading-relaxed">
                Our support team is available Monday through Friday. Reach out directly or send us a note.
              </p>
            </div>

            <div className="space-y-3 font-sans">
              {/* Customer Support Email Card */}
              <div className="group rounded-2xl border border-border/70 bg-card/40 p-4 sm:p-4.5 transition-all hover:border-primary/50 hover:bg-card/80">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="rounded-xl bg-primary/10 p-2.5 text-primary shrink-0">
                      <Mail size={19} />
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-xs font-bold text-foreground">Customer Support</h4>
                      <a href="mailto:support@nexatraders.com" className="text-xs font-sans text-muted-foreground hover:text-primary transition-colors block mt-0.5 truncate" data-testid="link-contact-email">
                        support@nexatraders.com
                      </a>
                    </div>
                  </div>
                  <button
                    onClick={() => handleCopy('support@nexatraders.com')}
                    className="rounded-lg border border-border/70 bg-secondary/80 px-2.5 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:border-primary/50 transition-all flex items-center gap-1.5 shrink-0"
                    title="Copy Email"
                  >
                    {copiedEmail === 'support@nexatraders.com' ? <Check size={13} className="text-[#20B26C]" /> : <Copy size={13} />}
                    {copiedEmail === 'support@nexatraders.com' ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              {/* Compliance Email Card */}
              <div className="group rounded-2xl border border-border/70 bg-card/40 p-4 sm:p-4.5 transition-all hover:border-primary/50 hover:bg-card/80">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="rounded-xl bg-primary/10 p-2.5 text-primary shrink-0">
                      <ShieldCheck size={19} />
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-xs font-bold text-foreground">Legal & Compliance</h4>
                      <a href="mailto:compliance@nexatraders.com" className="text-xs font-sans text-muted-foreground hover:text-primary transition-colors block mt-0.5 truncate" data-testid="link-contact-compliance">
                        compliance@nexatraders.com
                      </a>
                    </div>
                  </div>
                  <button
                    onClick={() => handleCopy('compliance@nexatraders.com')}
                    className="rounded-lg border border-border/70 bg-secondary/80 px-2.5 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:border-primary/50 transition-all flex items-center gap-1.5 shrink-0"
                    title="Copy Email"
                  >
                    {copiedEmail === 'compliance@nexatraders.com' ? <Check size={13} className="text-[#20B26C]" /> : <Copy size={13} />}
                    {copiedEmail === 'compliance@nexatraders.com' ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              {/* Working Hours */}
              <div className="rounded-2xl border border-border/70 bg-card/40 p-4.5 flex items-center gap-3.5">
                <div className="rounded-xl bg-secondary p-2.5 text-muted-foreground shrink-0">
                  <Clock3 size={19} />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-foreground">Working Hours</h4>
                  <span className="text-xs text-muted-foreground font-sans mt-0.5 block">Mon–Fri • 09:00–18:00 UTC</span>
                </div>
              </div>

              {/* Location */}
              <div className="rounded-2xl border border-border/70 bg-card/40 p-4.5 flex items-center gap-3.5">
                <div className="rounded-xl bg-secondary p-2.5 text-muted-foreground shrink-0">
                  <Globe2 size={19} />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-foreground">Official Hubs</h4>
                  <span className="text-xs text-muted-foreground mt-0.5 block">Panama City 🇵🇦 • Slovakia 🇸🇰</span>
                </div>
              </div>
            </div>

          </div>

          {/* Right Column: Contact Form */}
          <div id="contact-form" className="rounded-2xl border border-border/80 bg-card/60 p-6 sm:p-8 backdrop-blur-xl shadow-xl">
            {sent ? (
              <div className="py-12 text-center flex flex-col items-center justify-center">
                <div className="w-14 h-14 rounded-full bg-[#20B26C]/10 text-[#20B26C] flex items-center justify-center mb-4 border border-[#20B26C]/30">
                  <Check size={28} />
                </div>
                <h3 className="text-xl font-bold text-foreground">Message received</h3>
                <p className="mt-2 text-xs text-muted-foreground max-w-sm leading-relaxed">
                  Thank you for contacting Nexa Traders. A support representative will respond to your email shortly.
                </p>
                <button
                  onClick={() => setSent(false)}
                  className="mt-6 rounded-full border border-primary/40 bg-primary/10 px-6 py-2.5 text-xs font-semibold text-primary hover:bg-primary/20 transition-all"
                  data-testid="button-send-another"
                >
                  Send another message
                </button>
              </div>
            ) : (
              <form onSubmit={submit} className="space-y-4 font-sans">
                <div className="border-b border-border/60 pb-4 mb-5">
                  <h3 className="text-lg font-bold text-foreground">Send us a message</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">Fill out the form below and our desk will get back to you.</p>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-foreground/90 mb-1.5">
                      Your full name
                    </label>
                    <input
                      required
                      placeholder="Alex Vance"
                      className="w-full rounded-lg border border-border bg-secondary/50 px-3.5 py-2.5 text-xs text-foreground outline-none focus:border-primary/80 focus:bg-secondary/90 transition-colors placeholder:text-muted-foreground/40 font-sans"
                      data-testid="input-contact-name"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-foreground/90 mb-1.5">
                      Email address
                    </label>
                    <input
                      required
                      type="email"
                      placeholder="alex@domain.com"
                      className="w-full rounded-lg border border-border bg-secondary/50 px-3.5 py-2.5 text-xs text-foreground outline-none focus:border-primary/80 focus:bg-secondary/90 transition-colors placeholder:text-muted-foreground/40 font-sans"
                      data-testid="input-contact-email"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-foreground/90 mb-1.5">
                    Inquiry topic
                  </label>
                  <select
                    value={selectedTopic}
                    onChange={(e) => setSelectedTopic(e.target.value)}
                    className="w-full rounded-lg border border-border bg-secondary/50 px-3.5 py-2.5 text-xs text-foreground outline-none focus:border-primary/80 focus:bg-secondary/90 transition-colors font-sans"
                    data-testid="select-contact-topic"
                  >
                    <option value="Understanding Arbitrage Packages" className="bg-[#0D0E10]">Packages & Yield Strategy</option>
                    <option value="Deposit & Withdrawal Assistance" className="bg-[#0D0E10]">Deposit & Withdrawal Help</option>
                    <option value="Account & Security Inquiry" className="bg-[#0D0E10]">Account, Password & 2FA</option>
                    <option value="API & Technical Questions" className="bg-[#0D0E10]">AI Trading & Technical Questions</option>
                    <option value="Security and compliance" className="bg-[#0D0E10]">Legal & Compliance Desk</option>
                    <option value="General Question" className="bg-[#0D0E10]">General Inquiry</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-foreground/90 mb-1.5">
                    Message details
                  </label>
                  <textarea
                    required
                    rows={4}
                    placeholder="Provide details about your question..."
                    className="w-full resize-none rounded-lg border border-border bg-secondary/50 px-3.5 py-2.5 text-xs text-foreground outline-none focus:border-primary/80 focus:bg-secondary/90 transition-colors placeholder:text-muted-foreground/40 font-sans leading-relaxed"
                    data-testid="textarea-contact-message"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-lg bg-primary py-3 text-xs font-bold text-primary-foreground hover:bg-[#FFB800] transition-colors flex items-center justify-center gap-2 shadow-md"
                  data-testid="button-submit-contact"
                >
                  {loading ? (
                    'Sending...'
                  ) : (
                    <>
                      Send message <ArrowRight size={14} />
                    </>
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      </section>

    </div>
  );
}

function PrivacyPage() {
  const sections = [['01', 'What we collect', 'When you contact us, we may collect the details you choose to share, such as your name, email address, and message. We also receive basic technical information needed to keep this website reliable, such as browser type and approximate usage events.'], ['02', 'How we use it', 'We use information to respond to support requests, improve the website, send the signal letter when you opt in, and maintain security. We do not sell personal information.'], ['03', 'Retention and access', 'We keep information only for as long as it serves the purpose it was collected for or as required by law. You can ask us what information we hold about you, request correction, or request deletion by writing to privacy@nexatraders.com.'], ['04', 'Cookies and analytics', 'NexaTraders may use essential cookies and privacy-conscious analytics to understand site performance. Your browser can be configured to limit or remove cookies, although some site functions may change.'], ['05', 'Third-party services', 'Some site functions rely on carefully selected providers for hosting, email delivery, and analytics. Those providers process information under their own security and privacy commitments.'], ['06', 'Changes to this policy', 'We may update this policy as the website or applicable requirements change. The effective date at the top of this page will always reflect the latest version.']]; 
  return <div><PageIntro eyebrow="Legal / plain language" title="Privacy policy" copy="We keep this readable because privacy notices should help you make decisions, not hide them." /><section className="mx-auto max-w-4xl px-5 py-14 lg:px-8 lg:py-20"><div className="mb-12 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-5 font-sans text-[10px] uppercase tracking-[.16em] text-muted-foreground"><span>Effective date / May 28, 2024</span><span>Version 1.4</span></div><div className="space-y-10">{sections.map(([number, title, copy]) => <Reveal key={number}><section className="grid gap-4 sm:grid-cols-[72px_1fr]"><span className="font-sans text-sm text-primary">{number}</span><div><h2 className="text-xl font-semibold tracking-[-.03em]">{title}</h2><p className="mt-3 text-base leading-8 text-muted-foreground">{copy}</p></div></section></Reveal>)}</div><div className="mt-14 rounded-xl border border-border bg-card p-5 text-sm leading-6 text-muted-foreground">Questions about this policy? Contact <a href="mailto:privacy@nexatraders.com" className="text-primary hover:underline" data-testid="link-privacy-email">privacy@nexatraders.com</a>.</div></section></div>;
}

function AuthPage({ mode }: { mode: 'login' | 'register' | 'forgot' }) {
  const [, setLocation] = useLocation();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [refCodeInput, setRefCodeInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [authError, setAuthError] = useState<string>('');
  const [authErrorCode, setAuthErrorCode] = useState<string>('');
  const [resetBannerMsg, setResetBannerMsg] = useState<string>('');
  const [sponsorInfo, setSponsorInfo] = useState<{ code: string; email: string; name: string } | null>(null);
  const [refCodeNotice, setRefCodeNotice] = useState<string>('');
  const isRegister = mode === 'register';
  const isForgot = mode === 'forgot';

  // 🔑 Forgot Password Flow State (email -> otp -> new_password -> done)
  const [forgotStep, setForgotStep] = useState<'email' | 'otp' | 'new_password' | 'done'>('email');
  const [resetToken, setResetToken] = useState<string>('');
  const [newPassword, setNewPassword] = useState<string>('');
  const [confirmNewPassword, setConfirmNewPassword] = useState<string>('');
  const [showNewPassword, setShowNewPassword] = useState<boolean>(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState<boolean>(false);
  const [resetAccountName, setResetAccountName] = useState<string>('');

  // 🔒 Resend OTP State Management
  const [otpStep, setOtpStep] = useState(false);
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [generatedOtp, setGeneratedOtp] = useState('');
  const [otpExpiresAt, setOtpExpiresAt] = useState<number>(0);
  const [resendCooldown, setResendCooldown] = useState(60);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [otpSuccessNotice, setOtpSuccessNotice] = useState<string>('');
  const [pendingUserData, setPendingUserData] = useState<any>(null);

  // Reset transient state when switching between /login, /register, /forgot-password
  useEffect(() => {
    setAuthError('');
    setAuthErrorCode('');
    setOtpSuccessNotice('');
    setOtpStep(false);
    setOtpDigits(['', '', '', '', '', '']);
    setForgotStep('email');
    setResetToken('');
    setNewPassword('');
    setConfirmNewPassword('');
    try {
      const params = new URLSearchParams(window.location.search);
      const qEmail = params.get('email');
      if (qEmail && qEmail.trim()) {
        setEmail(qEmail.trim().toLowerCase());
      }
      if (mode === 'login' && params.get('reset') === 'success') {
        setResetBannerMsg('Password updated successfully! Please sign in with your new password.');
      } else {
        setResetBannerMsg('');
      }
    } catch {}
  }, [mode]);

  // 60-Second Cooldown Timer for Resend OTP (covers both Login/Register OTP & Forgot Password OTP)
  useEffect(() => {
    let timer: any;
    const isOtpActive = otpStep || (isForgot && forgotStep === 'otp');
    if (isOtpActive && resendCooldown > 0) {
      timer = setInterval(() => {
        setResendCooldown(prev => prev - 1);
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [otpStep, isForgot, forgotStep, resendCooldown]);

  const lookupSponsorCode = (code: string) => {
    const clean = code.trim().toUpperCase();
    if (!clean) {
      setSponsorInfo(null);
      setRefCodeNotice('');
      return;
    }

    fetchProfileByReferralCode(clean).then(sponsor => {
      if (sponsor) {
        setSponsorInfo({
          code: sponsor.referral_code || clean,
          email: sponsor.email,
          name: sponsor.full_name || sponsor.email.split('@')[0]
        });
        setRefCodeNotice('');
        try { localStorage.setItem('nexa_pending_ref_code', clean); } catch (e) {}
      } else {
        setSponsorInfo(null);
        if (clean.length >= 6) {
          setRefCodeNotice(`⚠️ Referral code "${clean}" was not found. Standard account will be created.`);
        }
      }
    });
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('ref') || localStorage.getItem('nexa_pending_ref_code');
    if (ref && ref.trim()) {
      const cleanRef = ref.trim().toUpperCase();
      setRefCodeInput(cleanRef);
      lookupSponsorCode(cleanRef);
    }
  }, []);

  const handleRefCodeInputChange = (val: string) => {
    const clean = val.toUpperCase().replace(/[^A-Z0-9]/g, '');
    setRefCodeInput(clean);
    lookupSponsorCode(clean);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthErrorCode('');
    setResetBannerMsg('');

    const finalEmail = email.trim().toLowerCase();
    if (!finalEmail) {
      setAuthError('Please enter a valid email address.');
      return;
    }

    if (password.length < 6) {
      setAuthError('Password must be at least 6 characters.');
      return;
    }

    setLoading(true);

    try {
      let accountFullName = name.trim() || finalEmail.split('@')[0];

      if (!isRegister) {
        // Verify account existence & scrypt password hash strictly on server BEFORE sending OTP
        const credCheck = await verifyLoginCredentials(finalEmail, password);
        if (!credCheck.ok) {
          setLoading(false);
          setAuthErrorCode(credCheck.code || '');
          setAuthError(credCheck.error || 'Invalid login credentials.');
          return;
        }
        accountFullName = credCheck.full_name || accountFullName;
      } else {
        const accountInfo = await checkUserAccountExists(finalEmail);
        if (accountInfo.exists) {
          setLoading(false);
          setAuthErrorCode('ACCOUNT_EXISTS');
          setAuthError(`An account with "${finalEmail}" already exists. Please sign in or use Forgot Password.`);
          return;
        }
      }

      const rawName = isRegister
        ? (name.trim() || finalEmail.split('@')[0])
        : accountFullName;
      const formattedName = rawName.charAt(0).toUpperCase() + rawName.slice(1);

      let activeSponsorEmail = sponsorInfo?.email;
      let activeSponsorCode = sponsorInfo?.code;
      const refCodeToUse = (refCodeInput.trim() || localStorage.getItem('nexa_pending_ref_code') || '').toUpperCase();

      if (isRegister && refCodeToUse && (!activeSponsorEmail || !activeSponsorCode)) {
        const foundSponsor = await fetchProfileByReferralCode(refCodeToUse);
        if (foundSponsor) {
          activeSponsorEmail = foundSponsor.email;
          activeSponsorCode = foundSponsor.referral_code || refCodeToUse;
        } else {
          activeSponsorCode = refCodeToUse;
        }
      }

      // Generate 6-Digit Security OTP Code
      const newOtpCode = generateOtpCode();
      const expiresAt = Date.now() + 5 * 60 * 1000; // 5 Minutes Validity

      setPendingUserData({
        finalEmail,
        formattedName,
        activeSponsorEmail,
        activeSponsorCode,
        password,
      });
      setGeneratedOtp(newOtpCode);
      setOtpExpiresAt(expiresAt);
      setOtpDigits(['', '', '', '', '', '']);

      // Send OTP via Resend API
      const sent = await sendOtpEmail(finalEmail, newOtpCode, formattedName, 'auth');
      setLoading(false);

      if (sent) {
        setOtpStep(true);
        setResendCooldown(60);
        setOtpSuccessNotice(`Verification code sent to ${finalEmail}`);
      } else {
        setAuthError('Failed to send OTP verification email. Please check your email address.');
      }

    } catch (err: any) {
      setLoading(false);
      setAuthError(err?.message || 'Authentication failed. Please try again.');
    }
  };

  // === FORGOT PASSWORD HANDLERS (Step 1: Send OTP -> Step 2: Verify OTP -> Step 3: Set New Password) ===
  const handleForgotSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthErrorCode('');
    setOtpSuccessNotice('');

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setAuthError('Please enter a valid registered email address.');
      return;
    }

    setLoading(true);
    try {
      const accountInfo = await checkUserAccountExists(cleanEmail);
      if (!accountInfo.exists) {
        setLoading(false);
        setAuthErrorCode('ACCOUNT_NOT_FOUND');
        setAuthError(`No account exists with email "${cleanEmail}". Please check the email address or create a new account.`);
        return;
      }

      const displayName = accountInfo.full_name || cleanEmail.split('@')[0];
      setResetAccountName(displayName);

      const newOtpCode = generateOtpCode();
      setGeneratedOtp(newOtpCode);
      setOtpExpiresAt(Date.now() + 5 * 60 * 1000);
      setOtpDigits(['', '', '', '', '', '']);

      const sent = await sendOtpEmail(cleanEmail, newOtpCode, displayName, 'reset_password');
      setLoading(false);

      if (sent) {
        setForgotStep('otp');
        setResendCooldown(60);
        setOtpSuccessNotice(`6-digit Password Reset OTP sent to ${cleanEmail}`);
      } else {
        setAuthError('Failed to send password reset OTP email. Please try again.');
      }
    } catch (err: any) {
      setLoading(false);
      setAuthError(err?.message || 'Could not initiate password reset. Please try again.');
    }
  };

  const handleForgotResendOtp = async () => {
    if (resendCooldown > 0 || sendingOtp) return;
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) return;
    setSendingOtp(true);
    setAuthError('');
    setOtpSuccessNotice('');

    const newOtpCode = generateOtpCode();
    setGeneratedOtp(newOtpCode);
    setOtpExpiresAt(Date.now() + 5 * 60 * 1000);
    setOtpDigits(['', '', '', '', '', '']);

    const sent = await sendOtpEmail(cleanEmail, newOtpCode, resetAccountName || cleanEmail.split('@')[0], 'reset_password');
    setSendingOtp(false);

    if (sent) {
      setResendCooldown(60);
      setOtpSuccessNotice('A new 6-digit password reset OTP has been sent to your email.');
    } else {
      setAuthError('Failed to resend password reset OTP. Please try again.');
    }
  };

  const handleForgotVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    const enteredOtp = otpDigits.join('');
    if (enteredOtp.length < 6) {
      setAuthError('Please enter all 6 digits of the OTP code.');
      return;
    }
    if (Date.now() > otpExpiresAt) {
      setAuthError('OTP Code has expired. Click "Resend OTP Code" to get a new one.');
      return;
    }

    setLoading(true);
    try {
      const cleanEmail = email.trim().toLowerCase();
      const verifyRes = await verifyResetPasswordOtp(cleanEmail, enteredOtp);
      setLoading(false);

      if (!verifyRes.ok || !verifyRes.resetToken) {
        setAuthError(verifyRes.error || 'Invalid or expired OTP code. Please check your email and try again.');
        return;
      }

      setResetToken(verifyRes.resetToken);
      setForgotStep('new_password');
      setOtpSuccessNotice('');
    } catch (err: any) {
      setLoading(false);
      setAuthError(err?.message || 'Error verifying OTP code.');
    }
  };

  const handleForgotUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');

    if (newPassword.length < 6) {
      setAuthError('New password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setAuthError('Passwords do not match. Please enter the same new password in both fields.');
      return;
    }

    setLoading(true);
    try {
      const cleanEmail = email.trim().toLowerCase();
      const updateRes = await completePasswordReset(cleanEmail, resetToken, newPassword);
      setLoading(false);

      if (!updateRes.ok) {
        setAuthError(updateRes.error || 'Failed to update password. Please try again.');
        return;
      }

      // Clear local auth session so the user signs in cleanly with their brand-new password
      try {
        localStorage.removeItem('nexa_auth_user');
        localStorage.removeItem('nexa_user_name');
        localStorage.removeItem('nexa_user_email');
      } catch {}

      setNewPassword('');
      setConfirmNewPassword('');
      setResetToken('');
      setForgotStep('done');
    } catch (err: any) {
      setLoading(false);
      setAuthError(err?.message || 'Network error updating password.');
    }
  };

  // Handle Resend OTP Request
  const handleResendOtp = async () => {
    if (resendCooldown > 0 || sendingOtp || !pendingUserData) return;
    setSendingOtp(true);
    setAuthError('');
    setOtpSuccessNotice('');

    const newOtpCode = generateOtpCode();
    setGeneratedOtp(newOtpCode);
    setOtpExpiresAt(Date.now() + 5 * 60 * 1000);

    const sent = await sendOtpEmail(pendingUserData.finalEmail, newOtpCode, pendingUserData.formattedName);
    setSendingOtp(false);

    if (sent) {
      setResendCooldown(60);
      setOtpSuccessNotice('A new 6-digit OTP code has been sent to your email.');
    } else {
      setAuthError('Failed to resend OTP email. Please try again.');
    }
  };

  // OTP Digit Box Change Handler with Auto-Focus & Paste Support
  const handleDigitChange = (index: number, val: string) => {
    const cleanDigits = val.replace(/[^0-9]/g, '');

    // Handle full 6-digit paste
    if (cleanDigits.length === 6) {
      const arr = cleanDigits.split('');
      setOtpDigits(arr);
      const lastInput = document.getElementById('otp-box-5');
      if (lastInput) lastInput.focus();
      return;
    }

    const updated = [...otpDigits];
    updated[index] = cleanDigits.slice(-1);
    setOtpDigits(updated);

    if (cleanDigits && index < 5) {
      const nextInput = document.getElementById(`otp-box-${index + 1}`);
      if (nextInput) nextInput.focus();
    }
  };

  const handleDigitKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      const prevInput = document.getElementById(`otp-box-${index - 1}`);
      if (prevInput) prevInput.focus();
    }
  };

  // Verify OTP and Grant Access
  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');

    const enteredOtp = otpDigits.join('');
    if (enteredOtp.length < 6) {
      setAuthError('Please enter all 6 digits of the OTP code.');
      return;
    }

    if (Date.now() > otpExpiresAt) {
      setAuthError('OTP Code has expired. Click "Resend OTP" to receive a new code.');
      return;
    }

    if (enteredOtp !== generatedOtp) {
      setAuthError('Invalid OTP Code. Please check your email and try again.');
      return;
    }

    // OTP Successfully Verified! Proceed to Login/Register Completion
    setLoading(true);
    try {
      const { finalEmail, formattedName, activeSponsorEmail, activeSponsorCode, password: pendingPassword } = pendingUserData;

      localStorage.setItem('nexa_user_name', formattedName);
      localStorage.setItem('nexa_user_email', finalEmail);
      localStorage.setItem('nexa_auth_user', JSON.stringify({ name: formattedName, email: finalEmail }));

      if (activeSponsorEmail) {
        try { localStorage.setItem(`nexa_sponsor_email_${finalEmail}`, activeSponsorEmail); } catch (e) {}
      }
      if (activeSponsorCode) {
        try { localStorage.setItem(`nexa_sponsor_code_${finalEmail}`, activeSponsorCode); } catch (e) {}
      }

      // Establish HttpOnly signed server session cookie & create/resolve profile (storing scrypt password_hash)
      const sessionRes = await establishServerOtpSession({
        email: finalEmail,
        otpCode: enteredOtp,
        fullName: formattedName,
        sponsorEmail: activeSponsorEmail,
        sponsorCode: activeSponsorCode,
        password: pendingPassword || password,
      });

      if (!sessionRes.ok) {
        setLoading(false);
        setAuthError(sessionRes.error || 'Failed to establish secure server session. Please request a new OTP.');
        return;
      }

      const userProfile = sessionRes.user;
      if (userProfile?.referral_code) {
        localStorage.setItem(`nexa_ref_code_${finalEmail}`, userProfile.referral_code);
      }
      if (userProfile?.wallet_balance !== undefined) {
        try { localStorage.setItem(`nexa_balance_${finalEmail}`, String(userProfile.wallet_balance)); } catch {}
      }

      localStorage.removeItem('nexa_pending_ref_code');

      setLoading(false);
      window.location.href = '/dashboard';
    } catch (err: any) {
      setLoading(false);
      setAuthError(err?.message || 'Authentication failed. Please try again.');
    }
  };

  return (
    <div className="relative flex min-h-[calc(100dvh-64px)] sm:min-h-[calc(100dvh-72px)] items-center justify-center overflow-hidden px-4 py-8 sm:px-5 sm:py-16 font-sans">
      <div className="absolute inset-0 grid-fade opacity-60" />
      <div className="relative w-full max-w-md">
        <div className="mb-6 sm:mb-8 text-center">
          <Logo compact />
          <h1 className="mt-5 sm:mt-8 text-2xl sm:text-3xl font-semibold tracking-[-.04em]">
            {isForgot
              ? forgotStep === 'email'
                ? 'Reset Your Password'
                : forgotStep === 'otp'
                ? 'Verify Reset OTP'
                : forgotStep === 'new_password'
                ? 'Create New Password'
                : 'Password Updated'
              : otpStep
              ? 'Security Verification'
              : isRegister
              ? 'Make room for better decisions.'
              : 'Welcome back to the signal.'}
          </h1>
          <p className="mt-2.5 sm:mt-3 text-xs sm:text-sm text-muted-foreground">
            {isForgot
              ? forgotStep === 'email'
                ? 'Enter your registered email to receive a 6-digit password reset OTP.'
                : forgotStep === 'otp'
                ? `Enter the 6-digit reset OTP sent to ${email.trim().toLowerCase()}`
                : forgotStep === 'new_password'
                ? 'Set a strong new password for your NexaTraders account.'
                : 'Your password has been securely updated. Sign in with your new password.'
              : otpStep
              ? `Enter the 6-digit OTP sent to ${pendingUserData?.finalEmail || 'your email'}`
              : isRegister
              ? 'Create your NexaTraders account in under a minute.'
              : 'Sign in to access your NexaTraders User Dashboard.'}
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card/85 p-5 shadow-2xl backdrop-blur sm:p-8 space-y-4">
          
          {/* FORGOT PASSWORD MULTI-STEP UI */}
          {isForgot ? (
            <div className="space-y-5">
              {/* Step Indicator */}
              <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
                {[
                  { key: 'email', num: '1', label: 'Email' },
                  { key: 'otp', num: '2', label: 'Email OTP' },
                  { key: 'new_password', num: '3', label: 'New Password' },
                ].map((s, idx) => {
                  const stepOrder = { email: 0, otp: 1, new_password: 2, done: 3 };
                  const curIdx = stepOrder[forgotStep];
                  const isCompleted = curIdx > idx;
                  const isCurrent = curIdx === idx;
                  return (
                    <div key={s.key} className="flex-1 flex flex-col items-center gap-1.5">
                      <div className={`w-7 h-7 rounded-full flex items-center justify-center border text-xs font-bold transition-all ${
                        isCompleted
                          ? 'bg-[#20B26C]/20 border-[#20B26C] text-[#20B26C]'
                          : isCurrent
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-secondary border-border text-muted-foreground'
                      }`}>
                        {isCompleted ? <Check size={14} /> : s.num}
                      </div>
                      <span className={isCurrent ? 'text-primary' : isCompleted ? 'text-[#20B26C]' : 'text-muted-foreground'}>
                        {s.label}
                      </span>
                    </div>
                  );
                })}
              </div>

              {otpSuccessNotice && (
                <div className="rounded-xl border border-[#20B26C]/40 bg-[#20B26C]/10 p-3 text-xs font-sans text-[#20B26C] flex items-center gap-2">
                  <CheckCircle2 size={16} className="shrink-0" /> {otpSuccessNotice}
                </div>
              )}

              {authError && (
                <div className="rounded-xl border border-[#F6465D]/40 bg-[#F6465D]/10 p-3.5 text-xs font-sans text-[#F6465D] flex items-start gap-2">
                  <AlertCircle size={16} className="shrink-0 mt-0.5" /> <span>{authError}</span>
                </div>
              )}

              {/* Step 1: Enter Email */}
              {forgotStep === 'email' && (
                <form onSubmit={handleForgotSendOtp} className="space-y-4">
                  <label className="block text-sm">
                    <span className="mb-2 block text-muted-foreground">Registered Email Address</span>
                    <input
                      required
                      type="email"
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                      placeholder="you@domain.com"
                      className="w-full rounded-lg border border-border bg-secondary px-3 py-3 outline-none focus:border-primary font-sans text-sm"
                      data-testid="input-forgot-email"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full rounded-lg bg-primary px-4 py-3.5 text-sm font-semibold text-primary-foreground hover:bg-[#FFB800] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                    data-testid="button-forgot-send-otp"
                  >
                    {loading ? 'Sending Reset OTP...' : <>Send Password Reset OTP <ArrowRight size={15} /></>}
                  </button>
                </form>
              )}

              {/* Step 2: Verify 6-Digit Email OTP */}
              {forgotStep === 'otp' && (
                <form onSubmit={handleForgotVerifyOtp} className="space-y-6">
                  <div>
                    <label className="block text-xs font-sans text-muted-foreground uppercase tracking-wider mb-3 text-center">
                      Enter 6-Digit Reset OTP Code
                    </label>
                    <div className="flex items-center justify-between gap-2">
                      {otpDigits.map((digit, idx) => (
                        <input
                          key={idx}
                          id={`otp-box-${idx}`}
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={digit}
                          onChange={e => handleDigitChange(idx, e.target.value)}
                          onKeyDown={e => handleDigitKeyDown(idx, e)}
                          className="w-11 h-13 text-center text-xl font-sans font-bold rounded-lg border border-border bg-secondary text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all"
                        />
                      ))}
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={loading || otpDigits.join('').length < 6}
                    className="w-full rounded-lg bg-primary px-4 py-3.5 text-sm font-semibold text-primary-foreground hover:bg-[#FFB800] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                    data-testid="button-forgot-verify-otp"
                  >
                    {loading ? 'Verifying OTP...' : <>Verify OTP & Continue <ArrowRight size={16} /></>}
                  </button>
                  <div className="pt-3 border-t border-border flex items-center justify-between text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setForgotStep('email');
                        setAuthError('');
                        setOtpSuccessNotice('');
                      }}
                      className="text-muted-foreground hover:text-foreground transition-colors"
                    >
                      ← Change Email
                    </button>
                    <button
                      type="button"
                      onClick={handleForgotResendOtp}
                      disabled={resendCooldown > 0 || sendingOtp}
                      className="text-primary font-bold hover:underline disabled:opacity-50 disabled:no-underline"
                    >
                      {sendingOtp
                        ? 'Sending...'
                        : resendCooldown > 0
                        ? `Resend OTP in ${resendCooldown}s`
                        : 'Resend OTP Code'}
                    </button>
                  </div>
                </form>
              )}

              {/* Step 3: Create New Password */}
              {forgotStep === 'new_password' && (
                <form onSubmit={handleForgotUpdatePassword} className="space-y-4">
                  <label className="block text-sm">
                    <span className="mb-2 block text-muted-foreground">New Password</span>
                    <div className="relative">
                      <input
                        required
                        type={showNewPassword ? 'text' : 'password'}
                        minLength={6}
                        value={newPassword}
                        onChange={e => setNewPassword(e.target.value)}
                        placeholder="Minimum 6 characters"
                        className="w-full rounded-lg border border-border bg-secondary px-3 py-3 pr-10 outline-none focus:border-primary font-sans text-sm"
                        data-testid="input-forgot-new-password"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword(!showNewPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1"
                      >
                        {showNewPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                      </button>
                    </div>
                  </label>

                  <label className="block text-sm">
                    <span className="mb-2 block text-muted-foreground">Confirm New Password</span>
                    <div className="relative">
                      <input
                        required
                        type={showConfirmPassword ? 'text' : 'password'}
                        minLength={6}
                        value={confirmNewPassword}
                        onChange={e => setConfirmNewPassword(e.target.value)}
                        placeholder="Re-enter new password"
                        className="w-full rounded-lg border border-border bg-secondary px-3 py-3 pr-10 outline-none focus:border-primary font-sans text-sm"
                        data-testid="input-forgot-confirm-password"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1"
                      >
                        {showConfirmPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                      </button>
                    </div>
                  </label>

                  {confirmNewPassword && newPassword !== confirmNewPassword && (
                    <p className="text-xs text-[#F6465D] flex items-center gap-1.5">
                      <AlertCircle size={13} /> Passwords do not match yet.
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={loading || newPassword.length < 6 || newPassword !== confirmNewPassword}
                    className="w-full rounded-lg bg-primary px-4 py-3.5 text-sm font-semibold text-primary-foreground hover:bg-[#FFB800] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                    data-testid="button-forgot-update-password"
                  >
                    {loading ? 'Updating Password...' : <>Update Password <CheckCircle2 size={16} /></>}
                  </button>
                </form>
              )}

              {/* Step 4: Success Confirmation */}
              {forgotStep === 'done' && (
                <div className="py-4 text-center space-y-5">
                  <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl border border-[#20B26C]/40 bg-[#20B26C]/15 text-[#20B26C]">
                    <CheckCircle2 size={32} />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-lg font-bold text-foreground">Password Updated Successfully!</h3>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Your password for <strong className="text-foreground">{email.trim().toLowerCase()}</strong> has been updated. You can now sign in with your new password.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLocation(`/login?email=${encodeURIComponent(email.trim().toLowerCase())}&reset=success`)}
                    className="w-full rounded-lg bg-primary px-4 py-3.5 text-sm font-semibold text-primary-foreground hover:bg-[#FFB800] transition-all flex items-center justify-center gap-2"
                    data-testid="button-forgot-goto-login"
                  >
                    Sign In with New Password <ArrowRight size={16} />
                  </button>
                </div>
              )}

              {forgotStep !== 'done' && (
                <div className="pt-4 border-t border-border text-center text-xs text-muted-foreground">
                  Remember your password?{' '}
                  <button
                    type="button"
                    onClick={() => setLocation('/login')}
                    className="text-primary hover:underline font-bold"
                  >
                    Back to Sign In
                  </button>
                </div>
              )}
            </div>
          ) : otpStep ? (
            <div className="space-y-5">
              <div className="rounded-xl border border-primary/40 bg-primary/10 p-3.5 font-sans text-xs text-primary flex items-center gap-2.5">
                <LockKeyhole size={18} className="text-primary shrink-0 animate-pulse" />
                <div>
                  <span className="font-bold block text-foreground">2-Factor Security Auth</span>
                  <span className="text-[11px] text-muted-foreground">Check your inbox for a 6-digit code.</span>
                </div>
              </div>

              {otpSuccessNotice && (
                <div className="rounded-xl border border-[#20B26C]/40 bg-[#20B26C]/10 p-3 text-xs font-sans text-[#20B26C] flex items-center gap-2">
                  <CheckCircle2 size={16} /> {otpSuccessNotice}
                </div>
              )}

              {authError && (
                <div className="rounded-xl border border-[#F6465D]/40 bg-[#F6465D]/10 p-3 text-xs font-sans text-[#F6465D] flex items-center gap-2">
                  <AlertCircle size={16} /> {authError}
                </div>
              )}

              <form onSubmit={handleVerifyOtp} className="space-y-6">
                <div>
                  <label className="block text-xs font-sans text-muted-foreground uppercase tracking-wider mb-3 text-center">
                    Enter 6-Digit OTP Code
                  </label>
                  
                  {/* 6 Individual Digit Input Boxes */}
                  <div className="flex items-center justify-between gap-2">
                    {otpDigits.map((digit, idx) => (
                      <input
                        key={idx}
                        id={`otp-box-${idx}`}
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={digit}
                        onChange={e => handleDigitChange(idx, e.target.value)}
                        onKeyDown={e => handleDigitKeyDown(idx, e)}
                        className="w-11 h-13 text-center text-xl font-sans font-bold rounded-lg border border-border bg-secondary text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all"
                      />
                    ))}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading || otpDigits.join('').length < 6}
                  className="w-full rounded-lg bg-primary px-4 py-3.5 text-sm font-semibold text-primary-foreground hover:bg-[#FFB800] transition-all flex items-center justify-center gap-2 disabled:opacity-50 shadow-[0_0_20px_rgba(247,166,0,0.16)]"
                >
                  {loading ? (
                    <span>Verifying OTP Code...</span>
                  ) : (
                    <>
                      Verify OTP & Launch Dashboard <ArrowRight size={16} />
                    </>
                  )}
                </button>
              </form>

              <div className="pt-3 border-t border-border flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setOtpStep(false);
                    setAuthError('');
                  }}
                  className="text-muted-foreground hover:text-foreground transition-colors font-sans"
                >
                  ← Back to Email
                </button>

                <button
                  type="button"
                  onClick={handleResendOtp}
                  disabled={resendCooldown > 0 || sendingOtp}
                  className="font-sans text-primary font-bold hover:underline disabled:opacity-50 disabled:no-underline"
                >
                  {sendingOtp
                    ? 'Sending...'
                    : resendCooldown > 0
                    ? `Resend OTP in ${resendCooldown}s`
                    : 'Resend OTP Code'}
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Sponsor Identification Banner */}
              {isRegister && sponsorInfo && (
                <div className="rounded-xl border border-primary/40 bg-primary/10 p-3 font-sans text-xs text-primary flex items-center justify-between shadow-sm">
                  <div className="flex items-center gap-2">
                    <Users size={16} className="text-primary animate-pulse" />
                    <span>Referred By: <strong className="text-foreground">{sponsorInfo.name}</strong> ({sponsorInfo.code})</span>
                  </div>
                  <span className="rounded bg-accent/20 text-accent px-2 py-0.5 text-[10px] font-bold uppercase">Verified Sponsor</span>
                </div>
              )}

              {isRegister && refCodeNotice && (
                <div className="rounded-xl border border-[#F7A600]/40 bg-[#F7A600]/10 p-3 font-sans text-xs text-[#F7A600] flex items-center gap-2">
                  <AlertCircle size={16} /> {refCodeNotice}
                </div>
              )}

              {resetBannerMsg && !isRegister && (
                <div className="rounded-xl border border-[#20B26C]/40 bg-[#20B26C]/10 p-3.5 text-xs font-sans text-[#20B26C] flex items-center gap-2">
                  <CheckCircle2 size={16} className="shrink-0" /> {resetBannerMsg}
                </div>
              )}

              {authError && (
                <div className="rounded-xl border border-[#F6465D]/40 bg-[#F6465D]/10 p-4 text-xs font-sans text-[#F6465D] space-y-2">
                  <div className="flex items-start gap-2 font-bold">
                    <AlertCircle size={16} className="shrink-0 mt-0.5" /> <span>{authError}</span>
                  </div>
                  {!isRegister && authErrorCode === 'INVALID_PASSWORD' && (
                    <button
                      type="button"
                      onClick={() => {
                        setAuthError('');
                        setLocation(`/forgot-password${email.trim() ? `?email=${encodeURIComponent(email.trim().toLowerCase())}` : ''}`);
                      }}
                      className="w-full rounded-lg bg-primary py-2 text-xs font-bold text-primary-foreground hover:bg-[#FFB800] transition-all mt-1"
                    >
                      Forgot Password? Reset via Email OTP
                    </button>
                  )}
                  {!isRegister && authErrorCode !== 'INVALID_PASSWORD' && (
                    <button
                      type="button"
                      onClick={() => {
                        setAuthError('');
                        setLocation('/register');
                      }}
                      className="w-full rounded-lg bg-primary py-2 text-xs font-bold text-primary-foreground hover:bg-[#FFB800] transition-all mt-1"
                    >
                      Click Here to Sign Up (Create Account)
                    </button>
                  )}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {isRegister && (
                  <label className="block text-sm">
                    <span className="mb-2 block text-muted-foreground">Full name</span>
                    <input
                      required
                      value={name}
                      onChange={e => setName(e.target.value)}
                      placeholder="e.g. Alex Vance"
                      className="w-full rounded-lg border border-border bg-secondary px-3 py-3 outline-none focus:border-primary"
                      data-testid="input-auth-name"
                    />
                  </label>
                )}

                {isRegister && (
                  <label className="block text-sm">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-muted-foreground">Referral Code</span>
                      <span className="text-[10px] font-sans text-primary font-bold uppercase tracking-wider">(Optional)</span>
                    </div>
                    <input
                      type="text"
                      value={refCodeInput}
                      onChange={e => handleRefCodeInputChange(e.target.value)}
                      placeholder="e.g. NEXA7K42"
                      className="w-full rounded-lg border border-border bg-secondary px-3 py-3 outline-none focus:border-primary font-sans text-sm uppercase tracking-wider"
                      data-testid="input-auth-refcode"
                    />
                  </label>
                )}

                <label className="block text-sm">
                  <span className="mb-2 block text-muted-foreground">Email address</span>
                  <input
                    required
                    type="email"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder="you@domain.com"
                    className="w-full rounded-lg border border-border bg-secondary px-3 py-3 outline-none focus:border-primary font-sans text-sm"
                    data-testid="input-auth-email"
                  />
                </label>
                <label className="block text-sm">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-muted-foreground">Password</span>
                    {!isRegister && (
                      <button
                        type="button"
                        onClick={() => {
                          setAuthError('');
                          setLocation(`/forgot-password${email.trim() ? `?email=${encodeURIComponent(email.trim().toLowerCase())}` : ''}`);
                        }}
                        className="text-xs font-semibold text-primary hover:text-[#FFB800] hover:underline transition-colors"
                        data-testid="button-forgot-password-link"
                      >
                        Forgot Password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      required
                      type={showPassword ? 'text' : 'password'}
                      minLength={6}
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-lg border border-border bg-secondary px-3 py-3 pr-10 outline-none focus:border-primary font-sans text-sm"
                      data-testid="input-auth-password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground focus:outline-none transition-colors p-1"
                      title={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                </label>

                <button
                  type="submit"
                  disabled={loading}
                  className="mt-2 w-full rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground hover:bg-[#FFB800] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                  data-testid={`button-auth-${mode}`}
                >
                  {loading ? (
                    <span>Sending 2FA OTP Code...</span>
                  ) : (
                    <>
                      {isRegister ? 'Create Account & Get OTP' : 'Sign In with Email OTP'} <ArrowRight size={15} />
                    </>
                  )}
                </button>
              </form>
              <div className="mt-6 border-t border-border pt-5 text-center text-xs text-muted-foreground">
                {isRegister ? 'Already have access? ' : 'New to NexaTraders? '}
                <button
                  onClick={() => {
                    setAuthError('');
                    setLocation(isRegister ? '/login' : '/register');
                  }}
                  className="text-primary hover:underline font-bold"
                  data-testid="button-auth-switch"
                >
                  {isRegister ? 'Sign in' : 'Create an account'}
                </button>
              </div>
            </>
          )}
        </div>
        <p className="mt-6 text-center text-[11px] text-muted-foreground">
          By continuing, you acknowledge our{' '}
          <Link href="/privacy" className="text-primary hover:underline" data-testid="link-auth-privacy">
            privacy policy
          </Link>.
        </p>
      </div>
    </div>
  );
}

function TradesPage() {
  const [selectedPair, setSelectedPair] = useState('All');
  const [search, setSearch] = useState('');
  const [autoStream, setAutoStream] = useState(true);
  const [selectedTrade, setSelectedTrade] = useState<LiveArbitrageTrade | null>(null);

  // Unified Real-Time Market Feed & Server UTC Clock (identical across Desktop, iOS, and Android)
  const {
    prices: liveMarketPrices,
    meta: liveMarketMeta,
    utcOffsetMs,
    hasLivePrices,
    lastUpdatedAt,
    refreshNow,
  } = useLiveMarketFeed();

  const [nowMs, setNowMs] = useState<number>(() => Date.now() + utcOffsetMs);
  const livePricesRef = useRef<Record<string, number>>(liveMarketPrices);
  const utcOffsetRef = useRef<number>(utcOffsetMs);
  const hasAnchoredLiveRef = useRef<boolean>(hasLivePrices);
  const lastAnchoredBtcRef = useRef<number>(hasLivePrices ? (liveMarketPrices['BTC/USDT'] || 0) : 0);

  livePricesRef.current = liveMarketPrices;
  utcOffsetRef.current = utcOffsetMs;

  // Initialized to the continuous UTC trade stream using live prices (never stale $96k prices)
  const [tradeStream, setTradeStream] = useState<LiveArbitrageTrade[]>(() =>
    buildContinuousTradeWindow(Date.now() + utcOffsetMs, liveMarketPrices, TRADE_BUFFER_SIZE)
  );

  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [selectedPair, search]);

  // Synchronize stream with current wall-clock UTC time (handles live ticks, tab sleep, and multi-day returns seamlessly)
  const syncStreamToNow = useCallback((forceRebuild: boolean = false) => {
    const currentNow = Date.now() + utcOffsetRef.current;
    setNowMs(currentNow);

    if (!autoStream && !forceRebuild) return;

    const latestSlot = getLatestExecutedSlot(currentNow);
    const prices = livePricesRef.current;

    setTradeStream((prev) => {
      if (forceRebuild || prev.length === 0) {
        return buildContinuousTradeWindow(currentNow, prices, TRADE_BUFFER_SIZE);
      }

      const prevTopSlot = prev[0].slot;
      if (latestSlot <= prevTopSlot) return prev;

      const missedCount = latestSlot - prevTopSlot;
      if (missedCount >= TRADE_BUFFER_SIZE) {
        return buildContinuousTradeWindow(currentNow, prices, TRADE_BUFFER_SIZE);
      }

      const newlyExecuted: LiveArbitrageTrade[] = [];
      for (let s = latestSlot; s > prevTopSlot; s--) {
        newlyExecuted.push(buildTradeForSlot(s, prices, latestSlot));
      }
      return [...newlyExecuted, ...prev].slice(0, TRADE_BUFFER_SIZE);
    });
  }, [autoStream]);

  // Immediately anchor / re-anchor the entire 500-trade stream when first real live market prices arrive
  // or if BTC price shifts significantly (> 0.35%), guaranteeing 1:1 parity between Desktop and Mobile
  useEffect(() => {
    if (!hasLivePrices) return;
    const syncedNow = Date.now() + utcOffsetMs;
    setNowMs(syncedNow);

    const currentBtc = liveMarketPrices['BTC/USDT'] || 0;
    const prevAnchored = lastAnchoredBtcRef.current;
    const shiftedSignificantly =
      prevAnchored > 0 && currentBtc > 0 && Math.abs(currentBtc - prevAnchored) / prevAnchored > 0.0035;

    if (!hasAnchoredLiveRef.current || shiftedSignificantly) {
      hasAnchoredLiveRef.current = true;
      lastAnchoredBtcRef.current = currentBtc;
      setTradeStream(buildContinuousTradeWindow(syncedNow, liveMarketPrices, TRADE_BUFFER_SIZE));
    }
  }, [hasLivePrices, lastUpdatedAt, utcOffsetMs, liveMarketPrices]);

  // Continuous 24/7 Wall-Clock Sync Loop + Instant Catch-Up on Tab Focus / Mobile Wake
  useEffect(() => {
    syncStreamToNow();
    const tickInterval = setInterval(() => {
      syncStreamToNow();
    }, 1000);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        refreshNow();
        syncStreamToNow(true);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('pageshow', handleVisibilityOrFocus);

    return () => {
      clearInterval(tickInterval);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('pageshow', handleVisibilityOrFocus);
    };
  }, [syncStreamToNow, refreshNow]);

  const filteredTrades = useMemo(() => {
    return tradeStream.filter((t) => {
      const matchesPair = selectedPair === 'All' || t.pair === selectedPair;
      const matchesSearch =
        t.id.toLowerCase().includes(search.toLowerCase()) ||
        t.pair.toLowerCase().includes(search.toLowerCase()) ||
        t.buyEx.toLowerCase().includes(search.toLowerCase()) ||
        t.sellEx.toLowerCase().includes(search.toLowerCase());
      return matchesPair && matchesSearch;
    });
  }, [tradeStream, selectedPair, search]);

  const totalPages = Math.max(1, Math.ceil(filteredTrades.length / itemsPerPage));
  const paginatedTrades = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredTrades.slice(start, start + itemsPerPage);
  }, [filteredTrades, currentPage, itemsPerPage]);

  return (
    <div>
      <section className="mx-auto max-w-7xl px-4 sm:px-5 py-6 sm:py-8 lg:px-8 lg:py-10">
        {/* Classic Interactive Spot Market Watch */}
        <div className="mb-5 sm:mb-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-0.5">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-[#20B26C]" />
              <span className="font-sans text-[11px] sm:text-xs font-semibold uppercase tracking-[0.14em] text-foreground/90">
                Spot Market Watch
              </span>
              <span className="hidden text-[11px] text-muted-foreground sm:inline">
                · Click any pair to filter live executions
              </span>
            </div>
            <div className="flex items-center gap-2.5 font-mono text-[11px] text-muted-foreground">
              {selectedPair !== 'All' && (
                <button
                  type="button"
                  onClick={() => setSelectedPair('All')}
                  className="rounded border border-primary/40 bg-primary/10 px-2 py-0.5 font-sans text-[10px] font-semibold text-primary transition hover:bg-primary/20"
                >
                  Filter: {selectedPair} ×
                </button>
              )}
              <span className="tabular-nums text-white/90 font-semibold">
                {formatClockTime(nowMs)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-5">
            {[
              { symbol: 'BTC', name: 'Bitcoin', icon: '₿', accent: 'text-[#F7A600] bg-[#F7A600]/10 border-[#F7A600]/20', pair: 'BTC/USDT', fallback: FALLBACK_MARKET_PRICES['BTC/USDT'] },
              { symbol: 'ETH', name: 'Ethereum', icon: 'Ξ', accent: 'text-slate-200 bg-slate-400/10 border-slate-400/20', pair: 'ETH/USDT', fallback: FALLBACK_MARKET_PRICES['ETH/USDT'] },
              { symbol: 'SOL', name: 'Solana', icon: '◎', accent: 'text-teal-300 bg-teal-500/10 border-teal-500/20', pair: 'SOL/USDC', fallback: FALLBACK_MARKET_PRICES['SOL/USDC'] },
              { symbol: 'BNB', name: 'BNB', icon: '◆', accent: 'text-[#F7A600] bg-[#F7A600]/10 border-[#F7A600]/20', pair: 'BNB/USDT', fallback: FALLBACK_MARKET_PRICES['BNB/USDT'] },
              { symbol: 'XRP', name: 'XRP', icon: '✕', accent: 'text-zinc-200 bg-zinc-400/10 border-zinc-400/20', pair: 'XRP/USDT', fallback: FALLBACK_MARKET_PRICES['XRP/USDT'] },
            ].map((asset) => {
              const price = liveMarketPrices[asset.pair] || asset.fallback;
              const meta = liveMarketMeta[asset.pair];
              const change = meta?.changePct;
              const hasChange = typeof change === 'number' && !Number.isNaN(change);
              const isUp = !hasChange || change >= 0;
              const isSelected = selectedPair === asset.pair;
              const pairTradeCount = tradeStream.filter((t) => t.pair === asset.pair).length;

              // Build mini SVG sparkline points
              const pts = meta?.history && meta.history.length >= 2 ? meta.history : [price * 0.998, price * 0.999, price * 0.9985, price * 1.0005, price];
              const minP = Math.min(...pts);
              const maxP = Math.max(...pts);
              const span = maxP - minP || price * 0.002 || 1;
              const sparkCoords = pts
                .map((p, i) => {
                  const x = (i / (pts.length - 1)) * 68;
                  const y = 20 - ((p - minP) / span) * 16;
                  return `${x.toFixed(1)},${y.toFixed(1)}`;
                })
                .join(' ');

              // 24h range position (0..100%)
              const hasRange = typeof meta?.low === 'number' && typeof meta?.high === 'number' && meta.high > meta.low;
              const rangePct = hasRange
                ? Math.max(4, Math.min(96, ((price - meta!.low!) / (meta!.high! - meta!.low!)) * 100))
                : 55;

              const strokeColor = isUp ? '#20B26C' : '#F6465D';

              return (
                <button
                  key={asset.pair}
                  type="button"
                  onClick={() => setSelectedPair(isSelected ? 'All' : asset.pair)}
                  className={`group relative flex flex-col justify-between rounded-xl border p-3 sm:p-3.5 text-left transition-all duration-200 last:col-span-2 sm:last:col-span-1 ${
                    isSelected
                      ? 'border-[#F7A600] bg-[#24262B]'
                      : 'border-[#303136] bg-[#17181C] hover:border-white/25 hover:bg-[#1C1D21]'
                  }`}
                >
                  {/* Top Row: Coin Emblem + Symbol + 24h % */}
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                      <span
                        className={`flex h-6 w-6 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg border font-sans text-[11px] sm:text-xs font-bold ${asset.accent}`}
                      >
                        {asset.icon}
                      </span>
                      <div className="min-w-0">
                        <div className="font-sans text-xs font-bold leading-none text-foreground">
                          {asset.symbol}
                        </div>
                        <div className="mt-0.5 truncate font-sans text-[10px] text-muted-foreground">
                          {asset.name}
                        </div>
                      </div>
                    </div>

                    {hasChange ? (
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                          isUp
                            ? 'bg-[#20B26C]/10 text-[#20B26C]'
                            : 'bg-[#F6465D]/10 text-[#F6465D]'
                        }`}
                      >
                        {isUp ? '+' : ''}
                        {change.toFixed(2)}%
                      </span>
                    ) : (
                      <span className="font-mono text-[10px] text-muted-foreground">SPOT</span>
                    )}
                  </div>

                  {/* Middle Row: Live Price + Interactive Mini Sparkline */}
                  <div className="mt-2.5 sm:mt-3 flex items-end justify-between gap-1.5">
                    <div className="min-w-0">
                      <div
                        className={`font-sans text-sm sm:text-base font-bold tracking-tight tabular-nums transition-colors duration-300 truncate ${
                          meta?.dir === 'up'
                            ? 'text-[#20B26C]'
                            : meta?.dir === 'down'
                            ? 'text-[#F6465D]'
                            : 'text-foreground'
                        }`}
                      >
                        {formatTradePrice(price)}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1 font-mono text-[10px] text-muted-foreground">
                        <span>{pairTradeCount} routes</span>
                        {isSelected && <span className="text-primary">· Active</span>}
                      </div>
                    </div>

                    <svg
                      viewBox="0 0 68 24"
                      className="h-5 w-11 sm:h-6 sm:w-[68px] shrink-0 overflow-visible opacity-85 transition-opacity group-hover:opacity-100"
                      aria-hidden="true"
                    >
                      <polyline
                        fill="none"
                        stroke={strokeColor}
                        strokeWidth="1.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={sparkCoords}
                      />
                    </svg>
                  </div>

                  {/* Bottom Row: Classic 24h Range Bar */}
                  <div className="mt-2.5 sm:mt-3 border-t border-[#303136]/70 pt-2">
                    <div className="flex items-center justify-between gap-1 font-mono text-[9px] text-[#92959F]">
                      <span className="shrink-0">24h</span>
                      <span className="tabular-nums truncate text-right">
                        {hasRange ? `${formatTradePrice(meta!.low!)} – ${formatTradePrice(meta!.high!)}` : 'Live Desk'}
                      </span>
                    </div>
                    <div className="relative mt-1.5 h-1 w-full rounded-full bg-[#303136]">
                      <div
                        className="h-full rounded-full bg-[#F7A600] transition-all duration-500"
                        style={{ width: `${rangePct}%` }}
                      />
                      <span
                        className="absolute top-1/2 h-2 w-2 -translate-y-1/2 rounded-full border border-[#17181C] bg-[#F7A600] transition-all duration-500"
                        style={{ left: `calc(${rangePct}% - 4px)` }}
                      />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
        {/* Filter & Live Ticker Controls */}
        <div className="mt-5 sm:mt-6 flex flex-col gap-3 sm:gap-4 rounded-2xl border border-border bg-card/60 p-3 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar p-1 rounded-xl bg-secondary/50 border border-[#303136] backdrop-blur-md sm:inline-flex sm:flex-wrap sm:gap-1.5">
            {['All', 'BTC/USDT', 'ETH/USDT', 'SOL/USDC', 'BNB/USDT', 'XRP/USDT'].map((p) => (
              <button
                key={p}
                onClick={() => setSelectedPair(p)}
                className={`shrink-0 rounded-lg px-3 py-1.5 sm:px-3.5 font-sans text-[11px] sm:text-xs font-semibold uppercase transition-all duration-200 ${
                  selectedPair === p
                    ? 'bg-primary text-primary-foreground shadow-md shadow-primary/20'
                    : 'text-muted-foreground hover:text-foreground hover:bg-white/5'
                }`}
                data-testid={`filter-pair-${p.toLowerCase().replace('/', '-')}`}
              >
                {p}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-3">
            <div className="relative flex-1 sm:w-64">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search trade ID or exchange..."
                className="w-full rounded-xl border border-border bg-secondary py-2.5 sm:py-2 pl-9 pr-3 text-xs outline-none focus:border-primary font-sans"
                data-testid="input-search-trades"
              />
            </div>

            <button
              onClick={() => setAutoStream((v) => !v)}
              className={`inline-flex items-center justify-center gap-2 rounded-xl border px-3.5 py-2.5 sm:py-2 font-sans text-xs font-semibold transition-all ${
                autoStream ? 'border-accent/40 bg-accent/10 text-accent shadow-sm' : 'border-border bg-secondary/60 text-muted-foreground hover:text-foreground'
              }`}
              data-testid="button-toggle-autostream"
            >
              <span className={`h-2 w-2 rounded-full ${autoStream ? 'bg-accent animate-pulse-signal' : 'bg-muted'}`} />
              Auto-Stream: {autoStream ? 'ON' : 'PAUSED'}
            </button>
          </div>
        </div>

        {/* Live Trades Table (Desktop) + Clean Stacked Cards (Mobile) */}
        <div className="mt-5 sm:mt-6 overflow-hidden rounded-2xl border border-border bg-card/70 shadow-2xl">
          {/* Mobile Trade Cards View (100% Web-Parity Data, Zero Overlap) */}
          <div className="divide-y divide-[#303136]/80 md:hidden">
            {paginatedTrades.map((t, idx) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedTrade(t)}
                className="w-full p-3.5 text-left transition-colors duration-200 active:bg-[#24262B] hover:bg-[#24262B]/60"
                data-testid={`card-trade-${t.id}`}
              >
                {/* Row 1: Trade ID + Pair + UTC Time + Completed Status (Matches Desktop Col 1, 2 & 9) */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      {idx === 0 && currentPage === 1 && (
                        <span className="h-2 w-2 shrink-0 rounded-full bg-[#20B26C] animate-pulse-signal" />
                      )}
                      <span className="font-mono text-xs font-bold text-white">{t.id}</span>
                      <span className="rounded bg-[#24262B] border border-[#303136] px-1.5 py-0.5 font-sans text-[10px] font-bold text-white">
                        {t.pair}
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-[#A6A8B0] tabular-nums">
                      {formatClockTime(t.executedAt)} · {formatRelativeTime(t.executedAt, nowMs)}
                    </div>
                  </div>
                  <span className="shrink-0 inline-flex items-center gap-1 rounded-full border border-[#20B26C]/35 bg-[#20B26C]/12 px-2 py-0.5 font-sans text-[10px] font-semibold text-[#20B26C]">
                    <Check size={10} /> Completed
                  </span>
                </div>

                {/* Row 2: Buy Exchange -> Sell Exchange with Exact Live Prices (Matches Desktop Col 3 & 4) */}
                <div className="mt-2.5 grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-xl border border-[#303136] bg-[#17181C] px-2.5 py-2">
                  <div className="min-w-0">
                    <span className="block font-sans text-[9px] font-semibold uppercase tracking-wider text-[#92959F]">
                      Buy Exchange
                    </span>
                    <div className="mt-1 flex items-center gap-1.5 min-w-0">
                      <ExchangeLogoIcon name={t.buyEx} />
                      <div className="min-w-0">
                        <span className="block truncate text-[11px] font-bold text-white leading-tight">{t.buyEx}</span>
                        <span className="block whitespace-nowrap font-mono text-[11px] font-semibold text-[#F7A600] tabular-nums leading-tight mt-0.5">
                          {t.buyPrice}
                        </span>
                      </div>
                    </div>
                  </div>
                  <ArrowRight size={13} className="text-[#F7A600] shrink-0" />
                  <div className="min-w-0 text-right">
                    <span className="block font-sans text-[9px] font-semibold uppercase tracking-wider text-[#92959F]">
                      Sell Exchange
                    </span>
                    <div className="mt-1 flex items-center justify-end gap-1.5 min-w-0">
                      <div className="min-w-0">
                        <span className="block truncate text-[11px] font-bold text-white leading-tight">{t.sellEx}</span>
                        <span className="block whitespace-nowrap font-mono text-[11px] font-semibold text-[#20B26C] tabular-nums leading-tight mt-0.5">
                          {t.sellPrice}
                        </span>
                      </div>
                      <ExchangeLogoIcon name={t.sellEx} />
                    </div>
                  </div>
                </div>

                {/* Row 3: 4-Column Metrics Bar (Matches Desktop Col 5, 6, 7 & 8) */}
                <div className="mt-2.5 grid grid-cols-4 gap-1.5 rounded-lg border border-[#303136]/70 bg-[#0D0E10] px-2 py-2 text-center">
                  <div>
                    <span className="block font-sans text-[9px] uppercase tracking-wider text-[#92959F]">Spread</span>
                    <span className="mt-0.5 inline-flex items-center justify-center gap-0.5 font-mono text-[11px] font-bold text-[#20B26C] tabular-nums">
                      <ArrowUpRight size={10} />
                      {t.spread}
                    </span>
                  </div>
                  <div>
                    <span className="block font-sans text-[9px] uppercase tracking-wider text-[#92959F]">Capital</span>
                    <span className="mt-0.5 block font-mono text-[11px] font-semibold text-white tabular-nums">
                      {t.amount}
                    </span>
                  </div>
                  <div>
                    <span className="block font-sans text-[9px] uppercase tracking-wider text-[#92959F]">Net Profit</span>
                    <span className="mt-0.5 block font-mono text-[11px] font-bold text-[#F7A600] tabular-nums">
                      {t.profit}
                    </span>
                  </div>
                  <div>
                    <span className="block font-sans text-[9px] uppercase tracking-wider text-[#92959F]">Speed</span>
                    <span className="mt-0.5 block font-mono text-[11px] font-medium text-[#A6A8B0] tabular-nums">
                      {t.ping}
                    </span>
                  </div>
                </div>
              </button>
            ))}
          </div>

          {/* Desktop Table View */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left font-sans text-xs" data-testid="table-live-trades">
              <thead className="border-b border-border/80 bg-secondary/80 text-[10px] uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="p-4">Trade ID / Time</th>
                  <th className="p-4">Pair</th>
                  <th className="p-4">Buy Exchange</th>
                  <th className="p-4">Sell Exchange</th>
                  <th className="p-4">Spread Edge</th>
                  <th className="p-4">Trade Capital</th>
                  <th className="p-4">Net Profit</th>
                  <th className="p-4">Speed</th>
                  <th className="p-4 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {paginatedTrades.map((t, idx) => (
                  <tr
                    key={t.id}
                    onClick={() => setSelectedTrade(t)}
                    className="group cursor-pointer transition hover:bg-primary/5"
                    data-testid={`row-trade-${t.id}`}
                  >
                    <td className="p-4">
                      <div className="flex items-center gap-2">
                        {idx === 0 && currentPage === 1 && <span className="h-2 w-2 rounded-full bg-accent animate-pulse-signal" />}
                        <span className="font-bold text-foreground group-hover:text-primary">{t.id}</span>
                      </div>
                      <span className="text-[10px] text-muted-foreground">
                        {formatClockTime(t.executedAt)} · {formatRelativeTime(t.executedAt, nowMs)}
                      </span>
                    </td>
                    <td className="p-4 font-bold text-foreground">{t.pair}</td>
                    <td className="p-4">
                      <div className="flex items-center gap-1.5">
                        <ExchangeLogoIcon name={t.buyEx} />
                        <div>
                          <span className="block font-bold text-foreground">{t.buyEx}</span>
                          <span className="text-[10px] text-muted-foreground">{t.buyPrice}</span>
                        </div>
                      </div>
                    </td>
                    <td className="p-4">
                      <div className="flex items-center gap-1.5">
                        <ExchangeLogoIcon name={t.sellEx} />
                        <div>
                          <span className="block font-bold text-foreground">{t.sellEx}</span>
                          <span className="text-[10px] text-muted-foreground">{t.sellPrice}</span>
                        </div>
                      </div>
                    </td>
                    <td className="p-4">
                      <span className="inline-flex items-center gap-1 rounded bg-accent/15 px-2 py-0.5 font-bold text-accent">
                        <ArrowUpRight size={12} /> {t.spread}
                      </span>
                    </td>
                    <td className="p-4 text-foreground">{t.amount}</td>
                    <td className="p-4 font-bold text-primary">{t.profit}</td>
                    <td className="p-4 text-muted-foreground">{t.ping}</td>
                    <td className="p-4 text-right">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent/10 px-2.5 py-1 text-[10px] text-accent">
                        <Check size={11} /> Completed
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* 50-Page Pagination Bar */}
          <div className="flex flex-col gap-4 border-t border-border/80 bg-secondary/40 p-4 sm:flex-row sm:items-center sm:justify-between font-sans text-xs">
            <div className="text-muted-foreground">
              Showing <strong className="text-foreground">{((currentPage - 1) * itemsPerPage) + 1}</strong>–
              <strong className="text-foreground">{Math.min(currentPage * itemsPerPage, filteredTrades.length)}</strong> of{' '}
              <strong className="text-primary">{filteredTrades.length}</strong> trades (Page <strong className="text-foreground">{currentPage}</strong> of <strong className="text-foreground">{totalPages}</strong>)
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <button
                disabled={currentPage === 1}
                onClick={() => setCurrentPage(1)}
                className="rounded-md border border-border bg-card px-2.5 py-1.5 text-muted-foreground hover:border-primary/50 hover:text-foreground disabled:opacity-40"
                data-testid="button-page-first"
              >
                « First
              </button>
              <button
                disabled={currentPage === 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="rounded-md border border-border bg-card px-2.5 py-1.5 text-muted-foreground hover:border-primary/50 hover:text-foreground disabled:opacity-40"
                data-testid="button-page-prev"
              >
                ‹ Prev
              </button>

              {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                let pNum = currentPage;
                if (currentPage <= 3) pNum = i + 1;
                else if (currentPage >= totalPages - 2) pNum = totalPages - 4 + i;
                else pNum = currentPage - 2 + i;
                if (pNum < 1 || pNum > totalPages) return null;

                return (
                  <button
                    key={pNum}
                    onClick={() => setCurrentPage(pNum)}
                    className={`rounded-md px-3 py-1.5 font-bold transition ${
                      currentPage === pNum
                        ? 'bg-primary text-primary-foreground'
                        : 'border border-border bg-card text-muted-foreground hover:border-primary/50 hover:text-foreground'
                    }`}
                    data-testid={`button-page-${pNum}`}
                  >
                    {pNum}
                  </button>
                );
              })}

              <button
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-md border border-border bg-card px-2.5 py-1.5 text-muted-foreground hover:border-primary/50 hover:text-foreground disabled:opacity-40"
                data-testid="button-page-next"
              >
                Next ›
              </button>
              <button
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage(totalPages)}
                className="rounded-md border border-border bg-card px-2.5 py-1.5 text-muted-foreground hover:border-primary/50 hover:text-foreground disabled:opacity-40"
                data-testid="button-page-last"
              >
                Last {totalPages} »
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Trade Inspector Modal */}
      {selectedTrade && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-primary/40 bg-[#17181C] p-6 shadow-2xl font-sans text-xs">
            <div className="flex items-center justify-between border-b border-border pb-4">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-accent animate-pulse-signal" />
                <h3 className="font-bold text-base text-foreground">Trade Telemetry / {selectedTrade.id}</h3>
              </div>
              <button onClick={() => setSelectedTrade(null)} className="rounded p-1 text-muted-foreground hover:text-foreground">
                <X size={18} />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div className="flex justify-between border-b border-border/50 pb-2">
                <span className="text-muted-foreground">Executed At</span>
                <span className="text-foreground">
                  {formatFullDateTime(selectedTrade.executedAt)} ({formatRelativeTime(selectedTrade.executedAt, nowMs)})
                </span>
              </div>
              <div className="flex justify-between border-b border-border/50 pb-2">
                <span className="text-muted-foreground">Pair</span>
                <strong className="text-foreground">{selectedTrade.pair}</strong>
              </div>
              <div className="flex justify-between border-b border-border/50 pb-2">
                <span className="text-muted-foreground">Buy Venue</span>
                <span className="text-foreground">{selectedTrade.buyEx} ({selectedTrade.buyPrice})</span>
              </div>
              <div className="flex justify-between border-b border-border/50 pb-2">
                <span className="text-muted-foreground">Sell Venue</span>
                <span className="text-foreground">{selectedTrade.sellEx} ({selectedTrade.sellPrice})</span>
              </div>
              <div className="flex justify-between border-b border-border/50 pb-2">
                <span className="text-muted-foreground">Arbitrage Spread Edge</span>
                <strong className="text-accent">{selectedTrade.spread}</strong>
              </div>
              <div className="flex justify-between border-b border-border/50 pb-2">
                <span className="text-muted-foreground">Trade Capital</span>
                <span>{selectedTrade.amount}</span>
              </div>
              <div className="flex justify-between border-b border-border/50 pb-2">
                <span className="text-muted-foreground">Net Yield</span>
                <strong className="text-primary text-sm">{selectedTrade.profit}</strong>
              </div>
              <div className="flex justify-between border-b border-border/50 pb-2">
                <span className="text-muted-foreground">Execution Latency</span>
                <span className="text-primary">{selectedTrade.ping}</span>
              </div>
            </div>

            <div className="mt-6 flex justify-end">
              <button
                onClick={() => setSelectedTrade(null)}
                className="rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:bg-[#FFB800]"
                data-testid="button-close-telemetry"
              >
                Close Telemetry
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function RedirectToDashboardPackages() {
  const [, setLocation] = useLocation();
  useEffect(() => {
    try {
      localStorage.setItem('nexa_pending_buy_tab', 'true');
    } catch (e) {}
    setLocation('/dashboard');
  }, [setLocation]);
  return null;
}

function Router() {
  const [location] = useLocation();
  return (
    <ErrorBoundary resetKey={location}>
      <Switch>
        <Route path="/" component={Home} />
        <Route path="/trades" component={TradesPage} />
        <Route path="/packages">
          {() => {
            const email = localStorage.getItem('nexa_user_email');
            if (email) {
              return <RedirectToDashboardPackages />;
            }
            return <PackagesPage />;
          }}
        </Route>
        <Route path="/dashboard">
          {() => {
            const email = localStorage.getItem('nexa_user_email');
            if (!email) {
              return <AuthPage mode="login" />;
            }
            return <UserDashboard />;
          }}
        </Route>
        <Route path="/admin/login" component={AdminLoginPage} />
        <Route path="/admin" component={AdminLayout} />
        <Route path="/about" component={AboutPage} />
        <Route path="/privacy" component={PrivacyPage} />
        <Route path="/contact" component={ContactPage} />
        <Route path="/login">{() => <AuthPage mode="login" />}</Route>
        <Route path="/register">{() => <AuthPage mode="register" />}</Route>
        <Route path="/forgot-password">{() => <AuthPage mode="forgot" />}</Route>
        <Route component={NotFound} />
      </Switch>
    </ErrorBoundary>
  );
}

function App() {
  const [location] = useLocation();
  const isAdminRoute = location.startsWith('/admin');
  const isDashboardRoute = location.startsWith('/dashboard');

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
          <SeoHead />
          {!isAdminRoute && <Navbar />}
          <Router />
          {!isAdminRoute && !isDashboardRoute && <Footer />}
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;