import {
  Component,
  type ComponentType,
  type ErrorInfo,
  type ReactNode,
} from 'react';

export interface ErrorFallbackProps {
  error: Error;
  resetError: () => void;
}

interface ErrorBoundaryProps {
  children: ReactNode;
  FallbackComponent?: ComponentType<ErrorFallbackProps>;
  /** Changing this clears a caught error. Pass the route to recover on navigation. */
  resetKey?: unknown;
}

interface ErrorBoundaryState {
  error: Error | null;
}

function toError(value: unknown): Error {
  if (value instanceof Error) {
    return value;
  }
  if (typeof value === 'string') {
    return new Error(value);
  }
  try {
    return new Error(JSON.stringify(value));
  } catch {
    return new Error(String(value));
  }
}

function DefaultFallback({ error, resetError }: ErrorFallbackProps) {
  const handleClearCacheAndReset = () => {
    try {
      localStorage.removeItem('nexa_purchased_packages');
      localStorage.removeItem('nexa_transactions');
      localStorage.removeItem('nexa_kyc_data');
    } catch (e) {}
    resetError();
    window.location.reload();
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-[#0D0E10] text-white p-6 font-sans">
      <div className="max-w-lg w-full text-center rounded-xl border border-[#F6465D]/35 bg-[#1C1D21] p-8 shadow-xl">
        <div className="inline-flex h-12 w-12 items-center justify-center rounded-lg bg-[#F6465D]/15 text-[#F6465D] font-sans font-bold text-xl mb-4 border border-[#F6465D]/35">
          ⚠️
        </div>
        <h1 className="text-xl font-bold text-white tracking-tight">
          Application Error Detected
        </h1>
        <p className="mt-2 text-xs text-[#A6A8B0] font-sans">
          An unexpected error occurred while rendering this component.
        </p>

        <div className="mt-4 overflow-x-auto rounded-lg border border-[#F6465D]/25 bg-[#17181C] p-3 text-left font-sans text-[11px] text-[#F6465D] max-h-40">
          {error.message || String(error)}
        </div>

        <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3 font-sans text-xs">
          <button
            type="button"
            onClick={resetError}
            className="w-full sm:w-auto rounded-lg bg-[#F7A600] px-5 py-2.5 font-semibold text-[#0D0E10] hover:bg-[#FFB800] transition-colors duration-200"
          >
            Try Again
          </button>
          <button
            type="button"
            onClick={handleClearCacheAndReset}
            className="w-full sm:w-auto rounded-lg border border-[#F7A600] bg-transparent px-5 py-2.5 font-semibold text-[#F7A600] hover:bg-[#F7A600]/10 transition-colors duration-200"
          >
            Reset Session & Reload
          </button>
        </div>
      </div>
    </div>
  );
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error: toError(error) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(
      'ErrorBoundary caught an error:',
      toError(error),
      info.componentStack,
    );
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (
      this.state.error !== null &&
      prevProps.resetKey !== this.props.resetKey
    ) {
      this.resetError();
    }
  }

  resetError = (): void => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    const { error } = this.state;
    if (error === null) {
      return this.props.children;
    }
    const Fallback = this.props.FallbackComponent ?? DefaultFallback;
    return <Fallback error={error} resetError={this.resetError} />;
  }
}
