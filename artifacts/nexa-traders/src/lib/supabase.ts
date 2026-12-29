// NEXA TRADERS Secure Server-Backed Data Client
// SECURITY: All database reads and financial writes go through authenticated Vercel server endpoints
// (/api/user/data, /api/admin/data, /api/packages/activate, /api/deposits/create, /api/distribute-daily-roi).
// Zero direct browser-to-Supabase REST queries or client-side balance/ROI/KYC mutations.

export const ALL_KNOWN_USERS: any[] = [];
export const ALL_KNOWN_PACKAGES: any[] = [];

// ----------------------------------------------------
// SHARED USER ID, UTC TIME & TRANSACTION HELPERS
// ----------------------------------------------------

export function formatUserId(user: { id?: string; email?: string; referral_code?: string } | null | undefined): string {
  if (!user) return 'NT-000000';
  if (user.id) {
    const cleanHex = String(user.id).replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    if (cleanHex.length >= 6) return `NT-${cleanHex.slice(0, 6)}`;
  }
  if (user.referral_code) {
    return `NT-${String(user.referral_code).replace(/^NEXA/i, '').toUpperCase().padEnd(6, '0').slice(0, 6)}`;
  }
  const email = (user.email || '').toLowerCase();
  let hash = 0;
  for (let i = 0; i < email.length; i++) {
    hash = ((hash << 5) - hash + email.charCodeAt(i)) | 0;
  }
  return `NT-${Math.abs(hash).toString(16).toUpperCase().padStart(6, '0').slice(0, 6)}`;
}

export function matchesUserSearch(user: any, query: string): boolean {
  const term = (query || '').toLowerCase().trim();
  if (!term) return true;
  const formattedId = formatUserId(user).toLowerCase();
  return (
    formattedId.includes(term) ||
    (user?.id || '').toLowerCase().includes(term) ||
    (user?.email || '').toLowerCase().includes(term) ||
    (user?.full_name || '').toLowerCase().includes(term) ||
    (user?.referral_code || '').toLowerCase().includes(term) ||
    (user?.sponsor_email || '').toLowerCase().includes(term) ||
    (user?.sponsor_code || '').toLowerCase().includes(term)
  );
}

export function formatUtcDate(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return String(dateStr).substring(0, 10);
  return d.toISOString().substring(0, 10);
}

export function formatUtcTime(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '—';
  return `${d.toISOString().substring(11, 19)} UTC`;
}

export function formatUtcDateTime(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return String(dateStr);
  return `${d.toISOString().substring(0, 10)} · ${d.toISOString().substring(11, 19)} UTC`;
}

export function isRoiTransaction(tx: any): boolean {
  const t = (tx?.type || '').toUpperCase();
  return t === 'DAILY_ROI' || t === 'ROI_PAYOUT' || t.includes('ROI');
}

export function isReferralBonusTransaction(tx: any): boolean {
  const t = (tx?.type || '').toUpperCase();
  return t === 'REFERRAL_BONUS' || t === 'DIRECT_REFERRAL' || (t.includes('REFERRAL') && !t.includes('MISSED'));
}

export function getRoiTransactionDateTag(tx: any): string {
  const desc = String(tx?.description || tx?.title || '');
  const tagMatch = desc.match(/\[ROI-DAY:(\d{4}-\d{2}-\d{2})\|PKG:([^\]]+)\]/i);
  if (tagMatch) return tagMatch[1];
  if (typeof tx?.created_at === 'string' && tx.created_at.length >= 10) {
    return tx.created_at.substring(0, 10);
  }
  if (typeof tx?.date === 'string' && tx.date.length >= 10) {
    return tx.date.substring(0, 10);
  }
  return '';
}

export function getRoiTransactionPkgId(tx: any): string {
  const desc = String(tx?.description || tx?.title || '');
  const tagMatch = desc.match(/\[ROI-DAY:\d{4}-\d{2}-\d{2}\|PKG:([^\]]+)\]/i);
  if (tagMatch) return tagMatch[1];
  const pkgMatch = desc.match(/PKG-[A-Za-z0-9-]+/);
  return pkgMatch ? pkgMatch[0] : '';
}

export function generateUniqueRefCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `NEXA${suffix}`;
}

// ----------------------------------------------------
// PUBLIC PRE-LOGIN MINIMAL LOOKUPS (zero sensitive data)
// ----------------------------------------------------

export async function checkUserAccountExists(email: string): Promise<{ exists: boolean; full_name: string | null }> {
  const clean = (email || '').trim().toLowerCase();
  if (!clean) return { exists: false, full_name: null };
  try {
    const res = await fetch(`/api/user/data?action=check_account&email=${encodeURIComponent(clean)}`, {
      method: 'GET',
      credentials: 'same-origin',
    });
    if (!res.ok) return { exists: false, full_name: null };
    const data = await res.json();
    return { exists: Boolean(data?.exists), full_name: data?.full_name || null };
  } catch {
    return { exists: false, full_name: null };
  }
}

export async function fetchProfileByReferralCode(code: string) {
  if (!code || !code.trim()) return null;
  const cleanCode = code.trim().toUpperCase();
  try {
    const res = await fetch(`/api/user/data?action=lookup_referral&code=${encodeURIComponent(cleanCode)}`, {
      method: 'GET',
      credentials: 'same-origin',
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.sponsor || null;
  } catch {
    return null;
  }
}

// ----------------------------------------------------
// AUTHENTICATED USER OPERATIONS (HttpOnly nexa_session)
// ----------------------------------------------------

export async function fetchUserProfileFromDb(_email?: string) {
  try {
    const res = await fetch('/api/user/data?action=profile', {
      method: 'GET',
      credentials: 'same-origin',
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.profile || null;
  } catch {
    return null;
  }
}

/**
 * Safely updates ONLY user-editable profile fields (fullName, avatarUrl).
 * Wallet balances, KYC status, and referral links are strictly server-controlled.
 */
export async function syncUserProfile(
  _email: string,
  fullName: string,
  _walletBalance?: number,
  avatarUrl?: string,
  _sponsorEmail?: string,
  _sponsorCode?: string
) {
  try {
    const res = await fetch('/api/user/data', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'update_profile',
        fullName: fullName || undefined,
        avatarUrl: avatarUrl || undefined,
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.profile || null;
  } catch {
    return null;
  }
}

function mapPackageRow(item: any) {
  const earnedRoi = isNaN(Number(item.earned_roi ?? item.earnedRoi)) ? 0 : Number(item.earned_roi ?? item.earnedRoi);
  const totalRoiCap = isNaN(Number(item.total_roi_cap ?? item.totalRoiCap)) ? 185 : Number(item.total_roi_cap ?? item.totalRoiCap);
  const computedRemaining = Math.max(0, Number((totalRoiCap - earnedRoi).toFixed(2)));
  const isCompleted = computedRemaining <= 0 || item.status === 'COMPLETED';

  return {
    id: item.id || `PKG-${Math.floor(1000 + Math.random() * 9000)}`,
    name: item.package_name || item.name || 'Standard',
    amount: isNaN(Number(item.amount)) ? 0 : Number(item.amount),
    dailyRoi: isNaN(Number(item.daily_roi ?? item.dailyRoi)) ? 0 : Number(item.daily_roi ?? item.dailyRoi),
    totalRoiCap,
    earnedRoi,
    remainingRoi: computedRemaining,
    purchaseDate: item.purchase_date || item.purchaseDate || new Date().toISOString().substring(0, 10),
    expiryDate: item.expiry_date || item.expiryDate || new Date().toISOString().substring(0, 10),
    status: isCompleted ? 'COMPLETED' : (item.status || 'ACTIVE'),
    lastRoiPayout: item.last_roi_payout || item.last_payout || item.purchase_date || item.purchaseDate || new Date().toISOString(),
  };
}

export async function fetchUserPackagesFromDb(email?: string) {
  const cleanEmail = (email || '').trim().toLowerCase();
  const signedInEmail =
    typeof window !== 'undefined' ? (localStorage.getItem('nexa_user_email') || '').trim().toLowerCase() : '';
  const query =
    cleanEmail && signedInEmail && cleanEmail !== signedInEmail
      ? `/api/user/data?action=packages&member_email=${encodeURIComponent(cleanEmail)}`
      : '/api/user/data?action=packages';

  try {
    const res = await fetch(query, {
      method: 'GET',
      credentials: 'same-origin',
    });
    if (!res.ok) return [];
    const data = await res.json();
    const list = Array.isArray(data?.packages) ? data.packages : [];
    return list.map(mapPackageRow);
  } catch {
    return [];
  }
}

export async function fetchTransactionsFromDb(_email?: string) {
  try {
    const res = await fetch('/api/user/data?action=transactions', {
      method: 'GET',
      credentials: 'same-origin',
    });
    if (!res.ok) return null;
    const data = await res.json();
    const rows = Array.isArray(data?.transactions) ? data.transactions : [];
    return rows.map((tx: any) => {
      let extractedHash = tx.tx_hash || tx.txHash;
      const descStr = tx.description || tx.title || '';
      if (!extractedHash && descStr.includes('0x')) {
        const match = descStr.match(/0x[a-fA-F0-9]{64}/);
        if (match) extractedHash = match[0];
      }
      return {
        id: tx.id || `TX-${Math.floor(1000 + Math.random() * 9000)}`,
        date: tx.created_at ? formatUtcDateTime(tx.created_at) : (tx.date || formatUtcDateTime(new Date().toISOString())),
        created_at: tx.created_at || null,
        type: tx.type || 'DEPOSIT',
        title: descStr || tx.type || 'Transaction',
        amount: isNaN(Number(tx.amount)) ? 0 : Number(tx.amount),
        status: tx.status || 'COMPLETED',
        txHash: extractedHash,
      };
    });
  } catch {
    return null;
  }
}

export async function fetchKycFromDb(email?: string) {
  try {
    const res = await fetch('/api/user/data?action=kyc', {
      method: 'GET',
      credentials: 'same-origin',
    });
    if (!res.ok) return null;
    const data = await res.json();
    const kycData = data?.kyc;
    const item = kycData?.kyc_record;
    const profileStatus = kycData?.profile_kyc_status;

    if (!item && (!profileStatus || profileStatus === 'NOT_SUBMITTED' || profileStatus === 'UNVERIFIED')) {
      return null;
    }

    return {
      status: item?.status || profileStatus || 'UNVERIFIED',
      fullName: (email || '').split('@')[0] || 'User',
      dob: '1992-05-14',
      country: 'United Arab Emirates',
      idType: item?.document_type || 'PASSPORT',
      idNumber: item?.document_number || 'N849102948',
      submittedAt:
        typeof item?.submitted_at === 'string'
          ? item.submitted_at.substring(0, 10)
          : new Date().toISOString().substring(0, 10),
    };
  } catch {
    return null;
  }
}

export async function upsertKycToDb(_email: string, kyc: any) {
  try {
    const res = await fetch('/api/user/data', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'upsert_kyc',
        fullName: kyc.fullName,
        country: kyc.country,
        idType: kyc.idType || 'PASSPORT',
        idNumber: kyc.idNumber,
        documentImage: kyc.documentImage || kyc.document_url || null,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function submitWithdrawalRequestToDb(amount: number, walletAddress: string): Promise<{
  ok: boolean;
  code?: string;
  error?: string;
  wallet_balance?: number;
  transaction?: any;
}> {
  try {
    const res = await fetch('/api/user/data', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'request_withdrawal',
        amount,
        walletAddress,
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        code: data?.code || (res.status === 401 ? 'AUTH_REQUIRED' : undefined),
        error: data?.error || 'Failed to submit withdrawal request.',
      };
    }
    return {
      ok: true,
      wallet_balance: Number(data.wallet_balance),
      transaction: data.transaction,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error submitting withdrawal request.' };
  }
}

let cachedReferralsPromise: Promise<{ directs: any[]; hierarchy: any[] }> | null = null;
let cachedReferralsTs = 0;

async function fetchReferralsBundle(): Promise<{ directs: any[]; hierarchy: any[] }> {
  const now = Date.now();
  if (cachedReferralsPromise && now - cachedReferralsTs < 2500) {
    return cachedReferralsPromise;
  }
  cachedReferralsTs = now;
  cachedReferralsPromise = fetch('/api/user/data?action=referrals', {
    method: 'GET',
    credentials: 'same-origin',
  })
    .then(async (res) => {
      if (!res.ok) return { directs: [], hierarchy: [] };
      const data = await res.json();
      const mapUserPkgs = (u: any) => ({
        ...u,
        packages: Array.isArray(u?.packages) ? u.packages.map(mapPackageRow) : [],
      });
      return {
        directs: Array.isArray(data?.directs) ? data.directs.map(mapUserPkgs) : [],
        hierarchy: Array.isArray(data?.hierarchy) ? data.hierarchy.map(mapUserPkgs) : [],
      };
    })
    .catch(() => ({ directs: [], hierarchy: [] }));
  return cachedReferralsPromise;
}

export async function fetchDirectReferralsFromDb(_sponsorEmail?: string, _sponsorCode?: string) {
  const bundle = await fetchReferralsBundle();
  return bundle.directs;
}

export async function fetchFullTeamHierarchyFromDb(_sponsorEmail?: string, _sponsorCode?: string) {
  const bundle = await fetchReferralsBundle();
  return bundle.hierarchy;
}

export function markTxHashAsClaimed(txHash: string) {
  try {
    const cleanHash = txHash.trim().toLowerCase();
    if (!cleanHash) return;
    const existing = localStorage.getItem('nexa_claimed_txhashes');
    let list: string[] = [];
    if (existing) {
      try { list = JSON.parse(existing); } catch {}
    }
    if (!Array.isArray(list)) list = [];
    if (!list.includes(cleanHash)) {
      list.push(cleanHash);
      localStorage.setItem('nexa_claimed_txhashes', JSON.stringify(list));
    }
  } catch {}
}

export async function isTxHashAlreadyUsed(txHash: string): Promise<{ used: boolean; userEmail?: string }> {
  try {
    const cleanHash = txHash.trim().toLowerCase();
    if (!cleanHash || cleanHash.length < 10) return { used: false };

    try {
      const claimedJson = localStorage.getItem('nexa_claimed_txhashes');
      if (claimedJson) {
        const claimedArr = JSON.parse(claimedJson);
        if (Array.isArray(claimedArr) && claimedArr.includes(cleanHash)) {
          return { used: true };
        }
      }
    } catch {}

    const apiRes = await fetch('/api/claim-txhash', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ txHash: cleanHash }),
    });
    if (apiRes.ok) {
      const apiData = await apiRes.json();
      if (apiData && apiData.claimed) {
        markTxHashAsClaimed(cleanHash);
        return { used: true };
      }
    }
    return { used: false };
  } catch {
    return { used: false };
  }
}

/**
 * Direct client-side transaction/package/referral mutations are disabled under RLS security.
 * All financial transactions are recorded atomically on the server.
 */
export async function insertTransactionToDb(_emailOrTx: any, _tx?: any) {
  return false;
}

export async function insertPackageToDb(_email: string, _pkg: any) {
  return false;
}

export async function processDirectReferralCommission(_purchaserEmail: string, _packageAmount: number, _packageName: string) {
  return false;
}

// ----------------------------------------------------
// AUTHENTICATED ADMIN OPERATIONS (HttpOnly nexa_admin_session)
// ----------------------------------------------------

export async function triggerDailyRoiDistributionApi(targetDateUtc?: string) {
  try {
    const res = await fetch('/api/distribute-daily-roi', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(targetDateUtc ? { targetDate: targetDateUtc } : {}),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      return { success: false, message: data?.error || `HTTP ${res.status}` };
    }
    return { success: true, ...data };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error triggering distribution' };
  }
}

function mergeAdminKycWithProfiles(dbKyc: any[], dbProfiles: any[]) {
  const map = new Map<string, any>();
  for (const item of dbKyc) {
    if (item?.user_email) {
      const key = item.user_email.toLowerCase();
      map.set(key, { ...(map.get(key) || {}), ...item });
    }
  }
  for (const prof of dbProfiles) {
    if (prof?.email && prof.kyc_status && prof.kyc_status !== 'UNVERIFIED' && prof.kyc_status !== 'NOT_SUBMITTED') {
      const pEmail = prof.email.toLowerCase();
      const existing = map.get(pEmail);
      if (existing) {
        existing.status = prof.kyc_status;
      } else {
        map.set(pEmail, {
          id: prof.id || pEmail,
          user_email: prof.email,
          full_name: prof.full_name || prof.email.split('@')[0],
          status: prof.kyc_status,
          document_type: 'PASSPORT',
          document_number: 'N849102948',
          submitted_at: prof.created_at || new Date().toISOString(),
        });
      }
    }
  }
  return Array.from(map.values());
}

export async function fetchAdminDashboardBundle(): Promise<{
  ok: boolean;
  unauthorized?: boolean;
  users: any[];
  transactions: any[];
  packages: any[];
  kyc: any[];
  auditLogs: any[];
}> {
  try {
    const res = await fetch('/api/admin/data?action=bundle', {
      method: 'GET',
      credentials: 'same-origin',
    });
    if (res.status === 401) {
      return { ok: false, unauthorized: true, users: [], transactions: [], packages: [], kyc: [], auditLogs: [] };
    }
    if (!res.ok) {
      return { ok: false, users: [], transactions: [], packages: [], kyc: [], auditLogs: [] };
    }
    const data = await res.json();
    const users = Array.isArray(data?.users) ? data.users : [];
    const kycRaw = Array.isArray(data?.kyc) ? data.kyc : [];
    return {
      ok: true,
      users,
      transactions: Array.isArray(data?.transactions) ? data.transactions : [],
      packages: Array.isArray(data?.packages) ? data.packages : [],
      kyc: mergeAdminKycWithProfiles(kycRaw, users),
      auditLogs: Array.isArray(data?.audit_logs) ? data.audit_logs : [],
    };
  } catch {
    return { ok: false, users: [], transactions: [], packages: [], kyc: [], auditLogs: [] };
  }
}

export async function fetchAllUsersFromDb() {
  const b = await fetchAdminDashboardBundle();
  return b.users;
}

export async function fetchAllAdminTransactions() {
  const b = await fetchAdminDashboardBundle();
  return b.transactions;
}

export async function fetchAllAdminPackages() {
  const b = await fetchAdminDashboardBundle();
  return b.packages;
}

export async function fetchAllAdminKyc() {
  const b = await fetchAdminDashboardBundle();
  return b.kyc;
}

export async function fetchAdminAuditLogs() {
  const b = await fetchAdminDashboardBundle();
  return b.auditLogs;
}

export async function updateWithdrawalStatusInDb(
  txId: string,
  status: 'COMPLETED' | 'REJECTED' | 'PROCESSING',
  userEmail?: string,
  amount?: number
) {
  try {
    const res = await fetch('/api/admin/data', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'update_withdrawal',
        txId,
        status,
        userEmail,
        amount,
      }),
    });
    const data = await res.json().catch(() => null);
    return Boolean(res.ok && data?.ok);
  } catch {
    return false;
  }
}

export async function updateKycStatusInDb(
  kycId: string,
  status: 'APPROVED' | 'REJECTED' | 'PENDING',
  rejectionReason?: string,
  userEmail?: string
) {
  try {
    const res = await fetch('/api/admin/data', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'update_kyc',
        kycId,
        status,
        rejectionReason,
        userEmail,
      }),
    });
    const data = await res.json().catch(() => null);
    return Boolean(res.ok && data?.ok);
  } catch {
    return false;
  }
}

export async function manuallyCreditPackageRoiInDb(
  pkgId: string,
  customAmount?: number,
  targetDateUtc?: string,
  customNote?: string
) {
  try {
    const res = await fetch('/api/admin/data', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'manual_roi_credit',
        pkgId,
        customAmount,
        targetDate: targetDateUtc,
        customNote,
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) {
      return { success: false, message: data?.message || data?.error || `HTTP ${res.status}` };
    }
    return data;
  } catch (err: any) {
    return { success: false, message: err?.message || 'Error executing manual ROI credit' };
  }
}

export async function logAdminAuditAction(
  _adminEmail: string,
  action: string,
  targetUser: string,
  details: string
) {
  try {
    await fetch('/api/admin/data', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'log_audit',
        auditAction: action,
        targetUser,
        details,
      }),
    });
  } catch {}
}

export async function fetchUser360ProfileFromDb(email: string) {
  const cleanEmail = (email || '').toLowerCase().trim();
  if (!cleanEmail) return null;

  try {
    const res = await fetch(`/api/admin/data?action=user360&email=${encodeURIComponent(cleanEmail)}`, {
      method: 'GET',
      credentials: 'same-origin',
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.ok) return null;

    const profile = data.profile || { email: cleanEmail, full_name: cleanEmail.split('@')[0], wallet_balance: 0 };
    const pkgs: any[] = Array.isArray(data.packages) ? data.packages : [];
    const recentTxs: any[] = Array.isArray(data.transactions) ? data.transactions : [];
    const kycList: any[] = Array.isArray(data.kyc) ? data.kyc : [];
    const referredUsers: any[] = Array.isArray(data.referred_users) ? data.referred_users : [];

    const depTxs = recentTxs.filter((t: any) => String(t?.type || '').toUpperCase().includes('DEPOSIT'));
    const wTxs = recentTxs.filter((t: any) => String(t?.type || '').toUpperCase().includes('WITHDRAW'));
    const roiHistory = recentTxs.filter(isRoiTransaction);
    const referralBonusHistory = recentTxs.filter(isReferralBonusTransaction);

    const totalRoiReceived = roiHistory.reduce((s, x) => s + Math.abs(Number(x.amount || 0)), 0);
    const totalReferralBonus = referralBonusHistory.reduce((s, x) => s + Math.abs(Number(x.amount || 0)), 0);
    const explicitDeposits = depTxs
      .filter((x) => x.status === 'COMPLETED' || x.status === 'APPROVED' || !x.status)
      .reduce((s, x) => s + Math.abs(Number(x.amount || 0)), 0);
    const totalWithdrawn = wTxs
      .filter((x) => x.status === 'COMPLETED' || x.status === 'APPROVED')
      .reduce((s, x) => s + Math.abs(Number(x.amount || 0)), 0);
    const pendingWithdrawal = wTxs
      .filter((x) => x.status === 'PENDING')
      .reduce((s, x) => s + Math.abs(Number(x.amount || 0)), 0);
    const packageVolume = pkgs.reduce((s, x) => s + Number(x.amount || 0), 0);
    const latestKyc = kycList[0] || null;
    const kycStatus = (latestKyc && latestKyc.status) || profile.kyc_status || 'NOT_SUBMITTED';
    const totalDeposited = Math.max(explicitDeposits, packageVolume);

    return {
      profile,
      walletBalance: Number(profile?.wallet_balance || 0),
      totalDeposited,
      totalWithdrawn,
      pendingWithdrawal,
      packageVolume,
      totalRoiReceived,
      totalReferralBonus,
      kycStatus,
      kycDetail: latestKyc,
      packages: pkgs,
      depositHistory: depTxs,
      withdrawalHistory: wTxs,
      roiHistory,
      referralBonusHistory,
      referredUsers,
      recentTransactions: recentTxs,
    };
  } catch (err) {
    console.error('Error fetching user 360 profile:', err);
    return null;
  }
}
