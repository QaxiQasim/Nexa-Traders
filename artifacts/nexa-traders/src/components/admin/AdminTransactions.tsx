import React, { useMemo, useState } from 'react';
import { DollarSign, Search, ExternalLink } from 'lucide-react';
import {
  formatUserId,
  formatUtcDateTime,
  isReferralBonusTransaction,
  isRoiTransaction,
} from '@/lib/supabase';

interface AdminTransactionsProps {
  transactions: any[];
  users?: any[];
}

export function AdminTransactions({ transactions, users = [] }: AdminTransactionsProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const userByEmail = useMemo(() => {
    const map = new Map<string, any>();
    users.forEach((u) => {
      if (u?.email) map.set(u.email.toLowerCase().trim(), u);
    });
    return map;
  }, [users]);

  const filteredTxs = transactions.filter((t) => {
    const term = searchTerm.toLowerCase().trim();
    const uObj = userByEmail.get((t.user_email || '').toLowerCase().trim());
    const uid = uObj ? formatUserId(uObj).toLowerCase() : '';

    const matchesSearch =
      !term ||
      (t.user_email || '').toLowerCase().includes(term) ||
      (t.id || '').toLowerCase().includes(term) ||
      (t.description || '').toLowerCase().includes(term) ||
      uid.includes(term);

    const matchesType =
      typeFilter === 'ALL'
        ? true
        : typeFilter === 'DAILY_ROI'
        ? isRoiTransaction(t)
        : typeFilter === 'REFERRAL_BONUS'
        ? isReferralBonusTransaction(t)
        : (t.type || '').toUpperCase() === typeFilter;

    const matchesStatus = statusFilter === 'ALL' || (t.status || '').toUpperCase() === statusFilter;

    return matchesSearch && matchesType && matchesStatus;
  });

  return (
    <div className="space-y-6 font-sans text-xs">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#303136] pb-6">
        <div>
          <h2 className="text-2xl font-black font-sans tracking-tight text-foreground flex items-center gap-2">
            <DollarSign className="text-accent" size={24} /> Financial Transaction Ledger
          </h2>
          <p className="text-xs text-muted-foreground mt-1 font-sans">
            Complete audit ledger tracking deposits, withdrawals, package subscriptions, daily ROI payouts, and direct referral bonuses.
          </p>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[230px]">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search User ID, Email, Tx ID..."
              className="w-full rounded-xl border border-[#303136] bg-white/[0.03] pl-10 pr-4 py-2 text-xs text-foreground outline-none focus:border-primary"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="rounded-xl border border-[#303136] bg-[#1C1D21] px-3.5 py-2 text-xs text-foreground outline-none focus:border-primary"
          >
            <option value="ALL">All Types</option>
            <option value="DEPOSIT">Deposits</option>
            <option value="WITHDRAWAL">Withdrawals</option>
            <option value="PACKAGE_PURCHASE">Package Purchases</option>
            <option value="DAILY_ROI">Daily ROI Credits</option>
            <option value="REFERRAL_BONUS">Direct Referral Bonuses</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-[#303136] bg-[#1C1D21] px-3.5 py-2 text-xs text-foreground outline-none focus:border-primary"
          >
            <option value="ALL">All Statuses</option>
            <option value="COMPLETED">Completed</option>
            <option value="PENDING">Pending</option>
            <option value="REJECTED">Rejected</option>
          </select>
        </div>
      </div>

      {/* Transactions Table */}
      <div className="rounded-3xl border border-[#303136] bg-[#1C1D21] p-6 backdrop-blur-2xl shadow-xl overflow-x-auto">
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-[#303136] text-muted-foreground text-[11px] uppercase">
              <th className="pb-3 px-4">Tx ID</th>
              <th className="pb-3 px-4">User ID / Email</th>
              <th className="pb-3 px-4">Date & Time (UTC)</th>
              <th className="pb-3 px-4">Type</th>
              <th className="pb-3 px-4">Description & Proof</th>
              <th className="pb-3 px-4">Amount</th>
              <th className="pb-3 px-4">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#303136]/60">
            {filteredTxs.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-muted-foreground">
                  No transaction records matching search criteria.
                </td>
              </tr>
            ) : (
              filteredTxs.map((tx) => {
                const hashMatch = (tx.description || '').match(/0x[a-fA-F0-9]{64}/);
                const txHashStr = hashMatch ? hashMatch[0] : null;
                const uObj = userByEmail.get((tx.user_email || '').toLowerCase().trim());

                return (
                  <tr key={tx.id} className="hover:bg-white/[0.02] transition-all">
                    <td className="py-3.5 px-4 font-bold text-primary">{tx.id ? String(tx.id).substring(0, 10) : 'N/A'}</td>
                    <td className="py-3.5 px-4">
                      {uObj && (
                        <span className="inline-block rounded bg-primary/15 border border-primary/30 px-1.5 py-0.5 text-[9px] font-bold text-primary mr-1.5">
                          {formatUserId(uObj)}
                        </span>
                      )}
                      <span className="text-foreground font-bold">{tx.user_email}</span>
                    </td>
                    <td className="py-3.5 px-4 text-muted-foreground whitespace-nowrap">
                      {formatUtcDateTime(tx.created_at)}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase border ${
                          tx.type === 'DEPOSIT'
                            ? 'bg-accent/15 text-accent border-accent/30'
                            : tx.type === 'WITHDRAWAL'
                            ? 'bg-[#F6465D]/15 text-[#F6465D] border-[#F6465D]/30'
                            : tx.type === 'PACKAGE_PURCHASE'
                            ? 'bg-purple-500/15 text-purple-400 border-purple-500/30'
                            : isReferralBonusTransaction(tx)
                            ? 'bg-[#20B26C]/15 text-[#20B26C] border-[#20B26C]/30'
                            : isRoiTransaction(tx)
                            ? 'bg-primary/15 text-primary border-primary/30'
                            : 'bg-blue-500/15 text-blue-400 border-blue-500/30'
                        }`}
                      >
                        {tx.type}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-foreground max-w-xs">
                      <div>{tx.description || tx.type}</div>
                      {txHashStr && (
                        <a
                          href={`https://bscscan.com/tx/${txHashStr}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 mt-1 text-[10px] font-sans text-accent hover:underline bg-accent/10 border border-accent/30 px-2 py-0.5 rounded"
                        >
                          BscScan Proof <ExternalLink size={10} />
                        </a>
                      )}
                    </td>
                    <td className={`py-3.5 px-4 font-bold text-sm ${Number(tx.amount) > 0 ? 'text-accent' : 'text-[#F6465D]'}`}>
                      {Number(tx.amount) > 0 ? `+$${Number(tx.amount).toFixed(2)}` : `-$${Math.abs(Number(tx.amount)).toFixed(2)}`}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase border ${
                          tx.status === 'COMPLETED' || tx.status === 'APPROVED'
                            ? 'bg-accent/15 text-accent border-accent/30'
                            : tx.status === 'PENDING'
                            ? 'bg-[#F7A600]/15 text-[#F7A600] border-[#F7A600]/30'
                            : 'bg-[#F6465D]/15 text-[#F6465D] border-[#F6465D]/30'
                        }`}
                      >
                        {tx.status}
                      </span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
