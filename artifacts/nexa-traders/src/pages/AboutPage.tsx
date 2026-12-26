import { useState, useEffect, useRef } from 'react';
import { useLocation } from 'wouter';
import { motion, AnimatePresence, useInView } from 'framer-motion';
import {
  Zap,
  ArrowRight,
  Layers,
  Network,
  Activity,
  Clock,
  Users,
  TrendingUp,
  Quote,
  Bell,
  Menu,
  ChevronRight,
  Home,
  BarChart2,
  List
} from 'lucide-react';

// Count-up Animated Number Component
function AnimatedNumber({ value, prefix = '', suffix = '' }: { value: string; prefix?: string; suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const isInView = useInView(ref, { once: true, margin: '-40px' });
  const [displayValue, setDisplayValue] = useState('0');

  useEffect(() => {
    if (!isInView) return;
    const numericPart = parseFloat(value.replace(/[^0-9.]/g, ''));
    if (isNaN(numericPart)) {
      setDisplayValue(value);
      return;
    }

    let start = 0;
    const duration = 1800; // ms
    const steps = 60;
    const increment = numericPart / steps;
    const stepTime = duration / steps;

    const timer = setInterval(() => {
      start += increment;
      if (start >= numericPart) {
        setDisplayValue(value);
        clearInterval(timer);
      } else {
        setDisplayValue(
          Math.floor(start).toLocaleString()
        );
      }
    }, stepTime);

    return () => clearInterval(timer);
  }, [isInView, value]);

  return (
    <span ref={ref} className="font-sans">
      {prefix}{displayValue}{suffix}
    </span>
  );
}

// Clean Hero AI Arbitrage Visual Image Component
function HeroNetworkVisual() {
  return (
    <div className="relative w-full rounded-2xl border border-[#303136] bg-[#1C1D21] p-2 sm:p-3 shadow-xl font-sans select-none overflow-hidden group">
      {/* Specular Top Line Accent */}
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary to-transparent z-10" />
      
      {/* Soft Ambient Radial Glow */}
      <div className="absolute -top-24 -right-24 w-80 h-80 bg-primary/20 blur-[90px] rounded-full pointer-events-none" />

      {/* Image Container Frame */}
      <div className="relative rounded-2xl overflow-hidden border border-[#303136] bg-[#0D0E10] aspect-[16/11] flex items-center justify-center">
        <img
          src="/ai_arbitrage_hero_graphic.jpg"
          alt="Nexa Traders AI Crypto Arbitrage Technology Network"
          className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
        />
        
        {/* Subtle Inner Shadow & Gradient Overlay for Depth */}
        <div className="absolute inset-0 bg-gradient-to-t from-[#0D0E10]/45 via-transparent to-transparent pointer-events-none" />
      </div>
    </div>
  );
}

const TIMELINE_STEPS = [
  {
    year: '2023',
    title: 'R&D & Core AI Engine',
    badge: 'Foundation',
    description: 'Development of proprietary multi-exchange AI market-scanning algorithms targeting order-book latency and cross-venue spread detection.'
  },
  {
    year: '2025',
    title: 'Official Platform Launch (15 Jun)',
    badge: 'Live Launch',
    description: 'Nexa Traders officially deployed its institutional-grade execution infrastructure and automated liquidity routing engine for real-time arbitrage.'
  },
  {
    year: '2026',
    title: 'Platform Scaling',
    badge: 'Beta Platform',
    description: 'Expansion to 18+ global exchanges, 1100+ cryptocurrencies, and 1500+ trading pairs with sub-10ms AI routing response speed.'
  },
  {
    year: '2027',
    title: 'Global Infrastructure',
    badge: 'V1 Full Launch',
    description: 'Deployment of decentralized AI liquidity nodes and zero-knowledge arbitrage settlement protocols for institutional market participants.'
  }
];

export function AboutPage() {
  const [, setLocation] = useLocation();
  const [activeTimelineStep, setActiveTimelineStep] = useState(1);

  // Scroll smooth helper
  const scrollToJourney = () => {
    document.getElementById('our-story')?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen bg-[#0D0E10] text-foreground font-sans selection:bg-primary selection:text-primary-foreground">

      {/* 🚀 1. HERO SECTION */}
      <section className="relative overflow-hidden border-b border-[#303136] bg-gradient-to-b from-[#0D0E10] via-[#17181C] to-[#0D0E10] pt-12 pb-12 sm:pt-24 sm:pb-20 lg:pt-32 lg:pb-28">
        {/* Ambient Radial Spotlight */}
        <div className="absolute top-[-100px] left-1/2 -translate-x-1/2 w-[1000px] h-[600px] bg-[radial-gradient(ellipse_at_center,rgba(247,166,0,0.16)_0%,rgba(32,178,108,0.08)_50%,transparent_80%)] blur-[100px] pointer-events-none rounded-full" />
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#F7A6000D_1px,transparent_1px),linear-gradient(to_bottom,#F7A6000D_1px,transparent_1px)] bg-[size:3rem_3rem] opacity-50 pointer-events-none" />

        <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-5 lg:px-8">
          <div className="grid gap-8 sm:gap-12 lg:grid-cols-[1.1fr_1fr] items-center">
            {/* Left Hero Content */}
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }}>


              {/* Main Heading */}
              <h1 className="mt-2 sm:mt-5 text-[1.9rem] sm:text-5xl lg:text-6xl font-black tracking-tight text-foreground leading-[1.1]">
                Intelligence Built for the Next Era of Crypto Trading.
              </h1>

              {/* Supporting Text */}
              <p className="mt-4 sm:mt-6 text-sm sm:text-base text-muted-foreground leading-relaxed max-w-xl">
                Nexa Traders is an AI-powered crypto arbitrage trading technology platform designed to identify market inefficiencies across multiple cryptocurrency exchanges and intelligently route opportunities in real time.
              </p>

              {/* CTAs */}
              <div className="mt-7 sm:mt-9 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3 sm:gap-4 font-sans">
                <button
                  onClick={() => setLocation('/packages')}
                  className="w-full sm:w-auto justify-center rounded-xl sm:rounded-2xl bg-[#F7A600] hover:bg-[#FFB800] px-6 sm:px-8 py-3.5 font-sans text-sm font-bold text-primary-foreground shadow-lg shadow-primary/25 transition-all hover:scale-105 hover:shadow-xl hover:shadow-primary/40 flex items-center gap-2"
                >
                  Explore Nexa <ArrowRight size={15} />
                </button>
                <button
                  onClick={scrollToJourney}
                  className="w-full sm:w-auto justify-center rounded-xl sm:rounded-2xl border border-[#303136] bg-white/[0.05] px-6 sm:px-7 py-3.5 font-sans text-sm font-semibold text-foreground hover:bg-white/10 hover:border-primary/50 transition-all flex items-center gap-1.5"
                >
                  View Our Journey ↓
                </button>
              </div>
            </motion.div>

            {/* Right Hero Visual */}
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.7, delay: 0.2 }}>
              <HeroNetworkVisual />
            </motion.div>
          </div>
        </div>
      </section>


      {/* 📜 3. OUR STORY */}
      <section id="our-story" className="relative overflow-hidden py-12 sm:py-20 lg:py-28 font-sans border-b border-[#303136]">
        {/* Background Ambient Spotlights */}
        <div className="absolute top-1/2 left-0 -translate-y-1/2 w-[500px] h-[500px] bg-primary/10 blur-[140px] pointer-events-none rounded-full" />
        <div className="absolute top-1/2 right-0 -translate-y-1/2 w-[500px] h-[500px] bg-primary/5 blur-[140px] pointer-events-none rounded-full" />

        <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-5 lg:px-8">
          {/* Outer Glass Card Frame */}
          <div className="rounded-2xl border border-[#303136] bg-[#1C1D21] p-5 sm:p-10 lg:p-12 shadow-xl relative overflow-hidden">
            <div className="grid gap-8 sm:gap-10 lg:grid-cols-2 items-center">
              {/* Left Side */}
              <div>
                <h2 className="text-2xl sm:text-4xl lg:text-5xl font-black tracking-tight text-foreground leading-[1.15]">
                  From an Idea to an Intelligent <span className="text-primary">Trading Infrastructure</span>
                </h2>

                {/* Minimalist Institutional Quote Box */}
                <div className="mt-8 rounded-2xl border border-primary/30 bg-primary/5 p-5 backdrop-blur-xl relative overflow-hidden">
                  <div className="flex items-start gap-3.5">
                    <div className="rounded-lg border border-primary/30 bg-primary/10 p-2 text-primary shrink-0 mt-0.5">
                      <Quote size={18} />
                    </div>
                    <p className="font-sans text-xs sm:text-sm font-semibold text-primary leading-relaxed italic">
                      “Markets move fast. Intelligence needs to move faster.”
                    </p>
                  </div>
                </div>
              </div>

              {/* Right Side Story & Stepper Timeline */}
              <div className="space-y-6">
                <div className="space-y-4 text-xs sm:text-sm text-muted-foreground leading-relaxed">
                  <p className="border-l border-primary/40 pl-3.5">
                    Nexa Traders began developing its AI arbitrage trading technology in 2023, targeting one of crypto markets' core challenges: fragmented liquidity and rapidly changing prices across exchanges.
                  </p>
                  <p className="border-l border-[#303136] pl-3.5">
                    Officially launched on <strong className="text-foreground font-medium">15 June 2025</strong>, Nexa Traders deployed an automated execution infrastructure capable of monitoring markets, identifying potential arbitrage opportunities, and routing capital in real time.
                  </p>
                </div>

                {/* Stepper Evolution Timeline */}
                <div className="pt-6 border-t border-[#303136] font-sans">
                  <div className="flex items-center justify-between mb-6">
                    <span className="font-sans text-xs uppercase tracking-widest text-foreground font-bold flex items-center gap-2">
                      <Activity size={14} className="text-primary" /> EVOLUTION TIMELINE
                    </span>
                    <span className="font-sans text-[10px] text-muted-foreground">Select milestone</span>
                  </div>

                  {/* Connected Stepper */}
                  <div className="relative px-2">
                    {/* Background Progress Bar Line */}
                    <div className="absolute top-4 left-6 right-6 h-[2px] bg-white/10" />
                    <div
                      className="absolute top-4 left-6 h-[2px] bg-primary transition-all duration-500"
                      style={{ width: `${(activeTimelineStep / (TIMELINE_STEPS.length - 1)) * 84}%` }}
                    />

                    <div className="grid grid-cols-4 gap-1 relative z-10 text-center">
                      {TIMELINE_STEPS.map((step, idx) => {
                        const isActive = activeTimelineStep === idx;
                        return (
                          <button
                            key={idx}
                            onClick={() => setActiveTimelineStep(idx)}
                            className="group flex flex-col items-center cursor-pointer focus:outline-none"
                          >
                            {/* Circle Node */}
                            <div className={`w-8 h-8 rounded-full border flex items-center justify-center transition-all duration-300 ${
                              isActive
                                ? 'border-primary bg-primary text-primary-foreground shadow-[0_0_15px_rgba(247,166,0,0.22)] scale-110'
                                : 'border-[#303136] bg-[#0D0E10] text-muted-foreground group-hover:border-white/40 group-hover:text-foreground'
                            }`}>
                              <span className="font-sans text-xs font-bold">{idx + 1}</span>
                            </div>

                            {/* Year */}
                            <span className={`mt-2 font-sans text-xs font-bold tracking-tight transition-colors ${
                              isActive ? 'text-primary' : 'text-muted-foreground group-hover:text-foreground'
                            }`}>
                              {step.year}
                            </span>

                            <span className="text-[10px] text-muted-foreground/80 font-medium truncate max-w-[70px] hidden sm:block">
                              {step.badge}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Clean Detail Inspector Card */}
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={activeTimelineStep}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.2 }}
                      className="mt-6 rounded-2xl border border-[#303136] bg-white/[0.02] p-4.5 backdrop-blur-xl"
                    >
                      <div className="flex items-center justify-between mb-2 border-b border-white/5 pb-2">
                        <div className="flex items-center gap-2">
                          <span className="font-sans text-xs font-bold text-primary">
                            {TIMELINE_STEPS[activeTimelineStep].year}
                          </span>
                          <span className="text-white/20">•</span>
                          <span className="font-sans text-xs font-semibold text-foreground">
                            {TIMELINE_STEPS[activeTimelineStep].title}
                          </span>
                        </div>
                        <span className="font-sans text-[10px] px-2.5 py-0.5 rounded-full border border-[#303136] bg-white/5 text-foreground font-medium">
                          {TIMELINE_STEPS[activeTimelineStep].badge}
                        </span>
                      </div>
                      <p className="text-muted-foreground text-xs leading-relaxed">
                        {TIMELINE_STEPS[activeTimelineStep].description}
                      </p>
                    </motion.div>
                  </AnimatePresence>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>


      {/* 🧠 4. WHAT IS AI CRYPTO ARBITRAGE? */}
      <section className="relative overflow-hidden py-14 sm:py-24 lg:py-32 bg-[#0D0E10] border-b border-[#303136] font-sans">
        <div className="mx-auto max-w-7xl px-4 sm:px-5 lg:px-8">
          <div className="text-center max-w-3xl mx-auto mb-10 sm:mb-16">
            <h2 className="text-2xl sm:text-4xl lg:text-5xl font-black tracking-tight text-foreground">
              What Is AI Arbitrage Trading?
            </h2>
            <p className="mt-4 text-sm sm:text-base text-muted-foreground leading-relaxed">
              Crypto assets can trade at slightly different prices across different exchanges at the same moment. AI arbitrage technology continuously analyzes these markets, compares prices and liquidity, identifies potential price discrepancies and determines whether an opportunity meets predefined trading conditions.
            </p>
          </div>

          {/* 3 Step Process Breakdown */}
          <div className="grid sm:grid-cols-3 gap-6 max-w-5xl mx-auto font-sans">
            <div className="rounded-2xl border border-[#303136] bg-white/[0.03] p-6 backdrop-blur-xl hover:border-primary/40 transition-colors">
              <span className="font-sans text-xs text-primary font-bold block mb-2">01 — Detect</span>
              <h3 className="font-bold text-foreground mb-2">Market Scanning</h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Monitor markets continuously and identify real-time price differences across exchanges.
              </p>
            </div>
            <div className="rounded-2xl border border-[#303136] bg-white/[0.03] p-6 backdrop-blur-xl hover:border-primary/40 transition-colors">
              <span className="font-sans text-xs text-primary font-bold block mb-2">02 — Analyze</span>
              <h3 className="font-bold text-foreground mb-2">Liquidity Analysis</h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Evaluate orderbook liquidity, latency, fees, and predefined risk boundaries.
              </p>
            </div>
            <div className="rounded-2xl border border-[#303136] bg-white/[0.03] p-6 backdrop-blur-xl hover:border-primary/40 transition-colors">
              <span className="font-sans text-xs text-primary font-bold block mb-2">03 — Route</span>
              <h3 className="font-bold text-foreground mb-2">Smart Capital Routing</h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Determine potential execution routes based on predefined strategies and account parameters.
              </p>
            </div>
          </div>
        </div>
      </section>


      {/* 📊 5. NEXA BY THE NUMBERS */}
      <section className="relative overflow-hidden py-14 sm:py-20 lg:py-28 font-sans border-b border-[#303136]">
        {/* Ambient Light Orbs Behind Frosted Glass */}
        <div className="pointer-events-none absolute -top-16 left-1/4 h-[380px] w-[480px] -translate-x-1/2 rounded-full bg-[radial-gradient(circle,rgba(247,166,0,0.18)_0%,transparent_70%)] blur-[90px]" />
        <div className="pointer-events-none absolute -bottom-20 right-1/4 h-[380px] w-[480px] translate-x-1/2 rounded-full bg-[radial-gradient(circle,rgba(32,178,108,0.12)_0%,transparent_70%)] blur-[95px]" />

        <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-5 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-10 sm:mb-14">
            <h2 className="text-2xl sm:text-4xl lg:text-5xl font-black tracking-tight text-foreground">
              Nexa By The Numbers
            </h2>
            <p className="mt-3 text-sm sm:text-base text-muted-foreground leading-relaxed">
              Real-time infrastructure scale powering automated cross-exchange execution worldwide.
            </p>
          </div>

          {/* Outer Frosted Glass Container */}
          <div className="relative mx-auto max-w-5xl overflow-hidden rounded-[28px] border border-white/[0.12] bg-gradient-to-b from-white/[0.06] via-white/[0.025] to-white/[0.01] p-3 sm:p-5 backdrop-blur-2xl shadow-[0_24px_80px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.14)]">
            {/* Subtle top glass rim sheen */}
            <div className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-white/30 to-transparent" />

            <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-4">
              {[
                {
                  value: '18',
                  suffix: '+',
                  title: 'Crypto Exchanges Integrated',
                  desc: 'Direct low-latency API connections to top liquidity venues.',
                  icon: Network
                },
                {
                  value: '1,100',
                  suffix: '+',
                  title: 'Cryptocurrencies',
                  desc: 'Supported digital assets scanned across markets.',
                  icon: Layers
                },
                {
                  value: '1,500',
                  suffix: '+',
                  title: 'Crypto Trading Pairs',
                  desc: 'Active market pairs evaluated in real time.',
                  icon: Activity
                },
                {
                  value: '42',
                  suffix: 'ms',
                  title: 'Decision Latency',
                  desc: 'Reported decision speed under operating conditions.',
                  icon: Clock
                },
                {
                  value: '1.5',
                  prefix: '$',
                  suffix: 'M+',
                  title: 'Capital Routed',
                  desc: 'Volume processed through AI arbitrage routes.',
                  icon: TrendingUp
                },
                {
                  value: '10,000',
                  suffix: '+',
                  title: 'Platform Users',
                  desc: 'Global user community on Nexa Traders.',
                  icon: Users
                }
              ].map((stat, idx) => {
                const IconComponent = stat.icon;
                return (
                  <div
                    key={idx}
                    className="group relative overflow-hidden rounded-2xl border border-white/[0.12] bg-gradient-to-br from-white/[0.08] via-white/[0.03] to-white/[0.01] p-3.5 sm:p-6 backdrop-blur-2xl shadow-[0_12px_32px_rgba(0,0,0,0.38),inset_0_1px_0_rgba(255,255,255,0.16)] transition-all duration-300 hover:-translate-y-1 hover:border-primary/50 hover:from-white/[0.11] hover:via-primary/[0.05] hover:to-white/[0.02] hover:shadow-[0_18px_42px_rgba(0,0,0,0.5),0_0_28px_rgba(247,166,0,0.16),inset_0_1px_0_rgba(255,255,255,0.24)] flex flex-col justify-between"
                  >
                    {/* Specular Top Edge Glass Reflection */}
                    <div className="pointer-events-none absolute inset-x-4 top-0 h-px bg-gradient-to-r from-transparent via-white/30 to-transparent transition-colors duration-300 group-hover:via-primary/70" />
                    {/* Soft Internal Corner Sheen */}
                    <div className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-[radial-gradient(circle,rgba(247,166,0,0.14)_0%,transparent_70%)] opacity-50 transition-opacity duration-300 group-hover:opacity-100" />

                    <div className="relative z-10">
                      <div className="flex items-center justify-between mb-3 sm:mb-5">
                        <span className="inline-flex items-center gap-1 rounded-full border border-[#303136] bg-white/[0.05] px-2 sm:px-2.5 py-0.5 sm:py-1 font-mono text-[9px] sm:text-[10px] font-semibold uppercase tracking-wider text-muted-foreground backdrop-blur-md group-hover:border-primary/35 group-hover:text-primary transition-colors">
                          0{idx + 1} · Metric
                        </span>
                        <div className="rounded-lg sm:rounded-xl border border-[#303136] bg-white/[0.07] p-1.5 sm:p-2.5 text-foreground/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] backdrop-blur-md transition-all duration-300 group-hover:border-primary/45 group-hover:bg-primary/15 group-hover:text-primary group-hover:shadow-[0_0_16px_rgba(247,166,0,0.16)]">
                          <IconComponent size={15} />
                        </div>
                      </div>

                      <p className="text-2xl sm:text-4xl font-black text-foreground tracking-tight tabular-nums font-sans transition-colors duration-300 group-hover:text-primary">
                        <AnimatedNumber value={stat.value} prefix={stat.prefix} suffix={stat.suffix} />
                      </p>

                      <div className="my-2.5 sm:my-3.5 h-px w-full bg-gradient-to-r from-white/15 via-white/[0.06] to-transparent group-hover:from-primary/40 transition-colors duration-300" />

                      <h3 className="text-xs sm:text-sm font-bold text-foreground tracking-tight">{stat.title}</h3>
                    </div>

                    <p className="relative z-10 mt-1.5 sm:mt-2 text-[11px] sm:text-xs text-muted-foreground/90 leading-relaxed">
                      {stat.desc}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* 🚀 11. UPCOMING PRODUCTS */}
      <section className="relative overflow-hidden py-14 sm:py-24 lg:py-28 font-sans border-b border-[#303136] bg-[#0D0E10]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-3xl mx-auto mb-10 sm:mb-16">
            <h2 className="text-2xl sm:text-4xl lg:text-5xl font-black tracking-tight text-white">
              Upcoming Products
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6 lg:gap-7">
            {/* Product 1 — Spot Marketplace */}
            <div className="group relative flex flex-col sm:flex-row items-center justify-between gap-5 sm:gap-6 rounded-2xl border border-[#F7A600]/45 bg-gradient-to-br from-[#16171A] via-[#121316] to-[#0E0F12] p-5 sm:p-8 shadow-[0_12px_36px_rgba(0,0,0,0.45)] transition-all duration-300 hover:border-[#F7A600]/80 hover:shadow-[0_14px_40px_rgba(247,166,0,0.12)] overflow-hidden">
              {/* Top Hairline & Subtle Warm Corner Glow */}
              <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#F7A600]/50 to-transparent" />
              <div className="pointer-events-none absolute -bottom-16 -right-12 h-48 w-48 rounded-full bg-[#F7A600]/12 blur-[70px]" />

              <div className="relative z-10 flex flex-col items-center sm:items-start text-center sm:text-left sm:max-w-[53%]">
                <span className="inline-flex items-center rounded-full border border-[#F7A600]/60 bg-[#F7A600]/12 px-3.5 py-1 font-sans text-[11px] font-semibold text-[#F7A600]">
                  Coming Soon
                </span>
                <h3 className="mt-3.5 sm:mt-4 text-xl sm:text-[26px] font-extrabold text-white tracking-tight leading-snug">
                  Spot Marketplace
                </h3>
                <p className="mt-2.5 sm:mt-3 text-xs sm:text-sm text-[#A6A8B0] leading-relaxed">
                  A dedicated marketplace experience designed for spot digital asset trading within the Nexa Traders ecosystem.
                </p>
              </div>

              <div className="relative z-10 flex shrink-0 items-center justify-center w-[190px] sm:w-[215px] md:w-[230px] aspect-[11/10]">
                <img
                  src="/upcoming-spot-marketplace.png"
                  alt="Spot Marketplace 3D Trading Terminal"
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-contain mix-blend-lighten [mask-image:radial-gradient(ellipse_92%_90%_at_center,black_68%,transparent_100%)] [-webkit-mask-image:radial-gradient(ellipse_92%_90%_at_center,black_68%,transparent_100%)] transition-transform duration-500 ease-out group-hover:scale-105 select-none pointer-events-none"
                />
              </div>
            </div>

            {/* Product 2 — AI Perpetual Futures */}
            <div className="group relative flex flex-col sm:flex-row items-center justify-between gap-5 sm:gap-6 rounded-2xl border border-[#20B26C]/45 bg-gradient-to-br from-[#16171A] via-[#121316] to-[#0E0F12] p-5 sm:p-8 shadow-[0_12px_36px_rgba(0,0,0,0.45)] transition-all duration-300 hover:border-[#20B26C]/80 hover:shadow-[0_14px_40px_rgba(32,178,108,0.12)] overflow-hidden">
              {/* Top Hairline & Subtle Emerald Corner Glow */}
              <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#20B26C]/50 to-transparent" />
              <div className="pointer-events-none absolute -bottom-16 -right-12 h-48 w-48 rounded-full bg-[#20B26C]/12 blur-[70px]" />

              <div className="relative z-10 flex flex-col items-center sm:items-start text-center sm:text-left sm:max-w-[53%]">
                <span className="inline-flex items-center rounded-full border border-[#20B26C]/60 bg-[#20B26C]/12 px-3.5 py-1 font-sans text-[11px] font-semibold text-[#20B26C]">
                  Coming Soon
                </span>
                <h3 className="mt-3.5 sm:mt-4 text-xl sm:text-[26px] font-extrabold text-white tracking-tight leading-snug">
                  AI Perpetual Futures
                </h3>
                <p className="mt-2.5 sm:mt-3 text-xs sm:text-sm text-[#A6A8B0] leading-relaxed">
                  An advanced trading environment focused on AI-assisted perpetual futures infrastructure.
                </p>
              </div>

              <div className="relative z-10 flex shrink-0 items-center justify-center w-[190px] sm:w-[215px] md:w-[230px] aspect-[11/10]">
                <img
                  src="/upcoming-ai-futures.png"
                  alt="AI Perpetual Futures 3D Neural Core"
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-contain mix-blend-lighten [mask-image:radial-gradient(ellipse_92%_90%_at_center,black_68%,transparent_100%)] [-webkit-mask-image:radial-gradient(ellipse_92%_90%_at_center,black_68%,transparent_100%)] transition-transform duration-500 ease-out group-hover:scale-105 select-none pointer-events-none"
                />
              </div>
            </div>
          </div>
        </div>
      </section>


      {/* 📱 12. MOBILE APP ECOSYSTEM */}
      <section className="relative overflow-hidden py-14 sm:py-24 lg:py-28 bg-[#0D0E10] border-b border-[#303136] font-sans">
        {/* Background Ambient Glow */}
        <div className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[820px] h-[420px] bg-[radial-gradient(ellipse_at_center,rgba(247,166,0,0.08)_0%,rgba(32,178,108,0.06)_50%,transparent_75%)] blur-[110px] rounded-full" />

        <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-10 sm:mb-14">
            <h2 className="text-2xl sm:text-4xl lg:text-5xl font-black tracking-tight text-white">
              Nexa Traders. Wherever You Trade.
            </h2>
            <p className="mt-3 text-sm sm:text-base text-[#A6A8B0] max-w-xl mx-auto leading-relaxed">
              Institutional AI trading infrastructure, mobile portfolio management, and real-time execution alerts.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-7 items-stretch">
            {/* 🤖 ANDROID ECOSYSTEM CARD */}
            <div className="group relative flex flex-col sm:flex-row items-center justify-between gap-7 rounded-3xl border border-[#20B26C]/35 bg-gradient-to-br from-[#0F1A15] via-[#101214] to-[#0C0D10] p-6 sm:p-8 shadow-[0_16px_48px_rgba(0,0,0,0.5)] transition-all duration-300 hover:border-[#20B26C]/65 overflow-hidden">
              {/* Subtle Sweeping Emerald Light Wave */}
              <svg viewBox="0 0 420 120" preserveAspectRatio="none" className="pointer-events-none absolute inset-x-0 bottom-0 h-28 w-full opacity-80" aria-hidden="true">
                <defs>
                  <linearGradient id="androidWave" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#20B26C" stopOpacity="0.65" />
                    <stop offset="55%" stopColor="#20B26C" stopOpacity="0.18" />
                    <stop offset="100%" stopColor="#20B26C" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path d="M0,25 C95,62 175,92 310,108 L420,118" fill="none" stroke="url(#androidWave)" strokeWidth="2.2" />
                <path d="M0,38 C100,72 185,98 320,112 L420,120" fill="none" stroke="url(#androidWave)" strokeWidth="1.2" opacity="0.7" />
                <path d="M0,52 C110,82 195,104 335,116 L420,120" fill="none" stroke="url(#androidWave)" strokeWidth="1" opacity="0.45" />
              </svg>
              <div className="pointer-events-none absolute -bottom-16 -left-16 h-48 w-64 rounded-full bg-[#20B26C]/18 blur-[70px]" />

              {/* Left Copy Column */}
              <div className="relative z-10 flex flex-col items-center sm:items-start text-center sm:text-left sm:flex-1">
                <h3 className="text-4xl sm:text-[40px] font-extrabold tracking-tight text-[#20B26C] leading-none">
                  Android
                </h3>
                <div className="mt-4 inline-flex items-center rounded-full border border-[#20B26C]/70 bg-[#20B26C]/12 px-4 py-1.5 text-xs sm:text-[13px] font-bold text-white shadow-[0_0_20px_rgba(32,178,108,0.16)]">
                  Launching March 31, 2027
                </div>
                <p className="mt-5 text-sm text-[#C7C9D1] leading-relaxed max-w-[230px]">
                  Native Android app optimized for real-time notifications & portfolio management.
                </p>
                <button
                  disabled
                  className="mt-6 inline-flex items-center justify-center rounded-full border border-[#20B26C]/70 bg-[#20B26C]/15 px-5 py-2.5 text-xs sm:text-[13px] font-bold text-white cursor-not-allowed shadow-[0_0_20px_rgba(32,178,108,0.14)]"
                >
                  Android — Coming Soon
                </button>
              </div>

              {/* Right Realistic Android Phone Mockup */}
              <div className="relative z-10 shrink-0 w-[216px] sm:w-[222px] rounded-[34px] border-[3px] border-[#646972]/65 bg-[#090A0C] p-2.5 shadow-[0_20px_50px_rgba(0,0,0,0.75),0_0_30px_rgba(32,178,108,0.14)] transition-transform duration-500 group-hover:-translate-y-1">
                {/* Punch-Hole Camera */}
                <div className="absolute top-3 left-1/2 -translate-x-1/2 h-2.5 w-2.5 rounded-full bg-[#1C1D21] border border-white/10 z-20" />

                <div className="rounded-[26px] bg-[#0D0E11] px-2.5 pt-2 pb-2 flex flex-col gap-2 overflow-hidden">
                  {/* Status Bar */}
                  <div className="flex items-center justify-between text-[9px] font-semibold text-white/85 px-1">
                    <span>17:50</span>
                    <span className="flex items-center gap-1 text-[8px] text-white/80">
                      <span>5G</span>
                      <span className="inline-block h-2 w-3.5 rounded-[2px] border border-white/60 p-[1px]">
                        <span className="block h-full w-full bg-white/85 rounded-[1px]" />
                      </span>
                    </span>
                  </div>

                  {/* App Top Bar */}
                  <div className="flex items-center justify-between px-0.5 pt-0.5">
                    <Menu size={12} className="text-white/75" />
                    <img src="/logo.png?v=4" alt="Nexa Trades" className="h-5 w-auto object-contain" />
                    <Bell size={12} className="text-white/75" />
                  </div>

                  {/* AI Router Active Pill */}
                  <div className="flex items-center justify-between rounded-lg border border-[#20B26C]/45 bg-[#20B26C]/12 px-2.5 py-1.5">
                    <span className="flex items-center gap-1.5 text-[10px] font-semibold text-[#20B26C]">
                      <Zap size={10} className="fill-[#20B26C]" /> AI Router Active
                    </span>
                    <span className="h-2 w-2 rounded-full bg-[#20B26C] shadow-[0_0_8px_#20B26C] animate-pulse" />
                  </div>

                  {/* Portfolio Chart Widget */}
                  <div className="rounded-xl border border-white/10 bg-[#14161A] p-2">
                    <div className="flex items-center justify-between text-[10px] text-white/90 font-semibold">
                      <span className="flex items-center gap-1.5">
                        <Layers size={10} className="text-white/70" /> Portfolio
                      </span>
                      <ChevronRight size={10} className="text-white/40" />
                    </div>
                    <svg viewBox="0 0 160 46" className="mt-1.5 w-full h-11 overflow-visible">
                      <defs>
                        <linearGradient id="androidArea" x1="0%" y1="0%" x2="0%" y2="100%">
                          <stop offset="0%" stopColor="#20B26C" stopOpacity="0.45" />
                          <stop offset="100%" stopColor="#20B26C" stopOpacity="0" />
                        </linearGradient>
                      </defs>
                      <path d="M0,40 Q20,30 35,34 T72,22 T112,24 T144,10 L160,12 L160,46 L0,46 Z" fill="url(#androidArea)" />
                      <path d="M0,40 Q20,30 35,34 T72,22 T112,24 T144,10 L160,12" fill="none" stroke="#20B26C" strokeWidth="2" strokeLinecap="round" />
                    </svg>
                  </div>

                  {/* BTC/USDT Row */}
                  <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#14161A] px-2.5 py-2">
                    <div className="flex items-center gap-1.5">
                      <span className="grid h-4 w-4 place-items-center rounded-full bg-[#F7A600] text-[9px] font-black text-[#0D0E10]">₿</span>
                      <span className="text-[10px] font-bold text-white">BTC/USDT</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <svg viewBox="0 0 48 16" className="w-11 h-3.5">
                        <path d="M1,13 L12,9 L22,11 L35,3 L47,7" fill="none" stroke="#20B26C" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      <ChevronRight size={10} className="text-white/40" />
                    </div>
                  </div>

                  {/* Market Alerts & Activity Rows */}
                  <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#14161A] px-2.5 py-1.5 text-[10px] text-white/85">
                    <span className="flex items-center gap-1.5"><Bell size={10} className="text-white/65" /> Market Alerts</span>
                    <ChevronRight size={10} className="text-white/40" />
                  </div>
                  <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#14161A] px-2.5 py-1.5 text-[10px] text-white/85">
                    <span className="flex items-center gap-1.5"><List size={10} className="text-white/65" /> Activity</span>
                    <ChevronRight size={10} className="text-white/40" />
                  </div>

                  {/* Bottom Tab Bar */}
                  <div className="mt-0.5 grid grid-cols-4 border-t border-white/10 pt-2 text-center text-[8px]">
                    <div className="flex flex-col items-center gap-0.5 text-[#20B26C] font-semibold"><Home size={11} />Home</div>
                    <div className="flex flex-col items-center gap-0.5 text-white/45"><BarChart2 size={11} />Portfolio</div>
                    <div className="flex flex-col items-center gap-0.5 text-white/45"><Bell size={11} />Alerts</div>
                    <div className="flex flex-col items-center gap-0.5 text-white/45"><Clock size={11} />Activity</div>
                  </div>

                  {/* Android System Controls */}
                  <div className="flex items-center justify-center gap-7 pt-1 text-[8px] text-white/35">
                    <span>◁</span>
                    <span>○</span>
                    <span>□</span>
                  </div>
                </div>
              </div>
            </div>

            {/* 🍎 iOS ECOSYSTEM CARD (MIRRORED LAYOUT) */}
            <div className="group relative flex flex-col sm:flex-row items-center justify-between gap-7 rounded-3xl border border-[#F7A600]/35 bg-gradient-to-bl from-[#1C160E] via-[#111215] to-[#0C0D10] p-6 sm:p-8 shadow-[0_16px_48px_rgba(0,0,0,0.5)] transition-all duration-300 hover:border-[#F7A600]/65 overflow-hidden">
              {/* Subtle Sweeping Golden Light Wave */}
              <svg viewBox="0 0 420 120" preserveAspectRatio="none" className="pointer-events-none absolute inset-x-0 bottom-0 h-28 w-full opacity-80" aria-hidden="true">
                <defs>
                  <linearGradient id="iosWave" x1="100%" y1="0%" x2="0%" y2="0%">
                    <stop offset="0%" stopColor="#F7A600" stopOpacity="0.65" />
                    <stop offset="55%" stopColor="#F7A600" stopOpacity="0.18" />
                    <stop offset="100%" stopColor="#F7A600" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path d="M420,25 C325,62 245,92 110,108 L0,118" fill="none" stroke="url(#iosWave)" strokeWidth="2.2" />
                <path d="M420,38 C320,72 235,98 100,112 L0,120" fill="none" stroke="url(#iosWave)" strokeWidth="1.2" opacity="0.7" />
                <path d="M420,52 C310,82 225,104 85,116 L0,120" fill="none" stroke="url(#iosWave)" strokeWidth="1" opacity="0.45" />
              </svg>
              <div className="pointer-events-none absolute -bottom-16 -right-16 h-48 w-64 rounded-full bg-[#F7A600]/16 blur-[70px]" />

              {/* Left Realistic iPhone Mockup (Appears second on narrow mobile, left on tablet/desktop) */}
              <div className="relative z-10 order-2 sm:order-1 shrink-0 w-[216px] sm:w-[222px] rounded-[36px] border-[3px] border-[#646972]/65 bg-[#090A0C] p-2.5 shadow-[0_20px_50px_rgba(0,0,0,0.75),0_0_30px_rgba(247,166,0,0.14)] transition-transform duration-500 group-hover:-translate-y-1">
                {/* iPhone Dynamic Island */}
                <div className="absolute top-3 left-1/2 -translate-x-1/2 h-3.5 w-14 rounded-full bg-black border border-white/10 z-20 flex items-center justify-end pr-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#1C2430]" />
                </div>

                <div className="rounded-[28px] bg-[#0D0E11] px-2.5 pt-2 pb-2 flex flex-col gap-2 overflow-hidden">
                  {/* Status Bar */}
                  <div className="flex items-center justify-between text-[9px] font-semibold text-white/85 px-1">
                    <span>17:50</span>
                    <span className="flex items-center gap-1 text-[8px] text-white/80">
                      <span>5G</span>
                      <span className="inline-block h-2 w-3.5 rounded-[2px] border border-white/60 p-[1px]">
                        <span className="block h-full w-full bg-white/85 rounded-[1px]" />
                      </span>
                    </span>
                  </div>

                  {/* App Top Bar */}
                  <div className="flex items-center justify-between px-0.5 pt-0.5">
                    <Menu size={12} className="text-white/75" />
                    <img src="/logo.png?v=4" alt="Nexa Trades" className="h-5 w-auto object-contain" />
                    <Bell size={12} className="text-white/75" />
                  </div>

                  {/* Face ID Banner */}
                  <div className="flex items-center justify-between rounded-xl border border-[#F7A600]/45 bg-gradient-to-r from-[#F7A600]/18 via-[#F7A600]/8 to-transparent px-3 py-2">
                    <span className="flex items-center gap-2 text-[10px] font-semibold text-white">
                      {/* Crisp FaceID Vector Icon */}
                      <svg viewBox="0 0 24 24" className="h-4 w-4 text-[#F7A600]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                        <path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" />
                        <path d="M9 10v1M15 10v1M12 10v3h-1M9 15c1 1 5 1 6 0" />
                      </svg>
                      Face ID
                    </span>
                    <ChevronRight size={11} className="text-[#F7A600]/80" />
                  </div>

                  {/* Portfolio Bar Chart Widget */}
                  <div className="rounded-xl border border-white/10 bg-[#14161A] p-2">
                    <div className="flex items-center justify-between text-[10px] text-white/90 font-semibold">
                      <span className="flex items-center gap-1.5">
                        <Layers size={10} className="text-[#F7A600]" /> Portfolio
                      </span>
                      <ChevronRight size={10} className="text-white/40" />
                    </div>
                    <div className="mt-2 flex items-end justify-between gap-1 h-10 px-0.5">
                      {[18, 28, 22, 38, 32, 54, 46, 74, 92].map((pct, i) => (
                        <div
                          key={i}
                          style={{ height: `${pct}%` }}
                          className="flex-1 rounded-t-[2px] bg-gradient-to-t from-[#F7A600]/25 via-[#F7A600]/70 to-[#FFB800]"
                        />
                      ))}
                    </div>
                  </div>

                  {/* BTC/USDT Row */}
                  <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#14161A] px-2.5 py-2">
                    <div className="flex items-center gap-1.5">
                      <span className="grid h-4 w-4 place-items-center rounded-full bg-[#F7A600] text-[9px] font-black text-[#0D0E10]">₿</span>
                      <span className="text-[10px] font-bold text-white">BTC/USDT</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <svg viewBox="0 0 48 16" className="w-11 h-3.5">
                        <path d="M1,13 L13,10 L24,11 L36,3 L47,7" fill="none" stroke="#F7A600" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      <ChevronRight size={10} className="text-white/40" />
                    </div>
                  </div>

                  {/* Market Alerts & Activity Rows */}
                  <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#14161A] px-2.5 py-1.5 text-[10px] text-white/85">
                    <span className="flex items-center gap-1.5"><Bell size={10} className="text-[#F7A600]/80" /> Market Alerts</span>
                    <ChevronRight size={10} className="text-white/40" />
                  </div>
                  <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#14161A] px-2.5 py-1.5 text-[10px] text-white/85">
                    <span className="flex items-center gap-1.5"><List size={10} className="text-[#F7A600]/80" /> Activity</span>
                    <ChevronRight size={10} className="text-white/40" />
                  </div>

                  {/* Bottom Tab Bar */}
                  <div className="mt-0.5 grid grid-cols-4 border-t border-white/10 pt-2 text-center text-[8px]">
                    <div className="flex flex-col items-center gap-0.5 text-[#F7A600] font-semibold"><Home size={11} />Home</div>
                    <div className="flex flex-col items-center gap-0.5 text-white/45"><BarChart2 size={11} />Portfolio</div>
                    <div className="flex flex-col items-center gap-0.5 text-white/45"><Bell size={11} />Alerts</div>
                    <div className="flex flex-col items-center gap-0.5 text-white/45"><Clock size={11} />Activity</div>
                  </div>

                  {/* iOS Home Indicator */}
                  <div className="pt-1.5 flex justify-center">
                    <div className="h-1 w-16 rounded-full bg-white/30" />
                  </div>
                </div>
              </div>

              {/* Right Copy Column */}
              <div className="relative z-10 order-1 sm:order-2 flex flex-col items-center sm:items-start text-center sm:text-left sm:flex-1">
                <h3 className="text-4xl sm:text-[40px] font-extrabold tracking-tight text-[#F7A600] leading-none">
                  iOS
                </h3>
                <div className="mt-4 inline-flex items-center rounded-full border border-[#F7A600]/70 bg-[#F7A600]/12 px-4 py-1.5 text-xs sm:text-[13px] font-bold text-white shadow-[0_0_20px_rgba(247,166,0,0.16)]">
                  Launching May 20, 2027
                </div>
                <p className="mt-5 text-sm text-[#C7C9D1] leading-relaxed max-w-[230px]">
                  Sleek iOS application with FaceID, live widgets & real-time push alerts.
                </p>
                <button
                  disabled
                  className="mt-6 inline-flex items-center justify-center rounded-full border border-[#F7A600]/70 bg-[#F7A600]/15 px-5 py-2.5 text-xs sm:text-[13px] font-bold text-white cursor-not-allowed shadow-[0_0_20px_rgba(247,166,0,0.14)]"
                >
                  iOS — Coming Soon
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>





      {/* 👁️ 14. OUR VISION */}
      <section className="relative overflow-hidden py-14 sm:py-24 lg:py-32 bg-[#0D0E10] border-b border-[#303136] font-sans">
        <div className="mx-auto max-w-4xl px-4 sm:px-5 text-center lg:px-8">
          <h2 className="text-2xl sm:text-5xl lg:text-6xl font-black tracking-tight text-foreground leading-tight">
            Making Crypto Markets More Intelligent.
          </h2>
          <p className="mt-4 sm:mt-6 text-sm sm:text-base text-muted-foreground leading-relaxed max-w-2xl mx-auto">
            Our vision is to build an intelligent trading infrastructure where advanced technology, real-time market intelligence and connected global liquidity work together to create a smarter digital asset trading experience.
          </p>
        </div>
      </section>




    </div>
  );
}

export default AboutPage;
