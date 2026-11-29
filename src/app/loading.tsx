import { GraduationCap, Loader2 } from 'lucide-react';

export default function AppLoading() {
  return (
    <div className="min-h-screen bg-stripe-canvas-soft flex flex-col items-center justify-center p-4">
      <div className="max-w-sm w-full bg-white rounded-2xl border border-stripe-hairline p-8 sm:p-10 shadow-stripe-1 text-center">
        <div className="relative w-14 h-14 rounded-2xl bg-stripe-primary-tint text-stripe-primary flex items-center justify-center mx-auto mb-5">
          <GraduationCap className="w-7 h-7" />
          <span className="absolute -bottom-1.5 -right-1.5 w-6 h-6 rounded-full bg-white border border-stripe-hairline shadow-sm flex items-center justify-center">
            <Loader2 className="w-3.5 h-3.5 text-stripe-primary animate-spin" />
          </span>
        </div>

        <h2 className="text-xl font-light tracking-tight text-stripe-ink">
          Loading EduTrack
        </h2>
        <p className="mt-1.5 text-xs font-light text-stripe-ink-mute">
          Preparing your academy workspace...
        </p>
      </div>
    </div>
  );
}
