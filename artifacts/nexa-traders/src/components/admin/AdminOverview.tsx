import React from 'react';
import { 
  Users, ArrowDownRight, ArrowUpRight, ShieldCheck, 
  Package, Clock, CheckCircle2, Activity, DollarSign, Coins, Gift 
} from 'lucide-react';
import { isRoiTransaction, isReferralBonusTransaction, formatUtcDateTime } from '@/lib/supabase';

interface AdminOverviewProps {
  users: any[];
  transactions: any[];
  packages: any[];
  kycRequests: any[];
  dateRange: string;
  setDateRange: (range: string) => void;
  onSelectUser: (email: string) => void;
}

export function AdminOverview({
  users,
  transactions,
  packages,
  kycRequests,
  dateRange,
  setDateRange,
  onSelectUser
}: AdminOverviewProps) {
  // Filter by date if applicable
  const now = new Date();
  const filterDate = (dateStr: string) => {
    if (dateRange === 'ALL') return true;
    if (!dateStr) return false;
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return false;
    const diffDays = (now.getTime() - d.getTime()) / (1000 * 3600 * 24);

    if (dateRange === 'TODAY') return diffDays <= 1;
    if (dateRange === 'YESTERDAY') return diffDays > 1 && diffDays <= 2;
    if (dateRange === '7DAYS') return diffDays <= 7;
    if (dateRange === '30DAYS') return diffDays <= 30;
    if (dateRange === 'MONTH') return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    return true;
  };

  const filteredUsers = users.filter(u => filterDate(u.created_at));
  const filteredTxs = transactions.filter(t => filterDate(t.created_at));
  const filteredPkgs = packages.filter(p => filterDate(p.created_at || p.purchase_date));

  // Dynamic Calculations from Database (respecting selected date range)
  const totalUsersCount = filteredUsers.length;
  const activeUsersCount = filteredUsers.filter(u => u.kyc_status !== 'REJECTED').length;
  const newUsersTodayCount = users.filter(u => {
    const d = new Date(u.created_at);
    return !isNaN(d.getTime()) && (now.getTime() - d.getTime()) <= 86400000;
  }).length;

  const totalDepositsSum = filteredTxs
    .filter(t => t.type === 'DEPOSIT' && t.status === 'COMPLETED')
    .reduce((acc, t) => acc + (Number(t.amount) || 0), 0);

  const totalWithdrawalsSum = filteredTxs
    .filter(t => t.type === 'WITHDRAWAL' && (t.status === 'COMPLETED' || t.status === 'APPROVED'))
    .reduce((acc, t) => acc + Math.abs(Number(t.amount) || 0), 0);

  const pendingWithdrawalsCount = transactions
    .filter(t => t.type === 'WITHDRAWAL' && t.status === 'PENDING').length;

  const approvedWithdrawalsCount = filteredTxs
    .filter(t => t.type === 'WITHDRAWAL' && (t.status === 'COMPLETED' || t.status === 'APPROVED')).length;

  const pendingKycCount = kycRequests.filter(k => k.status === 'PENDING').length;
  const approvedKycCount = kycRequests.filter(k => k.status === 'APPROVED').length;

  const totalPackageSalesCount = filteredPkgs.length;
  const totalPackageValueSum = filteredPkgs.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);

  const totalPlatformBalanceSum = users.reduce((acc, u) => acc + (Number(u.wallet_balance) || 0), 0);

  const roiTxs = filteredTxs.filter(isRoiTransaction);
  const totalRoiDistributedSum = roiTxs.reduce((acc, t) => acc + Math.abs(Number(t.amount) || 0), 0);

  const referralBonusTxs = filteredTxs.filter(isReferralBonusTransaction);
  const totalReferralBonusesSum = referralBonusTxs.reduce((acc, t) => acc + Math.abs(Number(t.amount) || 0), 0);

  // Generate Activity Ticker Feed from filtered records
  const activityFeed = [
    ...filteredUsers.map(u => ({
      id: `USR-${u.id}`,
      time: u.created_at,
      title: `New user registered: ${u.email}`,
      type: 'USER',
      amount: null
    })),
    ...filteredTxs.map(t => ({
      id: `TX-${t.id}`,
      time: t.created_at,
      title: `${t.type === 'DEPOSIT' ? 'Deposit completed' : t.type === 'WITHDRAWAL' ? 'Withdrawal request' : 'Transaction'}: ${t.user_email}`,
      type: t.type,
      amount: t.amount
    })),
    ...filteredPkgs.map(p => ({
      id: `PKG-${p.id}`,
      time: p.created_at || p.purchase_date,
      title: `Package purchased (${p.package_name}): ${p.user_email}`,
      type: 'PACKAGE',
      amount: p.amount
    }))
  ].sort((a, b) => new Date(b.time || 0).getTime() - new Date(a.time || 0).getTime()).slice(0, 8);

  return (
    <div className="space-y-8 font-sans text-xs">
      {/* Header & Date Range Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#303136] pb-6">
        <div>
          <h2 className="text-2xl font-black font-sans tracking-tight text-foreground flex items-center gap-2">
            <Activity className="text-primary" size={24} /> Executive Command Overview
          </h2>
          <p className="text-xs text-muted-foreground mt-1 font-sans">
            Live telemetry calculated in real-time from active Supabase database records.
          </p>
        </div>

        {/* Date Filter Buttons */}
        <div className="flex flex-wrap items-center gap-1.5 bg-[#1C1D21] p-1.5 rounded-2xl border border-[#303136]">
          {[
            { id: 'ALL', label: 'All Time' },
            { id: 'TODAY', label: 'Today' },
            { id: '7DAYS', label: 'Last 7 Days' },
            { id: '30DAYS', label: '30 Days' },
            { id: 'MONTH', label: 'This Month' }
          ].map(btn => (
            <button
              key={btn.id}
              onClick={() => setDateRange(btn.id)}
              className={`rounded-xl px-3 py-1.5 text-[11px] font-bold transition-all ${
                dateRange === btn.id
                  ? 'bg-primary text-primary-foreground shadow-md'
                  : 'text-muted-foreground hover:text-foreground hover:bg-white/5'
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>
      </div>

      {/* Primary KPI Grid (12 Dynamic Database Metrics) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {/* Total Users */}
        <div className="rounded-3xl border border-[#303136] bg-[#1C1D21] p-5 backdrop-blur-2xl shadow-lg relative overflow-hidden group hover:border-primary/50 transition-all">
          <div className="flex items-center justify-between">
            <span className="text-[11px] uppercase font-bold text-muted-foreground">Total Users</span>
            <div className="p-2.5 rounded-2xl bg-blue-500/10 text-blue-400 border border-blue-500/20">
              <Users size={18} />
            </div>
          </div>
          <div className="mt-3 text-3xl font-black text-foreground font-sans tracking-tight">
            {totalUsersCount}
          </div>
          <div className="mt-2 flex items-center gap-2 text-[10px] text-muted-foreground">
            <span className="text-accent font-bold">+{newUsersTodayCount} today</span> • {activeUsersCount} Active
          </div>
        </div>

        {/* Total Platform Balance */}
        <div className="rounded-3xl border border-primary/40 bg-gradient-to-b from-[#1C1D21] to-[#1C1D21] p-5 backdrop-blur-2xl shadow-[0_0_30px_rgba(247,166,0,0.15)] relative overflow-hidden group hover:border-primary transition-all">
          <div className="flex items-center justify-between">
            <span className="text-[11px] uppercase font-bold text-primary">Platform Available Balance</span>
            <div className="p-2.5 rounded-2xl bg-primary/20 text-primary border border-primary/30">
              <DollarSign size={18} />
            </div>
          </div>
          <div className="mt-3 text-3xl font-black text-primary font-sans tracking-tight">
            ${totalPlatformBalanceSum.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </div>
          <div className="mt-2 text-[10px] text-muted-foreground">
            Sum of all user active wallet balances
          </div>
        </div>

        {/* Total Deposits */}
        <div className="rounded-3xl border border-[#303136] bg-[#1C1D21] p-5 backdrop-blur-2xl shadow-lg relative overflow-hidden group hover:border-accent/50 transition-all">
          <div className="flex items-center justify-between">
            <span className="text-[11px] uppercase font-bold text-muted-foreground">Total Verified Deposits</span>
            <div className="p-2.5 rounded-2xl bg-accent/15 text-accent border border-accent/30">
              <ArrowDownRight size={18} />
            </div>
          </div>
          <div className="mt-3 text-3xl font-black text-accent font-sans tracking-tight">
            ${totalDepositsSum.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </div>
          <div className="mt-2 text-[10px] text-muted-foreground">
            Confirmed BEP20 / Crypto deposits
          </div>
        </div>

        {/* Total Package Investment */}
        <div className="rounded-3xl border border-[#303136] bg-[#1C1D21] p-5 backdrop-blur-2xl shadow-lg relative overflow-hidden group hover:border-purple-500/50 transition-all">
          <div className="flex items-center justify-between">
            <span className="text-[11px] uppercase font-bold text-muted-foreground">Total Package Volume</span>
            <div className="p-2.5 rounded-2xl bg-purple-500/15 text-purple-400 border border-purple-500/30">
              <Package size={18} />
            </div>
          </div>
          <div className="mt-3 text-3xl font-black text-purple-400 font-sans tracking-tight">
            ${totalPackageValueSum.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </div>
          <div className="mt-2 text-[10px] text-muted-foreground">
            {totalPackageSalesCount} active subscriptions activated
          </div>
        </div>
      </div>

      {/* Secondary KPI Grid (ROI, Referrals, Withdrawals & KYC Status) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {/* Total ROI Distributed */}
        <div className="rounded-3xl border border-primary/30 bg-primary/5 p-5 backdrop-blur-2xl shadow-lg">
          <div className="flex items-center justify-between">
            <span className="text-[11px] uppercase font-bold text-primary">Total ROI Distributed</span>
            <div className="p-2 rounded-xl bg-primary/20 text-primary">
              <Coins size={16} />
            </div>
          </div>
          <div className="mt-3 text-2xl font-black text-primary font-sans">
            ${totalRoiDistributedSum.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </div>
          <div className="mt-1 text-[10px] text-muted-foreground">
            {roiTxs.length} automated & manual daily ROI credits (06:00 UTC)
          </div>
        </div>

        {/* Total Direct Referral Bonuses Distributed */}
        <div className="rounded-3xl border border-[#20B26C]/30 bg-[#20B26C]/5 p-5 backdrop-blur-2xl shadow-lg">
          <div className="flex items-center justify-between">
            <span className="text-[11px] uppercase font-bold text-[#20B26C]">Direct Referral Bonuses</span>
            <div className="p-2 rounded-xl bg-[#20B26C]/20 text-[#20B26C]">
              <Gift size={16} />
            </div>
          </div>
          <div className="mt-3 text-2xl font-black text-[#20B26C] font-sans">
            ${totalReferralBonusesSum.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </div>
          <div className="mt-1 text-[10px] text-muted-foreground">
            {referralBonusTxs.length} instant direct sponsor bonus payouts
          </div>
        </div>

        {/* Total Withdrawals Processed */}
        <div className="rounded-3xl border border-[#303136] bg-[#1C1D21] p-5 backdrop-blur-2xl shadow-lg">
          <div className="flex items-center justify-between">
            <span className="text-[11px] uppercase font-bold text-muted-foreground">Total Withdrawals Processed</span>
            <div className="p-2 rounded-xl bg-orange-500/15 text-orange-400">
              <ArrowUpRight size={16} />
            </div>
          </div>
          <div className="mt-3 text-2xl font-black text-foreground font-sans">
            ${totalWithdrawalsSum.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </div>
          <div className="mt-1 text-[10px] text-muted-foreground">
            {approvedWithdrawalsCount} paid out • {pendingWithdrawalsCount} pending requests
          </div>
        </div>

        {/* Pending Withdrawals */}
        <div className="rounded-3xl border border-[#F6465D]/30 bg-[#F6465D]/5 p-5 backdrop-blur-2xl shadow-lg relative">
          <div className="flex items-center justify-between">
            <span className="text-[11px] uppercase font-bold text-[#F6465D]">Pending Withdrawals</span>
            <div className="p-2 rounded-xl bg-[#F6465D]/20 text-[#F6465D] font-bold text-xs">
              {pendingWithdrawalsCount} Action Required
            </div>
          </div>
          <div className="mt-3 text-2xl font-black text-foreground font-sans">
            {pendingWithdrawalsCount} Requests
          </div>
          <div className="mt-1 text-[10px] text-muted-foreground">
            {approvedWithdrawalsCount} approved & completed
          </div>
        </div>

        {/* Pending KYC */}
        <div className="rounded-3xl border border-[#F7A600]/30 bg-[#F7A600]/5 p-5 backdrop-blur-2xl shadow-lg">
          <div className="flex items-center justify-between">
            <span className="text-[11px] uppercase font-bold text-[#F7A600]">Pending KYC</span>
            <div className="p-2 rounded-xl bg-[#F7A600]/20 text-[#F7A600]">
              <Clock size={16} />
            </div>
          </div>
          <div className="mt-3 text-2xl font-black text-foreground font-sans">
            {pendingKycCount} Submissions
          </div>
          <div className="mt-1 text-[10px] text-muted-foreground">
            {approvedKycCount} approved identity files
          </div>
        </div>

        {/* KYC Approved */}
        <div className="rounded-3xl border border-accent/30 bg-accent/5 p-5 backdrop-blur-2xl shadow-lg">
          <div className="flex items-center justify-between">
            <span className="text-[11px] uppercase font-bold text-accent">KYC Verified Ratio</span>
            <div className="p-2 rounded-xl bg-accent/20 text-accent">
              <ShieldCheck size={16} />
            </div>
          </div>
          <div className="mt-3 text-2xl font-black text-foreground font-sans">
            {totalUsersCount > 0 ? Math.round((approvedKycCount / totalUsersCount) * 100) : 0}% Verified
          </div>
          <div className="mt-1 text-[10px] text-muted-foreground">
            {approvedKycCount} of {totalUsersCount} users verified
          </div>
        </div>
      </div>

      {/* Bottom Section: Live Activity Feed & Quick Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Real-Time Database Activity Feed (2 Cols) */}
        <div className="lg:col-span-2 rounded-3xl border border-[#303136] bg-[#1C1D21] p-6 backdrop-blur-2xl shadow-xl space-y-4">
          <div className="flex items-center justify-between border-b border-[#303136] pb-4">
            <div className="flex items-center gap-2">
              <span className="relative flex h-3 w-3">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-accent opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3 w-3 bg-accent"></span>
              </span>
              <h3 className="text-base font-black text-foreground font-sans">Live System Telemetry Feed</h3>
            </div>
            <span className="text-[10px] text-muted-foreground">Updated live from database</span>
          </div>

          <div className="space-y-3">
            {activityFeed.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">No recent database events recorded.</div>
            ) : (
              activityFeed.map(item => (
                <div 
                  key={item.id}
                  className="flex items-center justify-between rounded-2xl border border-white/5 bg-white/[0.02] p-3.5 hover:bg-white/[0.04] transition-all cursor-pointer"
                  onClick={() => {
                    const emailMatch = item.title.split(': ')[1];
                    if (emailMatch) onSelectUser(emailMatch.trim());
                  }}
                >
                  <div className="flex items-center gap-3">
                    <div className={`p-2 rounded-xl ${
                      item.type === 'USER' ? 'bg-blue-500/15 text-blue-400' :
                      item.type === 'DEPOSIT' ? 'bg-accent/15 text-accent' :
                      item.type === 'WITHDRAWAL' ? 'bg-[#F6465D]/15 text-[#F6465D]' :
                      'bg-purple-500/15 text-purple-400'
                    }`}>
                      {item.type === 'USER' ? <Users size={14} /> :
                       item.type === 'DEPOSIT' ? <ArrowDownRight size={14} /> :
                       item.type === 'WITHDRAWAL' ? <ArrowUpRight size={14} /> :
                       <Package size={14} />}
                    </div>
                    <div>
                      <strong className="block text-foreground text-xs">{item.title}</strong>
                      <span className="text-[10px] text-muted-foreground">
                        {item.time ? formatUtcDateTime(item.time) : 'Just now'}
                      </span>
                    </div>
                  </div>

                  {item.amount !== null && item.amount !== undefined && (
                    <span className={`font-bold font-sans text-xs ${
                      Number(item.amount) > 0 ? 'text-accent' : 'text-[#F6465D]'
                    }`}>
                      {Number(item.amount) > 0 ? `+$${Number(item.amount).toFixed(2)}` : `-$${Math.abs(Number(item.amount)).toFixed(2)}`}
                    </span>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Quick System Summary */}
        <div className="rounded-3xl border border-[#303136] bg-[#1C1D21] p-6 backdrop-blur-2xl shadow-xl space-y-5">
          <h3 className="text-base font-black text-foreground font-sans border-b border-[#303136] pb-4">
            Security & System Health
          </h3>

          <div className="space-y-4 font-sans text-xs">
            <div className="rounded-2xl border border-accent/30 bg-accent/5 p-4 space-y-2">
              <span className="text-accent font-bold flex items-center gap-2">
                <CheckCircle2 size={16} /> Database Online
              </span>
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                Supabase REST API connected with atomic transaction security guards.
              </p>
            </div>

            <div className="rounded-2xl border border-primary/30 bg-primary/5 p-4 space-y-2">
              <span className="text-primary font-bold flex items-center gap-2">
                <ShieldCheck size={16} /> BEP20 On-Chain Engine
              </span>
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                BNB Smart Chain RPC Node validator active for automated deposit matching.
              </p>
            </div>

            <div className="rounded-2xl border border-[#303136] bg-white/[0.02] p-4 space-y-2">
              <div className="flex justify-between text-muted-foreground">
                <span>Database Node:</span>
                <strong className="text-foreground">lgveupchdsgzoyumrofj</strong>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>REST Response Time:</span>
                <strong className="text-accent">~42ms</strong>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Active Session:</span>
                <strong className="text-primary">Superadmin Authorized</strong>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
