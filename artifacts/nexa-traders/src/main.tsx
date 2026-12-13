import { createRoot } from 'react-dom/client';

import App from './App';
import { ErrorBoundary } from '@/components/error-boundary';
import { initializeSecurityGuard } from '@/lib/securityGuard';

import './index.css';

initializeSecurityGuard();

// One-time clean platform reset: clears any legacy user sessions, cached balances, packages, KYC & transactions from browser storage (preserving admin session)
try {
  const RESET_KEY = 'nexa_platform_clean_reset_20261213';
  if (localStorage.getItem(RESET_KEY) !== 'done') {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k !== 'nexa_admin_session' && k !== RESET_KEY) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
    localStorage.setItem(RESET_KEY, 'done');
  }
} catch {}

createRoot(document.getElementById('root')!, {
  // Keeps caught errors off reportError(), which would raise the dev overlay.
  onCaughtError: (error, errorInfo) => {
    console.error(error, errorInfo.componentStack);
  },
}).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
