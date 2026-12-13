import React, { useEffect, useMemo, useState } from 'react';
import {
  Coins,
  Clock,
  CheckCircle2,
  AlertCircle,
  Play,
  RefreshCw,
  Search,
  Calendar,
  X,
  PlusCircle,
} from 'lucide-react';
import {
  formatUserId,
  formatUtcDateTime,
  getRoiTransactionDateTag,
  getRoiTransactionPkgId,
  isRoiTransaction,
  manuallyCreditPackageRoiInDb,
  matchesUserSearch,
  triggerDailyRoiDistributionApi,
} from '@/lib/supabase';

interface AdminRoiMonitorProps {
  users: any[];
  packages: any[];
  transactions: any[];
  onSelectUser: (email: string) => void;
  onRefreshData: () => void;
}

function getTodayUtcDate() {
  return new Date().toISOString().substring(0, 10);
}

function getCountdownToNext06Utc(nowMs: number) {
  const now = new Date(nowMs);
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 6, 0, 0));
  if (nowMs >= next.getTime()) {
    next.setUTCDate(next.getUTCDate() + 1);
  }
  const diff = Math.max(0, next.getTime() - nowMs);
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  const s = Math.floor((diff % 60000) / 1000);
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
}

export function AdminRoiMonitor({
  users,
  packages,
  transactions,
  onSelectUser,
  onRefreshData,
}: AdminRoiMonitorProps) {
  const [selectedDate, setSelectedDate] = useState<string>(getTodayUtcDate());
  const [activeView, setActiveView] = useState<'ALL' | 'CREDITED' | 'MISSED' | 'HISTORY'>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [nowMs, setNowMs] = useState<number>(Date.now());

  // Batch trigger state
  const [isRunningBatch, setIsRunningBatch] = useState(false);
  const [batchNotice, setBatchNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Manual ROI Modal state
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualPkgId, setManualPkgId] = useState<string>('');
  const [manualAmount, setManualAmount] = useState<string>('');
  const [manualDate, setManualDate] = useState<string>(getTodayUtcDate());
  const [manualNote, setManualNote] = useState<string>('');
  const [isCreditingManual, setIsCreditingManual] = useState(false);
  const [manualStatus, setManualStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const userByEmail = useMemo(() => {
    const map = new Map<string, any>();
    users.forEach((u) => {
      if (u?.email) map.set(u.email.toLowerCase().trim(), u);
    });
    return map;
  }, [users]);

  const roiTransactions = useMemo(
    () =>
      transactions
        .filter(isRoiTransaction)
        .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()),
    [transactions]
  );

  const allTimeRoiTotal = useMemo(
    () => roiTransactions.reduce((sum, tx) => sum + Math.abs(Number(tx.amount || 0)), 0),
    [roiTransactions]
  );

  // Evaluate each active package's status for selectedDate (06:00 AM UTC cutoff)
  const evaluationRows = useMemo(() => {
    const todayUtc = getTodayUtcDate();
    const cutoffMs = Date.parse(`${selectedDate}T06:00:00.000Z`);
    const isPast06Utc = selectedDate < todayUtc || (selectedDate === todayUtc && nowMs >= cutoffMs);

    const dateRoiTxs = roiTransactions.filter((tx) => getRoiTransactionDateTag(tx) === selectedDate);

    return packages
      .filter((pkg) => {
        const rem = Number(pkg.remaining_roi ?? (Number(pkg.total_roi_cap || 0) - Number(pkg.earned_roi || 0)));
        const isActive = (pkg.status || 'ACTIVE') === 'ACTIVE' && rem > 0;
        if (!isActive) return false;

        // Only evaluate packages created on or before selectedDate's 06:00 UTC cutoff
        const createdMs = pkg.created_at
          ? Date.parse(pkg.created_at)
          : pkg.purchase_date
          ? Date.parse(`${pkg.purchase_date}T00:00:00.000Z`)
          : 0;
        return !isNaN(createdMs) ? createdMs <= cutoffMs : true;
      })
      .map((pkg) => {
        const emailLower = (pkg.user_email || pkg.email || '').toLowerCase().trim();
        const userObj = userByEmail.get(emailLower) || { email: emailLower, full_name: emailLower.split('@')[0] };
        const userId = formatUserId(userObj);

        const matchedTx = dateRoiTxs.find((tx) => {
          const txPkg = getRoiTransactionPkgId(tx);
          if (txPkg && txPkg.toLowerCase() === String(pkg.id).toLowerCase()) return true;
          const txEmail = (tx.user_email || '').toLowerCase().trim();
          const desc = (tx.description || '').toLowerCase();
          return txEmail === emailLower && desc.includes(String(pkg.id).toLowerCase());
        });

        const scheduledDaily = Number(pkg.daily_roi ?? pkg.dailyRoi ?? 0);
        const remainingCap = Math.max(
          0,
          Number(pkg.remaining_roi ?? (Number(pkg.total_roi_cap || 0) - Number(pkg.earned_roi || 0)))
        );
        const expectedPayout = Number(Math.min(scheduledDaily, remainingCap).toFixed(2));

        let status: 'CREDITED' | 'MISSED' | 'SCHEDULED' = 'SCHEDULED';
        if (matchedTx) {
          status = 'CREDITED';
        } else if (isPast06Utc) {
          status = 'MISSED';
        }

        return {
          pkg,
          userObj,
          userId,
          emailLower,
          expectedPayout,
          creditedAmount: matchedTx ? Math.abs(Number(matchedTx.amount || 0)) : 0,
          creditedAt: matchedTx?.created_at || null,
          creditedSource: matchedTx
            ? (matchedTx.description || '').toLowerCase().includes('manual')
              ? 'Manual Admin Credit'
              : 'Automated 06:00 UTC'
            : null,
          status,
        };
      });
  }, [packages, roiTransactions, selectedDate, nowMs, userByEmail]);

  const creditedRows = evaluationRows.filter((r) => r.status === 'CREDITED');
  const missedRows = evaluationRows.filter((r) => r.status === 'MISSED');
  const selectedDateTotalDistributed = useMemo(
    () =>
      roiTransactions
        .filter((tx) => getRoiTransactionDateTag(tx) === selectedDate)
        .reduce((sum, tx) => sum + Math.abs(Number(tx.amount || 0)), 0),
    [roiTransactions, selectedDate]
  );

  const visibleRows = useMemo(() => {
    const base =
      activeView === 'CREDITED'
        ? creditedRows
        : activeView === 'MISSED'
        ? missedRows
        : evaluationRows;

    if (!searchTerm.trim()) return base;
    const term = searchTerm.toLowerCase().trim();
    return base.filter(
      (r) =>
        matchesUserSearch(r.userObj, term) ||
        String(r.pkg.id || '').toLowerCase().includes(term) ||
        String(r.pkg.package_name || '').toLowerCase().includes(term)
    );
  }, [activeView, creditedRows, missedRows, evaluationRows, searchTerm]);

  const filteredHistoryTxs = useMemo(() => {
    if (!searchTerm.trim()) return roiTransactions;
    const term = searchTerm.toLowerCase().trim();
    return roiTransactions.filter((tx) => {
      const u = userByEmail.get((tx.user_email || '').toLowerCase().trim());
      return (
        (tx.user_email || '').toLowerCase().includes(term) ||
        (tx.description || '').toLowerCase().includes(term) ||
        (u && matchesUserSearch(u, term))
      );
    });
  }, [roiTransactions, searchTerm, userByEmail]);

  const handleRunAutomatedBatch = async () => {
    setIsRunningBatch(true);
    setBatchNotice(null);
    const res = await triggerDailyRoiDistributionApi(selectedDate);
    setIsRunningBatch(false);
    if (res.success) {
      setBatchNotice({
        type: 'success',
        text: `06:00 UTC Distribution completed for ${res.dateUtc}: Credited ${res.creditedCount} package(s) totaling $${Number(res.totalCreditedUsd || 0).toFixed(2)} USDT (${res.skippedCount} skipped/already credited).`,
      });
      onRefreshData();
    } else {
      setBatchNotice({
        type: 'error',
        text: res.message || 'Failed to trigger ROI distribution batch.',
      });
    }
  };

  const openManualCreditModal = (pkg?: any, forDate?: string) => {
    const targetPkg = pkg || packages.find((p) => (p.status || 'ACTIVE') === 'ACTIVE') || packages[0] || null;
    setManualPkgId(targetPkg?.id || '');
    setManualAmount(targetPkg ? Number(targetPkg.daily_roi || 0).toFixed(2) : '');
    setManualDate(forDate || selectedDate);
    setManualNote(pkg ? `Missed Daily ROI recovery for ${forDate || selectedDate}` : '');
    setManualStatus(null);
    setManualModalOpen(true);
  };

  const handleManualPkgChange = (newPkgId: string) => {
    setManualPkgId(newPkgId);
    const found = packages.find((p) => p.id === newPkgId);
    if (found) {
      setManualAmount(Number(found.daily_roi || 0).toFixed(2));
    }
  };

  const handleConfirmManualCredit = async () => {
    const amt = Number(manualAmount);
    if (!manualPkgId) {
      setManualStatus({ type: 'error', text: 'Please select an active package.' });
      return;
    }
    if (isNaN(amt) || amt <= 0) {
      setManualStatus({ type: 'error', text: 'Enter a valid USDT amount greater than $0.' });
      return;
    }
    setIsCreditingManual(true);
    setManualStatus(null);
    const res = await manuallyCreditPackageRoiInDb(manualPkgId, amt, manualDate, manualNote);
    setIsCreditingManual(false);

    if (res.success) {
      setManualStatus({
        type: 'success',
        text: `Credited +$${Number(res.amountCredited || 0).toFixed(2)} USDT to ${res.userEmail} for ${res.dateTag}. Updated wallet: $${Number(res.updatedWallet || 0).toFixed(2)} USDT.`,
      });
      onRefreshData();
      setTimeout(() => setManualModalOpen(false), 1600);
    } else {
      setManualStatus({ type: 'error', text: res.message || 'Failed to credit ROI.' });
    }
  };

  const selectedManualPkg = packages.find((p) => p.id === manualPkgId);

  return (
    <div className="space-y-6 font-sans text-xs">
      {/* Header & Automated Schedule Status */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <h2 className="text-2xl font-black tracking-tight text-foreground flex items-center gap-2">
            <Coins className="text-primary" size={24} /> Daily ROI Distribution Monitor
          </h2>
          <p className="text-xs text-muted-foreground mt-1">
            Automated daily credit engine runs every day at <strong className="text-primary">06:00 AM UTC</strong> — monitor credited payouts, detect missed users, and issue manual ROI credits.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-[#0c100e] px-3 py-2 text-xs">
            <Calendar size={14} className="text-primary" />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value || getTodayUtcDate())}
              className="bg-transparent text-foreground outline-none text-xs font-bold"
            />
          </div>

          <button
            onClick={() => openManualCreditModal()}
            disabled={packages.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-primary/50 bg-primary/15 px-3.5 py-2.5 text-xs font-bold text-primary hover:bg-primary/25 transition-all disabled:opacity-40"
          >
            <PlusCircle size={14} /> Manual ROI Credit
          </button>

          <button
            onClick={handleRunAutomatedBatch}
            disabled={isRunningBatch}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-primary via-[#f5c542] to-primary px-4 py-2.5 text-xs font-black text-primary-foreground hover:brightness-110 transition-all disabled:opacity-50 shadow-lg shadow-primary/20"
          >
            {isRunningBatch ? <RefreshCw size={14} className="animate-spin" /> : <Play size={14} />}
            <span>{isRunningBatch ? 'Running Distribution...' : 'Run 06:00 UTC Distribution'}</span>
          </button>
        </div>
      </div>

      {/* Live 06:00 AM UTC Telemetry Strip */}
      <div className="rounded-2xl border border-primary/25 bg-gradient-to-r from-[#121915] via-[#0c110f] to-[#0a0d0c] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="grid h-9 w-9 place-items-center rounded-xl border border-primary/40 bg-primary/15 text-primary">
            <Clock size={18} />
          </div>
          <div>
            <strong className="block text-xs text-foreground">
              Automated Daily Schedule: <span className="text-primary">06:00:00 AM UTC</span> (Vercel Cron Active)
            </strong>
            <span className="text-[11px] text-muted-foreground">
              Live Server UTC Clock: <strong className="text-foreground">{new Date(nowMs).toISOString().replace('T', ' ').substring(0, 19)} UTC</strong>
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/30 px-3.5 py-2">
          <span className="text-[10px] uppercase font-bold text-muted-foreground">Next Auto Credit In:</span>
          <strong className="text-sm font-black text-primary tabular-nums">{getCountdownToNext06Utc(nowMs)}</strong>
        </div>
      </div>

      {batchNotice && (
        <div
          className={`rounded-2xl border p-4 text-xs flex items-center justify-between gap-3 ${
            batchNotice.type === 'success'
              ? 'border-accent/40 bg-accent/10 text-accent'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-400'
          }`}
        >
          <div className="flex items-center gap-2">
            {batchNotice.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            <span className="font-semibold">{batchNotice.text}</span>
          </div>
          <button onClick={() => setBatchNotice(null)} className="opacity-70 hover:opacity-100">
            <X size={14} />
          </button>
        </div>
      )}

      {/* 4 Monitoring KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-3xl border border-primary/30 bg-primary/5 p-5">
          <span className="text-[10px] uppercase font-bold text-primary block">ROI Distributed ({selectedDate})</span>
          <strong className="mt-2 block text-2xl font-black text-primary">
            ${selectedDateTotalDistributed.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
          </strong>
          <span className="mt-1 block text-[10px] text-muted-foreground">Total credited for selected UTC date</span>
        </div>

        <div className="rounded-3xl border border-accent/30 bg-accent/5 p-5">
          <span className="text-[10px] uppercase font-bold text-accent block">Successfully Credited</span>
          <strong className="mt-2 block text-2xl font-black text-accent">
            {creditedRows.length} / {evaluationRows.length}
          </strong>
          <span className="mt-1 block text-[10px] text-muted-foreground">Eligible active packages paid</span>
        </div>

        <div className={`rounded-3xl border p-5 ${missedRows.length > 0 ? 'border-rose-500/40 bg-rose-500/10' : 'border-white/10 bg-[#0c100e]'}`}>
          <span className={`text-[10px] uppercase font-bold block ${missedRows.length > 0 ? 'text-rose-400' : 'text-muted-foreground'}`}>
            Missed Daily ROI
          </span>
          <strong className={`mt-2 block text-2xl font-black ${missedRows.length > 0 ? 'text-rose-400' : 'text-foreground'}`}>
            {missedRows.length} {missedRows.length === 1 ? 'Package' : 'Packages'}
          </strong>
          <span className="mt-1 block text-[10px] text-muted-foreground">
            {missedRows.length > 0 ? 'Action: Use 1-click Credit Missed ROI below' : 'Zero missed ROI payouts for this date'}
          </span>
        </div>

        <div className="rounded-3xl border border-white/10 bg-[#0c100e] p-5">
          <span className="text-[10px] uppercase font-bold text-muted-foreground block">All-Time ROI Distributed</span>
          <strong className="mt-2 block text-2xl font-black text-foreground">
            ${allTimeRoiTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
          </strong>
          <span className="mt-1 block text-[10px] text-muted-foreground">{roiTransactions.length} total ROI ledger credits</span>
        </div>
      </div>

      {/* Filter Tabs + Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 bg-[#0c100e] p-1.5 rounded-2xl border border-white/10">
          {[
            { id: 'ALL', label: `All Eligible (${evaluationRows.length})` },
            { id: 'CREDITED', label: `Credited (${creditedRows.length})` },
            { id: 'MISSED', label: `Missed ROI (${missedRows.length})` },
            { id: 'HISTORY', label: `Full ROI Ledger (${roiTransactions.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveView(tab.id as any)}
              className={`rounded-xl px-3.5 py-2 text-[11px] font-bold transition-all ${
                activeView === tab.id
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground hover:bg-white/5'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search User ID, Email, Pkg ID..."
            className="w-full rounded-xl border border-white/15 bg-white/[0.03] pl-9 pr-3 py-2 text-xs text-foreground outline-none focus:border-primary"
          />
        </div>
      </div>

      {/* Main Monitoring Table OR Full ROI Ledger */}
      {activeView !== 'HISTORY' ? (
        <div className="rounded-3xl border border-white/10 bg-[#0c100e] p-6 shadow-xl overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-white/10 text-muted-foreground text-[11px] uppercase">
                <th className="pb-3 px-4">User ID / Account</th>
                <th className="pb-3 px-4">Package</th>
                <th className="pb-3 px-4">Scheduled Daily ROI</th>
                <th className="pb-3 px-4">Status ({selectedDate})</th>
                <th className="pb-3 px-4">Credited Time (UTC)</th>
                <th className="pb-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-muted-foreground">
                    {activeView === 'MISSED'
                      ? `No users missed their daily ROI for ${selectedDate}.`
                      : `No eligible active packages found for ${selectedDate}.`}
                  </td>
                </tr>
              ) : (
                visibleRows.map((row) => (
                  <tr key={row.pkg.id} className="hover:bg-white/[0.02]">
                    <td className="py-3.5 px-4">
                      <button
                        type="button"
                        onClick={() => onSelectUser(row.emailLower)}
                        className="text-left group"
                      >
                        <span className="inline-block rounded bg-primary/15 border border-primary/30 px-1.5 py-0.5 text-[10px] font-bold text-primary mr-2">
                          {row.userId}
                        </span>
                        <strong className="text-foreground group-hover:text-primary transition-colors">
                          {row.userObj.full_name || row.emailLower.split('@')[0]}
                        </strong>
                        <span className="block text-[10px] text-muted-foreground mt-0.5">{row.emailLower}</span>
                      </button>
                    </td>
                    <td className="py-3.5 px-4">
                      <strong className="block text-purple-400">{row.pkg.package_name || row.pkg.name}</strong>
                      <span className="text-[10px] text-muted-foreground">
                        {row.pkg.id} · ${Number(row.pkg.amount || 0).toFixed(2)}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 font-bold text-primary">
                      ${row.expectedPayout.toFixed(2)} USDT
                    </td>
                    <td className="py-3.5 px-4">
                      {row.status === 'CREDITED' && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-accent/40 bg-accent/15 px-2.5 py-1 text-[10px] font-bold text-accent uppercase">
                          <CheckCircle2 size={12} /> Credited (+${row.creditedAmount.toFixed(2)})
                        </span>
                      )}
                      {row.status === 'MISSED' && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-[10px] font-bold text-rose-400 uppercase">
                          <AlertCircle size={12} /> Missed ROI
                        </span>
                      )}
                      {row.status === 'SCHEDULED' && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-yellow-500/40 bg-yellow-500/15 px-2.5 py-1 text-[10px] font-bold text-yellow-400 uppercase">
                          <Clock size={12} /> Scheduled 06:00 UTC
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-muted-foreground">
                      {row.creditedAt ? (
                        <div>
                          <span className="text-foreground block">{formatUtcDateTime(row.creditedAt)}</span>
                          <span className="text-[10px] text-primary">{row.creditedSource}</span>
                        </div>
                      ) : (
                        <span>Not credited yet</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      {row.status !== 'CREDITED' ? (
                        <button
                          onClick={() => openManualCreditModal(row.pkg, selectedDate)}
                          className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-bold transition-all ${
                            row.status === 'MISSED'
                              ? 'bg-rose-500/20 border border-rose-500/40 text-rose-300 hover:bg-rose-500/30'
                              : 'bg-primary/15 border border-primary/40 text-primary hover:bg-primary/25'
                          }`}
                        >
                          <Coins size={13} /> {row.status === 'MISSED' ? 'Credit Missed ROI' : 'Manual Credit'}
                        </button>
                      ) : (
                        <span className="text-[10px] text-accent font-bold">Verified ✓</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded-3xl border border-white/10 bg-[#0c100e] p-6 shadow-xl overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-white/10 text-muted-foreground text-[11px] uppercase">
                <th className="pb-3 px-4">Distribution Date & Time (UTC)</th>
                <th className="pb-3 px-4">User ID / Email</th>
                <th className="pb-3 px-4">Source</th>
                <th className="pb-3 px-4">Details</th>
                <th className="pb-3 px-4">Amount Credited</th>
                <th className="pb-3 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {filteredHistoryTxs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-muted-foreground">
                    No Daily ROI payout transactions recorded yet.
                  </td>
                </tr>
              ) : (
                filteredHistoryTxs.map((tx) => {
                  const u = userByEmail.get((tx.user_email || '').toLowerCase().trim());
                  const isManual = (tx.description || '').toLowerCase().includes('manual');
                  return (
                    <tr key={tx.id} className="hover:bg-white/[0.02]">
                      <td className="py-3.5 px-4 text-foreground font-medium whitespace-nowrap">
                        {formatUtcDateTime(tx.created_at)}
                      </td>
                      <td className="py-3.5 px-4">
                        <button
                          type="button"
                          onClick={() => onSelectUser(tx.user_email)}
                          className="text-left hover:text-primary"
                        >
                          {u && (
                            <span className="inline-block rounded bg-primary/15 border border-primary/30 px-1.5 py-0.5 text-[10px] font-bold text-primary mr-1.5">
                              {formatUserId(u)}
                            </span>
                          )}
                          <strong className="text-foreground">{tx.user_email}</strong>
                        </button>
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                            isManual
                              ? 'border-purple-500/40 bg-purple-500/15 text-purple-300'
                              : 'border-primary/40 bg-primary/15 text-primary'
                          }`}
                        >
                          {isManual ? 'Manual Admin' : 'Auto 06:00 UTC'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-muted-foreground max-w-md">{tx.description || 'Daily ROI Credit'}</td>
                      <td className="py-3.5 px-4 font-bold text-accent text-sm">
                        +${Math.abs(Number(tx.amount || 0)).toFixed(2)} USDT
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="rounded-full border border-accent/30 bg-accent/15 px-2.5 py-0.5 text-[10px] font-bold text-accent uppercase">
                          {tx.status || 'COMPLETED'}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* MANUAL ROI CREDIT MODAL */}
      {manualModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4">
          <div className="w-full max-w-lg rounded-3xl border border-primary/40 bg-[#0d1310] p-6 sm:p-8 shadow-2xl space-y-5 relative">
            <button
              onClick={() => setManualModalOpen(false)}
              className="absolute right-5 top-5 rounded-full p-2 text-muted-foreground hover:bg-white/10 hover:text-foreground"
            >
              <X size={18} />
            </button>

            <div className="flex items-center gap-3 border-b border-white/10 pb-4">
              <div className="grid h-10 w-10 place-items-center rounded-2xl border border-primary/30 bg-primary/15 text-primary">
                <Coins size={20} />
              </div>
              <div>
                <h3 className="text-lg font-bold text-foreground">Manual Daily ROI Credit</h3>
                <p className="text-xs text-muted-foreground">
                  Credit missed or custom Daily ROI directly to a user&apos;s wallet & transaction ledger.
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-foreground block mb-1.5">Select User Package:</label>
                <select
                  value={manualPkgId}
                  onChange={(e) => handleManualPkgChange(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-[#0a0e0c] px-3.5 py-3 text-xs text-foreground outline-none focus:border-primary"
                >
                  <option value="">— Choose an Active Package —</option>
                  {packages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.id} · {p.user_email} · {p.package_name} (${Number(p.daily_roi || 0).toFixed(2)}/day) [{p.status || 'ACTIVE'}]
                    </option>
                  ))}
                </select>
              </div>

              {selectedManualPkg && (
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3.5 space-y-1.5 text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">User Account:</span>
                    <strong className="text-foreground">{selectedManualPkg.user_email}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Earned / Cap:</span>
                    <strong className="text-primary">
                      ${Number(selectedManualPkg.earned_roi || 0).toFixed(2)} / ${Number(selectedManualPkg.total_roi_cap || 0).toFixed(2)} USDT
                    </strong>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-foreground block mb-1.5">ROI Amount (USDT):</label>
                  <input
                    type="number"
                    step="0.01"
                    value={manualAmount}
                    onChange={(e) => setManualAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-sm font-bold text-foreground outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-foreground block mb-1.5">Credit For Date (UTC):</label>
                  <input
                    type="date"
                    value={manualDate}
                    onChange={(e) => setManualDate(e.target.value)}
                    className="w-full rounded-xl border border-white/15 bg-[#0a0e0c] px-3.5 py-2.5 text-xs font-bold text-foreground outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-foreground block mb-1.5">Admin Note (Optional):</label>
                <input
                  type="text"
                  value={manualNote}
                  onChange={(e) => setManualNote(e.target.value)}
                  placeholder="e.g. Missed 06:00 UTC distribution recovery"
                  className="w-full rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-xs text-foreground outline-none focus:border-primary"
                />
              </div>

              {manualStatus && (
                <div
                  className={`rounded-xl border p-3 text-xs flex items-center gap-2 ${
                    manualStatus.type === 'success'
                      ? 'border-accent/40 bg-accent/10 text-accent'
                      : 'border-rose-500/40 bg-rose-500/10 text-rose-400'
                  }`}
                >
                  {manualStatus.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                  <span>{manualStatus.text}</span>
                </div>
              )}

              <div className="flex gap-3 pt-1">
                <button
                  onClick={() => setManualModalOpen(false)}
                  className="flex-1 rounded-2xl border border-white/15 bg-white/5 py-3 text-xs font-semibold text-foreground hover:bg-white/10"
                >
                  Cancel
                </button>
                <button
                  onClick={handleConfirmManualCredit}
                  disabled={isCreditingManual}
                  className="flex-1 rounded-2xl bg-gradient-to-r from-primary via-[#f5c542] to-primary py-3 text-xs font-black text-primary-foreground hover:brightness-110 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isCreditingManual ? <RefreshCw size={14} className="animate-spin" /> : <Coins size={14} />}
                  <span>{isCreditingManual ? 'Crediting...' : 'Confirm & Credit ROI'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
