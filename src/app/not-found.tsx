import Link from 'next/link';
import { FileQuestion, ArrowLeft, LogIn } from 'lucide-react';

export default function NotFoundPage() {
  return (
    <div className="min-h-screen bg-stripe-canvas-soft flex flex-col items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-lg border border-stripe-hairline p-8 sm:p-10 text-center">
        <div className="w-14 h-14 rounded-lg border border-indigo-200 bg-stripe-primary-tint text-stripe-primary flex items-center justify-center mx-auto mb-4">
          <FileQuestion className="w-7 h-7" />
        </div>

        <span className="inline-block px-3 py-1 rounded-md text-xs font-medium bg-stripe-canvas-soft border border-stripe-hairline text-stripe-ink-mute tabular-nums mb-3">
          Error 404
        </span>

        <h1 className="text-2xl font-light tracking-tight text-stripe-ink">
          Page Not Found
        </h1>
        <p className="mt-2.5 text-sm font-light text-stripe-ink-mute leading-relaxed">
          The page you are looking for does not exist or may have been moved.
        </p>

        <div className="mt-8 flex flex-col gap-3">
          <Link
            href="/"
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg border border-stripe-primary text-sm font-medium text-white bg-stripe-primary hover:bg-stripe-primary-deep active:bg-stripe-primary-press transition-colors min-h-[42px]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Home Page</span>
          </Link>

          <Link
            href="/login"
            className="inline-flex items-center justify-center gap-1.5 text-xs font-medium text-stripe-primary hover:text-stripe-primary-deep transition-colors py-1.5"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>Sign In to EduTrack</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
