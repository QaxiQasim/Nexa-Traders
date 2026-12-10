import { useState, useEffect, useRef } from 'react';
import { useLocation } from 'wouter';
import { motion, AnimatePresence, useInView } from 'framer-motion';
import {
  Zap,
  Globe2,
  ShieldCheck,
  ArrowRight,
  Layers,
  Network,
  Activity,
  Clock,
  Users,
  TrendingUp,
  Quote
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
    <div className="relative w-full rounded-3xl border border-primary/30 bg-gradient-to-b from-[#0e1411]/95 via-[#090e0c]/95 to-[#060807]/98 p-2 sm:p-3 backdrop-blur-2xl shadow-[0_0_70px_rgba(232,185,73,0.25)] font-sans select-none overflow-hidden group">
      {/* Specular Top Line Accent */}
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary to-transparent z-10" />
      
      {/* Soft Ambient Radial Glow */}
      <div className="absolute -top-24 -right-24 w-80 h-80 bg-primary/20 blur-[90px] rounded-full pointer-events-none" />

      {/* Image Container Frame */}
      <div className="relative rounded-2xl overflow-hidden border border-white/10 bg-black/60 aspect-[16/11] flex items-center justify-center">
        <img
          src="/ai_arbitrage_hero_graphic.png"
          alt="Nexa Traders AI Crypto Arbitrage Technology Network"
          className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
        />
        
        {/* Subtle Inner Shadow & Gradient Overlay for Depth */}
        <div className="absolute inset-0 bg-gradient-to-t from-[#08090a]/80 via-transparent to-transparent pointer-events-none" />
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
    <div className="min-h-screen bg-[#08090a] text-foreground font-sans selection:bg-primary selection:text-primary-foreground">

      {/* 🚀 1. HERO SECTION */}
      <section className="relative overflow-hidden border-b border-white/10 bg-gradient-to-b from-[#0b0e0d] via-[#0d110f] to-[#08090a] pt-12 pb-12 sm:pt-24 sm:pb-20 lg:pt-32 lg:pb-28">
        {/* Ambient Radial Spotlight */}
        <div className="absolute top-[-100px] left-1/2 -translate-x-1/2 w-[1000px] h-[600px] bg-[radial-gradient(ellipse_at_center,rgba(232,185,73,0.30)_0%,rgba(16,185,129,0.08)_50%,transparent_80%)] blur-[100px] pointer-events-none rounded-full" />
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#e8b9490a_1px,transparent_1px),linear-gradient(to_bottom,#e8b9490a_1px,transparent_1px)] bg-[size:3rem_3rem] opacity-50 pointer-events-none" />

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
                  className="w-full sm:w-auto justify-center rounded-xl sm:rounded-2xl bg-gradient-to-r from-primary via-[#f5c542] to-primary px-6 sm:px-8 py-3.5 font-sans text-sm font-bold text-primary-foreground shadow-lg shadow-primary/25 transition-all hover:scale-105 hover:shadow-xl hover:shadow-primary/40 flex items-center gap-2"
                >
                  Explore Nexa <ArrowRight size={15} />
                </button>
                <button
                  onClick={scrollToJourney}
                  className="w-full sm:w-auto justify-center rounded-xl sm:rounded-2xl border border-white/20 bg-white/[0.05] px-6 sm:px-7 py-3.5 font-sans text-sm font-semibold text-foreground hover:bg-white/10 hover:border-primary/50 transition-all flex items-center gap-1.5"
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
      <section id="our-story" className="relative overflow-hidden py-12 sm:py-20 lg:py-28 font-sans border-b border-white/10">
        {/* Background Ambient Spotlights */}
        <div className="absolute top-1/2 left-0 -translate-y-1/2 w-[500px] h-[500px] bg-primary/10 blur-[140px] pointer-events-none rounded-full" />
        <div className="absolute top-1/2 right-0 -translate-y-1/2 w-[500px] h-[500px] bg-primary/5 blur-[140px] pointer-events-none rounded-full" />

        <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-5 lg:px-8">
          {/* Outer Glass Card Frame */}
          <div className="rounded-2xl sm:rounded-3xl border border-white/10 bg-gradient-to-b from-white/[0.04] via-[#0b0e0c]/90 to-[#08090a] p-5 sm:p-10 lg:p-12 backdrop-blur-2xl shadow-[0_0_50px_rgba(0,0,0,0.8)] relative overflow-hidden">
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
                  <p className="border-l border-white/20 pl-3.5">
                    Officially launched on <strong className="text-foreground font-medium">15 June 2025</strong>, Nexa Traders deployed an automated execution infrastructure capable of monitoring markets, identifying potential arbitrage opportunities, and routing capital in real time.
                  </p>
                </div>

                {/* Stepper Evolution Timeline */}
                <div className="pt-6 border-t border-white/10 font-sans">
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
                                ? 'border-primary bg-primary text-primary-foreground shadow-[0_0_15px_rgba(232,185,73,0.4)] scale-110'
                                : 'border-white/20 bg-[#08090a] text-muted-foreground group-hover:border-white/40 group-hover:text-foreground'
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
                      className="mt-6 rounded-2xl border border-white/10 bg-white/[0.02] p-4.5 backdrop-blur-xl"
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
                        <span className="font-sans text-[10px] px-2.5 py-0.5 rounded-full border border-white/15 bg-white/5 text-foreground font-medium">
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
      <section className="relative overflow-hidden py-24 lg:py-32 bg-[#0a0d0c] border-b border-white/10 font-sans">
        <div className="mx-auto max-w-7xl px-5 lg:px-8">
          <div className="text-center max-w-3xl mx-auto mb-16">
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-black tracking-tight text-foreground">
              What Is AI Arbitrage Trading?
            </h2>
            <p className="mt-4 text-sm sm:text-base text-muted-foreground leading-relaxed">
              Crypto assets can trade at slightly different prices across different exchanges at the same moment. AI arbitrage technology continuously analyzes these markets, compares prices and liquidity, identifies potential price discrepancies and determines whether an opportunity meets predefined trading conditions.
            </p>
          </div>

          {/* 3 Step Process Breakdown */}
          <div className="grid sm:grid-cols-3 gap-6 max-w-5xl mx-auto font-sans">
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 backdrop-blur-xl hover:border-primary/40 transition-colors">
              <span className="font-sans text-xs text-primary font-bold block mb-2">01 — Detect</span>
              <h3 className="font-bold text-foreground mb-2">Market Scanning</h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Monitor markets continuously and identify real-time price differences across exchanges.
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 backdrop-blur-xl hover:border-primary/40 transition-colors">
              <span className="font-sans text-xs text-primary font-bold block mb-2">02 — Analyze</span>
              <h3 className="font-bold text-foreground mb-2">Liquidity Analysis</h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Evaluate orderbook liquidity, latency, fees, and predefined risk boundaries.
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 backdrop-blur-xl hover:border-primary/40 transition-colors">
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
      <section className="relative overflow-hidden py-14 sm:py-20 lg:py-28 font-sans border-b border-white/10">
        {/* Ambient Light Orbs Behind Frosted Glass */}
        <div className="pointer-events-none absolute -top-16 left-1/4 h-[380px] w-[480px] -translate-x-1/2 rounded-full bg-[radial-gradient(circle,rgba(232,185,73,0.18)_0%,transparent_70%)] blur-[90px]" />
        <div className="pointer-events-none absolute -bottom-20 right-1/4 h-[380px] w-[480px] translate-x-1/2 rounded-full bg-[radial-gradient(circle,rgba(16,185,129,0.12)_0%,transparent_70%)] blur-[95px]" />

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

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4">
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
                    className="group relative overflow-hidden rounded-2xl border border-white/[0.12] bg-gradient-to-br from-white/[0.08] via-white/[0.03] to-white/[0.01] p-5 sm:p-6 backdrop-blur-2xl shadow-[0_12px_32px_rgba(0,0,0,0.38),inset_0_1px_0_rgba(255,255,255,0.16)] transition-all duration-300 hover:-translate-y-1 hover:border-primary/50 hover:from-white/[0.11] hover:via-primary/[0.05] hover:to-white/[0.02] hover:shadow-[0_18px_42px_rgba(0,0,0,0.5),0_0_28px_rgba(232,185,73,0.16),inset_0_1px_0_rgba(255,255,255,0.24)] flex flex-col justify-between"
                  >
                    {/* Specular Top Edge Glass Reflection */}
                    <div className="pointer-events-none absolute inset-x-4 top-0 h-px bg-gradient-to-r from-transparent via-white/30 to-transparent transition-colors duration-300 group-hover:via-primary/70" />
                    {/* Soft Internal Corner Sheen */}
                    <div className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-[radial-gradient(circle,rgba(232,185,73,0.14)_0%,transparent_70%)] opacity-50 transition-opacity duration-300 group-hover:opacity-100" />

                    <div className="relative z-10">
                      <div className="flex items-center justify-between mb-5">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground backdrop-blur-md group-hover:border-primary/35 group-hover:text-primary transition-colors">
                          0{idx + 1} · Metric
                        </span>
                        <div className="rounded-xl border border-white/15 bg-white/[0.07] p-2.5 text-foreground/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] backdrop-blur-md transition-all duration-300 group-hover:border-primary/45 group-hover:bg-primary/15 group-hover:text-primary group-hover:shadow-[0_0_16px_rgba(232,185,73,0.25)]">
                          <IconComponent size={16} />
                        </div>
                      </div>

                      <p className="text-3xl sm:text-4xl font-black text-foreground tracking-tight tabular-nums font-sans transition-colors duration-300 group-hover:text-primary">
                        <AnimatedNumber value={stat.value} prefix={stat.prefix} suffix={stat.suffix} />
                      </p>

                      <div className="my-3.5 h-px w-full bg-gradient-to-r from-white/15 via-white/[0.06] to-transparent group-hover:from-primary/40 transition-colors duration-300" />

                      <h3 className="text-sm font-bold text-foreground tracking-tight">{stat.title}</h3>
                    </div>

                    <p className="relative z-10 mt-2 text-xs text-muted-foreground/90 leading-relaxed">
                      {stat.desc}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>


      {/* 🌍 7. OUR GLOBAL PRESENCE */}
      <section className="relative overflow-hidden py-24 lg:py-32 font-sans border-b border-white/10">
        <div className="mx-auto max-w-7xl px-5 lg:px-8">
          <div className="grid gap-12 lg:grid-cols-2 items-center">
            <div>
              <h2 className="text-3xl sm:text-4xl lg:text-5xl font-black tracking-tight text-foreground">
                Built Globally. Designed for Digital Markets.
              </h2>
              <p className="mt-4 text-sm sm:text-base text-muted-foreground leading-relaxed">
                Nexa Traders is a Panama-based company focused on AI-powered crypto trading technology.
              </p>

              <div className="mt-8 space-y-4 font-sans text-sm">
                <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                  <span className="text-2xl">🇵🇦</span>
                  <div>
                    <strong className="text-foreground block">Panama</strong>
                    <span className="text-xs text-muted-foreground">Primary Corporate Incorporation</span>
                  </div>
                </div>

                <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                  <span className="text-2xl">🇸🇰</span>
                  <div>
                    <strong className="text-foreground block">Slovakia</strong>
                    <span className="text-xs text-muted-foreground">European Operations & Technical Hub</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Stylized World Map Graphic */}
            <div className="rounded-3xl border border-primary/30 bg-gradient-to-b from-[#0e1411] to-[#070908] p-8 text-center relative overflow-hidden shadow-2xl min-h-[320px] flex flex-col justify-between">
              <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-64 h-64 bg-primary/10 blur-3xl pointer-events-none rounded-full" />
              <Globe2 size={64} className="mx-auto text-primary animate-spin-slow mb-4 opacity-80" />
              <div>
                <strong className="text-lg font-bold text-foreground block font-sans">GLOBAL LIQUIDITY MATRIX</strong>
                <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                  Cross-border technical infrastructure connecting servers across European and Latin American data hubs.
                </p>
              </div>
              <div className="mt-6 pt-4 border-t border-white/10 text-[10px] font-sans text-emerald-400 uppercase">
                ● 2 REGISTERED JURISDICTIONS ACTIVE
              </div>
            </div>
          </div>
        </div>
      </section>





      {/* 🚀 11. UPCOMING PRODUCTS */}
      <section className="relative overflow-hidden py-24 lg:py-32 font-sans border-b border-white/10">
        <div className="mx-auto max-w-7xl px-5 lg:px-8">
          <div className="text-center max-w-3xl mx-auto mb-16">
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-black tracking-tight text-foreground">
              Upcoming Products
            </h2>
          </div>

          <div className="grid md:grid-cols-2 gap-8 max-w-5xl mx-auto">
            {/* Product 1 */}
            <div className="rounded-3xl border border-primary/40 bg-gradient-to-b from-[#131b17] to-[#0a0f0d] p-8 backdrop-blur-2xl flex flex-col justify-between shadow-2xl relative overflow-hidden">
              <div>
                <span className="font-sans text-xs text-primary font-bold block">01</span>
                <h3 className="text-2xl font-extrabold text-foreground mt-2">Spot Marketplace</h3>
                <span className="inline-block mt-2 rounded-full bg-primary/20 border border-primary/50 px-3 py-1 font-sans text-[10px] font-bold text-primary">
                  Coming Soon
                </span>
                <p className="mt-4 text-xs text-muted-foreground leading-relaxed">
                  A dedicated marketplace experience designed for spot digital asset trading within the Nexa Traders ecosystem.
                </p>
              </div>

              <div className="mt-8 font-sans">
                <button
                  disabled
                  className="w-full rounded-2xl border border-white/15 bg-white/[0.05] py-3.5 font-sans text-xs font-semibold text-muted-foreground cursor-not-allowed opacity-80"
                >
                  Explore Coming Soon
                </button>
              </div>
            </div>

            {/* Product 2 */}
            <div className="rounded-3xl border border-emerald-500/40 bg-gradient-to-b from-[#131b17] to-[#0a0f0d] p-8 backdrop-blur-2xl flex flex-col justify-between shadow-2xl relative overflow-hidden">
              <div>
                <span className="font-sans text-xs text-emerald-400 font-bold block">02</span>
                <h3 className="text-2xl font-extrabold text-foreground mt-2">AI Perpetual Futures</h3>
                <span className="inline-block mt-2 rounded-full bg-emerald-500/20 border border-emerald-500/50 px-3 py-1 font-sans text-[10px] font-bold text-emerald-400">
                  Coming Soon
                </span>
                <p className="mt-4 text-xs text-muted-foreground leading-relaxed">
                  An advanced trading environment focused on AI-assisted perpetual futures infrastructure.
                </p>
              </div>

              <div className="mt-8 font-sans">
                <button
                  disabled
                  className="w-full rounded-2xl border border-white/15 bg-white/[0.05] py-3.5 font-sans text-xs font-semibold text-muted-foreground cursor-not-allowed opacity-80"
                >
                  Coming Soon
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>


      {/* 📱 12. MOBILE APP ECOSYSTEM */}
      <section className="relative overflow-hidden py-14 lg:py-20 bg-[#090d0b] border-b border-white/10 font-sans">
        {/* Background Ambient Glow */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[700px] h-[380px] bg-[radial-gradient(ellipse_at_center,rgba(232,185,73,0.10)_0%,rgba(16,185,129,0.05)_50%,transparent_75%)] blur-[90px] pointer-events-none rounded-full" />

        <div className="relative z-10 mx-auto max-w-6xl px-5 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-10">
            <h2 className="text-2xl sm:text-3xl lg:text-4xl font-black tracking-tight text-foreground">
              Nexa Traders. Wherever You Trade.
            </h2>
            <p className="mt-2 text-xs sm:text-sm text-muted-foreground max-w-lg mx-auto leading-relaxed">
              Institutional AI trading infrastructure, mobile portfolio management, and real-time execution alerts.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-6 lg:gap-10 max-w-4xl mx-auto">
            {/* 🤖 ANDROID SMARTPHONE DEVICE */}
            <div className="group relative w-full max-w-[280px] sm:max-w-[300px] rounded-[36px] border-[4px] border-[#1e2722] bg-[#090c0a] p-3.5 shadow-[0_0_40px_rgba(16,185,129,0.15)] hover:shadow-[0_0_60px_rgba(16,185,129,0.3)] hover:-translate-y-1.5 transition-all duration-300 flex flex-col justify-between overflow-hidden">
              {/* Android Punch Hole Camera Notch */}
              <div className="absolute top-2.5 left-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-[#1e2722] z-30 flex items-center justify-center">
                <div className="w-1 h-1 rounded-full bg-[#050706]" />
              </div>

              {/* Mobile Status Bar */}
              <div className="flex items-center justify-between font-sans text-[10px] text-muted-foreground pt-0.5 px-2 z-20">
                <span className="font-bold text-foreground">17:50</span>
                <span className="text-[9px] text-emerald-400 font-bold">5G</span>
              </div>

              {/* Mobile Screen Header with Official Logo */}
              <div className="mt-2 rounded-xl border border-emerald-500/30 bg-gradient-to-b from-emerald-500/15 via-white/[0.02] to-transparent p-3 backdrop-blur-xl text-center relative z-20 shadow-[0_0_15px_rgba(16,185,129,0.1)]">
                <img
                  src="/logo.png"
                  alt="Nexa Trades Logo"
                  className="h-8 w-auto object-contain mx-auto drop-shadow-[0_0_12px_rgba(232,185,73,0.4)]"
                />
                <div className="mt-1.5 inline-flex items-center gap-1 font-sans text-[9px] text-emerald-400 font-bold uppercase tracking-widest">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  ANDROID OS NATIVE APP
                </div>
              </div>

              {/* Live Interactive App Screen View */}
              <div className="my-3 space-y-2.5 z-20 font-sans">
                {/* Live Arbitrage Card Mockup */}
                <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 text-left backdrop-blur-md">
                  <div className="flex items-center justify-between font-sans text-[9px]">
                    <span className="text-emerald-400 font-bold flex items-center gap-1">
                      <Zap size={11} /> AI ROUTER ACTIVE
                    </span>
                    <span className="text-muted-foreground">8.4ms</span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between font-sans">
                    <div>
                      <span className="text-[9px] text-muted-foreground block">BINANCE</span>
                      <strong className="text-[11px] text-foreground">$94,180</strong>
                    </div>
                    <span className="text-[11px] text-emerald-400 font-bold">➜ +1.96%</span>
                    <div className="text-right">
                      <span className="text-[9px] text-muted-foreground block">OKX</span>
                      <strong className="text-[11px] text-foreground">$94,364</strong>
                    </div>
                  </div>
                </div>

                {/* Launch & Description Info */}
                <div className="text-center">
                  <div className="inline-block rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-0.5 font-sans text-[10px] font-extrabold text-emerald-400">
                    Launching Nov 2026
                  </div>
                  <p className="mt-1.5 text-[11px] text-muted-foreground leading-snug px-1">
                    Native Android app optimized for real-time notifications & portfolio management.
                  </p>
                </div>
              </div>

              {/* Phone Bottom Action Button */}
              <div className="z-20 font-sans">
                <button disabled className="w-full rounded-xl border border-emerald-500/40 bg-emerald-500/20 py-2.5 font-sans text-xs font-semibold text-emerald-400 cursor-not-allowed">
                  Android — Coming Soon
                </button>
              </div>
            </div>

            {/* 🍎 iOS SMARTPHONE DEVICE */}
            <div className="group relative w-full max-w-[280px] sm:max-w-[300px] rounded-[36px] border-[4px] border-[#26241e] bg-[#0c0a07] p-3.5 shadow-[0_0_40px_rgba(232,185,73,0.15)] hover:shadow-[0_0_60px_rgba(232,185,73,0.3)] hover:-translate-y-1.5 transition-all duration-300 flex flex-col justify-between overflow-hidden">
              {/* iPhone Dynamic Island Notch */}
              <div className="absolute top-2.5 left-1/2 -translate-x-1/2 w-16 h-3 rounded-full bg-[#26241e] z-30 flex items-center justify-end px-1.5">
                <div className="w-1.5 h-1.5 rounded-full bg-[#050403]" />
              </div>

              {/* Mobile Status Bar */}
              <div className="flex items-center justify-between font-sans text-[10px] text-muted-foreground pt-0.5 px-2 z-20">
                <span className="font-bold text-foreground">17:50</span>
                <span className="text-[9px] text-primary font-bold">5G</span>
              </div>

              {/* Mobile Screen Header with Official Logo */}
              <div className="mt-2 rounded-xl border border-primary/30 bg-gradient-to-b from-primary/15 via-white/[0.02] to-transparent p-3 backdrop-blur-xl text-center relative z-20 shadow-[0_0_15px_rgba(232,185,73,0.1)]">
                <img
                  src="/logo.png"
                  alt="Nexa Trades Logo"
                  className="h-8 w-auto object-contain mx-auto drop-shadow-[0_0_12px_rgba(232,185,73,0.4)]"
                />
                <div className="mt-1.5 inline-flex items-center gap-1 font-sans text-[9px] text-primary font-bold uppercase tracking-widest">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
                  iOS NATIVE APPLICATION
                </div>
              </div>

              {/* Live Interactive App Screen View */}
              <div className="my-3 space-y-2.5 z-20 font-sans">
                {/* Live Arbitrage Card Mockup */}
                <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 text-left backdrop-blur-md">
                  <div className="flex items-center justify-between font-sans text-[9px]">
                    <span className="text-primary font-bold flex items-center gap-1">
                      <ShieldCheck size={11} /> FACEID ENCRYPTED
                    </span>
                    <span className="text-muted-foreground">PRO V1</span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between font-sans">
                    <div>
                      <span className="text-[9px] text-muted-foreground block">YIELD ROUTE</span>
                      <strong className="text-[11px] text-foreground">BTC / USDT</strong>
                    </div>
                    <span className="text-[11px] text-primary font-bold">➜ 99.8%</span>
                    <div className="text-right">
                      <span className="text-[9px] text-muted-foreground block">EST YIELD</span>
                      <strong className="text-[11px] text-primary">+$184.20</strong>
                    </div>
                  </div>
                </div>

                {/* Launch & Description Info */}
                <div className="text-center">
                  <div className="inline-block rounded-full border border-primary/40 bg-primary/10 px-3 py-0.5 font-sans text-[10px] font-extrabold text-primary">
                    Launching Feb 2027
                  </div>
                  <p className="mt-1.5 text-[11px] text-muted-foreground leading-snug px-1">
                    Sleek iOS application with FaceID, live widgets & real-time push alerts.
                  </p>
                </div>
              </div>

              {/* Phone Bottom Action Button */}
              <div className="z-20 font-sans">
                <button disabled className="w-full rounded-xl border border-primary/40 bg-primary/20 py-2.5 font-sans text-xs font-semibold text-primary cursor-not-allowed">
                  iOS — Coming Soon
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>





      {/* 👁️ 14. OUR VISION */}
      <section className="relative overflow-hidden py-24 lg:py-32 bg-[#090c0b] border-b border-white/10 font-sans">
        <div className="mx-auto max-w-4xl px-5 text-center lg:px-8">
          <h2 className="text-3xl sm:text-5xl lg:text-6xl font-black tracking-tight text-foreground leading-tight">
            Making Crypto Markets More Intelligent.
          </h2>
          <p className="mt-6 text-sm sm:text-base text-muted-foreground leading-relaxed max-w-2xl mx-auto">
            Our vision is to build an intelligent trading infrastructure where advanced technology, real-time market intelligence and connected global liquidity work together to create a smarter digital asset trading experience.
          </p>
        </div>
      </section>




    </div>
  );
}

export default AboutPage;
