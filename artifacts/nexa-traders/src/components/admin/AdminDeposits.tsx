import React, { useState, useEffect, useMemo } from 'react';
import {
  Search,
  RefreshCw,
  Download,
  CheckCircle2,
  Clock,
  AlertCircle,
  XCircle,
  Copy,
  Check,
  ShieldCheck,
  X,
  DollarSign,
  ExternalLink,
} from 'lucide-react';
import { formatUserId, formatUtcDateTime } from '@/lib/supabase';

interface DepositRecord {
  id: string;
  user_id: string;
  user_email: string;
  order_id: string;
  oxapay_track_id: string | null;
  tx_hash: string | null;
  amount: number;
  currency: string;
  to_currency: string;
  paid_currency: string | null;
  network: string | null;
  gateway_fee: number;
  net_amount: number;
  status: string;
  payment_url: string | null;
  expires_at: string | null;
  created_at: string;
  confirmed_at: string | null;
  failure_reason: string | null;
  admin_reviewed: boolean;
  admin_review_note: string | null;
  admin_reviewed_at: string | null;
  admin_reviewed_by: string | null;
}

interface DepositSummary {
  totalCount: number;
  totalGrossAmount: number;
  pendingCount: number;
  pendingAmount: number;
  confirmedCount: number;
  confirmedGrossAmount: number;
  expiredCount: number;
  failedCount: number;
  underpaidCount: number;
  totalGatewayFees: number;
  totalNetCredited: number;
}

interface AdminDepositsProps {
  onSelectUser?: (email: string) => void;
  onRefreshParent?: () => void;
}

export function AdminDeposits({ onSelectUser, onRefreshParent }: AdminDepositsProps) {
  const [deposits, setDeposits] = useState<DepositRecord[]>([]);
  const [summary, setSummary] = useState<DepositSummary>({
    totalCount: 0,
    totalGrossAmount: 0,
    pendingCount: 0,
    pendingAmount: 0,
    confirmedCount: 0,
    confirmedGrossAmount: 0,
    expiredCount: 0,
    failedCount: 0,
    underpaidCount: 0,
    totalGatewayFees: 0,
    totalNetCredited: 0,
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Manual Transaction Review Modal State
  const [reviewDeposit, setReviewDeposit] = useState<DepositRecord | null>(null);
  const [reviewNote, setReviewNote] = useState<string>('');
  const [savingReview, setSavingReview] = useState<boolean>(false);
  const [recheckingOrder, setRecheckingOrder] = useState<string | null>(null);
  const [actionToast, setActionToast] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const loadDeposits = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/deposits', {
        method: 'GET',
        credentials: 'same-origin',
      });
      const data = await res.json().catch(() => null);
      if (res.status === 401) {
        setError('Admin session expired. Please sign out and sign in again to load OxaPay deposits.');
        return;
      }
      if (!res.ok || !data?.success) {
        setError(data?.error || 'Failed to load OxaPay deposits.');
        return;
      }
      setDeposits(Array.isArray(data.deposits) ? data.deposits : []);
      if (data.summary) setSummary(data.summary);
    } catch (err: any) {
      setError(err?.message || 'Network error fetching OxaPay deposits.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDeposits();
  }, []);

  const filteredDeposits = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return deposits.filter((d) => {
      const st = String(d.status || '').toLowerCase();
      if (statusFilter !== 'ALL') {
        if (statusFilter === 'PENDING' && st !== 'pending' && st !== 'paying') return false;
        if (statusFilter === 'FAILED' && st !== 'failed' && st !== 'underpaid') return false;
        if (!['PENDING', 'FAILED'].includes(statusFilter) && st !== statusFilter.toLowerCase()) return false;
      }
      if (!q) return true;
      const uid = formatUserId({ id: d.user_id, email: d.user_email }).toLowerCase();
      return (
        uid.includes(q) ||
        String(d.user_id || '').toLowerCase().includes(q) ||
        String(d.user_email || '').toLowerCase().includes(q) ||
        String(d.order_id || '').toLowerCase().includes(q) ||
        String(d.oxapay_track_id || '').toLowerCase().includes(q) ||
        String(d.tx_hash || '').toLowerCase().includes(q) ||
        String(d.network || '').toLowerCase().includes(q)
      );
    });
  }, [deposits, searchTerm, statusFilter]);

  const handleSaveReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewDeposit) return;
    setSavingReview(true);
    setActionToast(null);
    try {
      const res = await fetch('/api/admin/deposits', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'review',
          depositId: reviewDeposit.id,
          reviewed: true,
          note: reviewNote,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setActionToast({ type: 'err', msg: data?.error || 'Failed to save manual review.' });
      } else {
        setActionToast({ type: 'ok', msg: `Marked ${reviewDeposit.order_id} as reviewed.` });
        setReviewDeposit(null);
        setReviewNote('');
        await loadDeposits();
      }
    } catch (err: any) {
      setActionToast({ type: 'err', msg: err?.message || 'Error saving review.' });
    } finally {
      setSavingReview(false);
    }
  };

  const handleRecheckWithOxaPay = async (orderId: string) => {
    setRecheckingOrder(orderId);
    setActionToast(null);
    try {
      const res = await fetch('/api/admin/deposits', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'recheck',
          orderId,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setActionToast({ type: 'err', msg: data?.error || 'OxaPay verification inquiry failed.' });
      } else {
        setActionToast({
          type: 'ok',
          msg: data?.message || `OxaPay status check completed for ${orderId} (${data?.status || data?.oxapayStatus || 'synced'}).`,
        });
        await loadDeposits();
        if (onRefreshParent) onRefreshParent();
      }
    } catch (err: any) {
      setActionToast({ type: 'err', msg: err?.message || 'Network error rechecking OxaPay.' });
    } finally {
      setRecheckingOrder(null);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Order ID',
      'User ID',
      'User Email',
      'OxaPay Track ID',
      'TXID',
      'Network',
      'Currency',
      'Gross Amount (USD)',
      'Gateway Fee',
      'Net Credited (USDT)',
      'Status',
      'Created At (UTC)',
      'Confirmed At (UTC)',
      'Failure Reason',
      'Admin Reviewed',
      'Review Note',
    ];
    const escapeCsv = (val: any) => {
      const s = String(val ?? '');
      return `"${s.replace(/"/g, '""')}"`;
    };
    const rows = filteredDeposits.map((d) => [
      d.order_id,
      formatUserId({ id: d.user_id, email: d.user_email }),
      d.user_email,
      d.oxapay_track_id || '',
      d.tx_hash || '',
      d.network || '',
      d.paid_currency || d.to_currency || 'USDT',
      Number(d.amount || 0).toFixed(2),
      Number(d.gateway_fee || 0).toFixed(4),
      Number(d.net_amount || 0).toFixed(2),
      d.status,
      d.created_at || '',
      d.confirmed_at || '',
      d.failure_reason || '',
      d.admin_reviewed ? 'YES' : 'NO',
      d.admin_review_note || '',
    ]);
    const csv = [headers.map(escapeCsv).join(','), ...rows.map((r) => r.map(escapeCsv).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nexa-oxapay-deposits-${new Date().toISOString().substring(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyValue = (key: string, val: string) => {
    try { navigator.clipboard.writeText(val); } catch {}
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  return (
    <div className="space-y-6 font-sans">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-widest text-[#F7A600]">
            OXAPAY PAYMENT GATEWAY LEDGER
          </span>
          <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight mt-0.5">
            OxaPay Deposits &amp; Audit
          </h2>
          <p className="text-xs text-[#A6A8B0] mt-1">
            Monitor live OxaPay invoices, verify on-chain TXIDs, review gateway fees, and export deposit records.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={loadDeposits}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#303136] bg-[#1C1D21] px-4 py-2.5 text-xs font-bold text-white hover:border-[#F7A600]/60 transition-colors"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin text-[#F7A600]' : 'text-[#F7A600]'} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredDeposits.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#F7A600] hover:bg-[#FFB800] px-4 py-2.5 text-xs font-bold text-[#0D0E10] transition-colors disabled:opacity-40"
          >
            <Download size={14} />
            Export CSV ({filteredDeposits.length})
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-[#F6465D]/40 bg-[#F6465D]/10 p-4 text-xs text-[#F6465D] flex items-center gap-2.5">
          <AlertCircle size={16} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {actionToast && (
        <div
          className={`rounded-2xl border p-4 text-xs flex items-center justify-between gap-3 ${
            actionToast.type === 'ok'
              ? 'border-[#20B26C]/40 bg-[#20B26C]/10 text-[#20B26C]'
              : 'border-[#F6465D]/40 bg-[#F6465D]/10 text-[#F6465D]'
          }`}
        >
          <span>{actionToast.msg}</span>
          <button type="button" onClick={() => setActionToast(null)} className="opacity-70 hover:opacity-100">
            <X size={14} />
          </button>
        </div>
      )}

      {/* 7 Required KPI Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
        <div className="rounded-2xl border border-[#303136] bg-[#1C1D21] p-4">
          <span className="text-[10px] font-bold uppercase text-[#92959F]">Total Deposits</span>
          <div className="mt-2 text-xl font-black text-white tabular-nums">{summary.totalCount}</div>
          <div className="text-[11px] text-[#A6A8B0] font-mono mt-0.5">${summary.totalGrossAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</div>
        </div>

        <div className="rounded-2xl border border-[#F7A600]/35 bg-[#1C1D21] p-4">
          <span className="text-[10px] font-bold uppercase text-[#F7A600]">Pending</span>
          <div className="mt-2 text-xl font-black text-[#F7A600] tabular-nums">{summary.pendingCount}</div>
          <div className="text-[11px] text-[#A6A8B0] font-mono mt-0.5">${summary.pendingAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</div>
        </div>

        <div className="rounded-2xl border border-[#20B26C]/35 bg-[#1C1D21] p-4">
          <span className="text-[10px] font-bold uppercase text-[#20B26C]">Confirmed</span>
          <div className="mt-2 text-xl font-black text-[#20B26C] tabular-nums">{summary.confirmedCount}</div>
          <div className="text-[11px] text-[#A6A8B0] font-mono mt-0.5">${summary.confirmedGrossAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</div>
        </div>

        <div className="rounded-2xl border border-[#303136] bg-[#1C1D21] p-4">
          <span className="text-[10px] font-bold uppercase text-[#92959F]">Expired</span>
          <div className="mt-2 text-xl font-black text-white tabular-nums">{summary.expiredCount}</div>
          <div className="text-[11px] text-[#92959F] mt-0.5">Timed out</div>
        </div>

        <div className="rounded-2xl border border-[#F6465D]/35 bg-[#1C1D21] p-4">
          <span className="text-[10px] font-bold uppercase text-[#F6465D]">Failed / Underpaid</span>
          <div className="mt-2 text-xl font-black text-[#F6465D] tabular-nums">{summary.failedCount}</div>
          <div className="text-[11px] text-[#92959F] mt-0.5">{summary.underpaidCount} underpaid</div>
        </div>

        <div className="rounded-2xl border border-[#303136] bg-[#1C1D21] p-4">
          <span className="text-[10px] font-bold uppercase text-[#92959F]">Gateway Fees</span>
          <div className="mt-2 text-xl font-black text-white tabular-nums font-mono">
            ${summary.totalGatewayFees.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 })}
          </div>
          <div className="text-[11px] text-[#92959F] mt-0.5">OxaPay fees</div>
        </div>

        <div className="rounded-2xl border border-[#20B26C]/50 bg-gradient-to-b from-[#1C1D21] to-[#132019] p-4 col-span-2 md:col-span-2 lg:col-span-1">
          <span className="text-[10px] font-bold uppercase text-[#20B26C]">Net Credited</span>
          <div className="mt-2 text-xl font-black text-[#20B26C] tabular-nums font-mono">
            ${summary.totalNetCredited.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </div>
          <div className="text-[11px] text-[#20B26C]/80 mt-0.5">USDT credited</div>
        </div>
      </div>

      {/* Search & Status Filter Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 rounded-2xl border border-[#303136] bg-[#1C1D21] p-4">
        <div className="relative flex-1 max-w-md">
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#92959F]" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search user, NT-ID, order_id, track_id, TXID..."
            className="w-full rounded-xl border border-[#303136] bg-[#17181C] pl-10 pr-4 py-2.5 text-xs text-white outline-none focus:border-[#F7A600]"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {['ALL', 'PENDING', 'CONFIRMED', 'EXPIRED', 'FAILED'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-lg border px-3 py-1.5 text-[11px] font-bold transition-colors ${
                statusFilter === st
                  ? 'border-[#F7A600] bg-[#F7A600]/15 text-[#F7A600]'
                  : 'border-[#303136] bg-[#17181C] text-[#A6A8B0] hover:text-white'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Deposits Table */}
      <div className="rounded-2xl sm:rounded-3xl border border-[#303136] bg-[#1C1D21] p-4 sm:p-6 shadow-xl overflow-x-auto">
        <table className="w-full min-w-[980px] text-left text-xs">
          <thead>
            <tr className="border-b border-[#303136] text-[10px] uppercase tracking-wider text-[#92959F]">
              <th className="py-3 pr-3">User</th>
              <th className="py-3 pr-3">Order &amp; Track ID</th>
              <th className="py-3 pr-3">Network &amp; TXID</th>
              <th className="py-3 pr-3 text-right">Gross / Fee / Net</th>
              <th className="py-3 pr-3">Status</th>
              <th className="py-3 pr-3">Timestamps (UTC)</th>
              <th className="py-3 text-right">Manual Review</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#303136]/60">
            {filteredDeposits.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-12 text-center text-[#92959F]">
                  {loading ? 'Loading OxaPay deposits...' : 'No OxaPay deposit records match your filter.'}
                </td>
              </tr>
            ) : (
              filteredDeposits.map((dep) => {
                const st = String(dep.status || 'pending').toLowerCase();
                const statusPill =
                  st === 'confirmed'
                    ? 'border-[#20B26C]/45 bg-[#20B26C]/15 text-[#20B26C]'
                    : st === 'paying'
                    ? 'border-sky-400/45 bg-sky-500/15 text-sky-300'
                    : st === 'pending'
                    ? 'border-[#F7A600]/45 bg-[#F7A600]/15 text-[#F7A600]'
                    : st === 'expired'
                    ? 'border-white/20 bg-white/5 text-[#92959F]'
                    : 'border-[#F6465D]/45 bg-[#F6465D]/15 text-[#F6465D]';

                return (
                  <tr key={dep.id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="py-3.5 pr-3 align-top">
                      <button
                        type="button"
                        onClick={() => onSelectUser && onSelectUser(dep.user_email)}
                        className="font-bold text-white hover:text-[#F7A600] text-left block"
                      >
                        {dep.user_email}
                      </button>
                      <span className="font-mono text-[10px] text-[#F7A600]">
                        {formatUserId({ id: dep.user_id, email: dep.user_email })}
                      </span>
                    </td>

                    <td className="py-3.5 pr-3 align-top font-mono">
                      <div className="flex items-center gap-1.5 text-white font-semibold">
                        <span>{dep.order_id}</span>
                        <button
                          type="button"
                          onClick={() => copyValue(`ord-${dep.id}`, dep.order_id)}
                          className="text-[#92959F] hover:text-[#F7A600]"
                        >
                          {copiedKey === `ord-${dep.id}` ? <Check size={11} className="text-[#20B26C]" /> : <Copy size={11} />}
                        </button>
                      </div>
                      <div className="text-[10px] text-[#92959F] mt-0.5">
                        Track: {dep.oxapay_track_id || '—'}
                      </div>
                    </td>

                    <td className="py-3.5 pr-3 align-top">
                      <div className="font-semibold text-white">{dep.network || dep.paid_currency || '—'}</div>
                      {dep.tx_hash ? (
                        <button
                          type="button"
                          onClick={() => copyValue(`tx-${dep.id}`, dep.tx_hash!)}
                          className="mt-0.5 inline-flex items-center gap-1 font-mono text-[10px] text-[#F7A600] hover:underline"
                          title={dep.tx_hash}
                        >
                          <span>{dep.tx_hash.length > 18 ? `${dep.tx_hash.slice(0, 10)}...${dep.tx_hash.slice(-6)}` : dep.tx_hash}</span>
                          {copiedKey === `tx-${dep.id}` ? <Check size={10} className="text-[#20B26C]" /> : <Copy size={10} />}
                        </button>
                      ) : (
                        <span className="text-[10px] text-[#92959F]">No TXID yet</span>
                      )}
                    </td>

                    <td className="py-3.5 pr-3 align-top text-right font-mono tabular-nums">
                      <div className="text-white font-bold">${Number(dep.amount || 0).toFixed(2)}</div>
                      <div className="text-[10px] text-[#92959F]">Fee: ${Number(dep.gateway_fee || 0).toFixed(2)}</div>
                      <div className={`text-[11px] font-bold ${st === 'confirmed' ? 'text-[#20B26C]' : 'text-[#92959F]'}`}>
                        Net: ${Number(dep.net_amount || 0).toFixed(2)}
                      </div>
                    </td>

                    <td className="py-3.5 pr-3 align-top">
                      <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${statusPill}`}>
                        {st === 'confirmed' && <CheckCircle2 size={10} />}
                        {(st === 'pending' || st === 'paying') && <Clock size={10} />}
                        {(st === 'failed' || st === 'underpaid') && <XCircle size={10} />}
                        {st}
                      </span>
                      {dep.failure_reason && (
                        <div className="mt-1 max-w-[180px] text-[10px] text-[#F6465D] break-words">
                          {dep.failure_reason}
                        </div>
                      )}
                      {dep.admin_reviewed && (
                        <div className="mt-1 inline-flex items-center gap-1 text-[10px] text-[#20B26C] font-semibold">
                          <ShieldCheck size={10} /> Reviewed
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 pr-3 align-top text-[11px] text-[#A6A8B0] whitespace-nowrap">
                      <div>Created: {formatUtcDateTime(dep.created_at)}</div>
                      {dep.confirmed_at && (
                        <div className="text-[#20B26C]">Confirmed: {formatUtcDateTime(dep.confirmed_at)}</div>
                      )}
                    </td>

                    <td className="py-3.5 align-top text-right space-x-1.5 whitespace-nowrap">
                      {st !== 'confirmed' && dep.oxapay_track_id && (
                        <button
                          type="button"
                          disabled={recheckingOrder === dep.order_id}
                          onClick={() => handleRecheckWithOxaPay(dep.order_id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#F7A600]/45 bg-[#F7A600]/10 px-2.5 py-1.5 text-[10px] font-bold text-[#F7A600] hover:bg-[#F7A600]/20 disabled:opacity-50"
                          title="Verify live payment status directly from OxaPay API"
                        >
                          <RefreshCw size={11} className={recheckingOrder === dep.order_id ? 'animate-spin' : ''} />
                          Verify OxaPay
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setReviewDeposit(dep);
                          setReviewNote(dep.admin_review_note || '');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#303136] bg-[#17181C] px-2.5 py-1.5 text-[10px] font-bold text-white hover:border-[#F7A600]/60"
                      >
                        <DollarSign size={11} />
                        Review
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Manual Transaction Review Modal */}
      {reviewDeposit && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setReviewDeposit(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-[#303136] bg-[#1C1D21] p-6 shadow-2xl space-y-5"
          >
            <div className="flex items-center justify-between border-b border-[#303136] pb-3">
              <div>
                <h3 className="text-base font-bold text-white">Manual Deposit Review</h3>
                <p className="text-[11px] font-mono text-[#F7A600]">{reviewDeposit.order_id}</p>
              </div>
              <button
                type="button"
                onClick={() => setReviewDeposit(null)}
                className="rounded-lg p-1.5 text-[#92959F] hover:bg-white/10 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <div className="rounded-xl border border-[#303136] bg-[#17181C] p-4 space-y-2 text-xs">
              <div className="flex justify-between"><span className="text-[#92959F]">User:</span><strong className="text-white">{reviewDeposit.user_email}</strong></div>
              <div className="flex justify-between"><span className="text-[#92959F]">Status:</span><strong className="uppercase text-[#F7A600]">{reviewDeposit.status}</strong></div>
              <div className="flex justify-between"><span className="text-[#92959F]">OxaPay Track ID:</span><span className="font-mono text-white">{reviewDeposit.oxapay_track_id || '—'}</span></div>
              <div className="flex justify-between"><span className="text-[#92959F]">Network:</span><span className="text-white">{reviewDeposit.network || '—'}</span></div>
              <div className="flex justify-between"><span className="text-[#92959F]">Gross / Fee / Net:</span><span className="font-mono text-white">${Number(reviewDeposit.amount).toFixed(2)} / ${Number(reviewDeposit.gateway_fee).toFixed(2)} / <strong className="text-[#20B26C]">${Number(reviewDeposit.net_amount).toFixed(2)}</strong></span></div>
              {reviewDeposit.tx_hash && (
                <div className="pt-1 border-t border-[#303136]">
                  <span className="text-[#92959F] block text-[10px]">Blockchain TXID:</span>
                  <span className="font-mono text-[11px] text-[#F7A600] break-all">{reviewDeposit.tx_hash}</span>
                </div>
              )}
              {reviewDeposit.failure_reason && (
                <div className="pt-1 border-t border-[#303136] text-[#F6465D]">
                  Reason: {reviewDeposit.failure_reason}
                </div>
              )}
              {reviewDeposit.payment_url && (
                <div className="pt-1 border-t border-[#303136]">
                  <a
                    href={reviewDeposit.payment_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[#F7A600] hover:underline"
                  >
                    Open OxaPay Invoice Link <ExternalLink size={11} />
                  </a>
                </div>
              )}
            </div>

            <form onSubmit={handleSaveReview} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#A6A8B0] mb-1.5">
                  Admin Review Notes
                </label>
                <textarea
                  rows={3}
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  placeholder="Enter verification note, discrepancy detail, or audit remark..."
                  className="w-full rounded-xl border border-[#303136] bg-[#17181C] p-3 text-xs text-white outline-none focus:border-[#F7A600]"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReviewDeposit(null)}
                  className="rounded-xl border border-[#303136] bg-[#17181C] px-4 py-2.5 text-xs font-bold text-[#A6A8B0] hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingReview}
                  className="rounded-xl bg-[#F7A600] hover:bg-[#FFB800] px-5 py-2.5 text-xs font-bold text-[#0D0E10] disabled:opacity-50"
                >
                  {savingReview ? 'Saving...' : 'Mark as Reviewed'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
