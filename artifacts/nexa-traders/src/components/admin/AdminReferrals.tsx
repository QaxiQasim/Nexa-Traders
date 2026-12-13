import React, { useMemo, useState } from 'react';
import {
  Users,
  Search,
  Network,
  Copy,
  Check,
  Database,
  GitBranch,
  Gift,
} from 'lucide-react';
import {
  formatUserId,
  formatUtcDateTime,
  isReferralBonusTransaction,
  matchesUserSearch,
} from '@/lib/supabase';

interface AdminReferralsProps {
  users: any[];
  transactions?: any[];
  packages?: any[];
  onSelectUser?: (email: string) => void;
}

export function AdminReferrals({
  users,
  transactions = [],
  packages = [],
  onSelectUser,
}: AdminReferralsProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedUser, setSelectedUser] = useState<any | null>(null);
  const [userTree, setUserTree] = useState<any[]>([]);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const usersWithSponsors = users.filter((u) => u.sponsor_email || u.sponsor_code);
  const referralBonusTxs = useMemo(
    () =>
      transactions
        .filter(isReferralBonusTransaction)
        .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()),
    [transactions]
  );

  const totalPlatformRefBonuses = useMemo(
    () => referralBonusTxs.reduce((sum, tx) => sum + Math.abs(Number(tx.amount || 0)), 0),
    [referralBonusTxs]
  );

  const getUserReferralBonuses = (userEmail: string) => {
    const emailLower = (userEmail || '').toLowerCase().trim();
    const list = referralBonusTxs.filter((tx) => (tx.user_email || '').toLowerCase().trim() === emailLower);
    const total = list.reduce((s, tx) => s + Math.abs(Number(tx.amount || 0)), 0);
    return { list, total };
  };

  const getUserPackageVolume = (userEmail: string) => {
    const emailLower = (userEmail || '').toLowerCase().trim();
    return packages
      .filter((p) => (p.user_email || p.email || '').toLowerCase().trim() === emailLower)
      .reduce((s, p) => s + Number(p.amount || 0), 0);
  };

  const getDirectCount = (userEmail: string, refCode?: string) => {
    return users.filter(
      (u) =>
        (u.email || '').toLowerCase() !== (userEmail || '').toLowerCase() &&
        ((u.sponsor_email && u.sponsor_email.toLowerCase() === userEmail.toLowerCase()) ||
          (refCode && u.sponsor_code && u.sponsor_code.toUpperCase() === refCode.toUpperCase()))
    ).length;
  };

  const getNetworkTree = (userEmail: string, refCode?: string) => {
    const visited = new Set<string>([(userEmail || '').toLowerCase()]);
    const findChildren = (parentEmail?: string, parentCode?: string) =>
      users.filter((u) => {
        const uEmail = (u.email || '').toLowerCase();
        if (!uEmail || visited.has(uEmail)) return false;
        return (
          (parentEmail && u.sponsor_email && u.sponsor_email.toLowerCase() === parentEmail.toLowerCase()) ||
          (parentCode && u.sponsor_code && u.sponsor_code.toUpperCase() === parentCode.toUpperCase())
        );
      });

    const tree: Array<{ user: any; level: number; sponsorEmail: string }> = [];
    const direct = findChildren(userEmail, refCode);
    for (const d of direct) {
      visited.add((d.email || '').toLowerCase());
      tree.push({ user: d, level: 1, sponsorEmail: userEmail });
      const level2 = findChildren(d.email, d.referral_code);
      for (const l2 of level2) {
        visited.add((l2.email || '').toLowerCase());
        tree.push({ user: l2, level: 2, sponsorEmail: d.email });
        const level3 = findChildren(l2.email, l2.referral_code);
        for (const l3 of level3) {
          visited.add((l3.email || '').toLowerCase());
          tree.push({ user: l3, level: 3, sponsorEmail: l2.email });
        }
      }
    }
    return tree;
  };

  const handleViewTree = (user: any) => {
    setSelectedUser(user);
    setUserTree(getNetworkTree(user.email, user.referral_code));
  };

  const handleCopy = (code: string) => {
    try {
      navigator.clipboard.writeText(code);
    } catch {}
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  const filteredUsers = users.filter((u) => matchesUserSearch(u, searchTerm));
  const selectedBonusInfo = selectedUser ? getUserReferralBonuses(selectedUser.email) : { list: [], total: 0 };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-primary animate-pulse" />
            <h1 className="text-2xl font-bold tracking-tight text-foreground font-sans">
              Referral & Team Management Hub
            </h1>
          </div>
          <p className="text-xs text-muted-foreground font-sans mt-1">
            Monitor referred users, referral link registrations, multi-level networks, and instant direct referral bonus payouts.
          </p>
        </div>

        {/* Search Input */}
        <div className="relative w-full md:w-80">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search User ID, email, ref code, sponsor..."
            className="w-full rounded-xl border border-white/10 bg-white/5 py-2.5 pl-9 pr-4 text-xs font-sans outline-none focus:border-primary focus:ring-1 focus:ring-primary"
          />
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-white/10 bg-[#0d1310] p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-sans text-muted-foreground uppercase tracking-wider">Total Registered</span>
            <Users size={18} className="text-primary" />
          </div>
          <div className="mt-3 text-3xl font-bold font-sans text-foreground">{users.length}</div>
          <p className="mt-1 text-[10px] text-muted-foreground font-sans">Platform Accounts</p>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#0d1310] p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-sans text-muted-foreground uppercase tracking-wider">Via Referral Link</span>
            <Network size={18} className="text-emerald-400" />
          </div>
          <div className="mt-3 text-3xl font-bold font-sans text-emerald-400">{usersWithSponsors.length}</div>
          <p className="mt-1 text-[10px] text-emerald-400/80 font-sans">
            {users.length > 0 ? `${((usersWithSponsors.length / users.length) * 100).toFixed(0)}% adoption rate` : '0% adoption rate'}
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-sans text-emerald-400 uppercase tracking-wider font-bold">Total Direct Bonuses</span>
            <Gift size={18} className="text-emerald-400" />
          </div>
          <div className="mt-3 text-3xl font-bold font-sans text-emerald-400">
            ${totalPlatformRefBonuses.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </div>
          <p className="mt-1 text-[10px] text-emerald-400/80 font-sans">{referralBonusTxs.length} instant bonus payouts</p>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#0d1310] p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-sans text-muted-foreground uppercase tracking-wider">Active Sponsors</span>
            <GitBranch size={18} className="text-purple-400" />
          </div>
          <div className="mt-3 text-3xl font-bold font-sans text-purple-400">
            {users.filter((u) => getDirectCount(u.email, u.referral_code) > 0).length}
          </div>
          <p className="mt-1 text-[10px] text-purple-400/80 font-sans">Users with 1+ direct referrals</p>
        </div>
      </div>

      {/* Main Directory Table */}
      <div className="rounded-2xl border border-white/10 bg-[#090e0c]/90 backdrop-blur-xl overflow-hidden shadow-2xl">
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Database size={16} className="text-primary" />
            <h3 className="text-sm font-bold font-sans text-foreground">User Referral & Bonus Directory</h3>
          </div>
          <span className="text-xs font-sans text-muted-foreground">Showing {filteredUsers.length} Users</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left font-sans text-xs">
            <thead className="bg-white/5 border-b border-white/10 text-muted-foreground uppercase text-[10px]">
              <tr>
                <th className="px-5 py-4">User ID / Account</th>
                <th className="px-5 py-4">Ref Code</th>
                <th className="px-5 py-4">Sponsor</th>
                <th className="px-5 py-4 text-center">Direct Refs</th>
                <th className="px-5 py-4 text-center">Total Team</th>
                <th className="px-5 py-4">Bonuses Earned</th>
                <th className="px-5 py-4">Registered (UTC)</th>
                <th className="px-5 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-12 text-center text-muted-foreground">
                    No user profiles found matching search criteria.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((user) => {
                  const directCount = getDirectCount(user.email, user.referral_code);
                  const totalTree = getNetworkTree(user.email, user.referral_code);
                  const bonusInfo = getUserReferralBonuses(user.email);
                  const refCode = user.referral_code || 'N/A';

                  return (
                    <tr key={user.id || user.email} className="hover:bg-white/[0.03] transition-colors">
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <div className="grid h-8 w-8 place-items-center rounded-lg bg-primary/10 border border-primary/30 font-bold text-primary shrink-0">
                            {(user.full_name || user.email || 'U').charAt(0).toUpperCase()}
                          </div>
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="rounded bg-primary/15 border border-primary/30 px-1.5 py-0.5 text-[9px] font-bold text-primary">
                                {formatUserId(user)}
                              </span>
                              <button
                                type="button"
                                onClick={() => onSelectUser && onSelectUser(user.email)}
                                className="font-bold text-foreground hover:text-primary"
                              >
                                {user.full_name || 'User'}
                              </button>
                            </div>
                            <div className="text-[11px] text-muted-foreground">{user.email}</div>
                          </div>
                        </div>
                      </td>

                      <td className="px-5 py-4">
                        <button
                          onClick={() => handleCopy(refCode)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-bold text-primary hover:bg-primary/20 transition-all"
                        >
                          {refCode}
                          {copiedCode === refCode ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                        </button>
                      </td>

                      <td className="px-5 py-4">
                        {user.sponsor_email || user.sponsor_code ? (
                          <div className="space-y-0.5">
                            <span className="text-xs text-foreground font-semibold block">
                              {user.sponsor_code ? `Code: ${user.sponsor_code}` : 'Direct Link'}
                            </span>
                            <span className="text-[10px] text-muted-foreground block">{user.sponsor_email || 'Verified Sponsor'}</span>
                          </div>
                        ) : (
                          <span className="text-[11px] text-muted-foreground/60 italic">Organic Signup</span>
                        )}
                      </td>

                      <td className="px-5 py-4 text-center font-bold">
                        <span className={`px-2 py-1 rounded-md ${directCount > 0 ? 'bg-primary/20 text-primary border border-primary/30' : 'text-muted-foreground'}`}>
                          {directCount}
                        </span>
                      </td>

                      <td className="px-5 py-4 text-center font-bold">
                        <span className={`px-2 py-1 rounded-md ${totalTree.length > 0 ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'text-muted-foreground'}`}>
                          {totalTree.length}
                        </span>
                      </td>

                      <td className="px-5 py-4 font-bold text-emerald-400">
                        ${bonusInfo.total.toFixed(2)} USDT
                        <span className="block text-[10px] text-muted-foreground font-normal">{bonusInfo.list.length} payouts</span>
                      </td>

                      <td className="px-5 py-4 text-muted-foreground text-[11px]">
                        {formatUtcDateTime(user.created_at)}
                      </td>

                      <td className="px-5 py-4 text-right">
                        <button
                          onClick={() => handleViewTree(user)}
                          className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-bold text-foreground hover:bg-primary/20 hover:text-primary hover:border-primary/40 transition-all inline-flex items-center gap-1.5"
                        >
                          <GitBranch size={13} /> Team & Bonuses
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* PLATFORM DIRECT REFERRAL BONUS HISTORY TABLE */}
      <div className="rounded-2xl border border-white/10 bg-[#090e0c]/90 backdrop-blur-xl overflow-hidden shadow-2xl">
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Gift size={16} className="text-emerald-400" />
            <h3 className="text-sm font-bold font-sans text-foreground">Complete Direct Referral Bonus History</h3>
          </div>
          <span className="text-xs font-sans text-emerald-400 font-bold">
            Total Paid: ${totalPlatformRefBonuses.toFixed(2)} USDT ({referralBonusTxs.length})
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left font-sans text-xs">
            <thead className="bg-white/5 border-b border-white/10 text-muted-foreground uppercase text-[10px]">
              <tr>
                <th className="px-6 py-3.5">Date & Time (UTC)</th>
                <th className="px-6 py-3.5">Sponsor Recipient</th>
                <th className="px-6 py-3.5">Details</th>
                <th className="px-6 py-3.5">Bonus Amount</th>
                <th className="px-6 py-3.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {referralBonusTxs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-8 text-center text-muted-foreground">
                    No direct referral bonuses have been credited yet.
                  </td>
                </tr>
              ) : (
                referralBonusTxs.map((tx) => (
                  <tr key={tx.id} className="hover:bg-white/[0.02]">
                    <td className="px-6 py-3.5 text-muted-foreground whitespace-nowrap">{formatUtcDateTime(tx.created_at)}</td>
                    <td className="px-6 py-3.5 font-bold text-foreground">{tx.user_email}</td>
                    <td className="px-6 py-3.5 text-muted-foreground">{tx.description || '10% Direct Referral Bonus'}</td>
                    <td className="px-6 py-3.5 font-bold text-emerald-400">+${Math.abs(Number(tx.amount || 0)).toFixed(2)} USDT</td>
                    <td className="px-6 py-3.5">
                      <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-400 uppercase">
                        {tx.status || 'COMPLETED'}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* REFERRAL HIERARCHY & BONUS MODAL */}
      {selectedUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md">
          <div className="w-full max-w-3xl rounded-2xl border border-primary/40 bg-[#0b100d] p-6 shadow-2xl space-y-6 font-sans text-xs max-h-[88vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div className="flex items-center gap-3">
                <div className="grid h-10 w-10 place-items-center rounded-xl bg-primary/20 text-primary border border-primary/40 font-bold">
                  {(selectedUser.full_name || selectedUser.email || 'U').charAt(0).toUpperCase()}
                </div>
                <div>
                  <h3 className="text-base font-bold text-foreground font-sans">
                    {selectedUser.full_name || 'User'}&apos;s Referral Team & Bonus Ledger
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    ID: <strong className="text-primary">{formatUserId(selectedUser)}</strong> · {selectedUser.email} · Code:{' '}
                    <strong className="text-primary">{selectedUser.referral_code || 'N/A'}</strong>
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSelectedUser(null)}
                className="rounded-xl border border-white/10 bg-white/5 p-2 text-muted-foreground hover:text-foreground"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-center">
                <span className="text-[10px] text-muted-foreground uppercase block">Direct Referrals</span>
                <span className="text-xl font-bold text-primary">{getDirectCount(selectedUser.email, selectedUser.referral_code)}</span>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-center">
                <span className="text-[10px] text-muted-foreground uppercase block">Total Network Team</span>
                <span className="text-xl font-bold text-emerald-400">{userTree.length}</span>
              </div>
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-center">
                <span className="text-[10px] text-emerald-400 uppercase block font-bold">Total Bonuses Earned</span>
                <span className="text-xl font-bold text-emerald-400">${selectedBonusInfo.total.toFixed(2)}</span>
              </div>
            </div>

            <div className="space-y-3">
              <h4 className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-2">
                <GitBranch size={14} className="text-primary" /> Referred Team Members ({userTree.length})
              </h4>
              {userTree.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/10 bg-white/5 p-6 text-center text-muted-foreground">
                  User currently has zero team members registered under their referral link.
                </div>
              ) : (
                <div className="space-y-2">
                  {userTree.map((item, index) => {
                    const indent = item.level === 1 ? 'ml-0' : item.level === 2 ? 'ml-6' : 'ml-12';
                    const levelBadge =
                      item.level === 1
                        ? 'bg-primary/20 text-primary border-primary/30'
                        : item.level === 2
                        ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                        : 'bg-purple-500/20 text-purple-400 border-purple-500/30';
                    const pkgInvested = getUserPackageVolume(item.user.email);

                    return (
                      <div
                        key={item.user.id || item.user.email || index}
                        className={`${indent} rounded-xl border border-white/10 bg-white/[0.03] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2`}
                      >
                        <div className="flex items-center gap-3">
                          <span className="text-muted-foreground text-sm">{item.level === 1 ? '├──' : '└──'}</span>
                          <div>
                            <div className="font-bold text-foreground text-xs">
                              <span className="text-primary mr-1.5">[{formatUserId(item.user)}]</span>
                              {item.user.full_name || item.user.email.split('@')[0]}
                            </div>
                            <div className="text-[10px] text-muted-foreground">
                              {item.user.email} · Joined {formatUtcDateTime(item.user.created_at)}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-3">
                          <span className="text-[11px] font-bold text-primary">Invested: ${pkgInvested.toFixed(2)}</span>
                          <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold border ${levelBadge}`}>
                            Level {item.level}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-3 border-t border-white/10 pt-4">
              <h4 className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-2">
                <Gift size={14} className="text-emerald-400" /> Direct Referral Bonus History ({selectedBonusInfo.list.length})
              </h4>
              {selectedBonusInfo.list.length === 0 ? (
                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-5 text-center text-muted-foreground">
                  No direct referral bonus payouts recorded for this user yet.
                </div>
              ) : (
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {selectedBonusInfo.list.map((tx: any) => (
                    <div key={tx.id} className="flex items-center justify-between rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3">
                      <div>
                        <strong className="text-foreground text-xs block">{tx.description || 'Direct Referral Bonus'}</strong>
                        <span className="text-[10px] text-muted-foreground">{formatUtcDateTime(tx.created_at)}</span>
                      </div>
                      <strong className="text-emerald-400 text-xs">+${Math.abs(Number(tx.amount || 0)).toFixed(2)} USDT</strong>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
