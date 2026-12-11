import Link from 'next/link';
import {
  ArrowRight,
  CalendarCheck,
  CreditCard,
  FileCheck2,
  GraduationCap,
  ShieldCheck,
  Smartphone,
  Sparkles,
  UserCheck,
  Users,
} from 'lucide-react';

const FEATURE_BADGES = [
  { label: 'Attendance', icon: CalendarCheck },
  { label: 'Fees & Arrears', icon: CreditCard },
  { label: 'Tests & Marks', icon: FileCheck2 },
  { label: 'Teacher Records', icon: UserCheck },
  { label: 'Role-based Access', icon: ShieldCheck },
  { label: 'Works on Mobile', icon: Smartphone },
] as const;

const ROLE_WORKSPACES = [
  {
    title: 'Principal & Owner',
    description:
      'Oversee classes, enroll students, generate monthly fee vouchers, record payments, and monitor academy-wide progress.',
    href: '/register-academy',
    cta: 'Register Academy',
    icon: ShieldCheck,
    tintClass: 'bg-indigo-50/70 border-indigo-200',
    iconClass: 'bg-white text-stripe-primary border border-indigo-200',
  },
  {
    title: 'Teacher Portal',
    description:
      'Mark daily attendance for assigned classes, publish test scores, and submit attendance audit or leave requests.',
    href: '/login',
    cta: 'Teacher Sign In',
    icon: Users,
    tintClass: 'bg-sky-50/70 border-sky-200',
    iconClass: 'bg-white text-sky-700 border border-sky-200',
  },
  {
    title: 'Student Portal',
    description:
      'Check personal attendance history, download fee status and upload receipts, and review published test marks.',
    href: '/student/signup',
    cta: 'Claim Student Account',
    icon: GraduationCap,
    tintClass: 'bg-emerald-50/70 border-emerald-200',
    iconClass: 'bg-white text-emerald-700 border border-emerald-200',
  },
] as const;

const HOW_IT_WORKS = [
  'Each academy gets its own private space. Its records are kept separate from every other academy.',
  'Principals manage their academy. Teachers see only the classes assigned to them.',
  'Students see only their own attendance, fees and results.',
] as const;

export default function HomePage() {
  return (
    <div className="min-h-screen bg-white text-stripe-ink antialiased flex flex-col">
      {/* Top Navigation */}
      <header className="sticky top-0 z-30 bg-white border-b border-stripe-hairline">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-stripe-primary flex items-center justify-center text-white font-semibold text-sm">
              E
            </div>
            <span className="text-base font-semibold tracking-tight text-stripe-ink">
              EduTrack
            </span>
          </Link>

          <nav className="flex items-center gap-3">
            <Link
              href="/register-academy"
              className="hidden sm:inline-flex items-center px-3.5 py-2 rounded-lg text-sm font-medium text-stripe-ink border border-stripe-hairline hover:bg-stripe-canvas-soft transition-colors"
            >
              Register Academy
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium text-white bg-stripe-primary border border-stripe-primary hover:bg-stripe-primary-hover transition-colors"
            >
              Sign In
              <ArrowRight className="w-4 h-4" />
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Banner */}
        <section className="border-b border-stripe-hairline bg-stripe-canvas-soft">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
              <div className="lg:col-span-6 space-y-6">
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white border border-stripe-hairline text-xs font-medium text-stripe-primary">
                  <Sparkles className="w-3.5 h-3.5" />
                  Academy Operations Platform
                </div>

                <h1 className="text-3xl sm:text-4xl lg:text-5xl font-semibold tracking-tight text-stripe-ink leading-[1.12]">
                  Manage attendance, fees, tests and staff in one workspace.
                </h1>

                <p className="text-base sm:text-lg text-stripe-slate leading-relaxed max-w-xl">
                  Built for academies and coaching centers that want clear daily registers,
                  transparent fee collection, and private portals for principals, teachers and students.
                </p>

                <div className="flex flex-col sm:flex-row gap-3 pt-1">
                  <Link
                    href="/register-academy"
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] rounded-lg text-sm font-medium text-white bg-stripe-primary border border-stripe-primary hover:bg-stripe-primary-hover transition-colors"
                  >
                    Register Your Academy
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                  <Link
                    href="/login"
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] rounded-lg text-sm font-medium text-stripe-primary bg-white border border-stripe-primary hover:bg-indigo-50 transition-colors"
                  >
                    Sign In to Workspace
                  </Link>
                </div>
              </div>

              {/* Visual Showcase: Laptop + Phone */}
              <div className="lg:col-span-6">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
                  {/* Laptop Preview */}
                  <div className="sm:col-span-8 rounded-lg border border-stripe-hairline bg-white overflow-hidden">
                    <div className="px-3 py-2 border-b border-stripe-hairline bg-slate-50 flex items-center justify-between">
                      <span className="text-xs font-medium text-stripe-slate">
                        Web Dashboard
                      </span>
                      <span className="text-[11px] font-mono text-stripe-slate">
                        1280px
                      </span>
                    </div>
                    <img
                      src="/images/dashboard-mockup.svg"
                      alt="EduTrack academy operations dashboard preview on laptop"
                      className="w-full h-auto block"
                    />
                  </div>

                  {/* Mobile App Screenshot Placeholder (per Phase 1 rules — no invented asset) */}
                  <div className="sm:col-span-4 rounded-lg border border-dashed border-slate-300 bg-white p-4 flex flex-col justify-between min-h-[210px]">
                    <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                      <span className="text-xs font-medium text-stripe-slate">
                        Phone View
                      </span>
                      <Smartphone className="w-4 h-4 text-stripe-primary" />
                    </div>
                    <div className="my-auto py-4 text-center space-y-2">
                      <div className="w-10 h-10 rounded-lg border border-slate-200 bg-slate-50 mx-auto flex items-center justify-center">
                        <Smartphone className="w-5 h-5 text-slate-500" />
                      </div>
                      <p className="text-xs font-medium text-stripe-ink">
                        Mobile app screenshot goes here
                      </p>
                    </div>
                    <div className="text-[11px] text-center text-stripe-slate border-t border-slate-100 pt-2">
                      375px layout ready
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* 6 Feature Badges Row */}
            <div className="mt-10 pt-8 border-t border-stripe-hairline">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {FEATURE_BADGES.map(({ label, icon: Icon }) => (
                  <div
                    key={label}
                    className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg bg-white border border-stripe-hairline text-sm font-medium text-stripe-ink"
                  >
                    <Icon className="w-4 h-4 text-stripe-primary shrink-0" />
                    <span className="truncate">{label}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Role Workspaces */}
        <section className="py-12 lg:py-16 bg-white border-b border-stripe-hairline">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl mb-8">
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-stripe-ink">
                Built around every role in your academy
              </h2>
              <p className="mt-2 text-sm sm:text-base text-stripe-slate">
                Each user opens a focused workspace tailored to what they need every day.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {ROLE_WORKSPACES.map((role) => {
                const Icon = role.icon;
                return (
                  <div
                    key={role.title}
                    className={`rounded-lg border p-6 flex flex-col justify-between ${role.tintClass}`}
                  >
                    <div>
                      <div
                        className={`w-10 h-10 rounded-lg flex items-center justify-center mb-4 ${role.iconClass}`}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <h3 className="text-lg font-semibold text-stripe-ink">
                        {role.title}
                      </h3>
                      <p className="mt-2 text-sm text-stripe-slate leading-relaxed">
                        {role.description}
                      </p>
                    </div>
                    <div className="mt-5 pt-4 border-t border-slate-200/80">
                      <Link
                        href={role.href}
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium text-stripe-primary bg-white border border-stripe-primary hover:bg-indigo-50 transition-colors"
                      >
                        {role.cta}
                        <ArrowRight className="w-4 h-4" />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section className="py-12 lg:py-16 bg-stripe-canvas-soft border-b border-stripe-hairline">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl mb-8">
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-stripe-ink">
                How It Works
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {HOW_IT_WORKS.map((point, index) => (
                <div
                  key={point}
                  className="rounded-lg border border-stripe-hairline bg-white p-6 flex flex-col gap-3"
                >
                  <span className="inline-flex w-7 h-7 items-center justify-center rounded-lg border border-stripe-primary text-xs font-semibold text-stripe-primary bg-indigo-50/50">
                    {index + 1}
                  </span>
                  <p className="text-sm sm:text-base text-stripe-ink leading-relaxed">
                    {point}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Call to Action */}
        <section className="py-12 lg:py-16 bg-white">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="rounded-lg border border-stripe-hairline bg-stripe-dark px-6 py-10 sm:px-10 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
              <div className="space-y-2 max-w-xl">
                <h2 className="text-2xl font-semibold text-white">
                  Ready to set up your academy workspace?
                </h2>
                <p className="text-sm text-slate-300">
                  Register your academy to get started, or sign in with your existing account.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-3 shrink-0">
                <Link
                  href="/register-academy"
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-sm font-medium text-white bg-stripe-primary border border-stripe-primary hover:bg-stripe-primary-hover transition-colors"
                >
                  Register Academy
                </Link>
                <Link
                  href="/student/signup"
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-sm font-medium text-white bg-transparent border border-slate-500 hover:bg-slate-800 transition-colors"
                >
                  Claim Student Account
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-stripe-hairline bg-white py-6">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-stripe-slate">
          <span>EduTrack Multi-Academy Operations</span>
          <div className="flex items-center gap-5">
            <Link href="/login" className="hover:text-stripe-ink">
              Sign In
            </Link>
            <Link href="/register-academy" className="hover:text-stripe-ink">
              Register Academy
            </Link>
            <Link href="/student/signup" className="hover:text-stripe-ink">
              Claim Student Account
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
