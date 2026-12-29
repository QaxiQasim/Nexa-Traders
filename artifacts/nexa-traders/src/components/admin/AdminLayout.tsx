import React, { useState, useEffect } from 'react';
import { 
  ShieldCheck, LayoutDashboard, Users, Clock, ArrowUpRight, DollarSign, Package, 
  Search, Bell, LogOut, RefreshCw, X, ChevronRight, Coins 
} from 'lucide-react';
import { 
  fetchAdminDashboardBundle,
  matchesUserSearch,
  isRoiTransaction,
  getRoiTransactionDateTag,
  getRoiTransactionPkgId
} from '@/lib/supabase';
import { AdminOverview } from './AdminOverview';
import { AdminUsers } from './AdminUsers';
import { AdminWithdrawals } from './AdminWithdrawals';
import { AdminKyc } from './AdminKyc';
import { AdminTransactions } from './AdminTransactions';
import { AdminPackages } from './AdminPackages';
import { AdminAuditLogs } from './AdminAuditLogs';
import { AdminReferrals } from './AdminReferrals';
import { AdminRoiMonitor } from './AdminRoiMonitor';
import { AdminDeposits } from './AdminDeposits';

export function AdminLayout() {
  const [adminSession] = useState<any>(() => {
    try {
      const saved = localStorage.getItem('nexa_admin_session');
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return null;
  });

  const [activeTab, setActiveTab] = useState<string>('overview');
  const [dateRange, setDateRange] = useState<string>('ALL');

  // Live Database States
  const [users, setUsers] = useState<any[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [packages, setPackages] = useState<any[]>([]);
  const [kycRequests, setKycRequests] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Global Search State & Selected User Drawer
  const [globalSearch, setGlobalSearch] = useState('');
  const [selectedUserEmail, setSelectedUserEmail] = useState<string | null>(null);

  // Notifications State
  const [showNotifications, setShowNotifications] = useState(false);

  // Guard: Redirect if not logged in as Admin
  useEffect(() => {
    if (!adminSession || !adminSession.email) {
      window.location.href = '/admin/login';
    }
  }, [adminSession]);

  // Load All Live Supabase Data via Authenticated Admin Server API
  const loadDatabaseData = async () => {
    setIsRefreshing(true);
    try {
      const bundle = await fetchAdminDashboardBundle();
      if (bundle.unauthorized) {
        localStorage.removeItem('nexa_admin_session');
        window.location.href = '/admin/login';
        return;
      }

      if (Array.isArray(bundle.users)) setUsers(bundle.users);
      if (Array.isArray(bundle.transactions)) setTransactions(bundle.transactions);
      if (Array.isArray(bundle.packages)) setPackages(bundle.packages);
      if (Array.isArray(bundle.kyc)) setKycRequests(bundle.kyc);
      if (Array.isArray(bundle.auditLogs)) setAuditLogs(bundle.auditLogs);
    } catch (e) {
      console.error('Error loading database telemetry:', e);
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    loadDatabaseData();
    // Real-Time Polling every 10 seconds
    const interval = setInterval(loadDatabaseData, 10000);
    return () => clearInterval(interval);
  }, []);

  const handleAdminLogout = async () => {
    try {
      await fetch('/api/admin/session', { method: 'DELETE', credentials: 'same-origin' });
    } catch {}
    localStorage.removeItem('nexa_admin_session');
    window.location.href = '/admin/login';
  };

  // Notification items count
  const pendingWithdrawalsCount = transactions.filter(t => t.type === 'WITHDRAWAL' && t.status === 'PENDING').length;
  const pendingKycCount = kycRequests.filter(k => k.status === 'PENDING').length;

  // Missed Daily ROI count for today (after 04:00 AM UTC)
  const todayUtc = new Date().toISOString().substring(0, 10);
  const cutoffTodayMs = Date.parse(`${todayUtc}T04:00:00.000Z`);
  const missedTodayRoiCount = Date.now() >= cutoffTodayMs
    ? packages.filter(pkg => {
        const rem = Number(pkg.remaining_roi ?? (Number(pkg.total_roi_cap || 0) - Number(pkg.earned_roi || 0)));
        if ((pkg.status || 'ACTIVE') !== 'ACTIVE' || rem <= 0) return false;
        const createdMs = pkg.created_at ? Date.parse(pkg.created_at) : 0;
        if (createdMs > cutoffTodayMs) return false;
        const emailLower = (pkg.user_email || '').toLowerCase().trim();
        return !transactions.some(tx => {
          if (!isRoiTransaction(tx)) return false;
          if (getRoiTransactionDateTag(tx) !== todayUtc) return false;
          const txPkg = getRoiTransactionPkgId(tx);
          if (txPkg && txPkg.toLowerCase() === String(pkg.id).toLowerCase()) return true;
          return (tx.user_email || '').toLowerCase().trim() === emailLower && (tx.description || '').toLowerCase().includes(String(pkg.id).toLowerCase());
        });
      }).length
    : 0;

  const totalNotifications = pendingWithdrawalsCount + pendingKycCount + missedTodayRoiCount;

  // Handle Global Search Submission (Supports Unique User ID NT-XXXXXX, UUID, Email, Name, Ref Code)
  const handleGlobalSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!globalSearch.trim()) return;
    const match = users.find(u => matchesUserSearch(u, globalSearch));

    if (match) {
      setSelectedUserEmail(match.email);
      setActiveTab('users');
    } else {
      alert(`No user found matching search: "${globalSearch}"`);
    }
  };

  // Mobile Sidebar Toggle State
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  if (!adminSession) return null;

  return (
    <div className="min-h-screen bg-[#0D0E10] text-foreground flex font-sans relative overflow-x-hidden">
      {/* Glow Effects */}
      <div className="fixed top-0 right-1/4 w-[600px] h-[600px] bg-primary/5 rounded-full blur-[140px] pointer-events-none" />
      <div className="fixed bottom-0 left-10 w-[500px] h-[500px] bg-accent/5 rounded-full blur-[140px] pointer-events-none" />

      {/* MOBILE SIDEBAR BACKDROP */}
      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 z-30 bg-black/75 backdrop-blur-sm md:hidden"
        />
      )}

      {/* SIDEBAR NAVIGATION (Desktop + Mobile Drawer) */}
      <aside className={`w-72 border-r border-[#303136] bg-[#17181C]/95 backdrop-blur-2xl flex flex-col justify-between fixed md:sticky top-0 h-screen z-40 transition-transform duration-300 ${
        mobileMenuOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
      }`}>
        <div className="p-6 space-y-6 overflow-y-auto">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <img src="/logo.png?v=4" alt="Nexa Trades Logo" className="h-8 w-auto max-w-[112px] object-contain shrink-0 drop-shadow-[0_0_12px_rgba(247,166,0,0.22)]" />
              <div>
                <span className="text-[10px] font-sans font-black text-primary uppercase tracking-widest block">ADMIN PORTAL</span>
                <span className="text-xs font-bold text-foreground font-sans">Control Center</span>
              </div>
            </div>
            {/* Mobile Close Button */}
            <button
              onClick={() => setMobileMenuOpen(false)}
              className="md:hidden rounded-xl p-1.5 text-muted-foreground hover:bg-white/10"
            >
              <X size={18} />
            </button>
          </div>

          <nav className="space-y-2 font-sans text-xs">
            {[
              { id: 'overview', label: 'Dashboard Overview', icon: LayoutDashboard, badge: null },
              { id: 'deposits', label: 'OxaPay Deposits', icon: DollarSign, badge: null },
              { id: 'users', label: 'User Directory', icon: Users, badge: users.length },
              { id: 'roi', label: 'Daily ROI Monitor', icon: Coins, badge: missedTodayRoiCount || null, highlight: missedTodayRoiCount > 0 },
              { id: 'referrals', label: 'Referral & Team Hub', icon: Users, badge: users.length },
              { id: 'withdrawals', label: 'Withdrawal Requests', icon: ArrowUpRight, badge: pendingWithdrawalsCount || null, highlight: pendingWithdrawalsCount > 0 },
              { id: 'kyc', label: 'KYC Verifications', icon: ShieldCheck, badge: pendingKycCount || null, highlight: pendingKycCount > 0 },
              { id: 'transactions', label: 'Transactions Ledger', icon: DollarSign, badge: transactions.length },
              { id: 'packages', label: 'Packages Analytics', icon: Package, badge: packages.length },
              { id: 'audit', label: 'Audit Logs', icon: Clock, badge: auditLogs.length }
            ].map(item => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setActiveTab(item.id);
                    if (item.id !== 'users') setSelectedUserEmail(null);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full rounded-lg px-4 py-3 font-semibold flex items-center justify-between transition-all duration-200 group relative ${
                    isActive
                      ? 'bg-[#F7A600]/12 text-[#F7A600] border border-[#F7A600]/35'
                      : 'text-[#A6A8B0] hover:bg-[#24262B] hover:border-[#303136] hover:text-white border border-transparent'
                  }`}
                >
                  {/* Left Active Indicator Bar */}
                  {isActive && (
                    <span className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-6 rounded-r-full bg-[#F7A600]" />
                  )}

                  <div className="flex items-center gap-3">
                    <div className={`p-1.5 rounded-lg transition-colors duration-200 ${
                      isActive ? 'bg-[#F7A600]/15 text-[#F7A600]' : item.highlight ? 'bg-[#F6465D]/15 text-[#F6465D]' : 'bg-[#24262B] text-[#A6A8B0] group-hover:text-white'
                    }`}>
                      <Icon size={16} />
                    </div>
                    <span className="whitespace-nowrap font-sans text-xs tracking-tight">{item.label}</span>
                  </div>

                  {item.badge !== null && item.badge !== undefined && (
                    <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-sans font-bold ${
                      item.highlight 
                        ? 'bg-[#F6465D] text-white' 
                        : isActive 
                        ? 'bg-[#F7A600]/20 text-[#F7A600] border border-[#F7A600]/30' 
                        : 'bg-[#24262B] text-[#A6A8B0] group-hover:text-white'
                    }`}>
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Sidebar Footer & System Status Widget */}
        <div className="p-6 border-t border-[#303136] font-sans text-xs space-y-4">
          <div className="rounded-2xl border border-[#303136] bg-white/[0.02] p-3 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-muted-foreground flex items-center gap-1.5">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-accent opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-accent"></span>
                </span>
                Supabase Engine
              </span>
              <strong className="text-accent text-[10px]">CONNECTED</strong>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-2xl border border-[#303136] bg-white/[0.02] p-3">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-primary/20 text-primary font-bold shadow-sm">
              SA
            </div>
            <div className="truncate">
              <strong className="block text-foreground text-xs truncate font-sans">{adminSession?.email || 'Super Administrator'}</strong>
              <span className="text-[10px] text-accent font-bold">SUPERADMIN AUTHORIZED</span>
            </div>
          </div>

          <button
            onClick={handleAdminLogout}
            className="w-full rounded-2xl border border-[#F6465D]/30 bg-[#F6465D]/10 py-3 font-bold text-[#F6465D] hover:bg-[#F6465D]/20 hover:border-[#F6465D]/50 transition-all flex items-center justify-center gap-2 text-xs shadow-md"
          >
            <LogOut size={15} /> Admin Logout
          </button>
        </div>
      </aside>

      {/* MAIN CONTENT AREA */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* TOP BAR */}
        <header className="sticky top-0 z-20 h-16 border-b border-[#303136] bg-[#0D0E10]/90 backdrop-blur-2xl px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 font-sans">
          {/* Mobile Menu Button */}
          <button
            onClick={() => setMobileMenuOpen(prev => !prev)}
            className="md:hidden rounded-xl border border-[#303136] bg-white/5 p-2 text-muted-foreground hover:text-foreground"
          >
            <LayoutDashboard size={18} />
          </button>

          {/* Global User Search Box */}
          <form onSubmit={handleGlobalSearchSubmit} className="relative flex-1 max-w-md">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={globalSearch}
              onChange={e => setGlobalSearch(e.target.value)}
              placeholder="Search User ID (NT-...), Email, Name..."
              className="w-full rounded-xl border border-[#303136] bg-white/[0.03] pl-10 pr-4 py-2 text-xs text-foreground outline-none focus:border-primary transition-all"
            />
          </form>

          {/* Right Header Actions */}
          <div className="flex items-center gap-3">
            <button
              onClick={loadDatabaseData}
              disabled={isRefreshing}
              className="rounded-xl border border-[#303136] bg-white/5 p-2 text-muted-foreground hover:bg-white/10 hover:text-foreground transition-all flex items-center gap-1.5 text-xs font-bold"
              title="Refresh database records"
            >
              <RefreshCw size={15} className={isRefreshing ? 'animate-spin text-primary' : ''} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            {/* Notification Bell */}
            <div className="relative">
              <button
                onClick={() => setShowNotifications(prev => !prev)}
                className="relative rounded-xl border border-[#303136] bg-white/5 p-2 text-muted-foreground hover:bg-white/10 hover:text-foreground transition-all"
              >
                <Bell size={16} />
                {totalNotifications > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#F6465D] text-[10px] font-bold text-white shadow-md animate-pulse">
                    {totalNotifications}
                  </span>
                )}
              </button>

              {/* Notification Dropdown */}
              {showNotifications && (
                <div className="absolute right-0 mt-2 w-[calc(100vw-2rem)] sm:w-80 rounded-2xl sm:rounded-3xl border border-[#303136] bg-[#1C1D21] p-4 sm:p-5 backdrop-blur-2xl shadow-2xl space-y-3 z-50">
                  <div className="flex items-center justify-between border-b border-[#303136] pb-3">
                    <strong className="text-foreground text-xs font-sans">Notifications Center</strong>
                    <span className="text-[10px] text-[#F6465D] font-bold">{totalNotifications} Unread</span>
                  </div>

                  <div className="space-y-2 text-xs">
                    {pendingWithdrawalsCount > 0 && (
                      <div 
                        onClick={() => {
                          setActiveTab('withdrawals');
                          setShowNotifications(false);
                        }}
                        className="p-3 rounded-2xl border border-[#F6465D]/30 bg-[#F6465D]/10 cursor-pointer hover:bg-[#F6465D]/20 transition-all flex items-center justify-between"
                      >
                        <div>
                          <strong className="block text-[#F6465D] text-xs">Withdrawal Request Alert</strong>
                          <span className="text-[10px] text-muted-foreground">{pendingWithdrawalsCount} pending payout requests</span>
                        </div>
                        <ChevronRight size={14} className="text-[#F6465D]" />
                      </div>
                    )}

                    {pendingKycCount > 0 && (
                      <div 
                        onClick={() => {
                          setActiveTab('kyc');
                          setShowNotifications(false);
                        }}
                        className="p-3 rounded-2xl border border-[#F7A600]/30 bg-[#F7A600]/10 cursor-pointer hover:bg-[#F7A600]/20 transition-all flex items-center justify-between"
                      >
                        <div>
                          <strong className="block text-[#F7A600] text-xs">KYC Verification Alert</strong>
                          <span className="text-[10px] text-muted-foreground">{pendingKycCount} pending identity files</span>
                        </div>
                        <ChevronRight size={14} className="text-[#F7A600]" />
                      </div>
                    )}

                    {missedTodayRoiCount > 0 && (
                      <div 
                        onClick={() => {
                          setActiveTab('roi');
                          setShowNotifications(false);
                        }}
                        className="p-3 rounded-2xl border border-primary/30 bg-primary/10 cursor-pointer hover:bg-primary/20 transition-all flex items-center justify-between"
                      >
                        <div>
                          <strong className="block text-primary text-xs">Missed Daily ROI Alert</strong>
                          <span className="text-[10px] text-muted-foreground">{missedTodayRoiCount} active package(s) missed 04:00 UTC credit</span>
                        </div>
                        <ChevronRight size={14} className="text-primary" />
                      </div>
                    )}

                    {totalNotifications === 0 && (
                      <div className="py-6 text-center text-muted-foreground">
                        No pending administrative alerts.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* MAIN BODY CONTENT */}
        <main className="flex-1 p-3.5 sm:p-6 lg:p-8 space-y-6 sm:space-y-8 max-w-7xl w-full mx-auto">
          {activeTab === 'overview' && (
            <AdminOverview
              users={users}
              transactions={transactions}
              packages={packages}
              kycRequests={kycRequests}
              dateRange={dateRange}
              setDateRange={setDateRange}
              onSelectUser={email => {
                setSelectedUserEmail(email);
                setActiveTab('users');
              }}
            />
          )}

          {activeTab === 'deposits' && (
            <AdminDeposits
              onSelectUser={email => {
                setSelectedUserEmail(email);
                setActiveTab('users');
              }}
              onRefreshParent={loadDatabaseData}
            />
          )}

          {activeTab === 'users' && (
            <AdminUsers
              users={users}
              transactions={transactions}
              packages={packages}
              kycRequests={kycRequests}
              selectedUserEmail={selectedUserEmail}
              selectedEmail={selectedUserEmail}
              onSelectUser={(email) => setSelectedUserEmail(email)}
              onClearSelectedEmail={() => setSelectedUserEmail(null)}
              onRefreshData={loadDatabaseData}
            />
          )}

          {activeTab === 'roi' && (
            <AdminRoiMonitor
              users={users}
              packages={packages}
              transactions={transactions}
              onSelectUser={email => {
                setSelectedUserEmail(email);
                setActiveTab('users');
              }}
              onRefreshData={loadDatabaseData}
            />
          )}

          {activeTab === 'referrals' && (
            <AdminReferrals
              users={users}
              transactions={transactions}
              packages={packages}
              onSelectUser={email => {
                setSelectedUserEmail(email);
                setActiveTab('users');
              }}
            />
          )}

          {activeTab === 'withdrawals' && (
            <AdminWithdrawals
              transactions={transactions}
              users={users}
              adminEmail={adminSession.email}
              onRefreshData={loadDatabaseData}
            />
          )}

          {activeTab === 'kyc' && (
            <AdminKyc
              kycRequests={kycRequests}
              users={users}
              adminEmail={adminSession.email}
              onRefreshData={loadDatabaseData}
            />
          )}

          {activeTab === 'transactions' && (
            <AdminTransactions transactions={transactions} users={users} />
          )}

          {activeTab === 'packages' && (
            <AdminPackages packages={packages} onRefreshData={loadDatabaseData} />
          )}

          {activeTab === 'audit' && (
            <AdminAuditLogs auditLogs={auditLogs} />
          )}
        </main>
      </div>
    </div>
  );
}
