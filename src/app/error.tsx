'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, RefreshCw, ArrowLeft } from 'lucide-react';

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Application error:', error);
  }, [error]);

  return (
    <div className="min-h-screen bg-stripe-canvas-soft flex flex-col items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-lg border border-stripe-hairline p-8 sm:p-10 text-center">
        <div className="w-14 h-14 rounded-lg border border-rose-200 bg-rose-50 text-stripe-ruby flex items-center justify-center mx-auto mb-5">
          <AlertTriangle className="w-7 h-7" />
        </div>

        <h1 className="text-2xl font-light tracking-tight text-stripe-ink">
          Something went wrong
        </h1>
        <p className="mt-2.5 text-sm font-light text-stripe-ink-mute leading-relaxed">
          An unexpected error occurred while loading this page. Please try again or return to the home page.
        </p>

        <div className="mt-8 flex flex-col gap-3">
          <button
            type="button"
            onClick={() => reset()}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg border border-stripe-primary text-sm font-medium text-white bg-stripe-primary hover:bg-stripe-primary-deep active:bg-stripe-primary-press transition-colors min-h-[42px]"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Try Again</span>
          </button>

          <Link
            href="/"
            className="inline-flex items-center justify-center gap-1.5 text-xs font-medium text-stripe-ink-mute hover:text-stripe-ink transition-colors py-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Home Page</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
