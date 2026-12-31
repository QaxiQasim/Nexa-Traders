import React, { useState, useEffect, useRef } from 'react';
import { useLocation } from 'wouter';
import {
  Wallet,
  TrendingUp,
  Package,
  ShieldCheck,
  ArrowRight,
  ArrowUpRight,
  ArrowDownRight,
  ArrowDown,
  ArrowUp,
  Clock,
  CheckCircle2,
  AlertCircle,
  Plus,
  Copy,
  Check,
  Crown,
  Gem,
  Layers,
  UploadCloud,
  FileText,
  History,
  Sparkles,
  RefreshCw,
  Zap,
  ChevronRight,
  ChevronDown,
  Bell,
  User,
  Shield,
  Power,
  ExternalLink,
  UserCheck,
  LogOut,
  LayoutDashboard,
  Menu,
  X,
  Camera,
  Users,
  Share2,
  Calendar,
  Gift,
  KeyRound,
  BarChart2
} from 'lucide-react';
import {
  syncUserProfile,
  upsertKycToDb,
  submitWithdrawalRequestToDb,
  fetchUserPackagesFromDb,
  fetchKycFromDb,
  fetchTransactionsFromDb,
  fetchUserProfileFromDb,
  fetchDirectReferralsFromDb,
  fetchFullTeamHierarchyFromDb,
  isTxHashAlreadyUsed,
  markTxHashAsClaimed,
  formatUserId,
  formatUtcDateTime,
  isRoiTransaction,
  isReferralBonusTransaction
} from '@/lib/supabase';
import { verifyBep20Transaction, DEFAULT_DEPOSIT_WALLET } from '@/lib/bep20';

export interface PurchasedPackage {
  id: string;
  name: string;
  amount: number;
  dailyRoi: number;
  totalRoiCap: number; // e.g. 200% or 300%
  earnedRoi: number;
  remainingRoi: number;
  purchaseDate: string;
  expiryDate: string;
  status: 'ACTIVE' | 'COMPLETED';
  lastRoiPayout?: string;
  promoCodeUsed?: string;
}

export interface Transaction {
  id: string;
  date: string;
  type: 'DEPOSIT' | 'PACKAGE_PURCHASE' | 'DAILY_ROI' | 'WITHDRAWAL' | 'REFERRAL_BONUS' | 'MISSED_BONUS';
  title: string;
  amount: number;
  status: 'COMPLETED' | 'PENDING' | 'FAILED' | 'LAPSED';
  txHash?: string;
  description?: string;
}

export interface KycData {
  status: 'UNVERIFIED' | 'PENDING' | 'APPROVED' | 'REJECTED';
  fullName: string;
  dob: string;
  country: string;
  idType: 'PASSPORT' | 'NATIONAL_ID' | 'DRIVERS_LICENSE';
  idNumber: string;
  submittedAt?: string;
  documentImage?: string | null;
}

const AVAILABLE_PLANS = [
  {
    name: 'Spark',
    tagline: 'Your first step with Nexa Traders.',
    price: '$100',
    min: 100,
    max: 100,
    monthlyRate: '30%',
    totalRoi: '75%',
    totalReturn: '$175',
    dailyRoi: '$1.00/day',
    dailyRoiNum: 1.00,
    totalCapPct: 175,
    duration: '6 Months',
    features: ['Standard AI Execution', 'Daily ROI Credits', '24/7 Live Monitoring', 'Standard Withdrawal Speed']
  },
  {
    name: 'Boost',
    tagline: 'Build your arbitrage foundation.',
    price: '$300',
    min: 300,
    max: 300,
    monthlyRate: '30%',
    totalRoi: '80%',
    totalReturn: '$540',
    dailyRoi: '$3.00/day',
    dailyRoiNum: 3.00,
    totalCapPct: 180,
    duration: '6 Months',
    features: ['Multi-Exchange Spreads', 'Institutional Liquidity', 'Dedicated Account Assistant', 'Instant Capital Compound']
  },
  {
    name: 'Pulse',
    tagline: 'Accelerate consistent daily returns.',
    price: '$500',
    min: 500,
    max: 500,
    monthlyRate: '30%',
    totalRoi: '85%',
    totalReturn: '$925',
    dailyRoi: '$5.10/day',
    dailyRoiNum: 5.10,
    totalCapPct: 185,
    duration: '6 Months',
    features: ['Multi-Exchange Arbitrage', 'Automated Daily Payouts', 'Low-Latency Execution', 'Priority Support']
  },
  {
    name: 'Rise',
    tagline: 'Bring your growth goals into focus.',
    price: '$1,000',
    min: 1000,
    max: 1000,
    monthlyRate: '30%',
    totalRoi: '90%',
    totalReturn: '$1,900',
    dailyRoi: '$10.50/day',
    dailyRoiNum: 10.50,
    totalCapPct: 190,
    duration: '6 Months',
    popular: true,
    badgeText: 'MOST SELECTED',
    features: ['High-Frequency Arbitrage', 'Automated Daily Payouts', 'Priority Execution Latency', 'Fast 15-Min Withdrawal']
  },
  {
    name: 'Titan',
    tagline: 'Scale with a larger trading account.',
    price: '$5,000',
    min: 5000,
    max: 5000,
    monthlyRate: '30%',
    totalRoi: '95%',
    totalReturn: '$9,750',
    dailyRoi: '$54.10/day',
    dailyRoiNum: 54.10,
    totalCapPct: 195,
    duration: '6 Months',
    features: ['VIP Flash Loans Integration', 'Maximum Daily Spread Yield', 'Zero Withdrawal Fees', 'Direct Trader Desk Access']
  },
  {
    name: 'Supreme',
    tagline: 'Explore the highest institutional tier.',
    price: '$10,000',
    min: 10000,
    max: 100000,
    monthlyRate: '30%',
    totalRoi: '100%',
    totalReturn: '$20,000',
    dailyRoi: '$111.10/day',
    dailyRoiNum: 111.10,
    totalCapPct: 200,
    duration: '6 Months',
    supreme: true,
    badgeText: 'VIP TIER 👑',
    features: ['Institutional AI Quantum Engine', 'Custom Yield Strategy', 'VIP Concierge Service', 'Uncapped Compounding Power']
  }
];

export function UserDashboard() {
  const [, setLocation] = useLocation();
  const [activeTab, setActiveTab] = useState<'overview' | 'wallet' | 'deposit' | 'packages' | 'buy' | 'team' | 'kyc' | 'withdraw' | 'transactions'>('overview');
  const [walletHistoryFilter, setWalletHistoryFilter] = useState<'ALL' | 'DEPOSIT' | 'WITHDRAWAL' | 'DAILY_ROI' | 'REFERRAL_BONUS' | 'PACKAGE_PURCHASE'>('ALL');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [currentNow, setCurrentNow] = useState<Date | null>(null);
  const serverOffsetMsRef = useRef<number>(0);

  // 1. Core User Info States
  const [userName, setUserName] = useState<string>(() => localStorage.getItem('nexa_user_name') || '');
  const [userEmail] = useState<string>(() => localStorage.getItem('nexa_user_email') || '');
  const [userProfileId, setUserProfileId] = useState<string>('');
  const [copiedUserId, setCopiedUserId] = useState<boolean>(false);
  const [txCategoryFilter, setTxCategoryFilter] = useState<'ALL' | 'DEPOSIT' | 'WITHDRAWAL' | 'PACKAGE_PURCHASE' | 'DAILY_ROI' | 'REFERRAL_BONUS'>('ALL');
  const hasHydratedFromDbRef = useRef<boolean>(false);

  // 2. Financial & Data States
  const [walletBalance, setWalletBalance] = useState<number>(() => {
    try {
      const email = localStorage.getItem('nexa_user_email') || '';
      const saved = email ? localStorage.getItem(`nexa_balance_${email}`) : null;
      if (saved !== null) {
        const val = parseFloat(saved);
        if (!isNaN(val)) return val;
      }
    } catch (e) {}
    return 0.00;
  });

  const [avatarUrl, setAvatarUrl] = useState<string | null>(() => {
    try {
      const email = localStorage.getItem('nexa_user_email') || '';
      return email ? localStorage.getItem(`nexa_avatar_${email}`) || null : null;
    } catch (e) {}
    return null;
  });

  const [purchasedPackages, setPurchasedPackages] = useState<PurchasedPackage[]>(() => {
    try {
      const email = localStorage.getItem('nexa_user_email') || '';
      const saved = email ? localStorage.getItem(`nexa_packages_${email}`) : null;
      if (saved !== null) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {}
    return [];
  });

  const [transactions, setTransactions] = useState<Transaction[]>(() => {
    try {
      const email = localStorage.getItem('nexa_user_email') || '';
      const saved = email ? localStorage.getItem(`nexa_tx_${email}`) : null;
      if (saved !== null) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {}
    return [];
  });

  const [kycData, setKycData] = useState<KycData>(() => {
    try {
      const email = localStorage.getItem('nexa_user_email') || '';
      const saved = email ? localStorage.getItem(`nexa_kyc_${email}`) : null;
      if (saved !== null) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch (e) {}
    return {
      status: 'UNVERIFIED',
      fullName: '',
      dob: '',
      country: 'United Arab Emirates',
      idType: 'PASSPORT',
      idNumber: '',
    };
  });

  // 3. Referral & Team States
  const [userRefCode, setUserRefCode] = useState<string>(() => {
    try {
      const email = localStorage.getItem('nexa_user_email') || '';
      return email ? localStorage.getItem(`nexa_ref_code_${email}`) || '' : '';
    } catch (e) {}
    return '';
  });
  const [directTeam, setDirectTeam] = useState<any[]>([]);
  const [teamHierarchy, setTeamHierarchy] = useState<any[]>([]);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);

  // Member Package Detail Modal State
  const [selectedTeamMemberModal, setSelectedTeamMemberModal] = useState<any | null>(null);
  const [memberPackagesList, setMemberPackagesList] = useState<any[]>([]);
  const [loadingMemberPackages, setLoadingMemberPackages] = useState<boolean>(false);

  // 4. Withdrawal Portal State
  const [withdrawAmount, setWithdrawAmount] = useState<string>('15');
  const [withdrawWallet, setWithdrawWallet] = useState<string>('');
  const [withdrawMessage, setWithdrawMessage] = useState<string | null>(null);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const [isSubmittingWithdraw, setIsSubmittingWithdraw] = useState<boolean>(false);

  // Top-right Profile & Notifications Dropdown States
  const [profileMenuOpen, setProfileMenuOpen] = useState<boolean>(false);
  const [notificationsOpen, setNotificationsOpen] = useState<boolean>(false);
  const headerMenusRef = useRef<HTMLDivElement | null>(null);
  const mobileMenusRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      const inDesktop = headerMenusRef.current?.contains(target);
      const inMobile = mobileMenusRef.current?.contains(target);
      if (!inDesktop && !inMobile) {
        setProfileMenuOpen(false);
        setNotificationsOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setProfileMenuOpen(false);
        setNotificationsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const walletBalanceRef = useRef<number>(walletBalance);
  walletBalanceRef.current = walletBalance;

  const handleOpenMemberPackages = async (memberUser: any) => {
    setSelectedTeamMemberModal(memberUser);
    setLoadingMemberPackages(true);
    try {
      const fetchedPkgs = await fetchUserPackagesFromDb(memberUser.email);
      if (fetchedPkgs && fetchedPkgs.length > 0) {
        setMemberPackagesList(fetchedPkgs);
      } else if (memberUser.packages && memberUser.packages.length > 0) {
        setMemberPackagesList(memberUser.packages);
      } else if (Number(memberUser.package_investment || memberUser.wallet_balance) > 0) {
        const inv = Number(memberUser.package_investment || memberUser.wallet_balance);
        setMemberPackagesList([{
          id: `PKG-${Math.floor(1000 + Math.random() * 9000)}`,
          name: 'Starter Trader Package',
          amount: inv,
          dailyRoi: 2.0,
          totalRoiCap: inv * 3,
          earnedRoi: 0,
          remainingRoi: inv * 3,
          purchaseDate: memberUser.created_at ? memberUser.created_at.substring(0, 10) : new Date().toISOString().substring(0, 10),
          expiryDate: new Date(Date.now() + 180 * 24 * 3600 * 1000).toISOString().substring(0, 10),
          status: 'ACTIVE'
        }]);
      } else {
        setMemberPackagesList([]);
      }
    } catch (err) {
      setMemberPackagesList(memberUser.packages || []);
    } finally {
      setLoadingMemberPackages(false);
    }
  };

  // 4. Authentication Check & Live Header Clock
  useEffect(() => {
    const email = localStorage.getItem('nexa_user_email');
    if (!email) {
      setLocation('/login');
    }

    let cancelled = false;
    const syncServerUtcClock = async () => {
      try {
        const startedAt = Date.now();
        const res = await fetch('/api/market-feed', { cache: 'no-store' });
        const endedAt = Date.now();
        const halfRtt = Math.round((endedAt - startedAt) / 2);

        let serverMs: number | null = null;
        const data = await res.json().catch(() => null);
        if (data && typeof data.serverTime === 'number' && Number.isFinite(data.serverTime) && data.serverTime > 1700000000000) {
          serverMs = data.serverTime + halfRtt;
        } else {
          const headerDate = res.headers.get('date');
          if (headerDate) {
            const parsed = Date.parse(headerDate);
            if (Number.isFinite(parsed) && parsed > 1700000000000) {
              serverMs = parsed + halfRtt;
            }
          }
        }

        if (!cancelled) {
          if (serverMs !== null) {
            serverOffsetMsRef.current = serverMs - Date.now();
          }
          setCurrentNow(new Date(Date.now() + serverOffsetMsRef.current));
        }
      } catch {
        if (!cancelled) {
          setCurrentNow((prev) => prev || new Date(Date.now() + serverOffsetMsRef.current));
        }
      }
    };

    syncServerUtcClock();
    const tickTimer = setInterval(() => {
      setCurrentNow((prev) => (prev ? new Date(Date.now() + serverOffsetMsRef.current) : prev));
    }, 1000);
    const resyncTimer = setInterval(syncServerUtcClock, 60000);

    return () => {
      cancelled = true;
      clearInterval(tickTimer);
      clearInterval(resyncTimer);
    };
  }, [setLocation]);

  // 5. Load Referral & Team Database Telemetry
  useEffect(() => {
    if (!userEmail) return;
    let isCancelled = false;
    const loadReferralTeamData = async () => {
      try {
        const profile = await fetchUserProfileFromDb(userEmail);
        if (isCancelled) return;
        let refCode = profile?.referral_code || userRefCode;
        if (!refCode && !profile) {
          const synced = await syncUserProfile(userEmail, userName || userEmail.split('@')[0], walletBalanceRef.current);
          if (synced?.referral_code) refCode = synced.referral_code;
        }
        if (refCode && !isCancelled) {
          setUserRefCode(refCode);
          try { localStorage.setItem(`nexa_ref_code_${userEmail}`, refCode); } catch (e) {}
        }

        // Fetch Direct Referrals (Level 1) & Full Team Hierarchy (Multi-Level Network)
        const [directs, hierarchy] = await Promise.all([
          fetchDirectReferralsFromDb(userEmail, refCode),
          fetchFullTeamHierarchyFromDb(userEmail, refCode)
        ]);
        if (!isCancelled) {
          setDirectTeam(directs);
          setTeamHierarchy(hierarchy);
        }
      } catch (err) {
        console.error('Error loading team telemetry:', err);
      }
    };

    loadReferralTeamData();
    const teamInterval = setInterval(loadReferralTeamData, 20000);
    return () => {
      isCancelled = true;
      clearInterval(teamInterval);
    };
  }, [userEmail, userName]);

  // 7. Withdrawal Submission Handler
  const handleWithdrawalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setWithdrawMessage(null);
    setWithdrawError(null);

    const num = parseFloat(withdrawAmount);
    if (isNaN(num) || num < 15) {
      setWithdrawError('Minimum withdrawal amount is $15.00 USDT (BEP20).');
      return;
    }

    if (num > walletBalance) {
      setWithdrawError('Insufficient withdrawable wallet balance.');
      return;
    }

    const cleanWallet = withdrawWallet.trim();
    if (!cleanWallet || cleanWallet.length < 10) {
      setWithdrawError('Please enter a valid BEP20 (BNB Smart Chain) wallet address.');
      return;
    }

    setIsSubmittingWithdraw(true);

    try {
      // Execute atomic server-side withdrawal (row-locked balance validation, deduction & PENDING tx)
      const wRes = await submitWithdrawalRequestToDb(num, cleanWallet);
      if (!wRes.ok) {
        if (wRes.code === 'AUTH_REQUIRED') {
          setWithdrawError('Your secure session expired. Please sign in once with OTP before submitting a withdrawal.');
        } else {
          setWithdrawError(wRes.error || 'Failed to submit withdrawal request.');
        }
        return;
      }

      const newBal = Number.isFinite(Number(wRes.wallet_balance)) ? Number(wRes.wallet_balance) : Math.max(0, walletBalance - num);
      const txId = wRes.transaction?.id || `TX-W-${Math.floor(100000 + Math.random() * 900000)}`;

      setWalletBalance(newBal);
      try {
        localStorage.setItem(`nexa_balance_${userEmail}`, newBal.toString());
      } catch (e) {}

      // Update Local Transactions
      const newTx: Transaction = {
        id: txId,
        date: formatUtcDateTime(wRes.transaction?.created_at || new Date().toISOString()),
        type: 'WITHDRAWAL',
        title: `USDT BEP20 Withdrawal Request (${cleanWallet.substring(0, 6)}...${cleanWallet.substring(cleanWallet.length - 4)})`,
        amount: -num,
        status: 'PENDING',
        txHash: `BEP20 Address: ${cleanWallet}`
      };

      const updatedTxs = [newTx, ...transactions];
      setTransactions(updatedTxs);
      try {
        localStorage.setItem(`nexa_tx_${userEmail}`, JSON.stringify(updatedTxs));
      } catch (e) {}

      setWithdrawMessage(`Withdrawal request of $${num.toFixed(2)} USDT submitted successfully! Status is PENDING admin verification & processing.`);
      setWithdrawAmount('15');
      setWithdrawWallet('');
    } catch (err) {
      console.error('Withdrawal error:', err);
      setWithdrawError('Failed to submit withdrawal request. Please check network connection.');
    } finally {
      setIsSubmittingWithdraw(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {}
    localStorage.removeItem('nexa_auth_user');
    localStorage.removeItem('nexa_user_name');
    localStorage.removeItem('nexa_user_email');
    setAvatarUrl(null);
    setWalletBalance(0);
    setPurchasedPackages([]);
    setTransactions([]);
    setKycData({
      status: 'UNVERIFIED',
      fullName: '',
      dob: '',
      country: 'United Arab Emirates',
      idType: 'PASSPORT',
      idNumber: '',
    });
    setLocation('/login');
  };

  const handleAvatarFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      alert('Please select a valid image file (PNG, JPG, JPEG, WebP).');
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      alert('Image size must be less than 5MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      const base64 = reader.result as string;
      setAvatarUrl(base64);
      if (userEmail) {
        try {
          localStorage.setItem(`nexa_avatar_${userEmail}`, base64);
        } catch (err) {}
        await syncUserProfile(userEmail, userName, walletBalance, base64);
      }
    };
    reader.readAsDataURL(file);
  };

  // On mount or user switch, load user-specific cached data and sync from live Supabase DB
  useEffect(() => {
    if (!userEmail) return;

    const email = userEmail.toLowerCase();

    // Hydrate avatar
    const cachedAvatar = localStorage.getItem(`nexa_avatar_${email}`);
    setAvatarUrl(cachedAvatar || null);

    // Hydrate balance
    const cachedBal = localStorage.getItem(`nexa_balance_${email}`);
    if (cachedBal !== null) {
      const parsed = parseFloat(cachedBal);
      if (!isNaN(parsed)) setWalletBalance(parsed);
    } else {
      setWalletBalance(0.00);
    }

    // Hydrate packages
    const cachedPkgs = localStorage.getItem(`nexa_packages_${email}`);
    if (cachedPkgs !== null) {
      try { setPurchasedPackages(JSON.parse(cachedPkgs)); } catch (e) {}
    } else {
      setPurchasedPackages([]);
    }

    // Hydrate transactions
    const cachedTx = localStorage.getItem(`nexa_tx_${email}`);
    if (cachedTx !== null) {
      try { setTransactions(JSON.parse(cachedTx)); } catch (e) {}
    } else {
      setTransactions([]);
    }

    // Hydrate kyc
    const cachedKyc = localStorage.getItem(`nexa_kyc_${email}`);
    if (cachedKyc !== null) {
      try { setKycData(JSON.parse(cachedKyc)); } catch (e) {}
    } else {
      setKycData({
        status: 'UNVERIFIED',
        fullName: '',
        dob: '',
        country: 'United Arab Emirates',
        idType: 'PASSPORT',
        idNumber: '',
      });
    }

    // Fetch Live Data from Supabase DB
    const pollUserData = () => {
      fetchUserProfileFromDb(email).then(profile => {
        if (profile) {
          if (profile.id) setUserProfileId(profile.id);
          if (profile.full_name) setUserName(profile.full_name);
          if (profile.wallet_balance !== undefined) {
            const bal = Number(profile.wallet_balance);
            if (!isNaN(bal)) {
              setWalletBalance(bal);
              try { localStorage.setItem(`nexa_balance_${email}`, bal.toString()); } catch (e) {}
            }
          }
          if (profile.avatar_url) {
            setAvatarUrl(profile.avatar_url);
            try { localStorage.setItem(`nexa_avatar_${email}`, profile.avatar_url); } catch (e) {}
          }
        }
        hasHydratedFromDbRef.current = true;
      }).catch(() => {
        hasHydratedFromDbRef.current = true;
      });

      fetchUserPackagesFromDb(email).then(pkgs => {
        if (Array.isArray(pkgs) && pkgs.length > 0) {
          setPurchasedPackages(pkgs as any);
          try { localStorage.setItem(`nexa_packages_${email}`, JSON.stringify(pkgs)); } catch (e) {}
        }
      }).catch(() => {});

      fetchTransactionsFromDb(email).then(txs => {
        if (Array.isArray(txs) && txs.length > 0) {
          setTransactions(txs);
          try { localStorage.setItem(`nexa_tx_${email}`, JSON.stringify(txs)); } catch (e) {}
        }
      }).catch(() => {});

      fetchKycFromDb(email).then(kyc => {
        if (kyc && typeof kyc === 'object') {
          setKycData(kyc as any);
          try { localStorage.setItem(`nexa_kyc_${email}`, JSON.stringify(kyc)); } catch (e) {}
        }
      }).catch(() => {});
    };

    pollUserData();
    const userInterval = setInterval(pollUserData, 10000);
    return () => clearInterval(userInterval);
  }, [userEmail]);

  // Cache wallet balance locally only — NEVER passively push wallet_balance back to Supabase
  // so server-credited Daily ROI (04:00 AM UTC), Direct Referral Income, and OxaPay Deposits are never overwritten.
  useEffect(() => {
    if (walletBalance === undefined || walletBalance === null || !userEmail) return;
    if (!hasHydratedFromDbRef.current) return;
    try {
      localStorage.setItem(`nexa_balance_${userEmail.toLowerCase()}`, walletBalance.toString());
    } catch (e) {}
  }, [walletBalance, userEmail]);

  useEffect(() => {
    if (!userEmail) return;
    try {
      localStorage.setItem(`nexa_packages_${userEmail.toLowerCase()}`, JSON.stringify(purchasedPackages || []));
    } catch (e) {}
  }, [purchasedPackages, userEmail]);

  useEffect(() => {
    if (!userEmail) return;
    try {
      localStorage.setItem(`nexa_tx_${userEmail.toLowerCase()}`, JSON.stringify(transactions || []));
    } catch (e) {}
  }, [transactions, userEmail]);

  useEffect(() => {
    if (!userEmail) return;
    try {
      localStorage.setItem(`nexa_kyc_${userEmail.toLowerCase()}`, JSON.stringify(kycData || {}));
    } catch (e) {}
  }, [kycData, userEmail]);

  // Check for pending package buy request when redirected from landing page / packages page
  useEffect(() => {
    try {
      const pendingPlan = localStorage.getItem('nexa_pending_buy_plan');
      const pendingTab = localStorage.getItem('nexa_pending_buy_tab');

      if (pendingPlan) {
        localStorage.removeItem('nexa_pending_buy_plan');
        localStorage.removeItem('nexa_pending_buy_tab');
        const matched = AVAILABLE_PLANS.find(p => p.name.toLowerCase() === pendingPlan.toLowerCase());
        if (matched) {
          setSelectedPlanForBuy(matched);
          setCustomInvestAmount(matched.min);
          setActiveTab('buy');
        } else {
          setActiveTab('buy');
        }
      } else if (pendingTab) {
        localStorage.removeItem('nexa_pending_buy_tab');
        setActiveTab('buy');
      }
    } catch (e) {}
  }, []);

  const getDailyRoiAmountForPackage = (pkg: any): number => {
  if (!pkg) return 0;
  if (typeof pkg.dailyRoi === 'number' && pkg.dailyRoi > 0) {
    if (pkg.dailyRoi >= 1.0) return pkg.dailyRoi;
    return (pkg.amount * pkg.dailyRoi) / 100;
  }
  const nameLower = (pkg.name || '').toLowerCase();
  if (nameLower.includes('spark')) return 1.00;
  if (nameLower.includes('boost')) return 3.00;
  if (nameLower.includes('pulse')) return 5.10;
  if (nameLower.includes('rise')) return 10.50;
  if (nameLower.includes('titan')) return 54.10;
  if (nameLower.includes('supreme')) return 111.10;

  return pkg.amount ? pkg.amount * 0.01 : 1.0;
}

  // Aggregate Metrics (100% live user data)
  const pkgsList = Array.isArray(purchasedPackages) ? purchasedPackages : [];
  const totalInvested = pkgsList.reduce((acc, p) => acc + Number(p?.amount || 0), 0);
  const totalReturnCap = Number(
    pkgsList.reduce((acc, p) => acc + Number(p?.totalRoiCap || 0), 0).toFixed(2)
  );
  const totalEarnedRoi = Number(
    pkgsList.reduce((acc, p) => acc + Number(p?.earnedRoi || 0), 0).toFixed(2)
  );
  const totalRemainingCap = Number(
    pkgsList
      .reduce((acc, p) => {
        const cap = Number(p?.totalRoiCap || 0);
        const earned = Number(p?.earnedRoi || 0);
        return acc + Math.max(0, cap - earned);
      }, 0)
      .toFixed(2)
  );
  const totalCapUsed = Number(Math.max(0, totalReturnCap - totalRemainingCap).toFixed(2));
  const totalRefBonusTx = Number(
    transactions
      .filter((t) => isReferralBonusTransaction(t) && t?.status !== 'LAPSED' && t?.status !== 'FAILED')
      .reduce((acc, t) => acc + Math.abs(Number(t?.amount || 0)), 0)
      .toFixed(2)
  );
  const totalRoiTx = Number(
    transactions
      .filter((t) => isRoiTransaction(t) && t?.status !== 'LAPSED' && t?.status !== 'FAILED')
      .reduce((acc, t) => acc + Math.abs(Number(t?.amount || 0)), 0)
      .toFixed(2)
  );
  const totalLifetimeIncome = Number(Math.max(totalEarnedRoi, totalRoiTx + totalRefBonusTx).toFixed(2));
  const activePackagesCount = pkgsList.filter(p => p && p.status === 'ACTIVE' && Number(p.earnedRoi || 0) < Number(p.totalRoiCap || 1)).length;
  const completedPackagesCount = Math.max(0, pkgsList.length - activePackagesCount);

  // ----------------------------------------------------
  // AUTOMATED DAILY ROI DISTRIBUTION (04:00 AM UTC SERVER + PG_CRON)
  // Supabase pg_cron + `/api/distribute-daily-roi` credit active packages daily at 04:00 AM UTC.
  // Live 10s DB polling syncs wallet balance, package ROI progress & ledger automatically.
  // ----------------------------------------------------
  const [roiAccrualToast] = useState<string>('');

  // Package Store & Modal State
  const [selectedPlanForBuy, setSelectedPlanForBuy] = useState<any | null>(null);
  const [customInvestAmount, setCustomInvestAmount] = useState<number>(1000);
  const [paymentMethod, setPaymentMethod] = useState<'WALLET' | 'USDT_BEP20'>('WALLET');
  const [buySuccessMessage, setBuySuccessMessage] = useState<string>('');
  const [buyErrorMessage, setBuyErrorMessage] = useState<string>('');
  const [buyAuthRequired, setBuyAuthRequired] = useState<boolean>(false);
  const [isPurchasingPackage, setIsPurchasingPackage] = useState<boolean>(false);

  // Promo Code State
  const [promoCodeInput, setPromoCodeInput] = useState<string>('');
  const [appliedPromo, setAppliedPromo] = useState<string | null>(null);
  const [promoError, setPromoError] = useState<string>('');
  const [promoSuccessMsg, setPromoSuccessMsg] = useState<string>('');

  const handleApplyPromoCode = () => {
    setPromoError('');
    setPromoSuccessMsg('');
    const cleanCode = promoCodeInput.trim().toUpperCase();
    if (!cleanCode) {
      setPromoError('Please enter a promo code.');
      return;
    }
    if (cleanCode === 'CRYPTOEXPODUBAI') {
      setAppliedPromo('CRYPTOEXPODUBAI');
      setPromoSuccessMsg('🎉 Code CRYPTOEXPODUBAI Applied! +5% Extra Total ROI unlocked!');
      try {
        localStorage.setItem('nexa_promo_code', 'CRYPTOEXPODUBAI');
      } catch (e) {}
    } else {
      setAppliedPromo(null);
      setPromoError('Invalid promo code. Use CRYPTOEXPODUBAI for +5% extra ROI bonus.');
    }
  };

  // KYC Form State
  const [kycForm, setKycForm] = useState({
    fullName: '',
    dob: '',
    country: 'United Arab Emirates',
    idType: 'PASSPORT' as 'PASSPORT' | 'NATIONAL_ID' | 'DRIVERS_LICENSE',
    idNumber: ''
  });
  const [kycMessage, setKycMessage] = useState<string>('');

  // Dedicated OxaPay Deposit Portal State
  const [depositAmountInput, setDepositAmountInput] = useState<string>('100');
  const [isCreatingDeposit, setIsCreatingDeposit] = useState<boolean>(false);
  const [depositNoticeMsg, setDepositNoticeMsg] = useState<string>('');
  const [depositErrorMsg, setDepositErrorMsg] = useState<string>('');
  const [depositAuthRequired, setDepositAuthRequired] = useState<boolean>(false);
  const [oxapayDeposits, setOxapayDeposits] = useState<any[]>([]);
  const [loadingDeposits, setLoadingDeposits] = useState<boolean>(false);
  const [copiedTxHash, setCopiedTxHash] = useState<string | null>(null);

  const loadOxaPayDepositHistory = async (silent = false) => {
    if (!silent) setLoadingDeposits(true);
    try {
      const res = await fetch('/api/deposits/history', {
        method: 'GET',
        credentials: 'same-origin',
      });
      if (res.status === 401) {
        setDepositAuthRequired(true);
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setDepositAuthRequired(false);
        if (Array.isArray(data.deposits)) {
          setOxapayDeposits(data.deposits);
        }
        if (typeof data.wallet_balance === 'number' && Number.isFinite(data.wallet_balance)) {
          setWalletBalance(data.wallet_balance);
          try {
            if (userEmail) {
              localStorage.setItem(`nexa_balance_${userEmail.toLowerCase()}`, data.wallet_balance.toString());
            }
          } catch {}
        }
      }
    } catch {
      // Ignore transient polling errors
    } finally {
      if (!silent) setLoadingDeposits(false);
    }
  };

  // Detect return from OxaPay checkout (NEVER credits wallet from return_url; refreshes server state only)
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('deposit') === 'returned') {
        const returnedOrderId = params.get('order_id') || '';
        setActiveTab('deposit');
        setDepositNoticeMsg(
          returnedOrderId
            ? `Returned from OxaPay checkout for Order ${returnedOrderId}. Your wallet will be credited automatically once OxaPay confirms the blockchain transaction.`
            : 'Returned from OxaPay checkout. Your wallet will be credited automatically once OxaPay confirms the blockchain transaction.'
        );
        const cleanUrl = window.location.pathname;
        window.history.replaceState({}, document.title, cleanUrl);
        loadOxaPayDepositHistory();
      }
    } catch {}
  }, []);

  // Poll server deposit statuses while viewing Deposit or Wallet tabs
  useEffect(() => {
    if (activeTab !== 'deposit' && activeTab !== 'wallet') return;
    loadOxaPayDepositHistory(activeTab === 'wallet');
    const timer = setInterval(() => loadOxaPayDepositHistory(true), 10000);
    return () => clearInterval(timer);
  }, [activeTab]);

  // Secure Server-Side OxaPay Invoice Creation (redirects to payment_url; never credits balance client-side)
  const handleCreateOxaPayDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDepositErrorMsg('');
    setDepositNoticeMsg('');
    setDepositAuthRequired(false);

    const parsedAmount = Number(depositAmountInput);
    if (!Number.isFinite(parsedAmount) || parsedAmount < 1 || parsedAmount > 100000) {
      setDepositErrorMsg('Please enter a valid deposit amount between $1 and $100,000 USD.');
      return;
    }

    setIsCreatingDeposit(true);
    try {
      const res = await fetch('/api/deposits/create', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: Math.round(parsedAmount * 100) / 100 }),
      });

      const data = await res.json().catch(() => null);

      if (res.status === 401 || data?.code === 'AUTH_REQUIRED') {
        setDepositAuthRequired(true);
        setDepositErrorMsg('Your secure server session is required to initiate an OxaPay deposit. Please sign in again to verify your session.');
        return;
      }

      if (!res.ok || !data?.payment_url) {
        setDepositErrorMsg(data?.error || 'Unable to create OxaPay checkout invoice right now. Please try again.');
        return;
      }

      // Redirect to official OxaPay hosted checkout page
      window.location.href = data.payment_url;
    } catch (err: any) {
      setDepositErrorMsg(err?.message || 'Network error while connecting to deposit gateway.');
    } finally {
      setIsCreatingDeposit(false);
    }
  };

  // BEP20 Auto-Verification State & Direct Package Purchase Handler
  const [bep20TxHash, setBep20TxHash] = useState<string>('');
  const [isVerifyingBep20, setIsVerifyingBep20] = useState<boolean>(false);
  const [bep20VerifyError, setBep20VerifyError] = useState<string>('');
  const [bep20VerifySuccess, setBep20VerifySuccess] = useState<string>('');

  const handleVerifyBep20Payment = async () => {
    const cleanHash = bep20TxHash.trim().toLowerCase();
    if (!cleanHash) {
      setBep20VerifyError('Please enter your 66-character BEP20 TxHash (0x...) from your wallet app.');
      return;
    }

    if (!cleanHash.startsWith('0x') || cleanHash.length !== 66) {
      setBep20VerifyError('Invalid BEP20 TxHash format. Must start with 0x and be exactly 66 characters long.');
      return;
    }

    setIsVerifyingBep20(true);
    setBep20VerifyError('');
    setBep20VerifySuccess('');

    // 1. Check persistent claimed hash cache across device/session
    try {
      const claimedJson = localStorage.getItem('nexa_claimed_txhashes');
      if (claimedJson) {
        const claimedArr = JSON.parse(claimedJson);
        if (Array.isArray(claimedArr) && claimedArr.includes(cleanHash)) {
          setIsVerifyingBep20(false);
          setBep20VerifyError(`This TxHash (${cleanHash.substring(0, 10)}...) has ALREADY been claimed and used. Duplicate claims are strictly prohibited.`);
          return;
        }
      }
    } catch (e) {}

    // 2. Check local state transactions across current user
    const alreadyInLocal = (transactions || []).some(t => {
      const h = (t.txHash || '').toLowerCase();
      const titleStr = (t.title || '').toLowerCase();
      return (h && h === cleanHash) || (titleStr && titleStr.includes(cleanHash));
    });
    if (alreadyInLocal) {
      setIsVerifyingBep20(false);
      setBep20VerifyError('This TxHash has ALREADY been claimed and used. Duplicate claims are strictly prohibited.');
      return;
    }

    // 3. Check Supabase DB globally across ALL registered users
    const dbCheck = await isTxHashAlreadyUsed(cleanHash);
    if (dbCheck.used) {
      setIsVerifyingBep20(false);
      setBep20VerifyError(`This TxHash has ALREADY been claimed by another account (${dbCheck.userEmail || 'registered user'}). Duplicate TxHash usage is strictly blocked.`);
      return;
    }

    // 4. Perform Live On-Chain Verification
    const res = await verifyBep20Transaction(cleanHash, DEFAULT_DEPOSIT_WALLET);
    setIsVerifyingBep20(false);

    if (!res.success) {
      setBep20VerifyError(res.message);
      return;
    }

    const verifiedAmount = res.amountUsdt || 0;
    if (verifiedAmount <= 0) {
      setBep20VerifyError('On-chain verified USDT amount is 0. Cannot activate package.');
      return;
    }

    // Check if on-chain sent USDT covers required package amount
    const rawPrice = selectedPlanForBuy?.min ?? selectedPlanForBuy?.price ?? 100;
    const reqAmount = typeof rawPrice === 'number' && rawPrice > 0 ? rawPrice : Number(customInvestAmount) || 100;

    if (verifiedAmount < reqAmount) {
      setBep20VerifyError(`On-chain verified USDT sent ($${verifiedAmount.toFixed(2)}) is less than the required package investment ($${reqAmount.toFixed(2)}).`);
      return;
    }

    // Immediately mark TxHash as claimed to prevent concurrent re-submissions
    markTxHashAsClaimed(cleanHash);

    setBep20VerifySuccess(res.message);

    const amount = verifiedAmount;
    const isPromoActive = appliedPromo === 'CRYPTOEXPODUBAI' || promoCodeInput.trim().toUpperCase() === 'CRYPTOEXPODUBAI';
    const cleanEmailLower = (userEmail || '').trim().toLowerCase();
    const fallbackSponsorEmail = typeof window !== 'undefined' ? localStorage.getItem(`nexa_sponsor_email_${cleanEmailLower}`) : null;
    const fallbackSponsorCode = typeof window !== 'undefined' ? localStorage.getItem(`nexa_sponsor_code_${cleanEmailLower}`) : null;

    try {
      const actRes = await fetch('/api/packages/activate', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planName: selectedPlanForBuy?.name || 'Rise',
          amount,
          promoCode: isPromoActive ? 'CRYPTOEXPODUBAI' : null,
          paymentMethod: 'USDT_BEP20',
          txHash: cleanHash,
          sponsorEmail: fallbackSponsorEmail,
          sponsorCode: fallbackSponsorCode,
        }),
      });
      const actData = await actRes.json().catch(() => null);
      if (actRes.status === 401 || actData?.code === 'AUTH_REQUIRED') {
        setBuyAuthRequired(true);
        setBep20VerifyError('Please sign in once with OTP to verify your server session before activating a package.');
        return;
      }
      if (!actRes.ok || !actData?.ok) {
        setBep20VerifyError(actData?.error || 'Package activation failed on server. Please retry.');
        return;
      }

      const [freshPkgs, freshTxs] = await Promise.all([
        fetchUserPackagesFromDb(cleanEmailLower),
        fetchTransactionsFromDb(cleanEmailLower),
      ]);
      if (Array.isArray(freshPkgs)) setPurchasedPackages(freshPkgs as any);
      if (Array.isArray(freshTxs)) setTransactions(freshTxs);

      const refNotice = actData.referral_credited && Number(actData.referral_bonus_amount) > 0
        ? ` Direct Referral Income (+$${Number(actData.referral_bonus_amount).toFixed(2)} USDT) credited instantly to sponsor!`
        : '';

      setBuySuccessMessage(
        `Verified Live on BNB Smart Chain! Activated ${selectedPlanForBuy?.name} plan ($${amount.toFixed(2)} USDT${isPromoActive ? ' +5% Promo Bonus' : ''}). Daily ROI credits automatically at 04:00 AM UTC.${refNotice}`
      );
      setTimeout(() => {
        setSelectedPlanForBuy(null);
        setBuySuccessMessage('');
        setBuyErrorMessage('');
        setBep20TxHash('');
        setBep20VerifySuccess('');
        setActiveTab('packages');
      }, 2600);
    } catch (err: any) {
      setBep20VerifyError(err?.message || 'Network error activating package.');
    }
  };

  // Handle Buy Package Confirmation (Atomic Server-Side Activation + Instant Direct Referral Credit)
  const handleConfirmPurchase = async () => {
    if (!selectedPlanForBuy || isPurchasingPackage) return;
    setBuyErrorMessage('');
    setBuyAuthRequired(false);

    // Parse package price amount cleanly to handle numbers or strings (e.g. '$100')
    const rawPrice = selectedPlanForBuy.min ?? selectedPlanForBuy.price ?? 100;
    let amount = 100;
    if (typeof rawPrice === 'number' && rawPrice > 0) {
      amount = rawPrice;
    } else if (typeof rawPrice === 'string') {
      const parsed = parseFloat(rawPrice.replace(/[^0-9.]/g, ''));
      if (!isNaN(parsed) && parsed > 0) amount = parsed;
    }

    if (paymentMethod === 'USDT_BEP20') {
      setBuyErrorMessage('Please enter your BEP20 TxHash and click "Verify BEP20 Payment Live on BscScan" above.');
      return;
    }

    if (walletBalance < amount) {
      setBuyErrorMessage(`Insufficient wallet balance. Available: $${walletBalance.toFixed(2)} USDT, Required: $${amount.toFixed(2)} USDT. Please deposit funds first.`);
      return;
    }

    const isPromoActive = appliedPromo === 'CRYPTOEXPODUBAI' || promoCodeInput.trim().toUpperCase() === 'CRYPTOEXPODUBAI';
    const cleanEmailLower = (userEmail || '').trim().toLowerCase();
    const fallbackSponsorEmail = typeof window !== 'undefined' ? localStorage.getItem(`nexa_sponsor_email_${cleanEmailLower}`) : null;
    const fallbackSponsorCode = typeof window !== 'undefined' ? localStorage.getItem(`nexa_sponsor_code_${cleanEmailLower}`) : null;

    setIsPurchasingPackage(true);
    try {
      const res = await fetch('/api/packages/activate', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planName: selectedPlanForBuy.name,
          amount,
          promoCode: isPromoActive ? 'CRYPTOEXPODUBAI' : null,
          paymentMethod: 'WALLET',
          sponsorEmail: fallbackSponsorEmail,
          sponsorCode: fallbackSponsorCode,
        }),
      });

      const data = await res.json().catch(() => null);

      if (res.status === 401 || data?.code === 'AUTH_REQUIRED') {
        setBuyAuthRequired(true);
        setBuyErrorMessage('Your secure server session is required to activate a package. Please sign in once with OTP.');
        return;
      }

      if (!res.ok || !data?.ok) {
        setBuyErrorMessage(data?.error || 'Could not activate package right now. Please try again.');
        return;
      }

      const newBal = Number(data.wallet_balance ?? Math.max(0, walletBalance - amount));
      setWalletBalance(newBal);
      try {
        localStorage.setItem(`nexa_balance_${cleanEmailLower}`, newBal.toString());
      } catch {}

      // Refresh authoritative packages & UTC-dated transaction ledger immediately from Supabase
      const [freshPkgs, freshTxs] = await Promise.all([
        fetchUserPackagesFromDb(cleanEmailLower),
        fetchTransactionsFromDb(cleanEmailLower),
      ]);
      if (Array.isArray(freshPkgs)) {
        setPurchasedPackages(freshPkgs as any);
        try { localStorage.setItem(`nexa_packages_${cleanEmailLower}`, JSON.stringify(freshPkgs)); } catch {}
      }
      if (Array.isArray(freshTxs)) {
        setTransactions(freshTxs);
        try { localStorage.setItem(`nexa_tx_${cleanEmailLower}`, JSON.stringify(freshTxs)); } catch {}
      }

      const promoText = isPromoActive ? ' (+5% Promo Bonus Applied!)' : '';
      const refNotice = data.referral_credited && Number(data.referral_bonus_amount) > 0
        ? ` Sponsor received +$${Number(data.referral_bonus_amount).toFixed(2)} USDT (Direct Referral Income) instantly!`
        : '';

      setBuySuccessMessage(
        `Activated ${selectedPlanForBuy.name} Plan for $${amount.toLocaleString()} USDT${promoText}! Remaining Wallet Balance: $${newBal.toFixed(2)} USDT. Daily ROI rewards will credit automatically every day at 04:00 AM UTC.${refNotice}`
      );

      setTimeout(() => {
        setSelectedPlanForBuy(null);
        setBuySuccessMessage('');
        setBuyErrorMessage('');
        setActiveTab('packages');
      }, 2400);
    } catch (err: any) {
      setBuyErrorMessage(err?.message || 'Network error while activating package.');
    } finally {
      setIsPurchasingPackage(false);
    }
  };

  // Handle KYC Document File Upload & Validation
  const [kycDocFile, setKycDocFile] = useState<string | null>(null);
  const [kycDocFileName, setKycDocFileName] = useState<string>('');
  const [kycFormError, setKycFormError] = useState<string>('');

  // Live Camera Capture States
  const [showCameraModal, setShowCameraModal] = useState(false);
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);

  const startLiveCamera = async () => {
    try {
      setShowCameraModal(true);
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
      });
      setCameraStream(mediaStream);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = mediaStream;
        }
      }, 300);
    } catch (err) {
      alert('Unable to access camera. Please allow camera permissions or upload photo from device file chooser.');
      setShowCameraModal(false);
    }
  };

  const stopLiveCamera = () => {
    if (cameraStream) {
      cameraStream.getTracks().forEach(track => track.stop());
      setCameraStream(null);
    }
    setShowCameraModal(false);
  };

  const captureLivePhoto = () => {
    if (videoRef.current && canvasRef.current) {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
        setKycDocFile(dataUrl);
        setKycDocFileName(`camera_snap_${Date.now()}.jpg`);
        setKycFormError('');
        stopLiveCamera();
      }
    }
  };

  const handleKycDocFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      alert('Document file size must be less than 10MB.');
      return;
    }

    setKycDocFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      setKycDocFile(reader.result as string);
      setKycFormError('');
    };
    reader.readAsDataURL(file);
  };

  // Handle KYC Submit
  const handleKycSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setKycFormError('');

    const fullName = kycForm.fullName || kycData.fullName;
    const dob = kycForm.dob || kycData.dob;
    const country = kycForm.country || kycData.country || 'United Arab Emirates';
    const idType = kycForm.idType || kycData.idType || 'PASSPORT';
    const idNumber = kycForm.idNumber || kycData.idNumber;

    if (!fullName || !fullName.trim()) {
      setKycFormError('Full Legal Name (as on ID) is mandatory.');
      return;
    }
    if (!dob) {
      setKycFormError('Date of Birth is mandatory.');
      return;
    }
    if (!idNumber || !idNumber.trim()) {
      setKycFormError('Document Serial / Identification Number is mandatory.');
      return;
    }
    if (!kycDocFile) {
      setKycFormError('Document Photo Upload is Mandatory! Please click to select your ID/Passport photo before submitting.');
      return;
    }

    const updated: KycData = {
      status: 'PENDING',
      fullName: fullName.trim(),
      dob,
      country,
      idType,
      idNumber: idNumber.trim(),
      submittedAt: new Date().toISOString().split('T')[0],
      documentImage: kycDocFile || null
    };
    setKycData(updated);
    upsertKycToDb(userEmail, updated);
    setKycMessage('Your KYC identity information & document photo have been submitted successfully! Verification is currently in review.');
    setKycFormError('');
  };



  const navMenuItems = [
    { id: 'overview', label: 'Dashboard', icon: LayoutDashboard, group: 'workspace' as const },
    { id: 'wallet', label: 'Wallet', icon: Wallet, group: 'workspace' as const },
    { id: 'deposit', label: 'Deposit', icon: ArrowDownRight, group: 'workspace' as const },
    { id: 'withdraw', label: 'Withdraw', icon: ArrowUpRight, group: 'workspace' as const },
    { id: 'packages', label: 'Packages', icon: Package, badge: activePackagesCount > 0 ? `${activePackagesCount}` : undefined, group: 'workspace' as const },
    { id: 'buy', label: 'Add Package', icon: Layers, group: 'workspace' as const },
    { id: 'team', label: 'Team', icon: Users, badge: teamHierarchy.length > 0 ? `${teamHierarchy.length}` : undefined, group: 'workspace' as const },
    { id: 'transactions', label: 'Overview & Ledger', icon: BarChart2, group: 'performance' as const },
    { id: 'kyc', label: 'KYC & Profile', icon: ShieldCheck, statusBadge: (kycData && kycData.status) || 'UNVERIFIED', group: 'account' as const },
  ];

  const firstName = (userName || userEmail.split('@')[0] || 'Trader').trim().split(/\s+/)[0];
  const userInitials = (() => {
    const parts = (userName || userEmail.split('@')[0] || 'U').trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return (parts[0] || 'U').slice(0, 2).toUpperCase();
  })();
  const recentNotifications = (Array.isArray(transactions) ? transactions : []).slice(0, 5);
  const formattedHeaderDate = currentNow
    ? currentNow.toLocaleDateString('en-GB', {
        weekday: 'short',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      })
    : 'Syncing UTC...';
  const formattedHeaderTime = currentNow
    ? `${currentNow.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
        timeZone: 'UTC',
      })} UTC`
    : '—';

  // Primary package preview & Account Allocation Cap Breakdown (100% exact DB cap math)
  // Both Daily ROI and Direct Referral Income count toward the package's Total Return Cap.
  const featuredPkg = pkgsList.find((p) => p && p.status === 'ACTIVE') || pkgsList[0] || null;
  const capDirectReceived = Number(
    (totalReturnCap > 0 ? Math.min(totalCapUsed, totalRefBonusTx) : totalRefBonusTx).toFixed(2)
  );
  const capRoiReceived = Number(
    (totalReturnCap > 0
      ? Math.max(0, totalCapUsed - capDirectReceived)
      : totalRoiTx
    ).toFixed(2)
  );
  const capReceivedTotal = Number((capRoiReceived + capDirectReceived).toFixed(2));
  const capReceivedPct =
    totalReturnCap > 0 ? Math.min(100, (capReceivedTotal / totalReturnCap) * 100) : 0;
  const donutRadius = 64;
  const donutCircumference = 2 * Math.PI * donutRadius;
  const roiDashLen = totalReturnCap > 0 ? (capRoiReceived / totalReturnCap) * donutCircumference : 0;
  const directDashLen = totalReturnCap > 0 ? (capDirectReceived / totalReturnCap) * donutCircumference : 0;
  const remainingDashLen = totalReturnCap > 0 ? (totalRemainingCap / totalReturnCap) * donutCircumference : 0;
  const userRankLabel =
    pkgsList.length > 0
      ? (pkgsList[0]?.name || 'Active')
      : directTeam.length > 0
      ? 'Partner'
      : 'Starter';

  // Complete Wallet Summary Metrics (100% live from Supabase transactions + OxaPay deposits)
  const completedDepositTxs = transactions.filter(
    (t) => String(t?.type || '').toUpperCase() === 'DEPOSIT' && String(t?.status || '').toUpperCase() === 'COMPLETED'
  );
  const txDepositedSum = Number(
    completedDepositTxs.reduce((acc, t) => acc + Math.abs(Number(t?.amount || 0)), 0).toFixed(2)
  );
  const confirmedOxaDeposits = (Array.isArray(oxapayDeposits) ? oxapayDeposits : []).filter(
    (d) => String(d?.status || '').toLowerCase() === 'confirmed'
  );
  const oxaDepositedSum = Number(
    confirmedOxaDeposits.reduce((acc, d) => acc + Number(d?.net_amount ?? d?.amount ?? 0), 0).toFixed(2)
  );
  const pendingOxaDeposits = (Array.isArray(oxapayDeposits) ? oxapayDeposits : []).filter((d) =>
    ['pending', 'paying'].includes(String(d?.status || '').toLowerCase())
  );
  const pendingDepositAmount = Number(
    pendingOxaDeposits.reduce((acc, d) => acc + Number(d?.amount || 0), 0).toFixed(2)
  );
  const walletTotalDeposited = Number(Math.max(txDepositedSum, oxaDepositedSum).toFixed(2));
  const walletDepositCount = Math.max(completedDepositTxs.length, confirmedOxaDeposits.length);

  const completedWithdrawTxs = transactions.filter(
    (t) => String(t?.type || '').toUpperCase() === 'WITHDRAWAL' && String(t?.status || '').toUpperCase() === 'COMPLETED'
  );
  const pendingWithdrawTxs = transactions.filter(
    (t) => String(t?.type || '').toUpperCase() === 'WITHDRAWAL' && String(t?.status || '').toUpperCase() === 'PENDING'
  );
  const walletTotalWithdrawn = Number(
    completedWithdrawTxs.reduce((acc, t) => acc + Math.abs(Number(t?.amount || 0)), 0).toFixed(2)
  );
  const walletPendingWithdrawn = Number(
    pendingWithdrawTxs.reduce((acc, t) => acc + Math.abs(Number(t?.amount || 0)), 0).toFixed(2)
  );
  const walletFilteredTransactions = (Array.isArray(transactions) ? transactions : []).filter((tx) => {
    if (walletHistoryFilter === 'ALL') return true;
    const tType = String(tx?.type || '').toUpperCase();
    if (walletHistoryFilter === 'DAILY_ROI') return isRoiTransaction(tx);
    if (walletHistoryFilter === 'REFERRAL_BONUS') return isReferralBonusTransaction(tx);
    return tType === walletHistoryFilter;
  });

  return (
    <div className="min-h-screen bg-[#080B0F] text-[#E6ECF5] font-sans antialiased selection:bg-[#F5B82E] selection:text-[#080B0F] flex flex-col lg:flex-row relative overflow-x-hidden">
      {/* MOBILE TOP BAR WITH MENU TOGGLE + NEXA ORANGE PROFILE DROPDOWN + 1-TAP TAB STRIP */}
      <div className="lg:hidden sticky top-16 z-40 border-b border-white/[0.08] bg-[#0B0F14]/95 backdrop-blur-xl">
        <div className="px-4 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              aria-label="Toggle dashboard menu"
              className="rounded-xl border border-white/[0.1] bg-[#0F1318] p-2 text-[#9AA6B8] hover:text-white hover:bg-white/[0.06] shrink-0"
            >
              {sidebarOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
            <div className="min-w-0">
              <div className="text-[11px] text-[#8E98A8] leading-none">Balance</div>
              <span className="text-[13px] text-[#F7A600] font-semibold tabular-nums">
                {(walletBalance || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT
              </span>
            </div>
          </div>

          <div ref={mobileMenusRef} className="relative flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setNotificationsOpen((prev) => !prev);
                setProfileMenuOpen(false);
              }}
              aria-label="Notifications"
              className="relative grid h-9 w-9 place-items-center rounded-xl border border-white/[0.1] bg-[#0F1318] text-white/85 hover:text-white hover:border-white/[0.2] transition-colors"
            >
              <Bell size={16} strokeWidth={1.8} />
              {recentNotifications.length > 0 && (
                <span className="absolute top-2 right-2 h-1.5 w-1.5 rounded-full bg-[#F7A600]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setProfileMenuOpen((prev) => !prev);
                setNotificationsOpen(false);
              }}
              className="flex items-center gap-2 rounded-xl border border-[#F7A600]/45 bg-[#12151B] hover:border-[#F7A600]/80 pl-1.5 pr-2.5 py-1 transition-all"
              data-testid="button-mobile-profile-menu"
            >
              <div className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#F7A600] text-[#0D0E10] font-bold text-[11px] overflow-hidden">
                {avatarUrl ? (
                  <img src={avatarUrl} alt={userName} className="h-full w-full object-cover" />
                ) : (
                  userInitials
                )}
              </div>
              <span className="text-xs font-semibold text-white max-w-[78px] truncate">{firstName}</span>
              <ChevronDown
                size={14}
                className={`text-white/80 transition-transform duration-200 ${profileMenuOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {/* MOBILE NOTIFICATIONS DROPDOWN */}
            {notificationsOpen && (
              <div className="absolute right-0 top-full mt-2.5 w-[290px] rounded-2xl border border-white/[0.1] bg-[#0E1116] shadow-[0_24px_60px_rgba(0,0,0,0.85)] overflow-hidden z-50">
                <div className="px-4 py-3 border-b border-white/[0.07] flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">Notifications</span>
                  <span className="text-[10px] text-[#8E98A8]">{recentNotifications.length} recent</span>
                </div>
                <div className="max-h-64 overflow-y-auto divide-y divide-white/[0.05]">
                  {recentNotifications.length === 0 ? (
                    <div className="px-4 py-6 text-center text-xs text-[#8E98A8]">No recent notifications yet.</div>
                  ) : (
                    recentNotifications.map((tx) => (
                      <div key={tx.id} className="px-4 py-3 hover:bg-white/[0.03] transition-colors">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-white truncate">{tx.title || tx.type}</span>
                          <span className={`text-xs font-semibold tabular-nums shrink-0 ${tx.amount >= 0 ? 'text-[#20B26C]' : 'text-[#F6465D]'}`}>
                            {tx.amount >= 0 ? `+$${Math.abs(tx.amount).toFixed(2)}` : `-$${Math.abs(tx.amount).toFixed(2)}`}
                          </span>
                        </div>
                        <div className="text-[10px] text-[#6E7A8A] mt-0.5">{tx.date}</div>
                      </div>
                    ))
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setNotificationsOpen(false);
                    setActiveTab('transactions');
                  }}
                  className="w-full border-t border-white/[0.07] px-4 py-2.5 text-center text-xs font-medium text-[#F7A600] hover:bg-white/[0.03] transition-colors"
                >
                  View all activity →
                </button>
              </div>
            )}

            {/* MOBILE PROFILE DROPDOWN */}
            {profileMenuOpen && (
              <div className="absolute right-0 top-full mt-2.5 w-[295px] rounded-2xl border border-white/[0.1] bg-[#0E1116] shadow-[0_24px_60px_rgba(0,0,0,0.85)] overflow-hidden z-50">
                <div className="p-4 border-b border-white/[0.07] flex items-center gap-3.5">
                  <div className="relative group cursor-pointer shrink-0" title="Click to upload profile photo">
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleAvatarFileChange}
                      className="absolute inset-0 w-full h-full opacity-0 z-20 cursor-pointer"
                    />
                    <div className="grid h-12 w-12 place-items-center rounded-full bg-[#F7A600] text-[#0D0E10] font-bold text-base overflow-hidden relative">
                      {avatarUrl ? (
                        <img src={avatarUrl} alt={userName} className="h-full w-full object-cover" />
                      ) : (
                        userInitials
                      )}
                      <div className="absolute inset-0 bg-black/55 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity z-10">
                        <Camera size={14} className="text-[#F7A600]" />
                      </div>
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#F7A600]">USER</div>
                    <div className="text-[15px] font-semibold text-white truncate mt-0.5">{userName || firstName}</div>
                    <div className="text-xs text-[#8E98A8] truncate mt-0.5">{userEmail}</div>
                  </div>
                </div>

                <div className="p-2.5 space-y-1">
                  <div className="px-2.5 pt-1 pb-1.5 text-[10px] font-medium uppercase tracking-[0.14em] text-[#6E7A8A]">
                    ACCOUNT
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      setActiveTab('kyc');
                    }}
                    className="w-full flex items-center justify-between gap-3 rounded-xl px-2.5 py-2.5 text-left hover:bg-white/[0.04] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/[0.08] bg-[#13171E] text-[#F7A600]">
                        <User size={17} strokeWidth={1.75} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-white">Profile</div>
                        <div className="text-[11px] text-[#8E98A8] truncate">Personal information</div>
                      </div>
                    </div>
                    <ChevronRight size={15} className="text-[#6E7A8A] shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      setActiveTab('wallet');
                    }}
                    className="w-full flex items-center justify-between gap-3 rounded-xl px-2.5 py-2.5 text-left hover:bg-white/[0.04] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/[0.08] bg-[#13171E] text-[#F7A600]">
                        <Wallet size={17} strokeWidth={1.75} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-white">Wallet</div>
                        <div className="text-[11px] text-[#8E98A8] truncate">Balances and transactions</div>
                      </div>
                    </div>
                    <ChevronRight size={15} className="text-[#6E7A8A] shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      setLocation(`/forgot-password${userEmail ? `?email=${encodeURIComponent(userEmail)}` : ''}`);
                    }}
                    className="w-full flex items-center justify-between gap-3 rounded-xl px-2.5 py-2.5 text-left hover:bg-white/[0.04] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/[0.08] bg-[#13171E] text-[#F7A600]">
                        <Shield size={17} strokeWidth={1.75} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-white">Security</div>
                        <div className="text-[11px] text-[#8E98A8] truncate">Password and 2FA</div>
                      </div>
                    </div>
                    <ChevronRight size={15} className="text-[#6E7A8A] shrink-0" />
                  </button>
                </div>

                <div className="border-t border-white/[0.07] p-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      handleLogout();
                    }}
                    className="w-full flex items-center justify-between rounded-xl px-2.5 py-2.5 text-[#F6465D] hover:bg-[#F6465D]/10 transition-colors"
                  >
                    <span className="inline-flex items-center gap-2.5 text-[13px] font-medium">
                      <Power size={16} strokeWidth={1.8} />
                      Log out
                    </span>
                    <LogOut size={16} strokeWidth={1.8} />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 1-Tap Scrollable Mobile Quick Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar px-3 pb-2.5 border-t border-white/[0.06] pt-2">
          {navMenuItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id as any)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-medium transition-all ${
                  isActive
                    ? 'border-[#F5B82E]/50 bg-[#F5B82E]/15 text-[#F5B82E]'
                    : 'border-white/[0.07] bg-[#0F1318] text-[#8E98A8] hover:text-white'
                }`}
              >
                <Icon size={13} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* MOBILE SIDEBAR BACKDROP */}
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-black/75 backdrop-blur-sm lg:hidden"
        />
      )}

      {/* CLEAN MINIMALIST LEFT SIDEBAR (Matches Reference Structure) */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-[#0A0D12] border-r border-white/[0.07] flex flex-col justify-between px-3.5 py-5 overflow-y-auto transition-transform duration-300 lg:translate-x-0 lg:static ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="space-y-6">
          {/* WORKSPACE GROUP */}
          <div>
            <div className="px-3 pb-2.5 text-[10px] font-medium uppercase tracking-[0.14em] text-[#647082]">
              WORKSPACE
            </div>
            <nav className="space-y-1">
              {navMenuItems
                .filter((i) => i.group === 'workspace')
                .map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        setActiveTab(item.id as any);
                        setSidebarOpen(false);
                      }}
                      className={`w-full flex items-center justify-between rounded-lg px-3.5 py-2.5 text-[13px] font-medium transition-all duration-200 ${
                        isActive
                          ? 'bg-gradient-to-r from-[#EAB308]/25 via-[#EAB308]/14 to-[#EAB308]/5 border border-[#EAB308]/45 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                          : 'border border-transparent text-[#8E98A8] hover:bg-white/[0.035] hover:text-white'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <Icon size={16} strokeWidth={1.75} className={isActive ? 'text-[#F5B82E]' : 'text-[#6E7A8A]'} />
                        <span>{item.label}</span>
                      </div>
                      {item.badge && (
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium tabular-nums ${
                            isActive
                              ? 'bg-[#F5B82E]/20 text-[#F5B82E]'
                              : 'bg-white/[0.05] text-[#8E98A8]'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
            </nav>
          </div>

          {/* TRADING PERFORMANCE GROUP */}
          <div>
            <div className="px-3 pb-2.5 text-[10px] font-medium uppercase tracking-[0.14em] text-[#647082]">
              TRADING PERFORMANCE
            </div>
            <nav className="space-y-1">
              {navMenuItems
                .filter((i) => i.group === 'performance')
                .map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        setActiveTab(item.id as any);
                        setSidebarOpen(false);
                      }}
                      className={`w-full flex items-center justify-between rounded-lg px-3.5 py-2.5 text-[13px] font-medium transition-all duration-200 ${
                        isActive
                          ? 'bg-gradient-to-r from-[#EAB308]/25 via-[#EAB308]/14 to-[#EAB308]/5 border border-[#EAB308]/45 text-white'
                          : 'border border-transparent text-[#8E98A8] hover:bg-white/[0.035] hover:text-white'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <Icon size={16} strokeWidth={1.75} className={isActive ? 'text-[#F5B82E]' : 'text-[#6E7A8A]'} />
                        <span>{item.label}</span>
                      </div>
                    </button>
                  );
                })}
            </nav>
          </div>

          {/* ACCOUNT GROUP */}
          <div>
            <div className="px-3 pb-2.5 text-[10px] font-medium uppercase tracking-[0.14em] text-[#647082]">
              ACCOUNT
            </div>
            <nav className="space-y-1">
              {navMenuItems
                .filter((i) => i.group === 'account')
                .map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        setActiveTab(item.id as any);
                        setSidebarOpen(false);
                      }}
                      className={`w-full flex items-center justify-between rounded-lg px-3.5 py-2.5 text-[13px] font-medium transition-all duration-200 ${
                        isActive
                          ? 'bg-gradient-to-r from-[#EAB308]/25 via-[#EAB308]/14 to-[#EAB308]/5 border border-[#EAB308]/45 text-white'
                          : 'border border-transparent text-[#8E98A8] hover:bg-white/[0.035] hover:text-white'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <Icon size={16} strokeWidth={1.75} className={isActive ? 'text-[#F5B82E]' : 'text-[#6E7A8A]'} />
                        <span>{item.label}</span>
                      </div>
                      {item.statusBadge && (
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[9px] font-medium uppercase ${
                            item.statusBadge === 'APPROVED'
                              ? 'bg-[#10B981]/15 text-[#10B981]'
                              : item.statusBadge === 'PENDING'
                              ? 'bg-[#F5B82E]/15 text-[#F5B82E]'
                              : 'bg-white/[0.06] text-[#8E98A8]'
                          }`}
                        >
                          {item.statusBadge}
                        </span>
                      )}
                    </button>
                  );
                })}

              <button
                onClick={() => {
                  setSidebarOpen(false);
                  setLocation(`/forgot-password${userEmail ? `?email=${encodeURIComponent(userEmail)}` : ''}`);
                }}
                className="w-full flex items-center gap-3 rounded-lg border border-transparent px-3.5 py-2.5 text-[13px] font-medium text-[#8E98A8] hover:bg-white/[0.035] hover:text-white transition-all duration-200"
                data-testid="button-dashboard-forgot-password"
              >
                <KeyRound size={16} strokeWidth={1.75} className="text-[#6E7A8A]" />
                <span>Reset Password</span>
              </button>
            </nav>
          </div>
        </div>

        {/* COMPACT SIDEBAR FOOTER (Profile Avatar Upload + ID Copy + Logout) */}
        <div className="mt-6 pt-4 border-t border-white/[0.07] space-y-2.5">
          <div className="flex items-center gap-2.5 rounded-lg border border-white/[0.06] bg-[#0F1318] p-2.5">
            <div className="relative group cursor-pointer shrink-0" title="Click to upload profile picture">
              <input
                type="file"
                accept="image/*"
                onChange={handleAvatarFileChange}
                className="absolute inset-0 w-full h-full opacity-0 z-20 cursor-pointer"
              />
              <div className="grid h-9 w-9 place-items-center rounded-full bg-[#F7A600] text-[#0D0E10] font-bold text-xs overflow-hidden relative">
                {avatarUrl ? (
                  <img src={avatarUrl} alt={userName} className="h-full w-full object-cover" />
                ) : (
                  userInitials
                )}
                <div className="absolute inset-0 bg-black/60 flex items-center justify-center text-white opacity-0 group-hover:opacity-100 transition-opacity z-10">
                  <Camera size={12} className="text-[#F7A600]" />
                </div>
              </div>
            </div>

            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-white truncate">{userName || firstName}</div>
              {userEmail && (
                <button
                  type="button"
                  onClick={() => {
                    const uid = formatUserId({ id: userProfileId, email: userEmail, referral_code: userRefCode });
                    try { navigator.clipboard.writeText(uid); } catch {}
                    setCopiedUserId(true);
                    setTimeout(() => setCopiedUserId(false), 1800);
                  }}
                  className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-[#8E98A8] hover:text-[#F5B82E] transition-colors"
                  title="Copy your Unique User ID"
                >
                  <span>{formatUserId({ id: userProfileId, email: userEmail, referral_code: userRefCode })}</span>
                  {copiedUserId ? <Check size={10} className="text-[#10B981]" /> : <Copy size={10} />}
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => setLocation('/')}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.02] py-2 text-[11px] font-medium text-[#8E98A8] hover:text-white hover:bg-white/[0.05] transition-colors"
            >
              <ExternalLink size={12} /> Home
            </button>
            <button
              onClick={handleLogout}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-[#F6465D]/30 bg-[#F6465D]/10 py-2 text-[11px] font-medium text-[#F6465D] hover:bg-[#F6465D]/20 transition-colors"
            >
              <LogOut size={12} /> Log Out
            </button>
          </div>
        </div>
      </aside>

      {/* MAIN DASHBOARD CONTENT AREA */}
      <main className="flex-1 min-w-0 relative">
        {/* DESKTOP TOP UTILITY BAR WITH NOTIFICATIONS BELL & NEXA ORANGE PROFILE DROPDOWN */}
        <div className="hidden lg:flex items-center justify-end gap-3 h-14 border-b border-white/[0.06] bg-[#080B0F] px-6 lg:px-8 relative z-40">
          <div ref={headerMenusRef} className="relative flex items-center gap-2.5">
            {/* Notification Bell */}
            <button
              type="button"
              onClick={() => {
                setNotificationsOpen((prev) => !prev);
                setProfileMenuOpen(false);
              }}
              aria-label="Notifications"
              className="relative grid h-10 w-10 place-items-center rounded-xl border border-white/[0.1] bg-[#0F1318] text-white/85 hover:text-white hover:border-white/[0.2] transition-colors"
              data-testid="button-dashboard-notifications"
            >
              <Bell size={18} strokeWidth={1.75} />
              {recentNotifications.length > 0 && (
                <span className="absolute top-2.5 right-2.5 h-1.5 w-1.5 rounded-full bg-[#F7A600]" />
              )}
            </button>

            {/* Nexa Orange Circular Profile Pill */}
            <button
              type="button"
              onClick={() => {
                setProfileMenuOpen((prev) => !prev);
                setNotificationsOpen(false);
              }}
              className={`flex items-center gap-2.5 rounded-xl border px-2.5 py-1.5 transition-all ${
                profileMenuOpen
                  ? 'border-[#F7A600]/80 bg-[#15181F]'
                  : 'border-[#F7A600]/45 bg-[#11141A] hover:border-[#F7A600]/75'
              }`}
              data-testid="button-dashboard-profile-menu"
            >
              <div className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#F7A600] text-[#0D0E10] font-bold text-xs overflow-hidden">
                {avatarUrl ? (
                  <img src={avatarUrl} alt={userName} className="h-full w-full object-cover" />
                ) : (
                  userInitials
                )}
              </div>
              <span className="text-[13px] font-semibold text-white max-w-[120px] truncate">{firstName}</span>
              <ChevronDown
                size={16}
                strokeWidth={1.9}
                className={`text-white/85 transition-transform duration-200 ${profileMenuOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {/* DESKTOP NOTIFICATIONS POPOVER */}
            {notificationsOpen && (
              <div className="absolute right-0 top-full mt-2.5 w-[320px] rounded-2xl border border-white/[0.1] bg-[#0E1116] shadow-[0_24px_60px_rgba(0,0,0,0.85)] overflow-hidden z-50">
                <div className="px-4 py-3.5 border-b border-white/[0.07] flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">Recent Activity</span>
                  <span className="text-[10px] text-[#8E98A8]">{recentNotifications.length} updates</span>
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-white/[0.05]">
                  {recentNotifications.length === 0 ? (
                    <div className="px-4 py-6 text-center text-xs text-[#8E98A8]">No notifications yet.</div>
                  ) : (
                    recentNotifications.map((tx) => (
                      <div key={tx.id} className="px-4 py-3 hover:bg-white/[0.03] transition-colors">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-white truncate">{tx.title || tx.type}</span>
                          <span className={`text-xs font-semibold tabular-nums shrink-0 ${tx.amount >= 0 ? 'text-[#20B26C]' : 'text-[#F6465D]'}`}>
                            {tx.amount >= 0 ? `+$${Math.abs(tx.amount).toFixed(2)}` : `-$${Math.abs(tx.amount).toFixed(2)}`}
                          </span>
                        </div>
                        <div className="text-[10px] text-[#6E7A8A] mt-0.5">{tx.date}</div>
                      </div>
                    ))
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setNotificationsOpen(false);
                    setActiveTab('transactions');
                  }}
                  className="w-full border-t border-white/[0.07] px-4 py-2.5 text-center text-xs font-medium text-[#F7A600] hover:bg-white/[0.03] transition-colors"
                >
                  View all transactions →
                </button>
              </div>
            )}

            {/* DESKTOP PROFILE DROPDOWN MENU (Exact Reference Design in Nexa Orange) */}
            {profileMenuOpen && (
              <div
                className="absolute right-0 top-full mt-2.5 w-[320px] rounded-2xl border border-white/[0.1] bg-[#0E1116] shadow-[0_24px_60px_rgba(0,0,0,0.85)] overflow-hidden z-50"
                data-testid="menu-dashboard-profile-dropdown"
              >
                {/* Header: Nexa Orange Circular Avatar + USER + Full Name + Email */}
                <div className="p-5 border-b border-white/[0.07] flex items-center gap-3.5">
                  <div className="relative group cursor-pointer shrink-0" title="Click to upload profile photo">
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleAvatarFileChange}
                      className="absolute inset-0 w-full h-full opacity-0 z-20 cursor-pointer"
                    />
                    <div className="grid h-12 w-12 place-items-center rounded-full bg-[#F7A600] text-[#0D0E10] font-bold text-base overflow-hidden relative">
                      {avatarUrl ? (
                        <img src={avatarUrl} alt={userName} className="h-full w-full object-cover" />
                      ) : (
                        userInitials
                      )}
                      <div className="absolute inset-0 bg-black/55 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity z-10">
                        <Camera size={15} className="text-[#F7A600]" />
                      </div>
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#F7A600]">USER</div>
                    <div className="text-[15px] font-semibold text-white truncate mt-0.5">{userName || firstName}</div>
                    <div className="text-xs text-[#8E98A8] truncate mt-0.5">{userEmail}</div>
                  </div>
                </div>

                {/* ACCOUNT Settings List */}
                <div className="p-3 space-y-1">
                  <div className="px-2.5 pt-1 pb-2 text-[10px] font-medium uppercase tracking-[0.14em] text-[#6E7A8A]">
                    ACCOUNT
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      setActiveTab('kyc');
                    }}
                    className="w-full flex items-center justify-between gap-3 rounded-xl px-2.5 py-2.5 text-left hover:bg-white/[0.04] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/[0.08] bg-[#13171E] text-[#F7A600]">
                        <User size={18} strokeWidth={1.75} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-white">Profile</div>
                        <div className="text-xs text-[#8E98A8] truncate">Personal information</div>
                      </div>
                    </div>
                    <ChevronRight size={15} className="text-[#6E7A8A] shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      setActiveTab('wallet');
                    }}
                    className="w-full flex items-center justify-between gap-3 rounded-xl px-2.5 py-2.5 text-left hover:bg-white/[0.04] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/[0.08] bg-[#13171E] text-[#F7A600]">
                        <Wallet size={18} strokeWidth={1.75} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-white">Wallet</div>
                        <div className="text-xs text-[#8E98A8] truncate">Balances and transactions</div>
                      </div>
                    </div>
                    <ChevronRight size={15} className="text-[#6E7A8A] shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      setLocation(`/forgot-password${userEmail ? `?email=${encodeURIComponent(userEmail)}` : ''}`);
                    }}
                    className="w-full flex items-center justify-between gap-3 rounded-xl px-2.5 py-2.5 text-left hover:bg-white/[0.04] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/[0.08] bg-[#13171E] text-[#F7A600]">
                        <Shield size={18} strokeWidth={1.75} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-white">Security</div>
                        <div className="text-xs text-[#8E98A8] truncate">Password and 2FA</div>
                      </div>
                    </div>
                    <ChevronRight size={15} className="text-[#6E7A8A] shrink-0" />
                  </button>
                </div>

                {/* Log out Footer */}
                <div className="border-t border-white/[0.07] p-3">
                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      handleLogout();
                    }}
                    className="w-full flex items-center justify-between rounded-xl px-2.5 py-2.5 text-[#F6465D] hover:bg-[#F6465D]/10 transition-colors"
                  >
                    <span className="inline-flex items-center gap-2.5 text-[13px] font-medium">
                      <Power size={16} strokeWidth={1.8} />
                      Log out
                    </span>
                    <LogOut size={16} strokeWidth={1.8} />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* TOP WELCOME BANNER WITH SUBTLE GOLDEN MOUNTAIN TOPOGRAPHY ART (Reference Match) */}
        <div className="relative overflow-hidden border-b border-white/[0.06] bg-gradient-to-r from-[#080B0F] via-[#0B0F15] to-[#0E1114] px-4 sm:px-6 lg:px-8 pt-6 pb-5 sm:pt-7 sm:pb-6">
          {/* Subtle Golden Mountain Wireframe Backdrop on Right */}
          <svg
            className="pointer-events-none absolute right-0 top-0 h-full w-[520px] max-w-[75%] opacity-45"
            viewBox="0 0 600 180"
            preserveAspectRatio="xMaxYMid slice"
            fill="none"
          >
            <defs>
              <linearGradient id="dashGoldRidge" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#F5B82E" stopOpacity="0" />
                <stop offset="45%" stopColor="#F5B82E" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#F5B82E" stopOpacity="0.12" />
              </linearGradient>
              <radialGradient id="dashGoldGlow" cx="72%" cy="35%" r="48%">
                <stop offset="0%" stopColor="#F5B82E" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#F5B82E" stopOpacity="0" />
              </radialGradient>
            </defs>
            <rect width="600" height="180" fill="url(#dashGoldGlow)" />
            <path d="M80 180 Q175 110 245 128 T385 68 T510 38 T600 72 L600 180 Z" fill="#F5B82E" fillOpacity="0.06" />
            <path d="M120 180 Q210 122 285 135 T425 78 T545 48 T600 84" stroke="url(#dashGoldRidge)" strokeWidth="1.2" />
            <path d="M160 180 Q245 136 315 144 T455 96 T565 68 T600 100" stroke="url(#dashGoldRidge)" strokeWidth="0.9" strokeOpacity="0.7" />
            <path d="M210 180 Q285 148 355 154 T490 118 T600 96" stroke="url(#dashGoldRidge)" strokeWidth="0.7" strokeOpacity="0.45" />
          </svg>

          <div className="relative z-10 max-w-[1320px] mx-auto flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              {activeTab === 'overview' ? (
                <>
                  <h1 className="text-2xl sm:text-[28px] font-semibold tracking-tight text-white leading-tight">
                    Welcome back, <span className="text-[#F5B82E]">{firstName}</span>
                  </h1>
                  <p className="mt-1 text-[13px] text-[#8E98A8] font-normal">
                    Here's your account overview and latest activity.
                  </p>
                </>
              ) : (
                <>
                  <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-white leading-tight">
                    {activeTab === 'wallet' && 'Wallet Overview'}
                    {activeTab === 'deposit' && 'Deposit Funds (OxaPay)'}
                    {activeTab === 'packages' && 'Your Active Packages'}
                    {activeTab === 'buy' && 'Add a Trading Package'}
                    {activeTab === 'team' && 'Team & Referral Network'}
                    {activeTab === 'kyc' && 'Profile & KYC Verification'}
                    {activeTab === 'withdraw' && 'Withdraw Funds'}
                    {activeTab === 'transactions' && 'Transactions & Activity Ledger'}
                  </h1>
                  <p className="mt-1 text-[13px] text-[#8E98A8] font-normal">
                    {activeTab === 'wallet' && 'Complete summary of your available balance, total deposits, withdrawals, earnings, and wallet history.'}
                    {activeTab === 'deposit' && 'Fund your wallet securely via OxaPay and track live deposit confirmations.'}
                    {activeTab === 'packages' && 'Monitor your active plans, daily ROI credits, and cap progress.'}
                    {activeTab === 'buy' && 'Choose an arbitrage plan with automated daily 04:00 AM UTC payouts.'}
                    {activeTab === 'team' && 'Track your direct partners, referral network, and bonus history.'}
                    {activeTab === 'kyc' && 'Manage your identity verification and account profile details.'}
                    {activeTab === 'withdraw' && 'Request a USDT (BEP20) withdrawal directly to your wallet.'}
                    {activeTab === 'transactions' && 'Complete chronological ledger of deposits, ROI credits, bonuses, and withdrawals.'}
                  </p>
                </>
              )}
            </div>

            <div className="sm:text-right shrink-0">
              <div className="text-xs text-[#8E98A8] font-normal">{formattedHeaderDate}</div>
              <div className="text-xs font-medium text-white/90 mt-0.5 tabular-nums">{formattedHeaderTime}</div>
            </div>
          </div>
        </div>

        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6">
        {/* TAB 1: OVERVIEW (Clean Minimalist Obsidian & Gold Reference Layout) */}
        {activeTab === 'overview' && (
          <div className="space-y-5">
            {/* SLEEK FULL-WIDTH PROFILE / KYC STATUS BAR */}
            <div className="rounded-xl border border-white/[0.08] bg-[#0F1318] px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-[#F5B82E]/30 bg-[#F5B82E]/10 text-[#F5B82E]">
                  <UserCheck size={18} strokeWidth={1.75} />
                </div>
                <div className="min-w-0">
                  <div className="text-[14px] font-semibold text-white">
                    {kycData.status === 'APPROVED' ? 'Account verified' : 'Complete your profile'}
                  </div>
                  <div className="text-xs text-[#8E98A8] mt-0.5 truncate">
                    {kycData.status === 'APPROVED'
                      ? `Identity verified (${formatUserId({ id: userProfileId, email: userEmail, referral_code: userRefCode })}) • All wallet & withdrawal features active.`
                      : `Verify your identity (KYC: ${kycData.status || 'UNVERIFIED'}) or update your profile photo • ID: ${formatUserId({ id: userProfileId, email: userEmail, referral_code: userRefCode })}.`}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setActiveTab('kyc')}
                className="shrink-0 inline-flex items-center justify-center gap-2 rounded-lg border border-[#F5B82E]/40 bg-[#F5B82E]/[0.06] px-4 py-2 text-xs font-medium text-[#F5B82E] hover:bg-[#F5B82E]/15 transition-colors"
              >
                <span>{kycData.status === 'APPROVED' ? 'View profile' : 'Complete profile'}</span>
                <ArrowRight size={13} />
              </button>
            </div>

            {/* TOP 4 METRIC KPI CARDS (Exact 4-Card Row Reference Design) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {/* 1. Total Investment */}
              <button
                type="button"
                onClick={() => setActiveTab('packages')}
                className="group text-left rounded-xl border border-white/[0.08] bg-[#0F1318] p-5 hover:border-white/[0.16] transition-all"
              >
                <div className="flex items-center justify-between">
                  <div className="grid h-9 w-9 place-items-center rounded-lg border border-[#F5B82E]/35 bg-[#F5B82E]/10 text-[#F5B82E]">
                    <Layers size={17} strokeWidth={1.75} />
                  </div>
                  <ArrowRight size={15} className="text-white/25 group-hover:text-white/70 group-hover:translate-x-0.5 transition-all" />
                </div>
                <div className="mt-5 text-[13px] text-[#8E98A8] font-normal">Total Investment</div>
                <div className="mt-1.5 flex items-baseline gap-1.5">
                  <span className="text-[24px] sm:text-[26px] font-semibold text-white tracking-tight tabular-nums leading-none">
                    {totalInvested.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                  <span className="text-xs text-[#6E7A8A] font-normal">USDT</span>
                </div>
                <div className="mt-3 text-xs text-[#6E7A8A]">
                  {activePackagesCount} active packages
                </div>
              </button>

              {/* 2. Wallet Balance */}
              <button
                type="button"
                onClick={() => setActiveTab('wallet')}
                className="group text-left rounded-xl border border-white/[0.08] bg-[#0F1318] p-5 hover:border-white/[0.16] transition-all"
              >
                <div className="flex items-center justify-between">
                  <div className="grid h-9 w-9 place-items-center rounded-lg border border-[#38BDF8]/35 bg-[#38BDF8]/10 text-[#38BDF8]">
                    <Wallet size={17} strokeWidth={1.75} />
                  </div>
                  <ArrowRight size={15} className="text-white/25 group-hover:text-white/70 group-hover:translate-x-0.5 transition-all" />
                </div>
                <div className="mt-5 text-[13px] text-[#8E98A8] font-normal">Wallet Balance</div>
                <div className="mt-1.5 flex items-baseline gap-1.5">
                  <span className="text-[24px] sm:text-[26px] font-semibold text-white tracking-tight tabular-nums leading-none">
                    {(walletBalance || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                  <span className="text-xs text-[#6E7A8A] font-normal">USDT</span>
                </div>
                <div className="mt-3 text-xs text-[#6E7A8A]">
                  Available to use
                </div>
              </button>

              {/* 3. Total Income */}
              <button
                type="button"
                onClick={() => setActiveTab('transactions')}
                className="group text-left rounded-xl border border-white/[0.08] bg-[#0F1318] p-5 hover:border-white/[0.16] transition-all"
              >
                <div className="flex items-center justify-between">
                  <div className="grid h-9 w-9 place-items-center rounded-lg border border-[#10B981]/35 bg-[#10B981]/10 text-[#10B981]">
                    <TrendingUp size={17} strokeWidth={1.75} />
                  </div>
                  <ArrowRight size={15} className="text-white/25 group-hover:text-white/70 group-hover:translate-x-0.5 transition-all" />
                </div>
                <div className="mt-5 text-[13px] text-[#8E98A8] font-normal">Total Income</div>
                <div className="mt-1.5 flex items-baseline gap-1.5">
                  <span className="text-[24px] sm:text-[26px] font-semibold text-white tracking-tight tabular-nums leading-none">
                    {totalLifetimeIncome.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                  <span className="text-xs text-[#6E7A8A] font-normal">USDT</span>
                </div>
                <div className="mt-3 text-xs text-[#6E7A8A]">
                  Lifetime account income
                </div>
              </button>

              {/* 4. Team Members */}
              <button
                type="button"
                onClick={() => setActiveTab('team')}
                className="group text-left rounded-xl border border-white/[0.08] bg-[#0F1318] p-5 hover:border-white/[0.16] transition-all"
              >
                <div className="flex items-center justify-between">
                  <div className="grid h-9 w-9 place-items-center rounded-lg border border-[#A855F7]/35 bg-[#A855F7]/10 text-[#A855F7]">
                    <Users size={17} strokeWidth={1.75} />
                  </div>
                  <ArrowRight size={15} className="text-white/25 group-hover:text-white/70 group-hover:translate-x-0.5 transition-all" />
                </div>
                <div className="mt-5 text-[13px] text-[#8E98A8] font-normal">Team Members</div>
                <div className="mt-1.5 flex items-baseline gap-1.5">
                  <span className="text-[24px] sm:text-[26px] font-semibold text-white tracking-tight tabular-nums leading-none">
                    {teamHierarchy.length}
                  </span>
                  <span className="text-xs text-[#6E7A8A] font-normal">members</span>
                </div>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <span className="text-xs text-[#6E7A8A] truncate">
                    {directTeam.length} direct partners
                  </span>
                  <span className="rounded-md border border-white/[0.1] bg-white/[0.03] px-2 py-0.5 text-[10px] font-medium text-[#9AA6B8]">
                    {userRankLabel}
                  </span>
                </div>
              </button>
            </div>

            {/* BOTTOM 3-COLUMN BENTO GRID: Your Packages | Account Allocation | Quick Actions */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
              {/* CARD 1: YOUR PACKAGES */}
              <div className="rounded-xl border border-white/[0.08] bg-[#0F1318] p-5 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-[15px] font-semibold text-white">Your Packages</h2>
                    <span className="rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[11px] text-[#8E98A8] tabular-nums">
                      {pkgsList.length} loaded
                    </span>
                  </div>

                  {featuredPkg ? (() => {
                    const fAmount = Number(featuredPkg.amount || 0);
                    const fEarned = Number(featuredPkg.earnedRoi || 0);
                    const fCap = Number(featuredPkg.totalRoiCap || fAmount * 1.75 || 1);
                    const fPct = fEarned > 0 ? Math.min(100, Math.max(2, Number(((fEarned / fCap) * 100).toFixed(1)))) : 0;
                    const fDaily = getDailyRoiAmountForPackage(featuredPkg);
                    return (
                      <div className="rounded-xl border border-white/[0.07] bg-[#13181E] p-4 space-y-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-[#F5B82E]/30 bg-[#F5B82E]/10 text-[#F5B82E]">
                              <Package size={18} strokeWidth={1.75} />
                            </div>
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-white truncate">{featuredPkg.name}</div>
                              <div className="text-[11px] font-medium text-[#C5CEDB] truncate">#{featuredPkg.id}</div>
                              <div className="text-[11px] text-[#6E7A8A] mt-0.5">
                                Started on {featuredPkg.purchaseDate || 'Recent'}
                              </div>
                            </div>
                          </div>

                          <span className="shrink-0 rounded-full border border-[#10B981]/35 bg-[#10B981]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#10B981]">
                            {featuredPkg.status === 'COMPLETED' ? 'Completed' : 'Active'}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <div className="rounded-lg border border-white/[0.06] bg-[#0F1318] p-3">
                            <div className="text-[11px] text-[#6E7A8A]">Amount</div>
                            <div className="mt-1 text-sm font-semibold text-white tabular-nums">
                              {fAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT
                            </div>
                          </div>
                          <div className="rounded-lg border border-white/[0.06] bg-[#0F1318] p-3">
                            <div className="text-[11px] text-[#6E7A8A]">Daily ROI</div>
                            <div className="mt-1 text-sm font-semibold text-[#F5B82E] tabular-nums">
                              ${fDaily.toFixed(2)}/day
                            </div>
                          </div>
                        </div>

                        {/* Thin Progress Bar + Active / Closed Counts */}
                        <div className="space-y-2.5 pt-1">
                          <div className="h-1.5 w-full rounded-full bg-white/[0.07] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#10B981] to-[#34D399] transition-all duration-500"
                              style={{ width: `${fPct}%` }}
                            />
                          </div>
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="inline-flex items-center gap-1.5 text-[#C5CEDB]">
                              <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                              {activePackagesCount} Active
                            </span>
                            <span className="text-[#6E7A8A]">{completedPackagesCount} Closed</span>
                          </div>
                        </div>
                      </div>
                    );
                  })() : (
                    <div className="rounded-xl border border-white/[0.07] bg-[#13181E] p-6 text-center space-y-2">
                      <div className="mx-auto grid h-10 w-10 place-items-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-[#8E98A8]">
                        <Package size={18} />
                      </div>
                      <div className="text-sm font-medium text-white">No active packages yet</div>
                      <p className="text-xs text-[#6E7A8A]">
                        Select a plan to start receiving automated daily ROI credits.
                      </p>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setActiveTab(pkgsList.length > 0 ? 'packages' : 'buy')}
                  className="mt-4 w-full inline-flex items-center justify-center gap-2 rounded-lg border border-[#F5B82E]/35 bg-[#F5B82E]/[0.05] py-2.5 text-xs font-medium text-[#F5B82E] hover:bg-[#F5B82E]/15 transition-colors"
                >
                  <span>{pkgsList.length > 0 ? 'View all packages' : 'Explore packages'}</span>
                  <ArrowRight size={13} />
                </button>
              </div>

              {/* CARD 2: ACCOUNT ALLOCATION (Exact Total Return Cap Breakdown: Daily ROI + Direct Income + Remaining) */}
              <div className="rounded-xl border border-white/[0.08] bg-[#0F1318] p-5 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[15px] font-semibold text-white">Account Allocation</h2>
                  <span className="rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[11px] text-[#8E98A8] tabular-nums">
                    {capReceivedPct.toFixed(1)}% earned
                  </span>
                </div>

                <div className="my-4 flex items-center justify-center">
                  <div className="relative h-44 w-44">
                    <svg className="h-full w-full -rotate-90" viewBox="0 0 160 160">
                      {/* Base Track */}
                      <circle
                        cx="80"
                        cy="80"
                        r={donutRadius}
                        fill="none"
                        stroke="rgba(255,255,255,0.07)"
                        strokeWidth="15"
                      />
                      {/* Remaining Return Cap Segment (Clean Blue) */}
                      {remainingDashLen > 0 && (
                        <circle
                          cx="80"
                          cy="80"
                          r={donutRadius}
                          fill="none"
                          stroke="#2D9CDB"
                          strokeWidth="15"
                          strokeDasharray={`${remainingDashLen} ${donutCircumference}`}
                          strokeDashoffset={-(roiDashLen + directDashLen)}
                          strokeLinecap="butt"
                        />
                      )}
                      {/* Direct Income Received Segment (Warm Gold) */}
                      {directDashLen > 0 && (
                        <circle
                          cx="80"
                          cy="80"
                          r={donutRadius}
                          fill="none"
                          stroke="#F5B82E"
                          strokeWidth="15"
                          strokeDasharray={`${directDashLen} ${donutCircumference}`}
                          strokeDashoffset={-roiDashLen}
                          strokeLinecap="butt"
                        />
                      )}
                      {/* Daily ROI Received Segment (Emerald Green) */}
                      {roiDashLen > 0 && (
                        <circle
                          cx="80"
                          cy="80"
                          r={donutRadius}
                          fill="none"
                          stroke="#10B981"
                          strokeWidth="15"
                          strokeDasharray={`${roiDashLen} ${donutCircumference}`}
                          strokeDashoffset={0}
                          strokeLinecap="butt"
                        />
                      )}
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3">
                      <span className="text-xl font-semibold text-white tabular-nums tracking-tight">
                        {totalReturnCap.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                      <span className="text-[11px] text-[#6E7A8A] mt-0.5">Total Return (USDT)</span>
                    </div>
                  </div>
                </div>

                <div className="space-y-2 pt-3 border-t border-white/[0.06] text-xs">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-2 text-[#8E98A8]">
                      <span className="h-2 w-2 rounded-full bg-[#10B981]" />
                      Daily ROI Received
                    </span>
                    <span className="font-medium text-white tabular-nums">
                      {capRoiReceived.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-2 text-[#8E98A8]">
                      <span className="h-2 w-2 rounded-full bg-[#F5B82E]" />
                      Direct Income
                    </span>
                    <span className="font-medium text-white tabular-nums">
                      {capDirectReceived.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-2 text-[#8E98A8]">
                      <span className="h-2 w-2 rounded-full bg-[#2D9CDB]" />
                      Remaining Cap
                    </span>
                    <span className="font-medium text-white tabular-nums">
                      {totalRemainingCap.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-2 mt-1 border-t border-white/[0.06]">
                    <span className="text-[#8E98A8]">Total Received</span>
                    <span className="font-semibold text-[#F5B82E] tabular-nums">
                      {capReceivedTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / {totalReturnCap.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT
                    </span>
                  </div>
                </div>
              </div>

              {/* CARD 3: QUICK ACTIONS (Exact 2x2 Clean Tile Grid) */}
              <div className="rounded-xl border border-white/[0.08] bg-[#0F1318] p-5 flex flex-col justify-between">
                <h2 className="text-[15px] font-semibold text-white mb-4">Quick Actions</h2>

                <div className="grid grid-cols-2 gap-3 flex-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('deposit')}
                    className="group rounded-xl border border-white/[0.07] bg-[#13181E] p-4 text-left hover:border-white/[0.18] hover:bg-[#171D25] transition-all flex flex-col justify-between"
                  >
                    <div className="grid h-9 w-9 place-items-center rounded-lg border border-[#10B981]/35 bg-[#10B981]/10 text-[#10B981]">
                      <ArrowDown size={16} strokeWidth={1.75} />
                    </div>
                    <div className="mt-4">
                      <div className="text-[13px] font-medium text-white">Deposit</div>
                      <div className="text-[11px] text-[#6E7A8A] mt-0.5">Deposit via OxaPay</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('withdraw')}
                    className="group rounded-xl border border-white/[0.07] bg-[#13181E] p-4 text-left hover:border-white/[0.18] hover:bg-[#171D25] transition-all flex flex-col justify-between"
                  >
                    <div className="grid h-9 w-9 place-items-center rounded-lg border border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#F59E0B]">
                      <ArrowUp size={16} strokeWidth={1.75} />
                    </div>
                    <div className="mt-4">
                      <div className="text-[13px] font-medium text-white">Withdraw</div>
                      <div className="text-[11px] text-[#6E7A8A] mt-0.5">Review a withdrawal</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('buy')}
                    className="group rounded-xl border border-white/[0.07] bg-[#13181E] p-4 text-left hover:border-white/[0.18] hover:bg-[#171D25] transition-all flex flex-col justify-between"
                  >
                    <div className="grid h-9 w-9 place-items-center rounded-lg border border-[#38BDF8]/35 bg-[#38BDF8]/10 text-[#38BDF8]">
                      <Layers size={16} strokeWidth={1.75} />
                    </div>
                    <div className="mt-4">
                      <div className="text-[13px] font-medium text-white">Add a package</div>
                      <div className="text-[11px] text-[#6E7A8A] mt-0.5">Explore your options</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('transactions')}
                    className="group rounded-xl border border-white/[0.07] bg-[#13181E] p-4 text-left hover:border-white/[0.18] hover:bg-[#171D25] transition-all flex flex-col justify-between"
                  >
                    <div className="grid h-9 w-9 place-items-center rounded-lg border border-[#F5B82E]/35 bg-[#F5B82E]/10 text-[#F5B82E]">
                      <FileText size={16} strokeWidth={1.75} />
                    </div>
                    <div className="mt-4">
                      <div className="text-[13px] font-medium text-white">Reports</div>
                      <div className="text-[11px] text-[#6E7A8A] mt-0.5">View your performance</div>
                    </div>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB: WALLET OVERVIEW (Complete Financial Summary, Deposits, Withdrawals, Earnings & History) */}
        {activeTab === 'wallet' && (
          <div className="space-y-5">
            {/* HERO CURRENT WALLET BALANCE CARD */}
            <div className="rounded-xl border border-white/[0.08] bg-[#0F1318] p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 text-xs text-[#8E98A8]">
                  <span className="h-2 w-2 rounded-full bg-[#20B26C]" />
                  Current Available Wallet Balance
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl sm:text-4xl font-semibold text-white tracking-tight tabular-nums">
                    {(walletBalance || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                  <span className="text-sm font-medium text-[#F7A600]">USDT</span>
                </div>
                <p className="text-xs text-[#6E7A8A]">
                  Ready to activate trading packages or withdraw to your BEP20 wallet.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('deposit')}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#F7A600] hover:bg-[#FFB800] px-4 py-2.5 text-xs font-semibold text-[#0D0E10] transition-colors"
                >
                  <ArrowDownRight size={15} />
                  Deposit via OxaPay
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('withdraw')}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/[0.12] bg-[#13181E] hover:border-[#F7A600]/50 px-4 py-2.5 text-xs font-semibold text-white transition-colors"
                >
                  <ArrowUpRight size={15} className="text-[#F7A600]" />
                  Withdraw Funds
                </button>
                <button
                  type="button"
                  onClick={() => loadOxaPayDepositHistory()}
                  disabled={loadingDeposits}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.06] px-3 py-2.5 text-xs font-medium text-[#8E98A8] hover:text-white transition-colors"
                >
                  <RefreshCw size={13} className={loadingDeposits ? 'animate-spin text-[#F7A600]' : 'text-[#F7A600]'} />
                  Sync
                </button>
              </div>
            </div>

            {/* 4 CORE WALLET METRIC CARDS */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {/* Total Deposited */}
              <button
                type="button"
                onClick={() => setActiveTab('deposit')}
                className="group text-left rounded-xl border border-white/[0.08] bg-[#0F1318] p-5 hover:border-white/[0.16] transition-all"
              >
                <div className="flex items-center justify-between">
                  <div className="grid h-9 w-9 place-items-center rounded-lg border border-[#10B981]/35 bg-[#10B981]/10 text-[#10B981]">
                    <ArrowDown size={17} strokeWidth={1.75} />
                  </div>
                  <ArrowRight size={15} className="text-white/25 group-hover:text-white/70 transition-all" />
                </div>
                <div className="mt-4 text-[13px] text-[#8E98A8]">Total Deposited</div>
                <div className="mt-1.5 flex items-baseline gap-1.5">
                  <span className="text-2xl font-semibold text-white tabular-nums tracking-tight">
                    {walletTotalDeposited.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                  <span className="text-xs text-[#6E7A8A]">USDT</span>
                </div>
                <div className="mt-2.5 text-xs text-[#6E7A8A]">
                  {walletDepositCount} confirmed{pendingOxaDeposits.length > 0 ? ` · ${pendingOxaDeposits.length} pending ($${pendingDepositAmount.toFixed(2)})` : ''}
                </div>
              </button>

              {/* Total Withdrawn */}
              <button
                type="button"
                onClick={() => setActiveTab('withdraw')}
                className="group text-left rounded-xl border border-white/[0.08] bg-[#0F1318] p-5 hover:border-white/[0.16] transition-all"
              >
                <div className="flex items-center justify-between">
                  <div className="grid h-9 w-9 place-items-center rounded-lg border border-[#F6465D]/35 bg-[#F6465D]/10 text-[#F6465D]">
                    <ArrowUp size={17} strokeWidth={1.75} />
                  </div>
                  <ArrowRight size={15} className="text-white/25 group-hover:text-white/70 transition-all" />
                </div>
                <div className="mt-4 text-[13px] text-[#8E98A8]">Total Withdrawn</div>
                <div className="mt-1.5 flex items-baseline gap-1.5">
                  <span className="text-2xl font-semibold text-white tabular-nums tracking-tight">
                    {walletTotalWithdrawn.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                  <span className="text-xs text-[#6E7A8A]">USDT</span>
                </div>
                <div className="mt-2.5 text-xs text-[#6E7A8A]">
                  {completedWithdrawTxs.length} completed{walletPendingWithdrawn > 0 ? ` · $${walletPendingWithdrawn.toFixed(2)} pending` : ''}
                </div>
              </button>

              {/* Total Earnings Credited */}
              <div className="rounded-xl border border-white/[0.08] bg-[#0F1318] p-5">
                <div className="flex items-center justify-between">
                  <div className="grid h-9 w-9 place-items-center rounded-lg border border-[#F7A600]/35 bg-[#F7A600]/10 text-[#F7A600]">
                    <TrendingUp size={17} strokeWidth={1.75} />
                  </div>
                </div>
                <div className="mt-4 text-[13px] text-[#8E98A8]">Total Earnings Credited</div>
                <div className="mt-1.5 flex items-baseline gap-1.5">
                  <span className="text-2xl font-semibold text-white tabular-nums tracking-tight">
                    {totalLifetimeIncome.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                  <span className="text-xs text-[#6E7A8A]">USDT</span>
                </div>
                <div className="mt-2.5 text-xs text-[#6E7A8A] tabular-nums">
                  ROI ${capRoiReceived.toFixed(2)} · Direct ${capDirectReceived.toFixed(2)}
                </div>
              </div>

              {/* Packages Purchased */}
              <button
                type="button"
                onClick={() => setActiveTab('packages')}
                className="group text-left rounded-xl border border-white/[0.08] bg-[#0F1318] p-5 hover:border-white/[0.16] transition-all"
              >
                <div className="flex items-center justify-between">
                  <div className="grid h-9 w-9 place-items-center rounded-lg border border-[#38BDF8]/35 bg-[#38BDF8]/10 text-[#38BDF8]">
                    <Layers size={17} strokeWidth={1.75} />
                  </div>
                  <ArrowRight size={15} className="text-white/25 group-hover:text-white/70 transition-all" />
                </div>
                <div className="mt-4 text-[13px] text-[#8E98A8]">Packages Invested</div>
                <div className="mt-1.5 flex items-baseline gap-1.5">
                  <span className="text-2xl font-semibold text-white tabular-nums tracking-tight">
                    {totalInvested.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                  <span className="text-xs text-[#6E7A8A]">USDT</span>
                </div>
                <div className="mt-2.5 text-xs text-[#6E7A8A]">
                  {activePackagesCount} active · {completedPackagesCount} closed
                </div>
              </button>
            </div>

            {/* DETAILED WALLET BREAKDOWN GRID */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Left: Exact Wallet Inflow / Outflow Breakdown */}
              <div className="lg:col-span-5 rounded-xl border border-white/[0.08] bg-[#0F1318] p-5 space-y-3">
                <div className="flex items-center justify-between pb-3 border-b border-white/[0.06]">
                  <h2 className="text-[15px] font-semibold text-white">Wallet Balance Breakdown</h2>
                  <span className="text-[11px] text-[#6E7A8A]">Live Ledger</span>
                </div>

                <div className="space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[#8E98A8]">Total Deposits Credited</span>
                    <span className="font-medium text-[#20B26C] tabular-nums">
                      +{walletTotalDeposited.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#8E98A8]">Daily ROI Credited</span>
                    <span className="font-medium text-[#20B26C] tabular-nums">
                      +{capRoiReceived.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#8E98A8]">Direct Referral Income</span>
                    <span className="font-medium text-[#20B26C] tabular-nums">
                      +{capDirectReceived.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-white/[0.05]">
                    <span className="text-[#8E98A8]">Packages Activated</span>
                    <span className="font-medium text-[#F6465D] tabular-nums">
                      -{totalInvested.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#8E98A8]">Completed Withdrawals</span>
                    <span className="font-medium text-[#F6465D] tabular-nums">
                      -{walletTotalWithdrawn.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#8E98A8]">Pending Withdrawals ({pendingWithdrawTxs.length})</span>
                    <span className="font-medium text-[#F7A600] tabular-nums">
                      {walletPendingWithdrawn.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#8E98A8]">Pending Deposits ({pendingOxaDeposits.length})</span>
                    <span className="font-medium text-[#38BDF8] tabular-nums">
                      {pendingDepositAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-3 mt-1 border-t border-white/[0.08]">
                    <span className="text-[13px] font-semibold text-white">Current Available Balance</span>
                    <span className="text-[15px] font-semibold text-[#F7A600] tabular-nums">
                      {(walletBalance || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT
                    </span>
                  </div>
                </div>
              </div>

              {/* Right: Complete Wallet History with Filter Pills */}
              <div className="lg:col-span-7 rounded-xl border border-white/[0.08] bg-[#0F1318] p-5 flex flex-col justify-between space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-white/[0.06]">
                  <div>
                    <h2 className="text-[15px] font-semibold text-white">Wallet Transaction History</h2>
                    <p className="text-[11px] text-[#6E7A8A] mt-0.5">
                      Every deposit, withdrawal, ROI payout, direct income, and package purchase.
                    </p>
                  </div>
                  <span className="self-start sm:self-auto rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[11px] text-[#8E98A8] tabular-nums">
                    {walletFilteredTransactions.length} records
                  </span>
                </div>

                {/* Filter Pills */}
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: 'ALL', label: 'All' },
                    { id: 'DEPOSIT', label: 'Deposits' },
                    { id: 'WITHDRAWAL', label: 'Withdrawals' },
                    { id: 'DAILY_ROI', label: 'Daily ROI' },
                    { id: 'REFERRAL_BONUS', label: 'Direct Income' },
                    { id: 'PACKAGE_PURCHASE', label: 'Packages' },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setWalletHistoryFilter(f.id as any)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        walletHistoryFilter === f.id
                          ? 'border-[#F7A600]/60 bg-[#F7A600]/15 text-[#F7A600]'
                          : 'border-white/[0.07] bg-[#13181E] text-[#8E98A8] hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {/* Transactions List */}
                <div className="overflow-x-auto max-h-[360px] overflow-y-auto">
                  {walletFilteredTransactions.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-white/[0.08] bg-[#13181E]/60 py-10 px-4 text-center">
                      <p className="text-sm font-medium text-white">No wallet transactions in this category yet</p>
                      <p className="text-xs text-[#6E7A8A] mt-1">
                        Make a deposit via OxaPay or activate a package to see live wallet activity here.
                      </p>
                    </div>
                  ) : (
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-white/[0.06] text-[10px] uppercase tracking-wider text-[#6E7A8A]">
                          <th className="py-2.5 pr-3 font-medium">Date (UTC)</th>
                          <th className="py-2.5 px-3 font-medium">Activity</th>
                          <th className="py-2.5 px-3 font-medium text-right">Amount</th>
                          <th className="py-2.5 pl-3 font-medium text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.05]">
                        {walletFilteredTransactions.map((tx) => (
                          <tr key={tx.id} className="hover:bg-white/[0.02] transition-colors">
                            <td className="py-3 pr-3 text-[#8E98A8] whitespace-nowrap tabular-nums">{tx.date}</td>
                            <td className="py-3 px-3">
                              <div className="font-medium text-white">{tx.title || tx.type}</div>
                              {tx.txHash && (
                                <div className="text-[10px] text-[#6E7A8A] font-mono truncate max-w-[180px]">
                                  TX: {tx.txHash}
                                </div>
                              )}
                            </td>
                            <td
                              className={`py-3 px-3 text-right font-semibold whitespace-nowrap tabular-nums ${
                                tx.status === 'LAPSED' || tx.status === 'FAILED'
                                  ? 'text-[#6E7A8A] line-through'
                                  : tx.amount >= 0
                                  ? 'text-[#20B26C]'
                                  : 'text-[#F6465D]'
                              }`}
                            >
                              {tx.amount >= 0 ? `+$${Math.abs(tx.amount).toFixed(2)}` : `-$${Math.abs(tx.amount).toFixed(2)}`}
                            </td>
                            <td className="py-3 pl-3 text-right whitespace-nowrap">
                              <span
                                className={`inline-flex rounded-md px-2 py-0.5 text-[10px] font-medium ${
                                  tx.status === 'COMPLETED'
                                    ? 'bg-[#10B981]/15 text-[#10B981]'
                                    : tx.status === 'PENDING'
                                    ? 'bg-[#F7A600]/15 text-[#F7A600]'
                                    : 'bg-[#F6465D]/15 text-[#F6465D]'
                                }`}
                              >
                                {tx.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB: DEPOSIT FUNDS PORTAL (OXAPAY HOSTED GATEWAY) */}
        {activeTab === 'deposit' && (
          <div className="mt-6 sm:mt-8 space-y-6 sm:space-y-8 max-w-6xl mx-auto font-sans">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-2 rounded-lg border border-[#F7A600]/40 bg-[#F7A600]/10 px-3 py-1 font-sans text-[11px] text-[#F7A600] font-bold mb-2">
                  <span className="h-2 w-2 rounded-full bg-[#20B26C] animate-pulse" /> OXAPAY AUTOMATED CRYPTO DEPOSIT GATEWAY
                </div>
                <h2 className="text-xl sm:text-3xl font-black text-foreground tracking-tight font-sans">
                  Deposit Funds via OxaPay (USDT)
                </h2>
                <p className="text-xs text-muted-foreground font-sans mt-1 max-w-2xl">
                  Enter your deposit amount in USD and complete payment securely on OxaPay checkout. Funds are settled in USDT and credited to your wallet automatically after server-side confirmation.
                </p>
              </div>
              <button
                type="button"
                onClick={() => loadOxaPayDepositHistory()}
                disabled={loadingDeposits}
                className="self-start sm:self-auto inline-flex items-center gap-1.5 rounded-lg border border-[#303136] bg-[#1C1D21] px-3.5 py-2 text-xs font-semibold text-white hover:border-[#F7A600]/60 transition-colors"
              >
                <RefreshCw size={13} className={loadingDeposits ? 'animate-spin text-[#F7A600]' : 'text-[#F7A600]'} />
                Refresh Status
              </button>
            </div>

            {depositNoticeMsg && (
              <div className="rounded-2xl border border-[#F7A600]/40 bg-[#F7A600]/10 p-4 text-xs sm:text-sm font-sans text-[#F7A600] flex items-start gap-3">
                <Clock size={18} className="shrink-0 mt-0.5" />
                <div>
                  <strong className="block font-bold text-white">Checkout Status Update</strong>
                  <span className="text-[#F7A600]/90">{depositNoticeMsg}</span>
                </div>
              </div>
            )}

            {depositAuthRequired && !depositErrorMsg && (
              <div className="rounded-2xl border border-[#F7A600]/45 bg-[#F7A600]/10 p-4 text-xs sm:text-sm font-sans text-[#F7A600] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck size={18} className="shrink-0 mt-0.5 text-[#F7A600]" />
                  <div>
                    <strong className="block font-bold text-white">One-Time Session Verification Required</strong>
                    <span className="text-[#F7A600]/90">
                      For secure OxaPay deposits, please sign in once with your email OTP to activate your encrypted server session.
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setLocation('/login')}
                  className="shrink-0 rounded-lg bg-[#F7A600] px-4 py-2 text-xs font-bold text-[#0D0E10] hover:bg-[#FFB800] transition-colors"
                >
                  Verify Session (Sign In)
                </button>
              </div>
            )}

            {depositErrorMsg && (
              <div className="rounded-2xl border border-[#F6465D]/40 bg-[#F6465D]/10 p-4 text-xs font-sans text-[#F6465D] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <AlertCircle size={18} className="shrink-0 mt-0.5" />
                  <span>{depositErrorMsg}</span>
                </div>
                {depositAuthRequired && (
                  <button
                    type="button"
                    onClick={() => setLocation('/login')}
                    className="shrink-0 rounded-lg bg-[#F7A600] px-4 py-2 text-xs font-bold text-[#0D0E10] hover:bg-[#FFB800] transition-colors"
                  >
                    Sign In to Verify Session
                  </button>
                )}
              </div>
            )}

            <div className="grid gap-6 lg:grid-cols-12 items-start">
              {/* Left Card: OxaPay Deposit Form */}
              <div className="lg:col-span-5 rounded-2xl border border-[#303136] bg-[#1C1D21] p-5 sm:p-7 shadow-xl space-y-5">
                <div className="flex items-center justify-between border-b border-[#303136] pb-4">
                  <span className="font-bold text-white text-sm flex items-center gap-2">
                    <Wallet size={17} className="text-[#F7A600]" /> New Crypto Deposit
                  </span>
                  <span className="rounded-full border border-[#20B26C]/40 bg-[#20B26C]/10 px-2.5 py-0.5 text-[10px] font-bold text-[#20B26C]">
                    USD → USDT
                  </span>
                </div>

                <form onSubmit={handleCreateOxaPayDeposit} className="space-y-5">
                  <div>
                    <label className="block text-[#A6A8B0] mb-2 text-xs font-bold">
                      Deposit Amount (USD) <span className="text-[#F6465D]">*</span>
                    </label>
                    <div className="relative">
                      <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[#F7A600] font-bold text-base">$</span>
                      <input
                        type="number"
                        step="0.01"
                        min="1"
                        max="100000"
                        required
                        value={depositAmountInput}
                        onChange={e => setDepositAmountInput(e.target.value)}
                        placeholder="e.g. 100"
                        className="w-full rounded-xl border border-[#303136] bg-[#17181C] pl-9 pr-16 py-3.5 text-white text-sm font-bold outline-none focus:border-[#F7A600]"
                      />
                      <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-bold text-[#92959F]">USD</span>
                    </div>

                    {/* Quick Amount Presets */}
                    <div className="mt-2.5 grid grid-cols-3 sm:grid-cols-6 gap-2">
                      {['10', '50', '100', '500', '1000', '5000'].map(amt => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setDepositAmountInput(amt)}
                          className={`rounded-lg border py-1.5 text-xs font-bold transition-all ${
                            depositAmountInput === amt
                              ? 'border-[#F7A600] bg-[#F7A600]/15 text-[#F7A600]'
                              : 'border-[#303136] bg-[#17181C] text-[#A6A8B0] hover:text-white'
                          }`}
                        >
                          ${amt}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Settlement & Security Summary */}
                  <div className="rounded-xl border border-[#303136] bg-[#17181C] p-4 space-y-2.5 text-xs">
                    <div className="flex justify-between text-[#A6A8B0]">
                      <span>Invoice Currency:</span>
                      <strong className="text-white">USD (Converted to USDT)</strong>
                    </div>
                    <div className="flex justify-between text-[#A6A8B0]">
                      <span>Payment Provider:</span>
                      <strong className="text-[#F7A600]">OxaPay Hosted Checkout</strong>
                    </div>
                    <div className="flex justify-between text-[#A6A8B0]">
                      <span>Wallet Credit Rule:</span>
                      <strong className="text-[#20B26C]">Automatic After Confirmation</strong>
                    </div>
                    <div className="flex justify-between border-t border-[#303136] pt-2.5 text-white font-bold">
                      <span>Requested Deposit:</span>
                      <strong className="text-[#F7A600] text-sm tabular-nums">
                        ${(Number(depositAmountInput) > 0 ? Number(depositAmountInput) : 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD
                      </strong>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isCreatingDeposit}
                    className="w-full rounded-xl bg-[#F7A600] hover:bg-[#FFB800] py-3.5 text-xs font-black uppercase tracking-wider text-[#0D0E10] shadow-[0_8px_24px_rgba(247,166,0,0.22)] transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {isCreatingDeposit ? (
                      <>
                        <RefreshCw size={15} className="animate-spin" /> Creating OxaPay Invoice...
                      </>
                    ) : (
                      <>
                        <ArrowDownRight size={16} /> Deposit via OxaPay Checkout <ExternalLink size={14} />
                      </>
                    )}
                  </button>

                  <p className="text-[11px] text-[#92959F] leading-relaxed">
                    You will be redirected to OxaPay&apos;s encrypted payment page to choose your preferred crypto &amp; network. Your Nexa Traders wallet balance is credited automatically only after on-chain confirmation.
                  </p>
                </form>
              </div>

              {/* Right Card: Live OxaPay Deposit History */}
              <div className="lg:col-span-7 rounded-2xl border border-[#303136] bg-[#1C1D21] p-5 sm:p-6 shadow-xl space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#303136] pb-4">
                  <div>
                    <h3 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                      <History size={17} className="text-[#F7A600]" /> Deposit History
                    </h3>
                    <p className="text-[11px] text-[#A6A8B0] mt-0.5">
                      Real-time OxaPay invoice statuses, blockchain TXIDs, fees, and net USDT credits.
                    </p>
                  </div>
                  <span className="rounded-full border border-[#303136] bg-[#17181C] px-3 py-1 text-[11px] font-bold text-[#A6A8B0]">
                    {oxapayDeposits.length} {oxapayDeposits.length === 1 ? 'Deposit' : 'Deposits'}
                  </span>
                </div>

                {oxapayDeposits.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#303136] bg-[#17181C]/60 py-12 px-4 text-center space-y-2">
                    <Wallet size={28} className="mx-auto text-[#92959F]" />
                    <p className="text-sm font-semibold text-white">No OxaPay deposits yet</p>
                    <p className="text-xs text-[#92959F] max-w-sm mx-auto">
                      Enter an amount on the left and click Deposit to generate your first OxaPay checkout invoice.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[680px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#303136] text-[10px] uppercase tracking-wider text-[#92959F]">
                          <th className="py-2.5 pr-3">Status</th>
                          <th className="py-2.5 pr-3">Date &amp; Time (UTC)</th>
                          <th className="py-2.5 pr-3">Network &amp; TXID</th>
                          <th className="py-2.5 pr-3 text-right">Gross</th>
                          <th className="py-2.5 pr-3 text-right">Fee</th>
                          <th className="py-2.5 pr-3 text-right">Net Credited</th>
                          <th className="py-2.5 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#303136]/60">
                        {oxapayDeposits.map((dep: any) => {
                          const st = String(dep.status || 'pending').toLowerCase();
                          const badgeClass =
                            st === 'confirmed'
                              ? 'border-[#20B26C]/45 bg-[#20B26C]/15 text-[#20B26C]'
                              : st === 'paying'
                              ? 'border-sky-400/45 bg-sky-500/15 text-sky-300'
                              : st === 'pending'
                              ? 'border-[#F7A600]/45 bg-[#F7A600]/15 text-[#F7A600]'
                              : st === 'expired'
                              ? 'border-white/20 bg-white/5 text-[#92959F]'
                              : 'border-[#F6465D]/45 bg-[#F6465D]/15 text-[#F6465D]';
                          const statusLabel =
                            st === 'confirmed'
                              ? 'Paid'
                              : st === 'paying'
                              ? 'Paying'
                              : st === 'pending'
                              ? 'Pending'
                              : st === 'expired'
                              ? 'Expired'
                              : st === 'underpaid'
                              ? 'Underpaid'
                              : 'Failed';
                          const canResume =
                            st === 'pending' &&
                            dep.payment_url &&
                            (!dep.expires_at || Date.parse(dep.expires_at) > Date.now());

                          return (
                            <tr key={dep.id || dep.order_id} className="hover:bg-white/[0.02] transition-colors">
                              <td className="py-3 pr-3 align-top">
                                <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${badgeClass}`}>
                                  {statusLabel}
                                </span>
                                <div className="mt-1 font-mono text-[10px] text-[#92959F]">{dep.order_id}</div>
                              </td>
                              <td className="py-3 pr-3 align-top text-[#A6A8B0] whitespace-nowrap">
                                <div className="font-medium text-white">{formatUtcDateTime(dep.confirmed_at || dep.created_at)}</div>
                                {dep.oxapay_track_id && (
                                  <div className="text-[10px] font-mono text-[#92959F]">Track: {dep.oxapay_track_id}</div>
                                )}
                              </td>
                              <td className="py-3 pr-3 align-top">
                                <div className="text-white font-semibold">{dep.network || dep.paid_currency || 'Awaiting selection'}</div>
                                {dep.tx_hash ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      try { navigator.clipboard.writeText(dep.tx_hash); } catch {}
                                      setCopiedTxHash(dep.tx_hash);
                                      setTimeout(() => setCopiedTxHash(null), 2000);
                                    }}
                                    className="mt-0.5 inline-flex items-center gap-1 font-mono text-[10px] text-[#F7A600] hover:underline"
                                    title={dep.tx_hash}
                                  >
                                    <span>{dep.tx_hash.length > 18 ? `${dep.tx_hash.slice(0, 10)}...${dep.tx_hash.slice(-6)}` : dep.tx_hash}</span>
                                    {copiedTxHash === dep.tx_hash ? <Check size={10} className="text-[#20B26C]" /> : <Copy size={10} />}
                                  </button>
                                ) : (
                                  <span className="text-[10px] text-[#92959F]">
                                    {dep.failure_reason || 'Pending blockchain TXID'}
                                  </span>
                                )}
                              </td>
                              <td className="py-3 pr-3 align-top text-right font-mono text-white tabular-nums">
                                ${Number(dep.amount || 0).toFixed(2)}
                              </td>
                              <td className="py-3 pr-3 align-top text-right font-mono text-[#A6A8B0] tabular-nums">
                                ${Number(dep.gateway_fee || 0).toFixed(2)}
                              </td>
                              <td className="py-3 pr-3 align-top text-right font-mono font-bold tabular-nums">
                                {st === 'confirmed' ? (
                                  <span className="text-[#20B26C]">+${Number(dep.net_amount || 0).toFixed(2)} USDT</span>
                                ) : (
                                  <span className="text-[#92959F]">$0.00</span>
                                )}
                              </td>
                              <td className="py-3 align-top text-right">
                                {canResume ? (
                                  <a
                                    href={dep.payment_url}
                                    className="inline-flex items-center gap-1 rounded-lg bg-[#F7A600] px-2.5 py-1 text-[10px] font-bold text-[#0D0E10] hover:bg-[#FFB800]"
                                  >
                                    Pay Now <ExternalLink size={10} />
                                  </a>
                                ) : (
                                  <span className="text-[10px] text-[#92959F]">—</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: MY PACKAGES */}
        {activeTab === 'packages' && (
          <div className="mt-8 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-2xl font-black text-foreground tracking-tight font-sans">
                  My Active Subscription Packages
                </h2>
                <p className="text-xs text-muted-foreground font-sans mt-1">
                  Individual tracking for all your purchased Quantitative Arbitrage plans.
                </p>
              </div>
              <div className="flex flex-wrap gap-2.5 self-start">
                <button
                  onClick={() => setActiveTab('buy')}
                  className="rounded-xl bg-primary px-5 py-2.5 font-sans text-xs font-bold text-primary-foreground hover:bg-[#FFB800] transition-all flex items-center gap-1.5"
                >
                  <Plus size={15} /> Buy New Package
                </button>
              </div>
            </div>

            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {(purchasedPackages || []).map(pkg => {
                const amount = Number(pkg?.amount || 0);
                const earned = Number(pkg?.earnedRoi || 0);
                const totalCap = Number(pkg?.totalRoiCap || 1);
                const remaining = pkg.status === 'COMPLETED' || earned >= totalCap ? 0 : Math.max(0, Number((totalCap - earned).toFixed(2)));
                const progressPct = Math.min(100, Math.round((earned / totalCap) * 100));
                const dailyAmt = getDailyRoiAmountForPackage(pkg);

                return (
                  <div
                    key={pkg.id}
                    className="group relative rounded-2xl border border-[#303136] bg-[#1C1D21] p-7 shadow-lg flex flex-col justify-between hover:border-[#F7A600]/50 transition-colors duration-200"
                  >
                    <div className="absolute top-0 inset-x-0 h-px bg-gradient-to-r from-transparent via-primary/50 to-transparent" />
                    <div>
                      <div className="flex items-start justify-between border-b border-[#303136] pb-4">
                        <div>
                          <span className="text-[10px] font-sans uppercase tracking-widest text-primary font-bold">{pkg.id}</span>
                          <h3 className="text-2xl font-black text-foreground font-sans">{pkg.name} Plan</h3>
                          {pkg.promoCodeUsed && (
                            <span className="inline-flex items-center gap-1.5 mt-1.5 rounded-full border border-accent/50 bg-accent/15 px-2.5 py-0.5 font-sans text-[9px] font-black uppercase text-accent tracking-wider shadow-sm">
                              🎁 {pkg.promoCodeUsed} (+5% EXTRA ROI)
                            </span>
                          )}
                        </div>
                        <span className="rounded-full border border-accent/40 bg-accent/10 px-3 py-1 font-sans text-[10px] font-bold text-accent uppercase">
                          ● {pkg.status}
                        </span>
                      </div>

                      <div className="mt-6 space-y-3 font-sans text-xs">
                        <div className="flex justify-between border-b border-white/5 pb-2">
                          <span className="text-muted-foreground">Investment Capital</span>
                          <strong className="text-foreground text-sm">${amount.toLocaleString()}.00</strong>
                        </div>
                        <div className="flex justify-between border-b border-white/5 pb-2">
                          <span className="text-muted-foreground">Daily ROI Rate</span>
                          <strong className="text-accent text-sm">+${dailyAmt.toFixed(2)} / Day</strong>
                        </div>
                        <div className="flex justify-between border-b border-white/5 pb-2">
                          <span className="text-muted-foreground">Total Earned ROI</span>
                          <strong className="text-primary text-sm">${earned.toLocaleString(undefined, { minimumFractionDigits: 2 })}</strong>
                        </div>
                        <div className="flex justify-between border-b border-white/5 pb-2">
                          <span className="text-muted-foreground">Remaining ROI Cap</span>
                          <strong className="text-foreground">${remaining.toLocaleString(undefined, { minimumFractionDigits: 2 })}</strong>
                        </div>
                        <div className="flex justify-between border-b border-white/5 pb-2">
                          <span className="text-muted-foreground">Purchase Date</span>
                          <span className="text-foreground">{pkg.purchaseDate}</span>
                        </div>
                      </div>

                      {/* Progress Bar */}
                      <div className="mt-6">
                        <div className="flex justify-between text-xs font-sans text-muted-foreground mb-1.5">
                          <span>Total Cap Progress (ROI + Referral)</span>
                          <span className="font-bold text-primary">{progressPct}%</span>
                        </div>
                        <div className="h-2.5 w-full rounded-full bg-white/10 overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-primary via-[#FFB800] to-accent transition-all duration-700"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="mt-8 flex flex-col gap-2.5">
                      <button
                        onClick={() => {
                          const planMatch = AVAILABLE_PLANS.find(p => p.name === pkg.name);
                          if (planMatch) {
                            setSelectedPlanForBuy(planMatch);
                            setCustomInvestAmount(pkg.amount);
                          }
                        }}
                        className="w-full rounded-xl border border-primary/50 bg-primary/10 py-3 font-sans text-xs font-bold text-primary hover:bg-primary/20 transition-all text-center"
                      >
                        Top-Up Plan
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 3: BUY PACKAGE (STORE) */}
        {activeTab === 'buy' && (
          <div className="mt-8 space-y-8">
            <div className="text-center max-w-3xl mx-auto">
              <h2 className="text-3xl font-black text-foreground tracking-tight font-sans">
                Select Your Arbitrage Package
              </h2>
              <p className="mt-2 text-sm text-muted-foreground font-sans">
                Activate high-yield quantitative AI trading strategies with automated daily ROI payouts directly to your wallet.
              </p>
            </div>

            {/* EXCLUSIVE PROMO CODE BANNER */}
            <div className="max-w-4xl mx-auto rounded-2xl border border-[#F7A600]/35 bg-[#1C1D21] p-5 shadow-lg flex flex-col sm:flex-row items-center justify-between gap-4 font-sans">
              <div className="flex items-center gap-3 text-left">
                <div className="rounded-2xl bg-primary/20 p-3 text-primary border border-primary/30 flex-shrink-0">
                  <Gift size={24} className="animate-bounce" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-black uppercase text-accent bg-accent/20 px-2 py-0.5 rounded-full border border-accent/40">
                      SPECIAL EVENT PROMO
                    </span>
                    <span className="text-[10px] text-muted-foreground font-bold">LIMITED TIME</span>
                  </div>
                  <h3 className="text-base font-black text-foreground mt-1">
                    Use Code <span className="text-primary tracking-wider underline">CRYPTOEXPODUBAI</span> for +5% Extra Total ROI!
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Get 5% higher profit cap on all packages (e.g. 75% ➔ 80%, 90% ➔ 95%, 100% ➔ 105%). Enter code in checkout box.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPromoCodeInput('CRYPTOEXPODUBAI');
                  setAppliedPromo('CRYPTOEXPODUBAI');
                  setPromoSuccessMsg('🎉 Code CRYPTOEXPODUBAI Applied! +5% Extra Total ROI unlocked!');
                  try { localStorage.setItem('nexa_promo_code', 'CRYPTOEXPODUBAI'); } catch(e){}
                }}
                className="rounded-2xl bg-[#F7A600] hover:bg-[#FFB800] px-5 py-3 font-sans text-xs font-black uppercase text-primary-foreground shadow-lg hover:scale-105 transition-all flex-shrink-0"
              >
                Apply Code Now 🎁
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6 items-stretch">
              {AVAILABLE_PLANS.map((plan) => {
                const isRise = Boolean(plan.popular);
                const isSupreme = Boolean(plan.supreme);

                return (
                  <div
                    key={plan.name}
                    className={`group relative flex flex-col justify-between overflow-hidden rounded-2xl p-6 sm:p-7 transition-all duration-300 font-sans ${
                      isRise
                        ? 'border border-[#F7A600]/80 bg-gradient-to-b from-[#1C1D21] via-[#17181C] to-[#0D0E10] shadow-[0_20px_50px_-28px_rgba(247,166,0,0.22)] hover:-translate-y-1 hover:border-[#FFB800]'
                        : isSupreme
                        ? 'border border-[#F7A600]/40 bg-gradient-to-b from-[#1C1D21] via-[#17181C] to-[#0D0E10] shadow-[0_18px_44px_-28px_rgba(247,166,0,0.16)] hover:-translate-y-1 hover:border-[#F7A600]/75'
                        : 'border border-[#303136] bg-gradient-to-b from-[#17181C] via-[#17181C] to-[#0D0E10] hover:-translate-y-1 hover:border-[#F7A600]/45 hover:from-[#1C1D21] hover:via-[#17181C] hover:to-[#0D0E10]'
                    }`}
                  >
                    {/* Subtle Top Specular Hairline */}
                    <div
                      className={`pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent ${
                        isRise ? 'via-[#FFB800]/75' : isSupreme ? 'via-[#F7A600]/45' : 'via-white/15'
                      } to-transparent`}
                    />

                    <div>
                      {/* Card Header: Square Gold Icon + Name & Subtitle */}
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
                            {plan.name === 'Spark' && <Zap size={19} strokeWidth={1.75} />}
                            {plan.name === 'Boost' && <Layers size={19} strokeWidth={1.75} />}
                            {plan.name === 'Pulse' && <Sparkles size={19} strokeWidth={1.75} />}
                            {plan.name === 'Rise' && <TrendingUp size={19} strokeWidth={1.75} />}
                            {plan.name === 'Titan' && <Gem size={19} strokeWidth={1.75} />}
                            {plan.name === 'Supreme' && <Crown size={19} strokeWidth={1.75} />}
                          </div>
                          <div>
                            <h3 className="text-[19px] font-semibold tracking-tight text-white/95 leading-snug">
                              {plan.name}
                            </h3>
                            <p className="mt-0.5 text-xs text-white/45 leading-snug">
                              {plan.tagline}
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
                            {plan.price.replace('$', '')}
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
                          <span className="font-medium text-[#F7A600] tabular-nums">{plan.dailyRoi}</span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-white/55">Monthly Rate</span>
                          <span className="font-medium text-[#F7A600] tabular-nums">{plan.monthlyRate}</span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-white/55">Total ROI</span>
                          <span className="font-medium text-[#F7A600] tabular-nums">{plan.totalRoi}</span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-white/55">Total return</span>
                          <span className="font-medium text-white/90 tabular-nums">{plan.totalReturn}</span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-white/55">Activity in your dashboard</span>
                          <Check size={14} className="text-[#F7A600]" />
                        </div>
                      </div>
                    </div>

                    <button
                      onClick={() => {
                        setSelectedPlanForBuy(plan);
                        setCustomInvestAmount(plan.min);
                        setPaymentMethod('WALLET');
                      }}
                      className={`mt-7 w-full rounded-xl py-3 px-4 text-[13px] font-semibold transition-all duration-200 flex items-center justify-center gap-2 ${
                        isRise
                          ? 'bg-[#F7A600] hover:bg-[#FFB800] text-[#0D0E10] shadow-[0_8px_24px_-6px_rgba(247,166,0,0.22)] hover:brightness-105'
                          : 'border border-white/[0.1] bg-white/[0.025] text-[#F7A600] hover:border-[#F7A600]/55 hover:bg-[#F7A600]/[0.09] hover:text-[#FFB800]'
                      }`}
                    >
                      <span>Choose {plan.name}</span>
                      <ArrowRight size={14} className="transition-transform duration-200 group-hover:translate-x-0.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 3.5: MY TEAM & REFERRAL HUB */}
        {activeTab === 'team' && (
          <div className="mt-8 space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-2xl font-black text-foreground tracking-tight font-sans flex items-center gap-2">
                  <Users className="text-primary" size={24} /> My Direct Referral Network
                </h2>
                <p className="text-xs text-muted-foreground font-sans mt-1">
                  Invite friends, track your direct referrals, and earn direct income on active package subscriptions.
                </p>
              </div>

              <button
                onClick={() => {
                  const url = `${window.location.origin}/register?ref=${userRefCode || 'NEXA7K42'}`;
                  if (navigator.share) {
                    navigator.share({ title: 'Nexa Traders', url }).catch(() => {});
                  } else {
                    navigator.clipboard.writeText(url);
                    setCopiedLink(true);
                    setTimeout(() => setCopiedLink(false), 2500);
                  }
                }}
                className="rounded-xl border border-primary/50 bg-primary/10 px-4 py-2.5 text-xs font-bold font-sans text-primary hover:bg-primary/20 transition-all flex items-center gap-2"
              >
                <Share2 size={16} /> Share Referral Link
              </button>
            </div>

            {/* REFERRAL CODE & REFERRAL LINK CARDS GRID */}
            <div className="grid gap-6 md:grid-cols-2">
              {/* Card 1: Referral Code */}
              <div className="rounded-3xl border border-[#303136] bg-gradient-to-b from-[#1C1D21] to-[#17181C] p-6 backdrop-blur-2xl shadow-xl relative overflow-hidden space-y-4">
                <div className="absolute top-0 right-0 h-24 w-24 bg-primary/10 blur-2xl pointer-events-none" />
                <div className="flex items-center justify-between">
                  <span className="text-xs font-sans text-muted-foreground uppercase tracking-wider">My Unique Referral Code</span>
                  <span className="rounded-full bg-primary/20 border border-primary/30 px-3 py-0.5 text-[10px] font-sans text-primary font-bold">PERMANENT</span>
                </div>
                <div className="flex items-center justify-between gap-3 bg-white/5 border border-[#303136] rounded-2xl p-4">
                  <span className="text-2xl font-black font-sans tracking-widest text-primary">
                    {userRefCode || 'NEXA7K42'}
                  </span>
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(userRefCode || 'NEXA7K42');
                      setCopiedCode(true);
                      setTimeout(() => setCopiedCode(false), 2500);
                    }}
                    className="rounded-xl bg-primary px-4 py-2 text-xs font-bold font-sans text-primary-foreground hover:bg-[#FFB800] transition-all flex items-center gap-1.5 shadow-md"
                  >
                    {copiedCode ? <Check size={14} /> : <Copy size={14} />}
                    {copiedCode ? 'Copied Code!' : 'Copy Code'}
                  </button>
                </div>
                <p className="text-[11px] text-muted-foreground font-sans">
                  Share this code with your friends during Sign Up to add them directly as your direct referral.
                </p>
              </div>

              {/* Card 2: Referral Link */}
              <div className="rounded-3xl border border-[#303136] bg-gradient-to-b from-[#1C1D21] to-[#17181C] p-6 backdrop-blur-2xl shadow-xl relative overflow-hidden space-y-4">
                <div className="absolute top-0 right-0 h-24 w-24 bg-accent/10 blur-2xl pointer-events-none" />
                <div className="flex items-center justify-between">
                  <span className="text-xs font-sans text-muted-foreground uppercase tracking-wider">My Unique Referral Link</span>
                  <span className="rounded-full bg-accent/20 border border-accent/30 px-3 py-0.5 text-[10px] font-sans text-accent font-bold">AUTO ATTRIBUTION</span>
                </div>
                <div className="flex items-center justify-between gap-2 bg-white/5 border border-[#303136] rounded-2xl p-2.5">
                  <input
                    type="text"
                    readOnly
                    value={`${window.location.origin}/register?ref=${userRefCode || 'NEXA7K42'}`}
                    className="w-full bg-transparent px-2 text-xs font-sans text-foreground outline-none truncate"
                  />
                  <button
                    onClick={() => {
                      const link = `${window.location.origin}/register?ref=${userRefCode || 'NEXA7K42'}`;
                      navigator.clipboard.writeText(link);
                      setCopiedLink(true);
                      setTimeout(() => setCopiedLink(false), 2500);
                    }}
                    className="rounded-xl bg-accent px-4 py-2 text-xs font-bold font-sans text-accent-foreground hover:opacity-90 transition-all flex items-center gap-1.5 shadow-md flex-shrink-0"
                  >
                    {copiedLink ? <Check size={14} /> : <Copy size={14} />}
                    {copiedLink ? 'Copied!' : 'Copy Link'}
                  </button>
                </div>
                <p className="text-[11px] text-muted-foreground font-sans">
                  Anyone registering through this link will automatically be connected as your permanent direct referral.
                </p>
              </div>
            </div>

            {/* MISSED REFERRAL INCOME WARNING BANNER (When Sponsor Has 0 Active Package Cap) */}
            {(() => {
              const activeCapAvailable = (purchasedPackages || [])
                .filter(p => p.status === 'ACTIVE')
                .reduce((acc, p) => acc + Math.max(0, Number(p.remainingRoi !== undefined ? p.remainingRoi : (Number(p.totalRoiCap) - Number(p.earnedRoi)))), 0);
              const hasActiveReferrals = directTeam.some(item => {
                const u = item.user || item;
                const inv = u.package_investment !== undefined ? Number(u.package_investment) : (Number(u.wallet_balance) || 0);
                return inv > 0;
              });

              if (activeCapAvailable === 0 && hasActiveReferrals) {
                return (
                  <div className="rounded-2xl border border-[#F7A600]/40 bg-[#1C1D21] p-6 shadow-lg flex flex-col sm:flex-row items-center justify-between gap-4 font-sans text-xs">
                    <div className="flex items-center gap-4">
                      <div className="grid h-12 w-12 flex-shrink-0 place-items-center rounded-2xl bg-[#F7A600]/20 text-[#F7A600] border border-[#F7A600]/40">
                        <AlertCircle size={24} className="animate-pulse" />
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <strong className="text-[#F7A600] text-sm font-sans font-bold uppercase tracking-wider">
                            ⚠️ You Missed Referral Income Because of Low/Zero Account Cap!
                          </strong>
                          <span className="rounded-full bg-[#F7A600]/20 text-[#F7A600] border border-[#F7A600]/40 px-2.5 py-0.5 text-[10px] font-bold">
                            INACTIVE ACCOUNT
                          </span>
                        </div>
                        <p className="text-muted-foreground text-xs font-sans">
                          Your direct referral(s) have active package subscriptions, but you don't have an active subscription package cap to receive direct referral commissions. Activate a package now so you don't miss future referral rewards!
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => setActiveTab('buy')}
                      className="w-full sm:w-auto flex-shrink-0 rounded-2xl bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-500 px-6 py-3.5 text-xs font-black font-sans uppercase text-black shadow-[0_0_20px_rgba(247,166,0,0.16)] hover:scale-105 transition-all flex items-center justify-center gap-2"
                    >
                      <Zap size={16} /> Activate Package Now
                    </button>
                  </div>
                );
              }
              return null;
            })()}

            {/* TEAM STATISTICS KPI CARDS */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 font-sans">
              <div className="rounded-2xl border border-[#303136] bg-[#17181C] p-5">
                <div className="text-xs text-muted-foreground uppercase">Direct Team Members</div>
                <div className="mt-2 text-3xl font-black text-foreground">{directTeam.length}</div>
                <div className="mt-1 text-[10px] text-primary">Direct Sponsored Referrals</div>
              </div>

              <div className="rounded-2xl border border-[#303136] bg-[#17181C] p-5">
                <div className="text-xs text-muted-foreground uppercase">Active Direct Investors</div>
                <div className="mt-2 text-3xl font-black text-primary">
                  {directTeam.filter(item => {
                    const u = item.user || item;
                    const inv = u.package_investment !== undefined ? Number(u.package_investment) : (Number(u.wallet_balance) || 0);
                    return inv > 0;
                  }).length}
                </div>
                <div className="mt-1 text-[10px] text-muted-foreground">Active Package Holders</div>
              </div>

              <div className="rounded-2xl border border-[#303136] bg-[#17181C] p-5">
                <div className="text-xs text-muted-foreground uppercase">Direct Sales Volume</div>
                <div className="mt-2 text-3xl font-black text-[#20B26C]">
                  $ {directTeam.reduce((sum, item) => {
                    const u = item.user || item;
                    const inv = u.package_investment !== undefined ? Number(u.package_investment) : (Number(u.wallet_balance) || 0);
                    return sum + inv;
                  }, 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                </div>
                <div className="mt-1 text-[10px] text-[#20B26C]/80">Total Package Investment</div>
              </div>

              <div className="rounded-2xl border border-[#303136] bg-[#17181C] p-5">
                <div className="text-xs text-muted-foreground uppercase">Direct Referral Commission</div>
                <div className="mt-2 text-3xl font-black text-accent">
                  $ {transactions
                    .filter(isReferralBonusTransaction)
                    .reduce((sum, tx) => sum + Math.abs(Number(tx.amount || 0)), 0)
                    .toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <div className="mt-1 text-[10px] text-accent/80">Direct Referral Bonus Earned</div>
              </div>
            </div>

            {/* TEAM SECTION CONTENTS: EMPTY STATE OR TEAM TABLE */}
            {directTeam.length === 0 ? (
              /* ATTRACTIVE EMPTY STATE CARD */
              <div className="rounded-3xl border border-[#303136] bg-[#17181C] p-8 sm:p-12 text-center space-y-6 max-w-2xl mx-auto shadow-2xl">
                <div className="mx-auto grid h-20 w-20 place-items-center rounded-3xl border border-primary/40 bg-primary/10 text-primary shadow-[0_0_30px_rgba(247,166,0,0.2)]">
                  <Users size={36} />
                </div>

                <div className="space-y-2">
                  <h3 className="text-xl font-bold font-sans text-foreground">You don't have any direct referrals yet.</h3>
                  <p className="text-xs font-sans text-muted-foreground max-w-md mx-auto">
                    Invite friends to join. Share your unique referral code or link to start earning direct referral rewards!
                  </p>
                </div>

                <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
                  <button
                    onClick={() => {
                      const link = `${window.location.origin}/register?ref=${userRefCode || 'NEXA7K42'}`;
                      navigator.clipboard.writeText(link);
                      setCopiedLink(true);
                      setTimeout(() => setCopiedLink(false), 2500);
                    }}
                    className="w-full sm:w-auto rounded-xl bg-primary px-6 py-3 text-xs font-bold font-sans text-primary-foreground hover:bg-[#FFB800] transition-all flex items-center justify-center gap-2 shadow-lg"
                  >
                    {copiedLink ? <Check size={16} /> : <Copy size={16} />}
                    {copiedLink ? 'Copied Referral Link!' : 'Copy Referral Link'}
                  </button>

                  <button
                    onClick={() => {
                      const url = `${window.location.origin}/register?ref=${userRefCode || 'NEXA7K42'}`;
                      if (navigator.share) {
                        navigator.share({ title: 'Join Nexa Traders', url }).catch(() => {});
                      } else {
                        navigator.clipboard.writeText(url);
                        setCopiedLink(true);
                        setTimeout(() => setCopiedLink(false), 2500);
                      }
                    }}
                    className="w-full sm:w-auto rounded-xl border border-[#303136] bg-white/5 px-6 py-3 text-xs font-bold font-sans text-foreground hover:bg-white/10 transition-all flex items-center justify-center gap-2"
                  >
                    <Share2 size={16} /> Invite Friends
                  </button>
                </div>
              </div>
            ) : (
              /* PREMIUM DIRECT TEAM MEMBERS TABLE */
              <div className="rounded-3xl border border-[#303136] bg-[#17181C] overflow-hidden shadow-2xl space-y-4">
                <div className="p-6 border-b border-[#303136] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h3 className="text-base font-bold font-sans text-foreground">My Direct Referred Members ({directTeam.length})</h3>
                    <p className="text-xs font-sans text-muted-foreground">Showing verified direct sponsored user accounts</p>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left font-sans text-xs">
                    <thead className="bg-white/5 border-b border-[#303136] text-muted-foreground uppercase text-[10px]">
                      <tr>
                        <th className="px-6 py-4">User</th>
                        <th className="px-6 py-4">Referral Code</th>
                        <th className="px-6 py-4">Registration Date</th>
                        <th className="px-6 py-4 text-center">Status</th>
                        <th className="px-6 py-4 text-right">Packages Purchased</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#303136]/60">
                      {directTeam.map((item, index) => {
                        const u = item.user || item;
                        const packageInv = Number(u.package_investment !== undefined ? u.package_investment : u.wallet_balance) || 0;
                        const hasDeposit = packageInv > 0;
                        const activeCapAvailable = (purchasedPackages || [])
                          .filter(p => p.status === 'ACTIVE')
                          .reduce((acc, p) => acc + Math.max(0, Number(p.remainingRoi !== undefined ? p.remainingRoi : (Number(p.totalRoiCap) - Number(p.earnedRoi)))), 0);

                        return (
                          <tr key={u.id || u.email || index} className="hover:bg-white/[0.03] transition-colors">
                            <td className="px-6 py-4">
                              <div className="flex items-center gap-3">
                                <div className="grid h-8 w-8 place-items-center rounded-lg bg-primary/10 border border-primary/30 font-bold text-primary">
                                  {(u.full_name || u.email || 'U').charAt(0).toUpperCase()}
                                </div>
                                <div>
                                  <div className="font-bold text-foreground font-sans">{u.full_name || 'User'}</div>
                                  <div className="text-[11px] text-muted-foreground">{u.email}</div>
                                </div>
                              </div>
                            </td>

                            <td className="px-6 py-4 font-bold text-primary">
                              {u.referral_code || `NT${10020 + index}`}
                            </td>

                            <td className="px-6 py-4 text-muted-foreground">
                              {u.created_at ? u.created_at.substring(0, 10) : '2026-09-02'}
                            </td>

                            <td className="px-6 py-4 text-center">
                              <div className="flex flex-col items-center gap-1">
                                <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                                  hasDeposit ? 'bg-[#20B26C]/20 text-[#20B26C] border border-[#20B26C]/30' : 'bg-[#F7A600]/20 text-[#F7A600] border border-[#F7A600]/30'
                                }`}>
                                  {hasDeposit ? 'Active Investor' : 'Registered'}
                                </span>
                                {hasDeposit && activeCapAvailable === 0 && (
                                  <span className="px-2.5 py-0.5 rounded-full text-[9px] font-bold bg-[#F7A600]/20 text-[#F7A600] border border-[#F7A600]/30 flex items-center gap-1">
                                    ⚠️ Missed Bonus (Low Cap)
                                  </span>
                                )}
                              </div>
                            </td>

                            <td className="px-6 py-4 text-right">
                              <div className="flex flex-col items-end gap-1">
                                <button
                                  onClick={() => handleOpenMemberPackages(u)}
                                  className="group inline-flex items-center gap-1.5 rounded-xl border border-[#20B26C]/30 bg-[#20B26C]/10 px-3 py-1.5 font-sans text-xs font-bold text-[#20B26C] hover:bg-[#20B26C]/20 hover:border-[#20B26C]/60 hover:shadow-[0_0_15px_rgba(32,178,108,0.2)] transition-all"
                                  title="Click to view detailed packages purchased by this member"
                                >
                                  <span>$ {packageInv.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT</span>
                                  <ExternalLink size={12} className="opacity-70 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all text-[#20B26C]" />
                                </button>
                                {hasDeposit && activeCapAvailable === 0 && (() => {
                                  const memberPkgs = Array.isArray(u.packages) ? u.packages : [];
                                  const missedEst = memberPkgs.length > 0
                                    ? memberPkgs.reduce((acc: number, p: any) => {
                                        const amt = Number(p?.amount || 0);
                                        return acc + amt * (amt < 1000 ? 0.07 : 0.10);
                                      }, 0)
                                    : packageInv * (packageInv < 1000 ? 0.07 : 0.10);
                                  return (
                                    <span className="text-[10px] text-[#F7A600] font-bold font-sans">
                                      ⚠️ Missed $ {missedEst.toFixed(2)} Bonus
                                    </span>
                                  );
                                })()}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* DIRECT REFERRAL BONUS HISTORY */}
            {(() => {
              const refBonusHistory = transactions.filter(isReferralBonusTransaction);
              const totalRefBonusEarned = refBonusHistory.reduce((s, t) => s + Math.abs(Number(t.amount || 0)), 0);
              return (
                <div className="rounded-3xl border border-[#20B26C]/25 bg-[#1C1D21] p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#303136] pb-3">
                    <div>
                      <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                        <Gift size={18} className="text-[#20B26C]" /> Direct Referral Bonus History
                      </h3>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Instant direct referral commissions credited to your wallet whenever referred members activate packages.
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#20B26C]/30 bg-[#20B26C]/10 px-3.5 py-2 text-right">
                      <span className="text-[10px] uppercase font-bold text-[#20B26C] block">Total Bonuses Received</span>
                      <strong className="text-sm font-black text-[#20B26C]">${totalRefBonusEarned.toFixed(2)} USDT</strong>
                    </div>
                  </div>

                  {refBonusHistory.length === 0 ? (
                    <div className="py-6 text-center text-xs text-muted-foreground">
                      No direct referral bonus payouts received yet. Share your referral link to start earning instant direct referral bonuses.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                      {refBonusHistory.map((tx) => (
                        <div key={tx.id} className="flex items-center justify-between rounded-xl border border-[#20B26C]/20 bg-[#20B26C]/5 p-3.5 text-xs">
                          <div>
                            <strong className="text-foreground block">{tx.title}</strong>
                            <span className="text-[10px] text-muted-foreground">{tx.date}</span>
                          </div>
                          <div className="text-right">
                            <strong className="text-[#20B26C] block">+${Math.abs(Number(tx.amount || 0)).toFixed(2)} USDT</strong>
                            <span className="text-[10px] text-accent font-bold uppercase">{tx.status}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* REFERRED MEMBER PACKAGES BREAKDOWN MODAL */}
            {selectedTeamMemberModal && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md animate-fadeIn">
                <div className="w-full max-w-2xl rounded-3xl border border-primary/40 bg-[#17181C] p-6 sm:p-8 shadow-2xl space-y-6 font-sans text-xs max-h-[90vh] overflow-y-auto">
                  {/* Modal Header */}
                  <div className="flex items-center justify-between border-b border-[#303136] pb-5">
                    <div className="flex items-center gap-3">
                      <div className="grid h-12 w-12 place-items-center rounded-2xl bg-primary/10 border border-primary/40 text-primary font-bold text-lg">
                        {(selectedTeamMemberModal.full_name || selectedTeamMemberModal.email || 'U').charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-lg font-bold text-foreground font-sans">
                            {selectedTeamMemberModal.full_name || 'Team Member'}
                          </h3>
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-primary/20 text-primary border border-primary/30">
                            {selectedTeamMemberModal.referral_code || 'MEMBER'}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {selectedTeamMemberModal.email}
                        </p>
                      </div>
                    </div>

                    <button
                      onClick={() => setSelectedTeamMemberModal(null)}
                      className="rounded-xl border border-[#303136] bg-white/5 p-2 text-muted-foreground hover:text-foreground hover:bg-white/10 transition-all"
                    >
                      <X size={18} />
                    </button>
                  </div>

                  {/* KPI Cards Banner */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-2xl border border-[#303136] bg-white/5 p-4">
                      <span className="text-[10px] text-muted-foreground uppercase block font-semibold">Total Packages Investment</span>
                      <span className="text-2xl font-black text-[#20B26C] mt-1 block">
                        $ {(Number(selectedTeamMemberModal.package_investment !== undefined ? selectedTeamMemberModal.package_investment : selectedTeamMemberModal.wallet_balance) || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                      </span>
                    </div>
                    <div className="rounded-2xl border border-[#303136] bg-white/5 p-4">
                      <span className="text-[10px] text-muted-foreground uppercase block font-semibold font-sans">Active Plans Count</span>
                      <span className="text-2xl font-black text-primary mt-1 block">
                        {memberPackagesList.length} {memberPackagesList.length === 1 ? 'Package' : 'Packages'}
                      </span>
                    </div>
                  </div>

                  {/* Package Breakdown List */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-2">
                        <Package size={15} className="text-primary" /> Purchased Packages Breakdown
                      </h4>
                      <span className="text-[11px] text-muted-foreground">Detailed Purchase History</span>
                    </div>

                    {loadingMemberPackages ? (
                      <div className="rounded-2xl border border-[#303136] bg-white/5 p-8 text-center text-muted-foreground flex items-center justify-center gap-2 font-sans">
                        <RefreshCw size={16} className="animate-spin text-primary" /> Loading package details...
                      </div>
                    ) : memberPackagesList.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-[#303136] bg-white/5 p-8 text-center text-muted-foreground space-y-2">
                        <Package size={32} className="mx-auto text-muted-foreground/40" />
                        <p className="font-bold text-foreground">No active packages purchased yet</p>
                        <p className="text-[11px]">This team member has registered but has not bought any packages yet.</p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {memberPackagesList.map((pkg, idx) => (
                          <div
                            key={pkg.id || idx}
                            className="rounded-2xl border border-[#303136] bg-[#17181C] p-4 sm:p-5 hover:border-primary/40 transition-all space-y-3 shadow-lg"
                          >
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/5 pb-3">
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-sm text-foreground font-sans">{pkg.name || 'Trading Package'}</span>
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#20B26C]/20 text-[#20B26C] border border-[#20B26C]/30">
                                    {pkg.status || 'ACTIVE'}
                                  </span>
                                </div>
                                <span className="text-[11px] text-muted-foreground font-sans mt-0.5 block">
                                  Package ID: {pkg.id}
                                </span>
                              </div>

                              <div className="text-right">
                                <span className="text-lg font-black text-[#20B26C] font-sans">
                                  $ {(Number(pkg.amount) || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                                </span>
                              </div>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-1 text-[11px]">
                              <div>
                                <span className="text-muted-foreground block text-[10px] uppercase font-semibold">Purchase Date</span>
                                <span className="font-bold text-foreground flex items-center gap-1 mt-0.5">
                                  <Calendar size={12} className="text-primary" /> {pkg.purchaseDate || pkg.created_at?.substring(0, 10) || '2026-09-03'}
                                </span>
                              </div>

                              <div>
                                <span className="text-muted-foreground block text-[10px] uppercase font-semibold">Daily ROI Rate</span>
                                <span className="font-bold text-accent flex items-center gap-1 mt-0.5">
                                  <TrendingUp size={12} /> {pkg.dailyRoi || 2.5}% Daily
                                </span>
                              </div>

                              <div>
                                <span className="text-muted-foreground block text-[10px] uppercase font-semibold">Max ROI Cap</span>
                                <span className="font-bold text-primary flex items-center gap-1 mt-0.5">
                                  <ShieldCheck size={12} /> $ {(Number(pkg.totalRoiCap) || (pkg.amount * 3)).toLocaleString()} USDT
                                </span>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="pt-2 text-center border-t border-[#303136]">
                    <button
                      onClick={() => setSelectedTeamMemberModal(null)}
                      className="w-full rounded-xl bg-white/10 px-4 py-2.5 text-xs font-bold text-foreground hover:bg-white/15 transition-all"
                    >
                      Close Package Details
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: KYC VERIFICATION */}
        {activeTab === 'kyc' && (
          <div className="mt-8 max-w-4xl mx-auto space-y-8">
            <div>
              <h2 className="text-2xl font-black text-foreground tracking-tight font-sans">
                KYC Identity Verification Portal
              </h2>
              <p className="text-xs text-muted-foreground font-sans mt-1">
                Required for unhindered withdrawals and institutional compliance under NexaTrades security governance.
              </p>
            </div>

            {/* Status Card */}
            <div className="rounded-3xl border border-[#303136] bg-[#1C1D21] p-6 sm:p-8 backdrop-blur-2xl shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-6">
              <div className="flex items-center gap-4">
                <div className={`grid h-14 w-14 place-items-center rounded-2xl border ${
                  kycData.status === 'APPROVED' ? 'border-accent/40 bg-accent/15 text-accent' :
                  kycData.status === 'PENDING' ? 'border-primary/40 bg-primary/15 text-primary' :
                  'border-[#303136] bg-white/5 text-muted-foreground'
                }`}>
                  <ShieldCheck size={28} />
                </div>
                <div>
                  <div className="text-xs text-muted-foreground font-sans">Current Verification Status</div>
                  <div className="text-2xl font-black font-sans text-foreground tracking-tight flex items-center gap-2 mt-0.5">
                    {kycData.status === 'APPROVED' && <span className="text-accent">✓ Verified Account</span>}
                    {kycData.status === 'PENDING' && <span className="text-primary">⏳ Pending Review</span>}
                    {kycData.status === 'UNVERIFIED' && <span className="text-muted-foreground">⚠️ Not Submitted</span>}
                  </div>
                </div>
              </div>

              {kycData.submittedAt && (
                <div className="text-xs font-sans text-muted-foreground">
                  Submitted On: <strong className="text-foreground">{kycData.submittedAt}</strong>
                </div>
              )}
            </div>

            {kycMessage && (
              <div className="rounded-2xl border border-accent/40 bg-accent/10 p-4 text-xs font-sans text-accent flex items-center gap-2">
                <CheckCircle2 size={16} /> {kycMessage}
              </div>
            )}

            {kycFormError && (
              <div className="rounded-2xl border border-[#F6465D]/40 bg-[#F6465D]/10 p-4 text-xs font-sans text-[#F6465D] flex items-center gap-2">
                <AlertCircle size={16} /> {kycFormError}
              </div>
            )}

            {/* KYC Submission Form */}
            <form onSubmit={handleKycSubmit} className="rounded-3xl border border-[#303136] bg-[#1C1D21] p-6 sm:p-8 space-y-6 font-sans text-xs">
              <h3 className="text-lg font-bold text-foreground border-b border-[#303136] pb-3 flex items-center gap-2">
                <UserCheck size={18} className="text-primary" /> Identity Information & Document Upload
              </h3>

              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <label className="block text-muted-foreground mb-2">Full Legal Name (as on ID) <span className="text-[#F6465D]">*</span></label>
                  <input
                    type="text"
                    required
                    value={kycForm.fullName || kycData.fullName}
                    onChange={e => setKycForm({ ...kycForm, fullName: e.target.value })}
                    placeholder="John Doe"
                    className="w-full rounded-xl border border-[#303136] bg-white/[0.03] px-4 py-3 text-foreground outline-none focus:border-primary"
                  />
                </div>

                <div>
                  <label className="block text-muted-foreground mb-2">Date of Birth <span className="text-[#F6465D]">*</span></label>
                  <input
                    type="date"
                    required
                    value={kycForm.dob || kycData.dob}
                    onChange={e => setKycForm({ ...kycForm, dob: e.target.value })}
                    className="w-full rounded-xl border border-[#303136] bg-white/[0.03] px-4 py-3 text-foreground outline-none focus:border-primary"
                  />
                </div>

                <div>
                  <label className="block text-muted-foreground mb-2">Country of Residence <span className="text-[#F6465D]">*</span></label>
                  <select
                    value={kycForm.country || kycData.country}
                    onChange={e => setKycForm({ ...kycForm, country: e.target.value })}
                    className="w-full rounded-xl border border-[#303136] bg-[#1C1D21] px-4 py-3 text-foreground outline-none focus:border-primary"
                  >
                    <option value="United Arab Emirates">United Arab Emirates</option>
                    <option value="United States">United States</option>
                    <option value="United Kingdom">United Kingdom</option>
                    <option value="Saudi Arabia">Saudi Arabia</option>
                    <option value="Germany">Germany</option>
                    <option value="Canada">Canada</option>
                  </select>
                </div>

                <div>
                  <label className="block text-muted-foreground mb-2">Identification Document Type <span className="text-[#F6465D]">*</span></label>
                  <select
                    value={kycForm.idType || kycData.idType}
                    onChange={e => setKycForm({ ...kycForm, idType: e.target.value as any })}
                    className="w-full rounded-xl border border-[#303136] bg-[#1C1D21] px-4 py-3 text-foreground outline-none focus:border-primary"
                  >
                    <option value="PASSPORT">Passport</option>
                    <option value="NATIONAL_ID">National Identity Card</option>
                    <option value="DRIVERS_LICENSE">Driver's License</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-muted-foreground mb-2">Document Serial / Identification Number <span className="text-[#F6465D]">*</span></label>
                  <input
                    type="text"
                    required
                    value={kycForm.idNumber || kycData.idNumber}
                    onChange={e => setKycForm({ ...kycForm, idNumber: e.target.value })}
                    placeholder="e.g. N984102948"
                    className="w-full rounded-xl border border-[#303136] bg-white/[0.03] px-4 py-3 text-foreground outline-none focus:border-primary"
                  />
                </div>
              </div>

              {/* Upload Options: Live Camera Capture OR File Upload */}
              <div>
                <label className="block text-muted-foreground mb-2 flex items-center justify-between">
                  <span>Upload or Take Photo of Document (PNG, JPG, PDF) <span className="text-[#F6465D] font-bold">*MANDATORY</span></span>
                  {kycDocFileName && <span className="text-accent font-bold">✓ {kycDocFileName} Attached</span>}
                </label>

                {/* Option Buttons */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                  <button
                    type="button"
                    onClick={startLiveCamera}
                    className="rounded-2xl border border-primary/50 bg-primary/10 p-4 font-sans text-xs font-bold text-primary hover:bg-primary/20 hover:border-primary transition-all flex items-center justify-center gap-2 shadow-sm"
                  >
                    <Camera size={18} /> 📷 Open Live Camera Capture
                  </button>

                  <label className="rounded-2xl border border-[#303136] bg-white/5 p-4 font-sans text-xs font-bold text-foreground hover:bg-white/10 hover:border-white/30 transition-all flex items-center justify-center gap-2 cursor-pointer shadow-sm relative overflow-hidden">
                    <UploadCloud size={18} className="text-accent" /> 📁 Choose Photo / File
                    <input
                      type="file"
                      accept="image/*,.pdf"
                      onChange={handleKycDocFileChange}
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                    />
                  </label>
                </div>

                {/* Dropzone Display / Preview Area */}
                <div className="rounded-2xl border-2 border-dashed border-primary/50 bg-primary/5 p-6 text-center hover:border-primary transition-all cursor-pointer relative overflow-hidden group">
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    onChange={handleKycDocFileChange}
                    className="absolute inset-0 w-full h-full opacity-0 z-20 cursor-pointer"
                  />
                  {kycDocFile ? (
                    <div className="space-y-2">
                      {kycDocFile.startsWith('data:image/') ? (
                        <img src={kycDocFile} alt="Captured Document" className="h-28 mx-auto rounded-xl border border-accent/40 object-cover shadow-md" />
                      ) : (
                        <CheckCircle2 size={36} className="mx-auto text-accent animate-bounce" />
                      )}
                      <p className="text-sm font-bold text-accent">Document Attached: {kycDocFileName}</p>
                      <p className="text-[11px] text-muted-foreground">Click to change attached document file</p>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <UploadCloud size={32} className="mx-auto text-primary mb-1 group-hover:scale-110 transition-transform" />
                      <p className="text-sm font-bold text-foreground">Click here to upload photo or drag & drop</p>
                      <p className="text-[11px] text-muted-foreground mt-1">Maximum file size: 10MB (Clear Passport / ID Scan Required)</p>
                    </div>
                  )}
                </div>
              </div>

              <button
                type="submit"
                className="w-full rounded-xl bg-[#F7A600] hover:bg-[#FFB800] py-4 font-sans text-xs font-black uppercase text-primary-foreground shadow-[0_0_25px_rgba(247,166,0,0.22)] transition-all hover:scale-[1.01]"
              >
                Submit Identity Verification Request
              </button>
            </form>
          </div>
        )}

        {/* LIVE CAMERA CAPTURE MODAL */}
        {showCameraModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-md font-sans">
            <div className="w-full max-w-lg rounded-3xl border border-[#303136] bg-[#1C1D21] p-6 shadow-2xl space-y-5 text-center relative">
              <div className="flex items-center justify-between border-b border-[#303136] pb-3">
                <h3 className="text-base font-bold text-foreground font-sans flex items-center gap-2">
                  <Camera size={18} className="text-primary animate-pulse" /> Live Document Camera Capture
                </h3>
                <button type="button" onClick={stopLiveCamera} className="text-muted-foreground hover:text-foreground">
                  <X size={20} />
                </button>
              </div>

              <div className="relative rounded-2xl overflow-hidden bg-black border border-[#303136] aspect-video flex items-center justify-center shadow-inner">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
                <canvas ref={canvasRef} className="hidden" />
                <div className="absolute inset-4 border-2 border-dashed border-primary/60 rounded-xl pointer-events-none flex items-center justify-center">
                  <span className="bg-black/70 text-primary font-bold text-[11px] px-3 py-1 rounded-full border border-primary/40 shadow-md">
                    Position Document Inside Frame
                  </span>
                </div>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={stopLiveCamera}
                  className="w-1/2 rounded-xl border border-[#303136] bg-white/5 py-3 font-bold text-muted-foreground hover:text-foreground"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={captureLivePhoto}
                  className="w-1/2 rounded-xl bg-[#F7A600] hover:bg-[#FFB800] py-3 font-black uppercase text-primary-foreground shadow-[0_0_20px_rgba(247,166,0,0.22)] flex items-center justify-center gap-2 hover:scale-105 transition-all"
                >
                  <Camera size={16} /> Snap Photo 📸
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: WITHDRAWAL */}
        {activeTab === 'withdraw' && (
          <div className="mt-8 max-w-3xl mx-auto space-y-8 font-sans">
            <div>
              <h2 className="text-2xl font-black text-foreground tracking-tight">
                BNB Smart Chain (BEP20) Withdrawal Portal
              </h2>
              <p className="text-xs text-muted-foreground mt-1">
                Transfer your available trading profits and capital directly to your BEP20 crypto wallet. Minimum payout: $15.00 USDT.
              </p>
            </div>

            {withdrawMessage && (
              <div className="rounded-2xl border border-accent/40 bg-accent/15 p-4 text-xs text-accent flex items-center gap-2 shadow-md">
                <CheckCircle2 size={16} /> {withdrawMessage}
              </div>
            )}

            {withdrawError && (
              <div className="rounded-2xl border border-[#F6465D]/40 bg-[#F6465D]/15 p-4 text-xs text-[#F6465D] flex items-center gap-2 shadow-md">
                <AlertCircle size={16} /> {withdrawError}
              </div>
            )}

            <div className="rounded-3xl border border-[#303136] bg-[#1C1D21] p-6 sm:p-8 backdrop-blur-2xl shadow-xl space-y-6">
              {/* Balance Box */}
              <div className="rounded-2xl border border-primary/30 bg-primary/10 p-5 flex items-center justify-between">
                <div>
                  <span className="text-xs text-muted-foreground uppercase font-bold">Available Withdrawable Balance</span>
                  <div className="text-3xl font-black text-primary tracking-tight mt-1">
                    ${walletBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                  </div>
                </div>
                <div className="grid h-12 w-12 place-items-center rounded-xl bg-primary/20 text-primary">
                  <Wallet size={24} />
                </div>
              </div>

              <form onSubmit={handleWithdrawalSubmit} className="space-y-5 text-xs">
                <div>
                  <label className="block text-muted-foreground mb-2 font-bold">Supported Network</label>
                  <div className="rounded-2xl border border-primary/40 bg-primary/10 p-4 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-10 rounded-xl bg-primary/20 text-primary flex items-center justify-center font-bold">
                        🟡
                      </div>
                      <div>
                        <strong className="block text-foreground text-sm font-sans">USDT - BEP20</strong>
                        <span className="text-[10px] text-accent font-sans">BNB Smart Chain (BSC) Only</span>
                      </div>
                    </div>
                    <span className="rounded-full bg-accent/20 text-accent border border-accent/40 px-3 py-1 text-[10px] font-bold uppercase">
                      Official Network
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block text-muted-foreground mb-2 font-bold">Withdrawal Amount ($ USD)</label>
                  <div className="relative">
                    <input
                      type="number"
                      required
                      min={15}
                      step="0.01"
                      max={walletBalance}
                      value={withdrawAmount}
                      onChange={e => setWithdrawAmount(e.target.value)}
                      placeholder="Minimum 15.00 USDT"
                      className="w-full rounded-xl border border-[#303136] bg-white/[0.03] pl-4 pr-16 py-3.5 text-foreground text-sm font-bold outline-none focus:border-primary"
                    />
                    <button
                      type="button"
                      onClick={() => setWithdrawAmount(walletBalance > 0 ? walletBalance.toString() : '15')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-primary font-bold hover:underline"
                    >
                      MAX
                    </button>
                  </div>
                  <span className="text-[11px] text-accent mt-1.5 block font-sans">
                    ✓ Minimum withdrawal amount: <strong>$15.00 USDT</strong>
                  </span>
                </div>

                <div>
                  <label className="block text-muted-foreground mb-2 font-bold">BEP20 Wallet Address (BNB Smart Chain)</label>
                  <input
                    type="text"
                    required
                    value={withdrawWallet}
                    onChange={e => setWithdrawWallet(e.target.value)}
                    placeholder="Enter your USDT BEP20 wallet address (e.g. 0x...)..."
                    className="w-full rounded-xl border border-[#303136] bg-white/[0.03] px-4 py-3.5 text-foreground text-xs font-sans outline-none focus:border-primary"
                  />
                </div>

                {/* Calculation Summary */}
                <div className="rounded-xl border border-white/5 bg-white/[0.02] p-4 space-y-2 text-xs">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Requested Amount:</span>
                    <span className="text-foreground font-bold">${parseFloat(withdrawAmount || '0').toFixed(2)} USDT</span>
                  </div>
                  <div className="flex justify-between text-muted-foreground">
                    <span>Network Gas Fee (BNB Chain):</span>
                    <span className="text-foreground">$1.00 USDT</span>
                  </div>
                  <div className="flex justify-between border-t border-[#303136] pt-2 font-bold text-foreground">
                    <span>Net Amount to Receive:</span>
                    <span className="text-primary text-sm">${Math.max(0, parseFloat(withdrawAmount || '0') - 1).toFixed(2)} USDT</span>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmittingWithdraw}
                  className="w-full rounded-xl bg-[#F7A600] hover:bg-[#FFB800] py-4 text-xs font-black uppercase text-primary-foreground shadow-[0_0_25px_rgba(247,166,0,0.22)] hover:scale-[1.01] transition-all disabled:opacity-50"
                >
                  {isSubmittingWithdraw ? 'Submitting Request...' : 'Submit BEP20 Withdrawal Request'}
                </button>
              </form>
            </div>
          </div>
        )}

        {/* TAB 6: TRANSACTIONS LEDGER */}
        {activeTab === 'transactions' && (() => {
          const totalDep = transactions
            .filter(t => {
              const st = String(t.status || '').toUpperCase();
              return (t.type || '').toUpperCase().includes('DEPOSIT') && (!st || st === 'COMPLETED' || st === 'APPROVED');
            })
            .reduce((s, t) => s + Math.abs(Number(t.amount || 0)), 0);
          const totalWd = transactions
            .filter(t => {
              const st = String(t.status || '').toUpperCase();
              return (t.type || '').toUpperCase().includes('WITHDRAW') && (st === 'COMPLETED' || st === 'APPROVED');
            })
            .reduce((s, t) => s + Math.abs(Number(t.amount || 0)), 0);
          const totalRoi = transactions
            .filter(isRoiTransaction)
            .reduce((s, t) => s + Math.abs(Number(t.amount || 0)), 0);
          const totalRefBonus = transactions
            .filter(isReferralBonusTransaction)
            .reduce((s, t) => s + Math.abs(Number(t.amount || 0)), 0);

          const visibleTxs = transactions.filter(tx => {
            if (txCategoryFilter === 'ALL') return true;
            if (txCategoryFilter === 'DAILY_ROI') return isRoiTransaction(tx);
            if (txCategoryFilter === 'REFERRAL_BONUS') return isReferralBonusTransaction(tx);
            return (tx.type || '').toUpperCase() === txCategoryFilter;
          });

          return (
            <div className="mt-8 space-y-6 font-sans text-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-2xl font-black text-foreground tracking-tight font-sans">
                    Wallet &amp; Transaction History
                  </h2>
                  <p className="text-xs text-muted-foreground mt-1">
                    Complete audit records for deposits, withdrawals, package purchases, automated 04:00 AM UTC daily ROI rewards, and instant direct referral income.
                  </p>
                </div>
              </div>

              {/* Financial Summary Totals */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="rounded-2xl border border-primary/30 bg-primary/5 p-4">
                  <span className="text-[10px] uppercase font-bold text-muted-foreground block">Total Deposited</span>
                  <strong className="mt-1 block text-lg font-black text-primary">${totalDep.toFixed(2)} USDT</strong>
                </div>
                <div className="rounded-2xl border border-orange-500/30 bg-orange-500/5 p-4">
                  <span className="text-[10px] uppercase font-bold text-muted-foreground block">Total Withdrawn</span>
                  <strong className="mt-1 block text-lg font-black text-orange-400">${totalWd.toFixed(2)} USDT</strong>
                </div>
                <div className="rounded-2xl border border-accent/30 bg-accent/5 p-4">
                  <span className="text-[10px] uppercase font-bold text-muted-foreground block">Daily ROI Received</span>
                  <strong className="mt-1 block text-lg font-black text-accent">${totalRoi.toFixed(2)} USDT</strong>
                </div>
                <div className="rounded-2xl border border-[#20B26C]/30 bg-[#20B26C]/5 p-4">
                  <span className="text-[10px] uppercase font-bold text-muted-foreground block">Direct Referral Bonuses</span>
                  <strong className="mt-1 block text-lg font-black text-[#20B26C]">${totalRefBonus.toFixed(2)} USDT</strong>
                </div>
              </div>

              {/* Filter Category Pills */}
              <div className="flex flex-wrap items-center gap-2">
                {[
                  { id: 'ALL', label: `All (${transactions.length})` },
                  { id: 'DEPOSIT', label: 'Deposits' },
                  { id: 'WITHDRAWAL', label: 'Withdrawals' },
                  { id: 'PACKAGE_PURCHASE', label: 'Packages' },
                  { id: 'DAILY_ROI', label: 'Daily ROI' },
                  { id: 'REFERRAL_BONUS', label: 'Referral Bonuses' },
                ].map(pill => (
                  <button
                    key={pill.id}
                    onClick={() => setTxCategoryFilter(pill.id as any)}
                    className={`rounded-xl px-3.5 py-2 text-[11px] font-bold transition-all border ${
                      txCategoryFilter === pill.id
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-[#303136] bg-white/[0.03] text-muted-foreground hover:text-foreground hover:border-white/25'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>

              <div className="rounded-2xl sm:rounded-3xl border border-[#303136] bg-[#1C1D21] p-3.5 sm:p-6 backdrop-blur-2xl shadow-xl overflow-x-auto">
                <table className="w-full min-w-[620px] text-left">
                  <thead>
                    <tr className="border-b border-[#303136] text-muted-foreground text-[11px] uppercase">
                      <th className="pb-3 px-4">Tx ID</th>
                      <th className="pb-3 px-4">Date &amp; Time (UTC)</th>
                      <th className="pb-3 px-4">Type</th>
                      <th className="pb-3 px-4">Description</th>
                      <th className="pb-3 px-4">Amount</th>
                      <th className="pb-3 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#303136]/60">
                    {visibleTxs.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-muted-foreground">
                          No transactions recorded in this category yet.
                        </td>
                      </tr>
                    ) : (
                      visibleTxs.map(tx => (
                        <tr key={tx.id} className="hover:bg-white/[0.02]">
                          <td className="py-4 px-4 font-bold text-primary">{String(tx.id).substring(0, 12)}</td>
                          <td className="py-4 px-4 text-muted-foreground whitespace-nowrap">{tx.date}</td>
                          <td className="py-4 px-4">
                            <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${
                              tx.type === 'MISSED_BONUS' || tx.status === 'LAPSED' ? 'bg-[#F6465D]/15 text-[#F6465D] border border-[#F6465D]/40' :
                              isRoiTransaction(tx) ? 'bg-accent/15 text-accent border border-accent/30' :
                              isReferralBonusTransaction(tx) ? 'bg-[#20B26C]/20 text-[#20B26C] border border-[#20B26C]/40' :
                              tx.type === 'DEPOSIT' ? 'bg-primary/15 text-primary border border-primary/30' :
                              tx.type === 'PACKAGE_PURCHASE' ? 'bg-blue-500/15 text-blue-400 border border-blue-500/30' :
                              'bg-orange-500/15 text-orange-400 border border-orange-500/30'
                            }`}>
                              {tx.type === 'MISSED_BONUS' || tx.status === 'LAPSED' ? 'MISSED BONUS' : isReferralBonusTransaction(tx) ? 'REFERRAL BONUS' : isRoiTransaction(tx) ? 'DAILY ROI' : tx.type}
                            </span>
                          </td>
                          <td className="py-4 px-4 text-foreground font-bold">{tx.title}</td>
                          <td className={`py-4 px-4 font-bold text-sm ${
                            tx.type === 'MISSED_BONUS' || tx.status === 'LAPSED' ? 'text-[#F6465D]' :
                            tx.amount > 0 ? 'text-accent' : 'text-foreground'
                          }`}>
                            {tx.amount > 0 ? `+$${tx.amount.toFixed(2)}` : tx.amount < 0 ? `-$${Math.abs(tx.amount).toFixed(2)}` : '$0.00'}
                          </td>
                          <td className="py-4 px-4">
                            <span className={`inline-flex items-center gap-1 font-bold ${
                              tx.status === 'LAPSED' || tx.status === 'FAILED' ? 'text-[#F6465D]' : 'text-accent'
                            }`}>
                              {tx.status === 'LAPSED' || tx.status === 'FAILED' ? '✕' : '✓'} {tx.status}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })()}
        </div>

      </main>

      {/* BUY PACKAGE CONFIRMATION MODAL */}
      {selectedPlanForBuy && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md">
          <div className="w-full max-w-lg rounded-3xl border border-primary/50 bg-[#17181C] p-6 sm:p-8 shadow-[0_0_50px_rgba(247,166,0,0.16)] font-sans text-xs relative overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#303136] pb-4">
              <div>
                <span className="text-[10px] uppercase text-primary font-bold">PACKAGE ACTIVATION</span>
                <h3 className="text-xl font-black text-foreground font-sans">{selectedPlanForBuy.name} Arbitrage Plan</h3>
              </div>
              <button
                onClick={() => setSelectedPlanForBuy(null)}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-white/10 hover:text-foreground"
              >
                ✕
              </button>
            </div>

            {buySuccessMessage ? (
              <div className="py-8 text-center space-y-3">
                <CheckCircle2 size={42} className="mx-auto text-accent animate-bounce" />
                <h4 className="text-lg font-bold text-foreground">Plan Activated!</h4>
                <p className="text-xs text-muted-foreground leading-relaxed">{buySuccessMessage}</p>
              </div>
            ) : (
              <div className="mt-6 space-y-5">
                {/* FIXED PLAN SPECIFICATIONS & DETAILS */}
                <div className="rounded-2xl border border-primary/30 bg-gradient-to-b from-[#1C1D21] to-[#17181C] p-5 space-y-3 font-sans text-xs shadow-inner">
                  <div className="flex justify-between items-center border-b border-[#303136] pb-2.5">
                    <span className="text-muted-foreground">Investment Capital (Fixed)</span>
                    <strong className="text-primary text-base font-black">${(selectedPlanForBuy.min || selectedPlanForBuy.price || 100).toLocaleString()}.00 USDT</strong>
                  </div>
                  <div className="flex justify-between items-center border-b border-white/5 pb-2">
                    <span className="text-muted-foreground">Daily ROI Yield</span>
                    <strong className="text-accent font-bold">+{selectedPlanForBuy.dailyRoi}</strong>
                  </div>
                  <div className="flex justify-between items-center border-b border-white/5 pb-2">
                    <span className="text-muted-foreground">Monthly Rate</span>
                    <strong className="text-primary font-bold">{selectedPlanForBuy.monthlyRate || '30%'}</strong>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-muted-foreground">Total Return Cap</span>
                    <div className="text-right">
                      <strong className="text-primary font-bold text-sm">
                        ${(
                          (typeof selectedPlanForBuy.min === 'number' ? selectedPlanForBuy.min : parseFloat(String(selectedPlanForBuy.price || 100).replace(/[^0-9.]/g, '')) || 100) *
                          (((selectedPlanForBuy.totalCapPct || 190) + ((appliedPromo === 'CRYPTOEXPODUBAI' || promoCodeInput.trim().toUpperCase() === 'CRYPTOEXPODUBAI') ? 5 : 0)) / 100)
                        ).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}{' '}
                        ({(selectedPlanForBuy.totalCapPct || 190) + ((appliedPromo === 'CRYPTOEXPODUBAI' || promoCodeInput.trim().toUpperCase() === 'CRYPTOEXPODUBAI') ? 5 : 0)}%)
                      </strong>
                      {(appliedPromo === 'CRYPTOEXPODUBAI' || promoCodeInput.trim().toUpperCase() === 'CRYPTOEXPODUBAI') && (
                        <span className="block text-[10px] text-accent font-black uppercase mt-0.5">
                          ⚡ +5% Promo Code Bonus Included
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* PROMO CODE INPUT BOX */}
                <div className="rounded-2xl border border-primary/40 bg-gradient-to-r from-primary/10 via-accent/5 to-primary/10 p-4 space-y-2.5 shadow-md">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5 font-sans">
                      <Gift size={15} className="text-primary animate-pulse" /> Add Promo Code
                    </label>
                    {(appliedPromo === 'CRYPTOEXPODUBAI' || promoCodeInput.trim().toUpperCase() === 'CRYPTOEXPODUBAI') && (
                      <span className="text-[9px] font-black text-accent bg-accent/20 border border-accent/40 rounded-full px-2.5 py-0.5 uppercase tracking-wider font-sans">
                        +5% EXTRA ROI ACTIVE
                      </span>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={promoCodeInput}
                      onChange={e => {
                        setPromoCodeInput(e.target.value);
                        if (promoError) setPromoError('');
                        if (e.target.value.trim().toUpperCase() === 'CRYPTOEXPODUBAI') {
                          setAppliedPromo('CRYPTOEXPODUBAI');
                          setPromoSuccessMsg('🎉 Code CRYPTOEXPODUBAI Applied! +5% Extra Total ROI Unlocked!');
                        } else if (appliedPromo) {
                          setAppliedPromo(null);
                          setPromoSuccessMsg('');
                        }
                      }}
                      placeholder="ENTER PROMO CODE (e.g. CRYPTOEXPODUBAI)"
                      className="flex-1 rounded-xl border border-[#303136] bg-black/60 px-3.5 py-2.5 text-xs text-foreground font-sans uppercase tracking-wider outline-none focus:border-primary focus:ring-1 focus:ring-primary placeholder:text-muted-foreground/60"
                    />
                    <button
                      type="button"
                      onClick={handleApplyPromoCode}
                      className="rounded-xl bg-[#F7A600] hover:bg-[#FFB800] px-4 py-2.5 text-xs font-black text-primary-foreground uppercase font-sans shadow-md hover:scale-[1.03] transition-all"
                    >
                      Apply
                    </button>
                  </div>
                  {promoError && (
                    <p className="text-[11px] text-[#F6465D] font-sans flex items-center gap-1 mt-1">
                      <AlertCircle size={13} className="flex-shrink-0" /> {promoError}
                    </p>
                  )}
                  {(promoSuccessMsg || appliedPromo === 'CRYPTOEXPODUBAI' || promoCodeInput.trim().toUpperCase() === 'CRYPTOEXPODUBAI') && (
                    <p className="text-[11px] text-accent font-sans flex items-center gap-1.5 mt-1 font-bold">
                      <CheckCircle2 size={13} className="flex-shrink-0 text-accent" /> Code CRYPTOEXPODUBAI Applied! You get +5% Extra Total ROI Bonus!
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-muted-foreground mb-2">Select Payment Method</label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('WALLET')}
                      className={`rounded-xl border p-3 text-left transition-all ${
                        paymentMethod === 'WALLET'
                          ? 'border-primary bg-primary/20 text-primary'
                          : 'border-[#303136] bg-white/[0.02] text-muted-foreground'
                      }`}
                    >
                      <strong className="block text-foreground">Wallet Balance</strong>
                      <span className="text-[10px] text-muted-foreground">${walletBalance.toFixed(2)} Available</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('USDT_BEP20')}
                      className={`rounded-xl border p-3 text-left transition-all ${
                        paymentMethod === 'USDT_BEP20'
                          ? 'border-primary bg-primary/20 text-primary'
                          : 'border-[#303136] bg-white/[0.02] text-muted-foreground'
                      }`}
                    >
                      <strong className="block text-foreground">USDT BEP20</strong>
                      <span className="text-[10px] text-muted-foreground">External Wallet Deposit</span>
                    </button>
                  </div>
                </div>

                {paymentMethod === 'USDT_BEP20' && (
                  <div className="rounded-2xl border border-primary/40 bg-primary/10 p-4 space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-primary flex items-center gap-1.5">
                        <Zap size={14} /> Official BEP20 Deposit Address (BNB Smart Chain)
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded-xl border border-[#303136] bg-black/40 px-3 py-2 font-sans text-[11px] text-foreground">
                      <span className="truncate mr-2 font-bold">{DEFAULT_DEPOSIT_WALLET}</span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(DEFAULT_DEPOSIT_WALLET);
                          alert('BEP20 Address Copied to Clipboard!');
                        }}
                        className="rounded-lg bg-primary/20 px-2 py-1 text-primary hover:bg-primary/30 flex items-center gap-1 flex-shrink-0 font-bold"
                      >
                        <Copy size={12} /> Copy
                      </button>
                    </div>

                    <div className="space-y-1.5 pt-1">
                      <label className="block text-[11px] text-muted-foreground">Enter BEP20 TxHash / Transaction ID</label>
                      <input
                        type="text"
                        value={bep20TxHash}
                        onChange={e => setBep20TxHash(e.target.value)}
                        placeholder="0x..."
                        className="w-full rounded-xl border border-[#303136] bg-white/[0.04] px-3.5 py-2.5 text-xs text-foreground font-sans outline-none focus:border-primary"
                      />
                    </div>

                    {bep20VerifyError && (
                      <div className="rounded-xl border border-[#F6465D]/40 bg-[#F6465D]/10 p-3 text-[11px] text-[#F6465D] font-sans flex items-center gap-2">
                        <AlertCircle size={14} className="flex-shrink-0" /> {bep20VerifyError}
                      </div>
                    )}

                    {bep20VerifySuccess && (
                      <div className="rounded-xl border border-accent/40 bg-accent/10 p-3 text-[11px] text-accent font-sans flex items-center gap-2">
                        <CheckCircle2 size={14} className="flex-shrink-0" /> {bep20VerifySuccess}
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={isVerifyingBep20}
                      onClick={handleVerifyBep20Payment}
                      className="w-full rounded-xl bg-gradient-to-r from-accent via-primary to-accent py-3 font-sans text-xs font-black uppercase text-primary-foreground shadow-[0_0_20px_rgba(247,166,0,0.16)] hover:scale-[1.01] transition-all flex items-center justify-center gap-2"
                    >
                      {isVerifyingBep20 ? (
                        <>
                          <RefreshCw size={14} className="animate-spin" /> Verifying on BscScan...
                        </>
                      ) : (
                        <>
                          <ShieldCheck size={16} /> Verify BEP20 Payment Live on BscScan
                        </>
                      )}
                    </button>
                  </div>
                )}

                {buyErrorMessage && (
                  <div className="rounded-xl border border-[#F6465D]/40 bg-[#F6465D]/10 p-3.5 text-xs text-[#F6465D] flex flex-col gap-2">
                    <div className="flex items-start gap-2">
                      <AlertCircle size={15} className="shrink-0 mt-0.5" />
                      <span>{buyErrorMessage}</span>
                    </div>
                    {buyAuthRequired && (
                      <button
                        type="button"
                        onClick={() => setLocation('/login')}
                        className="self-start rounded-lg bg-[#F7A600] px-3.5 py-1.5 text-[11px] font-bold text-[#0D0E10] hover:bg-[#FFB800]"
                      >
                        Verify Session (Sign In)
                      </button>
                    )}
                  </div>
                )}

                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    disabled={isPurchasingPackage}
                    onClick={() => {
                      setSelectedPlanForBuy(null);
                      setBuyErrorMessage('');
                      setBuyAuthRequired(false);
                    }}
                    className="w-1/2 rounded-xl border border-[#303136] bg-white/5 py-3 font-bold text-muted-foreground hover:bg-white/10 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={isPurchasingPackage}
                    onClick={handleConfirmPurchase}
                    className="w-1/2 rounded-xl bg-[#F7A600] hover:bg-[#FFB800] py-3 font-black uppercase text-primary-foreground shadow-[0_0_20px_rgba(247,166,0,0.22)] hover:scale-[1.02] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-1.5"
                  >
                    {isPurchasingPackage ? (
                      <>
                        <RefreshCw size={14} className="animate-spin" /> Activating...
                      </>
                    ) : (
                      'Confirm & Activate'
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* DAILY ROI ACCRUAL FLOATING TOAST NOTIFICATION */}
      {roiAccrualToast && (
        <div className="fixed bottom-6 right-6 z-50 rounded-xl border border-[#20B26C]/50 bg-[#1C1D21] px-5 py-4 text-xs font-sans text-[#20B26C] shadow-xl flex items-center gap-3">
          <Zap size={20} className="text-accent animate-pulse" />
          <span className="font-bold text-sm text-foreground">{roiAccrualToast}</span>
        </div>
      )}
    </div>
  );
}
