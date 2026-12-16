import React, { useState, useEffect } from 'react';
import {
  Users,
  Search,
  ShieldCheck,
  X,
  Package,
  DollarSign,
  ExternalLink,
  RefreshCw,
  Download,
  Copy,
  Check,
  Coins,
  Gift,
  ArrowDownRight,
  ArrowUpRight,
} from 'lucide-react';
import {
  fetchUser360ProfileFromDb,
  formatUserId,
  formatUtcDate,
  formatUtcDateTime,
  formatUtcTime,
  isReferralBonusTransaction,
  isRoiTransaction,
  manuallyCreditPackageRoiInDb,
  matchesUserSearch,
} from '@/lib/supabase';

interface AdminUsersProps {
  users: any[];
  transactions: any[];
  packages: any[];
  kycRequests: any[];
  selectedUserEmail?: string | null;
  selectedEmail?: string | null;
  onSelectUser?: (email: string | null) => void;
  onClearSelectedEmail?: () => void;
  onRefreshData?: () => void;
}

export function AdminUsers({
  users,
  transactions,
  packages,
  selectedUserEmail: propSelectedUserEmail,
  selectedEmail,
  onSelectUser,
  onClearSelectedEmail,
  onRefreshData,
}: AdminUsersProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<'packages' | 'deposits' | 'withdrawals' | 'roi' | 'referrals' | 'all'>('packages');

  // Inline quick Manual ROI credit inside 360° drawer
  const [creditingPkgId, setCreditingPkgId] = useState<string | null>(null);
  const [drawerNotice, setDrawerNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Internal selection fallback state
  const [internalEmail, setInternalEmail] = useState<string | null>(null);
  const activeSelectedEmail =
    (propSelectedUserEmail !== undefined && propSelectedUserEmail !== null ? propSelectedUserEmail : undefined) ??
    selectedEmail ??
    internalEmail;

  const [live360Data, setLive360Data] = useState<any | null>(null);
  const [isLoading360, setIsLoading360] = useState<boolean>(false);

  const handleUserSelect = (email: string | null) => {
    setInternalEmail(email);
    setDrawerTab('packages');
    setDrawerNotice(null);
    if (onSelectUser) onSelectUser(email);
    if (email === null && onClearSelectedEmail) onClearSelectedEmail();
  };

  const refresh360 = (email: string) => {
    setIsLoading360(true);
    fetchUser360ProfileFromDb(email)
      .then((data) => {
        setLive360Data(data);
        setIsLoading360(false);
      })
      .catch((err) => {
        console.error('360 profile error:', err);
        setIsLoading360(false);
      });
  };

  useEffect(() => {
    if (!activeSelectedEmail) {
      setLive360Data(null);
      return;
    }
    refresh360(activeSelectedEmail);
  }, [activeSelectedEmail]);

  const handleCopyUserId = (idStr: string) => {
    try {
      navigator.clipboard.writeText(idStr);
    } catch {}
    setCopiedId(idStr);
    setTimeout(() => setCopiedId(null), 1800);
  };

  // Filtered Users List (Search by Unique User ID NT-XXXXXX, UUID, Email, Name, Ref Code)
  const filteredUsers = users.filter((u) => {
    const matchesSearch = matchesUserSearch(u, searchTerm);
    const matchesStatus =
      statusFilter === 'ALL'
        ? true
        : statusFilter === 'KYC_PENDING'
        ? u.kyc_status === 'PENDING'
        : statusFilter === 'KYC_APPROVED'
        ? u.kyc_status === 'APPROVED'
        : statusFilter === 'KYC_REJECTED'
        ? u.kyc_status === 'REJECTED'
        : statusFilter === 'ACTIVE'
        ? u.kyc_status !== 'REJECTED'
        : true;
    return matchesSearch && matchesStatus;
  });

  // Download Complete Registered User List (CSV)
  const handleDownloadUsersCsv = () => {
    const escapeCsv = (val: any) => {
      const s = String(val ?? '');
      return `"${s.replace(/"/g, '""')}"`;
    };

    const headers = [
      'User ID',
      'Full Name',
      'Email',
      'Registration Date (UTC)',
      'Registration Time (UTC)',
      'Phone',
      'Country',
      'KYC Status',
      'Available Balance (USDT)',
      'Total Deposited (USDT)',
      'Total Withdrawn (USDT)',
      'Purchased Packages Count',
      'Package Investment Volume (USDT)',
      'Total Daily ROI Received (USDT)',
      'Total Direct Referral Bonuses (USDT)',
      'Referral Code',
      'Sponsor Email',
      'Direct Referrals Count',
    ];

    const rows = users.map((u) => {
      const uEmail = (u.email || '').toLowerCase().trim();
      const uTxs = transactions.filter((t) => (t.user_email || '').toLowerCase().trim() === uEmail);
      const uPkgs = packages.filter((p) => (p.user_email || '').toLowerCase().trim() === uEmail);

      const deposits = uTxs
        .filter((t) => (t.type || '').toUpperCase().includes('DEPOSIT') && (t.status === 'COMPLETED' || t.status === 'APPROVED' || !t.status))
        .reduce((s, t) => s + Math.abs(Number(t.amount || 0)), 0);
      const withdrawals = uTxs
        .filter((t) => (t.type || '').toUpperCase().includes('WITHDRAW') && (t.status === 'COMPLETED' || t.status === 'APPROVED'))
        .reduce((s, t) => s + Math.abs(Number(t.amount || 0)), 0);
      const pkgVol = uPkgs.reduce((s, p) => s + Number(p.amount || 0), 0);
      const roiSum = uTxs.filter(isRoiTransaction).reduce((s, t) => s + Math.abs(Number(t.amount || 0)), 0);
      const refBonusSum = uTxs.filter(isReferralBonusTransaction).reduce((s, t) => s + Math.abs(Number(t.amount || 0)), 0);
      const refCodeUpper = (u.referral_code || '').toUpperCase().trim();
      const directRefs = users.filter(
        (other) =>
          (other.email || '').toLowerCase().trim() !== uEmail &&
          ((other.sponsor_email || '').toLowerCase().trim() === uEmail ||
            (refCodeUpper && (other.sponsor_code || '').toUpperCase().trim() === refCodeUpper))
      ).length;

      return [
        formatUserId(u),
        u.full_name || uEmail.split('@')[0],
        u.email || '',
        formatUtcDate(u.created_at),
        formatUtcTime(u.created_at),
        u.phone || '',
        u.country || '',
        u.kyc_status || 'UNVERIFIED',
        Number(u.wallet_balance || 0).toFixed(2),
        Math.max(deposits, pkgVol).toFixed(2),
        withdrawals.toFixed(2),
        uPkgs.length,
        pkgVol.toFixed(2),
        roiSum.toFixed(2),
        refBonusSum.toFixed(2),
        u.referral_code || '',
        u.sponsor_email || '',
        directRefs,
      ]
        .map(escapeCsv)
        .join(',');
    });

    const csvContent = [headers.map(escapeCsv).join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `nexatraders-registered-users-${new Date().toISOString().substring(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Selected User Object & Computations for 360° Drawer
  const selectedUserObj = activeSelectedEmail
    ? users.find((u) => (u.email || '').toLowerCase() === activeSelectedEmail.toLowerCase()) || {
        email: activeSelectedEmail,
        full_name: activeSelectedEmail.split('@')[0],
        wallet_balance: 0,
      }
    : null;

  const emailLower = (activeSelectedEmail || '').toLowerCase().trim();
  const propTxs = activeSelectedEmail
    ? transactions.filter((t) => (t.user_email || t.email || t.userEmail || '').toLowerCase().trim() === emailLower)
    : [];
  const propPkgs = activeSelectedEmail
    ? packages.filter((p) => (p.user_email || p.email || p.userEmail || '').toLowerCase().trim() === emailLower)
    : [];

  const propTotalDepositsExplicit = propTxs
    .filter((t) => (t.type || '').toUpperCase().includes('DEPOSIT') && (t.status === 'COMPLETED' || t.status === 'APPROVED' || !t.status))
    .reduce((sum, t) => sum + Math.abs(Number(t.amount || 0)), 0);
  const propPackageInvested = propPkgs.reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const propTotalDeposits = Math.max(propTotalDepositsExplicit, propPackageInvested);
  const propTotalWithdrawals = propTxs
    .filter((t) => (t.type || '').toUpperCase().includes('WITHDRAW') && (t.status === 'COMPLETED' || t.status === 'APPROVED'))
    .reduce((sum, t) => sum + Math.abs(Number(t.amount || 0)), 0);
  const propPendingWithdrawals = propTxs
    .filter((t) => (t.type || '').toUpperCase().includes('WITHDRAW') && t.status === 'PENDING')
    .reduce((sum, t) => sum + Math.abs(Number(t.amount || 0)), 0);
  const propTotalRoi = propTxs.filter(isRoiTransaction).reduce((sum, t) => sum + Math.abs(Number(t.amount || 0)), 0);
  const propTotalRefBonus = propTxs.filter(isReferralBonusTransaction).reduce((sum, t) => sum + Math.abs(Number(t.amount || 0)), 0);

  const displayProfile = live360Data?.profile || selectedUserObj;
  const displayBalance = live360Data ? live360Data.walletBalance : Number(selectedUserObj?.wallet_balance || 0);
  const displayDeposits = live360Data ? live360Data.totalDeposited : propTotalDeposits;
  const displayWithdrawals = live360Data ? live360Data.totalWithdrawn : propTotalWithdrawals;
  const displayPendingW = live360Data ? live360Data.pendingWithdrawal : propPendingWithdrawals;
  const displayPkgVol = live360Data ? live360Data.packageVolume : propPackageInvested;
  const displayRoiTotal = live360Data ? live360Data.totalRoiReceived : propTotalRoi;
  const displayRefBonusTotal = live360Data ? live360Data.totalReferralBonus : propTotalRefBonus;
  const displayKycStatus = live360Data ? live360Data.kycStatus : selectedUserObj?.kyc_status || 'NOT_SUBMITTED';

  const displayPkgs = live360Data?.packages?.length ? live360Data.packages : propPkgs;
  const displayTxs = live360Data?.recentTransactions?.length ? live360Data.recentTransactions : propTxs;
  const displayDepositHistory = live360Data?.depositHistory || displayTxs.filter((t: any) => (t.type || '').toUpperCase().includes('DEPOSIT'));
  const displayWithdrawalHistory = live360Data?.withdrawalHistory || displayTxs.filter((t: any) => (t.type || '').toUpperCase().includes('WITHDRAW'));
  const displayRoiHistory = live360Data?.roiHistory || displayTxs.filter(isRoiTransaction);
  const displayRefBonusHistory = live360Data?.referralBonusHistory || displayTxs.filter(isReferralBonusTransaction);
  const displayReferredUsers = live360Data?.referredUsers || [];
  const kycDetail = live360Data?.kycDetail;

  const handleQuickManualRoiCredit = async (pkg: any) => {
    const defaultAmt = Number(pkg.daily_roi ?? pkg.dailyRoi ?? 0);
    const input = window.prompt(
      `Manual Daily ROI Credit for ${pkg.package_name || pkg.name} (${pkg.id})\nTarget User: ${emailLower}\nEnter USDT amount to credit:`,
      defaultAmt.toFixed(2)
    );
    if (!input) return;
    const amt = Number(input);
    if (isNaN(amt) || amt <= 0) {
      setDrawerNotice({ type: 'error', text: 'Invalid amount entered.' });
      return;
    }

    setCreditingPkgId(pkg.id);
    setDrawerNotice(null);
    const res = await manuallyCreditPackageRoiInDb(pkg.id, amt, undefined, 'Manual Admin 360° Credit');
    setCreditingPkgId(null);

    if (res.success) {
      setDrawerNotice({
        type: 'success',
        text: `Credited +$${Number(res.amountCredited || 0).toFixed(2)} USDT Daily ROI to ${res.userEmail}. Updated Wallet: $${Number(res.updatedWallet || 0).toFixed(2)} USDT.`,
      });
      if (activeSelectedEmail) refresh360(activeSelectedEmail);
      if (onRefreshData) onRefreshData();
    } else {
      setDrawerNotice({ type: 'error', text: res.message || 'Failed to credit ROI.' });
    }
  };

  return (
    <div className="space-y-6 font-sans text-xs">
      {/* Header & Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#303136] pb-6">
        <div>
          <h2 className="text-2xl font-black font-sans tracking-tight text-foreground flex items-center gap-2">
            <Users className="text-primary" size={24} /> Registered User Directory
          </h2>
          <p className="text-xs text-muted-foreground mt-1 font-sans">
            Search users by Unique User ID (NT-XXXXXX), email, or name — inspect complete profiles, wallet history, ROI & referrals.
          </p>
        </div>

        {/* Search, Status Filters & CSV Export */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[230px]">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search User ID (NT-...), Name, Email..."
              className="w-full rounded-xl border border-[#303136] bg-white/[0.03] pl-10 pr-4 py-2.5 text-xs text-foreground outline-none focus:border-primary"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-[#303136] bg-[#1C1D21] px-3.5 py-2.5 text-xs text-foreground outline-none focus:border-primary"
          >
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active Users</option>
            <option value="KYC_PENDING">KYC Pending</option>
            <option value="KYC_APPROVED">KYC Approved</option>
            <option value="KYC_REJECTED">KYC Rejected</option>
          </select>

          <button
            onClick={handleDownloadUsersCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-primary/40 bg-primary/15 px-4 py-2.5 text-xs font-bold text-primary hover:bg-primary/25 transition-all"
            title="Download complete registered users list as CSV"
          >
            <Download size={14} /> Download User List (CSV)
          </button>
        </div>
      </div>

      {/* User Directory Table */}
      <div className="rounded-3xl border border-[#303136] bg-[#1C1D21] p-6 backdrop-blur-2xl shadow-xl overflow-x-auto">
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-[#303136] text-muted-foreground text-[11px] uppercase">
              <th className="pb-3 px-4">Unique User ID</th>
              <th className="pb-3 px-4">User Details</th>
              <th className="pb-3 px-4">Registration Date & Time (UTC)</th>
              <th className="pb-3 px-4">KYC Status</th>
              <th className="pb-3 px-4">Wallet Balance</th>
              <th className="pb-3 px-4">Packages</th>
              <th className="pb-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#303136]/60">
            {filteredUsers.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-muted-foreground">
                  No registered users found matching search criteria.
                </td>
              </tr>
            ) : (
              filteredUsers.map((user) => {
                const uEmail = (user.email || '').toLowerCase();
                const pkgsCount = packages.filter((p) => (p.user_email || p.email || '').toLowerCase() === uEmail).length;
                const uid = formatUserId(user);
                return (
                  <tr key={user.id || user.email} className="hover:bg-white/[0.02] transition-all">
                    <td className="py-4 px-4">
                      <button
                        type="button"
                        onClick={() => handleCopyUserId(uid)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-primary/35 bg-primary/10 px-2.5 py-1 text-[11px] font-bold text-primary hover:bg-primary/20"
                        title="Click to copy Unique User ID"
                      >
                        <span>{uid}</span>
                        {copiedId === uid ? <Check size={11} className="text-accent" /> : <Copy size={11} />}
                      </button>
                    </td>
                    <td className="py-4 px-4">
                      <strong className="block text-foreground text-xs">{user.full_name || user.email.split('@')[0]}</strong>
                      <span className="text-[11px] text-muted-foreground">{user.email}</span>
                    </td>
                    <td className="py-4 px-4">
                      <span className="block text-foreground font-medium">{formatUtcDate(user.created_at)}</span>
                      <span className="text-[10px] text-muted-foreground">{formatUtcTime(user.created_at)}</span>
                    </td>
                    <td className="py-4 px-4">
                      <span
                        className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase border ${
                          user.kyc_status === 'APPROVED'
                            ? 'bg-accent/15 text-accent border-accent/30'
                            : user.kyc_status === 'PENDING'
                            ? 'bg-[#F7A600]/15 text-[#F7A600] border-[#F7A600]/30'
                            : user.kyc_status === 'REJECTED'
                            ? 'bg-[#F6465D]/15 text-[#F6465D] border-[#F6465D]/30'
                            : 'bg-white/10 text-muted-foreground border-[#303136]'
                        }`}
                      >
                        {user.kyc_status || 'UNVERIFIED'}
                      </span>
                    </td>
                    <td className="py-4 px-4 font-bold text-primary text-sm">
                      ${Number(user.wallet_balance || 0).toFixed(2)} USDT
                    </td>
                    <td className="py-4 px-4">
                      <span className="rounded-xl bg-purple-500/10 px-2.5 py-1 font-bold text-purple-400 border border-purple-500/20">
                        {pkgsCount} {pkgsCount === 1 ? 'Package' : 'Packages'}
                      </span>
                    </td>
                    <td className="py-4 px-4 text-right">
                      <button
                        onClick={() => handleUserSelect(user.email)}
                        className="rounded-xl border border-primary/40 bg-primary/10 px-3 py-1.5 font-bold text-primary hover:bg-primary/20 transition-all inline-flex items-center gap-1 text-[11px]"
                      >
                        View 360° Profile <ExternalLink size={13} />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* 360° USER DETAILS DRAWER / MODAL */}
      {selectedUserObj && (
        <div className="fixed inset-0 z-50 flex items-center justify-end bg-black/80 p-3 sm:p-4 backdrop-blur-md">
          <div className="w-full max-w-3xl h-full max-h-[94vh] overflow-y-auto rounded-3xl border border-[#303136] bg-[#1C1D21] p-5 sm:p-8 shadow-2xl space-y-6 relative font-sans">
            {/* Header */}
            <div className="flex items-start justify-between border-b border-[#303136] pb-4 gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-lg border border-primary/40 bg-primary/15 px-2.5 py-0.5 text-[11px] font-black text-primary">
                    ID: {formatUserId(displayProfile)}
                  </span>
                  <span className="text-[10px] uppercase text-muted-foreground font-bold">USER 360° ACTIVITY PROFILE</span>
                  {isLoading360 && (
                    <span className="inline-flex items-center gap-1 text-[10px] text-accent animate-pulse">
                      <RefreshCw size={11} className="animate-spin" /> Syncing Live DB...
                    </span>
                  )}
                </div>
                <h3 className="text-xl font-black text-foreground mt-1">{displayProfile?.full_name || selectedUserObj.email}</h3>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground mt-1">
                  <span>{selectedUserObj.email}</span>
                  <span>Registered: <strong className="text-foreground">{formatUtcDateTime(displayProfile?.created_at)}</strong></span>
                  {displayProfile?.referral_code && (
                    <span className="text-primary font-bold">Ref Code: {displayProfile.referral_code}</span>
                  )}
                  {displayProfile?.sponsor_email && (
                    <span className="text-accent">Sponsor: {displayProfile.sponsor_email}</span>
                  )}
                </div>
              </div>
              <button
                onClick={() => handleUserSelect(null)}
                className="rounded-xl p-2 text-muted-foreground hover:bg-white/10 hover:text-foreground shrink-0"
              >
                <X size={20} />
              </button>
            </div>

            {drawerNotice && (
              <div
                className={`rounded-2xl border p-3.5 text-xs font-semibold ${
                  drawerNotice.type === 'success'
                    ? 'border-accent/40 bg-accent/10 text-accent'
                    : 'border-[#F6465D]/40 bg-[#F6465D]/10 text-[#F6465D]'
                }`}
              >
                {drawerNotice.text}
              </div>
            )}

            {/* 8 Financial & Activity KPI Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-2xl border border-primary/30 bg-primary/5 p-3.5">
                <span className="text-[10px] uppercase text-muted-foreground block font-bold">Wallet Balance</span>
                <strong className="text-base font-black text-primary">${displayBalance.toFixed(2)}</strong>
              </div>
              <div className="rounded-2xl border border-accent/30 bg-accent/5 p-3.5">
                <span className="text-[10px] uppercase text-muted-foreground block font-bold">Total Deposited</span>
                <strong className="text-base font-black text-accent">${displayDeposits.toFixed(2)}</strong>
              </div>
              <div className="rounded-2xl border border-orange-500/30 bg-orange-500/5 p-3.5">
                <span className="text-[10px] uppercase text-muted-foreground block font-bold">Total Withdrawn</span>
                <strong className="text-base font-black text-orange-400">${displayWithdrawals.toFixed(2)}</strong>
                {displayPendingW > 0 && (
                  <span className="block text-[9px] text-[#F6465D] font-bold">Pending: ${displayPendingW.toFixed(2)}</span>
                )}
              </div>
              <div className="rounded-2xl border border-purple-500/30 bg-purple-500/5 p-3.5">
                <span className="text-[10px] uppercase text-muted-foreground block font-bold">Package Volume</span>
                <strong className="text-base font-black text-purple-400">${displayPkgVol.toFixed(2)}</strong>
              </div>
              <div className="rounded-2xl border border-primary/25 bg-white/[0.02] p-3.5">
                <span className="text-[10px] uppercase text-muted-foreground block font-bold">Daily ROI Received</span>
                <strong className="text-base font-black text-primary">${displayRoiTotal.toFixed(2)}</strong>
              </div>
              <div className="rounded-2xl border border-[#20B26C]/30 bg-[#20B26C]/5 p-3.5">
                <span className="text-[10px] uppercase text-muted-foreground block font-bold">Referral Bonuses</span>
                <strong className="text-base font-black text-[#20B26C]">${displayRefBonusTotal.toFixed(2)}</strong>
              </div>
              <div className="rounded-2xl border border-blue-500/30 bg-blue-500/5 p-3.5">
                <span className="text-[10px] uppercase text-muted-foreground block font-bold">Referred Users</span>
                <strong className="text-base font-black text-blue-400">{displayReferredUsers.length} Users</strong>
              </div>
              <div className="rounded-2xl border border-[#303136] bg-white/5 p-3.5">
                <span className="text-[10px] uppercase text-muted-foreground block font-bold">KYC Status</span>
                <span
                  className={`inline-block mt-0.5 rounded-full px-2 py-0.5 text-[10px] font-black uppercase border ${
                    displayKycStatus === 'APPROVED'
                      ? 'bg-accent/20 text-accent border-accent/40'
                      : displayKycStatus === 'PENDING'
                      ? 'bg-[#F7A600]/20 text-[#F7A600] border-[#F7A600]/40'
                      : displayKycStatus === 'REJECTED'
                      ? 'bg-[#F6465D]/20 text-[#F6465D] border-[#F6465D]/40'
                      : 'bg-white/10 text-muted-foreground border-[#303136]'
                  }`}
                >
                  {displayKycStatus}
                </span>
              </div>
            </div>

            {/* KYC Document Summary if present */}
            {kycDetail && (
              <div className="rounded-2xl border border-[#303136] bg-white/[0.02] p-4 space-y-2">
                <h4 className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-2">
                  <ShieldCheck size={15} className="text-accent" /> Submitted KYC Verification
                </h4>
                <div className="grid grid-cols-3 gap-3 text-[11px]">
                  <div>
                    <span className="text-muted-foreground block">Doc Type</span>
                    <strong className="text-foreground">{kycDetail.document_type || 'PASSPORT'}</strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">ID Number</span>
                    <strong className="text-primary">{kycDetail.document_number || 'N/A'}</strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Submitted (UTC)</span>
                    <span className="text-foreground">{formatUtcDate(kycDetail.submitted_at)}</span>
                  </div>
                </div>
              </div>
            )}

            {/* Category Tabs inside 360° Drawer */}
            <div className="flex flex-wrap gap-1.5 border-b border-[#303136] pb-3">
              {[
                { id: 'packages', label: `Packages (${displayPkgs.length})` },
                { id: 'deposits', label: `Deposits (${displayDepositHistory.length})` },
                { id: 'withdrawals', label: `Withdrawals (${displayWithdrawalHistory.length})` },
                { id: 'roi', label: `Daily ROI (${displayRoiHistory.length})` },
                { id: 'referrals', label: `Referrals & Team (${displayReferredUsers.length})` },
                { id: 'all', label: `All Transactions (${displayTxs.length})` },
              ].map((t) => (
                <button
                  key={t.id}
                  onClick={() => setDrawerTab(t.id as any)}
                  className={`rounded-xl px-3 py-1.5 text-[11px] font-bold transition-all ${
                    drawerTab === t.id
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-white/5 text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* TAB 1: PACKAGES (+ Quick Manual ROI Credit) */}
            {drawerTab === 'packages' && (
              <div className="space-y-3">
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Package size={16} className="text-purple-400" /> Purchased Packages ({displayPkgs.length})
                </h4>
                {displayPkgs.length === 0 ? (
                  <div className="p-5 rounded-xl border border-white/5 bg-white/[0.01] text-muted-foreground text-center">
                    No packages purchased by this user.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {displayPkgs.map((pkg: any) => (
                      <div key={pkg.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl border border-[#303136] bg-white/[0.02]">
                        <div>
                          <div className="flex items-center gap-2">
                            <strong className="text-foreground text-xs">{pkg.package_name || pkg.name} Plan</strong>
                            <span className="text-[10px] text-primary font-bold">({pkg.id})</span>
                          </div>
                          <span className="text-[10px] text-muted-foreground block mt-0.5">
                            Purchased: {pkg.purchase_date || formatUtcDate(pkg.created_at)} · Daily ROI: ${Number(pkg.daily_roi ?? pkg.dailyRoi ?? 0).toFixed(2)}/day · Earned: ${Number(pkg.earned_roi ?? pkg.earnedRoi ?? 0).toFixed(2)} / ${Number(pkg.total_roi_cap ?? pkg.totalRoiCap ?? 0).toFixed(2)}
                          </span>
                        </div>
                        <div className="flex items-center gap-3">
                          <div className="text-right">
                            <span className="font-bold text-primary text-xs block">${Number(pkg.amount || 0).toFixed(2)} USDT</span>
                            <span className={`text-[9px] font-bold uppercase ${pkg.status === 'COMPLETED' ? 'text-accent' : 'text-primary'}`}>
                              {pkg.status || 'ACTIVE'}
                            </span>
                          </div>
                          {(pkg.status || 'ACTIVE') === 'ACTIVE' && (
                            <button
                              onClick={() => handleQuickManualRoiCredit(pkg)}
                              disabled={creditingPkgId === pkg.id}
                              className="inline-flex items-center gap-1 rounded-xl border border-accent/40 bg-accent/15 px-2.5 py-1.5 text-[10px] font-bold text-accent hover:bg-accent/25 disabled:opacity-50"
                            >
                              <Coins size={12} /> {creditingPkgId === pkg.id ? 'Crediting...' : 'Manual ROI'}
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: DEPOSITS HISTORY */}
            {drawerTab === 'deposits' && (
              <div className="space-y-3">
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <ArrowDownRight size={16} className="text-accent" /> Complete Deposit History ({displayDepositHistory.length})
                </h4>
                {displayDepositHistory.length === 0 ? (
                  <div className="p-5 rounded-xl border border-white/5 bg-white/[0.01] text-muted-foreground text-center">
                    No deposit records found for this user.
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                    {displayDepositHistory.map((tx: any) => {
                      const hashMatch = (tx.description || '').match(/0x[a-fA-F0-9]{64}/);
                      const hashStr = hashMatch ? hashMatch[0] : '';
                      return (
                        <div key={tx.id} className="p-3.5 rounded-xl border border-accent/20 bg-accent/5 space-y-1.5">
                          <div className="flex justify-between items-center">
                            <strong className="text-accent text-xs">+${Math.abs(Number(tx.amount || 0)).toFixed(2)} USDT</strong>
                            <span className="text-[10px] text-muted-foreground">{formatUtcDateTime(tx.created_at || tx.date)}</span>
                          </div>
                          <div className="text-[11px] text-foreground">{tx.description || 'USDT Deposit'}</div>
                          {hashStr && (
                            <div className="flex items-center justify-between gap-2 bg-black/40 px-2.5 py-1.5 rounded-lg border border-[#303136] text-[10px]">
                              <span className="text-primary truncate font-bold">{hashStr}</span>
                              <a
                                href={`https://bscscan.com/tx/${hashStr}`}
                                target="_blank"
                                rel="noreferrer"
                                className="text-accent hover:underline flex items-center gap-1 shrink-0 font-bold"
                              >
                                BscScan <ExternalLink size={11} />
                              </a>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: WITHDRAWAL HISTORY */}
            {drawerTab === 'withdrawals' && (
              <div className="space-y-3">
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <ArrowUpRight size={16} className="text-orange-400" /> Complete Withdrawal History ({displayWithdrawalHistory.length})
                </h4>
                {displayWithdrawalHistory.length === 0 ? (
                  <div className="p-5 rounded-xl border border-white/5 bg-white/[0.01] text-muted-foreground text-center">
                    No withdrawal records found for this user.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {displayWithdrawalHistory.map((tx: any) => (
                      <div key={tx.id} className="flex justify-between items-center p-3 rounded-xl border border-[#303136] bg-white/[0.02]">
                        <div>
                          <strong className="text-foreground text-xs block">{tx.description || 'USDT Withdrawal'}</strong>
                          <span className="text-[10px] text-muted-foreground">{formatUtcDateTime(tx.created_at || tx.date)}</span>
                        </div>
                        <div className="text-right">
                          <strong className="text-orange-400 text-xs block">-${Math.abs(Number(tx.amount || 0)).toFixed(2)} USDT</strong>
                          <span className="text-[10px] uppercase font-bold text-muted-foreground">{tx.status}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: DAILY ROI HISTORY */}
            {drawerTab === 'roi' && (
              <div className="space-y-3">
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Coins size={16} className="text-primary" /> Daily ROI Credits Received ({displayRoiHistory.length})
                </h4>
                {displayRoiHistory.length === 0 ? (
                  <div className="p-5 rounded-xl border border-white/5 bg-white/[0.01] text-muted-foreground text-center">
                    No Daily ROI credits recorded yet for this user.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {displayRoiHistory.map((tx: any) => (
                      <div key={tx.id} className="flex justify-between items-center p-3 rounded-xl border border-primary/20 bg-primary/5">
                        <div>
                          <strong className="text-foreground text-xs block">{tx.description || 'Daily ROI Credit'}</strong>
                          <span className="text-[10px] text-muted-foreground">{formatUtcDateTime(tx.created_at || tx.date)}</span>
                        </div>
                        <div className="text-right">
                          <strong className="text-primary text-xs block">+${Math.abs(Number(tx.amount || 0)).toFixed(2)} USDT</strong>
                          <span className="text-[10px] uppercase text-accent font-bold">{tx.status || 'COMPLETED'}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 5: REFERRALS & DIRECT BONUS HISTORY */}
            {drawerTab === 'referrals' && (
              <div className="space-y-5">
                <div className="space-y-2.5">
                  <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                    <Users size={16} className="text-blue-400" /> Referred Users ({displayReferredUsers.length})
                  </h4>
                  {displayReferredUsers.length === 0 ? (
                    <div className="p-4 rounded-xl border border-white/5 bg-white/[0.01] text-muted-foreground text-center">
                      No users have signed up using this user&apos;s referral link yet.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                      {displayReferredUsers.map((refUser: any) => (
                        <div key={refUser.id || refUser.email} className="flex justify-between items-center p-3 rounded-xl border border-[#303136] bg-white/[0.02]">
                          <div>
                            <span className="rounded bg-primary/15 border border-primary/30 px-1.5 py-0.5 text-[9px] font-bold text-primary mr-2">
                              {formatUserId(refUser)}
                            </span>
                            <strong className="text-foreground text-xs">{refUser.full_name || refUser.email}</strong>
                            <span className="block text-[10px] text-muted-foreground mt-0.5">
                              {refUser.email} · Joined {formatUtcDateTime(refUser.created_at)}
                            </span>
                          </div>
                          <button
                            onClick={() => handleUserSelect(refUser.email)}
                            className="text-[10px] font-bold text-primary hover:underline"
                          >
                            Inspect →
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-2.5 border-t border-[#303136] pt-4">
                  <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                    <Gift size={16} className="text-[#20B26C]" /> Direct Referral Bonus History ({displayRefBonusHistory.length})
                  </h4>
                  {displayRefBonusHistory.length === 0 ? (
                    <div className="p-4 rounded-xl border border-white/5 bg-white/[0.01] text-muted-foreground text-center">
                      No direct referral bonuses earned yet.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                      {displayRefBonusHistory.map((tx: any) => (
                        <div key={tx.id} className="flex justify-between items-center p-3 rounded-xl border border-[#20B26C]/20 bg-[#20B26C]/5">
                          <div>
                            <strong className="text-foreground text-xs block">{tx.description || 'Direct Referral Bonus'}</strong>
                            <span className="text-[10px] text-muted-foreground">{formatUtcDateTime(tx.created_at || tx.date)}</span>
                          </div>
                          <strong className="text-[#20B26C] text-xs">+${Math.abs(Number(tx.amount || 0)).toFixed(2)} USDT</strong>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 6: COMPLETE WALLET TRANSACTION LEDGER */}
            {drawerTab === 'all' && (
              <div className="space-y-3">
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <DollarSign size={16} className="text-accent" /> Complete Wallet Transaction History ({displayTxs.length})
                </h4>
                {displayTxs.length === 0 ? (
                  <div className="p-5 rounded-xl border border-white/5 bg-white/[0.01] text-muted-foreground text-center">
                    No transaction records found for this user.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                    {displayTxs.map((tx: any) => (
                      <div key={tx.id} className="flex justify-between items-center p-3 rounded-xl border border-[#303136] bg-white/[0.02]">
                        <div>
                          <span className="inline-block rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-primary mr-2">
                            {tx.type}
                          </span>
                          <span className="text-foreground font-bold text-xs">{tx.description || tx.title || tx.type}</span>
                          <span className="block text-[10px] text-muted-foreground mt-0.5">{formatUtcDateTime(tx.created_at || tx.date)}</span>
                        </div>
                        <div className="text-right shrink-0 ml-3">
                          <strong className={`block text-xs font-bold ${Number(tx.amount) > 0 ? 'text-accent' : 'text-foreground'}`}>
                            {Number(tx.amount) > 0 ? `+$${Number(tx.amount).toFixed(2)}` : `-$${Math.abs(Number(tx.amount)).toFixed(2)}`}
                          </strong>
                          <span className="text-[10px] text-muted-foreground uppercase">{tx.status}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
