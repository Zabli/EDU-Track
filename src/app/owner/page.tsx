import { getAuthenticatedUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import {
  Users,
  GraduationCap,
  CalendarCheck2,
  ClipboardCheck,
  CreditCard,
  Palette,
  BookOpen,
  ArrowRight,
  Clock,
  FileSpreadsheet,
  BarChart3,
  DollarSign,
} from 'lucide-react';
import { DashboardShell } from '@/components/layout/DashboardShell';
import {
  GettingStartedCard,
  OwnerQuickActionsBar,
  type SetupStepItem,
} from '@/components/owner/OwnerDashboardWidgets';
import {
  getOwnerAttendanceOverview,
  getTodayKarachiDate,
} from '@/lib/attendance/owner-overview';
import { toPkrString } from '@/lib/formatters/currency';

export default async function OwnerDashboard() {
  const user = await getAuthenticatedUser();

  if (
    !user ||
    (!user.academyId && user.platformRole !== 'platform_admin') ||
    (user.role !== 'owner' && user.platformRole !== 'platform_admin')
  ) {
    redirect('/login');
  }

  const academyId = user.academyId!;
  const supabase = createClient();
  const todayDate = getTodayKarachiDate();
  const currentMonth = todayDate.slice(0, 7);

  const [
    { data: academyRow },
    { count: studentCount },
    { count: teacherCount },
    { count: activeBatchCount },
    { count: feeConfiguredBatchCount },
    { count: pendingClaimsCount },
    { count: removalRequestsCount },
    { count: pendingLeavesCount },
    { data: invoiceRows },
    attendanceOverview,
  ] = await Promise.all([
    supabase
      .from('academies')
      .select('id, logo_url, address, phone, primary_color, secondary_color')
      .eq('id', academyId)
      .maybeSingle(),
    supabase
      .from('students')
      .select('id', { count: 'exact', head: true })
      .eq('academy_id', academyId)
      .eq('status', 'active'),
    supabase
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('academy_id', academyId)
      .eq('role', 'teacher')
      .eq('account_status', 'active'),
    supabase
      .from('batches')
      .select('id', { count: 'exact', head: true })
      .eq('academy_id', academyId)
      .eq('status', 'active'),
    supabase
      .from('batches')
      .select('id', { count: 'exact', head: true })
      .eq('academy_id', academyId)
      .not('default_monthly_fee', 'is', null),
    supabase
      .from('students')
      .select('id', { count: 'exact', head: true })
      .eq('academy_id', academyId)
      .not('linked_user_id', 'is', null)
      .eq('is_verified', false),
    supabase
      .from('student_removal_requests')
      .select('id', { count: 'exact', head: true })
      .eq('academy_id', academyId)
      .eq('status', 'pending'),
    supabase
      .from('leave_requests')
      .select('id', { count: 'exact', head: true })
      .eq('academy_id', academyId)
      .eq('status', 'pending'),
    supabase
      .from('fee_invoices')
      .select('billing_month, amount_due, amount_paid, students!inner(academy_id)')
      .eq('students.academy_id', academyId),
    getOwnerAttendanceOverview(academyId, todayDate),
  ]);

  const invoices = invoiceRows || [];
  let collectedThisMonth = 0;
  let pendingFees = 0;

  for (const inv of invoices) {
    const due = Number(inv.amount_due || 0);
    const paid = Number(inv.amount_paid || 0);
    if (inv.billing_month === currentMonth) {
      collectedThisMonth += paid;
    }
    pendingFees += Math.max(0, due - paid);
  }

  const profileDone = Boolean(
    academyRow?.logo_url ||
      academyRow?.address ||
      academyRow?.phone ||
      (academyRow?.primary_color && academyRow.primary_color !== '#1565C0') ||
      (academyRow?.secondary_color && academyRow.secondary_color !== '#00838F')
  );

  const setupSteps: SetupStepItem[] = [
    {
      id: 'profile',
      label: 'Academy profile',
      done: profileDone,
      href: '/owner/branding',
    },
    {
      id: 'batches',
      label: 'Create batches',
      done: (activeBatchCount || 0) > 0,
      href: '/owner/classes',
    },
    {
      id: 'fees',
      label: 'Set fee structure',
      done: (feeConfiguredBatchCount || 0) > 0 || invoices.length > 0,
      href: '/owner/classes',
    },
    {
      id: 'teacher',
      label: 'Invite first teacher',
      done: (teacherCount || 0) > 0,
      href: '/owner/teachers',
    },
    {
      id: 'students',
      label: 'Add first students',
      done: (studentCount || 0) > 0,
      href: '/owner/students',
    },
  ];

  const totalPendingRequests =
    (pendingClaimsCount || 0) + (removalRequestsCount || 0) + (pendingLeavesCount || 0);

  const bellHref =
    (pendingClaimsCount || 0) > 0
      ? '/owner/students/pending'
      : (removalRequestsCount || 0) > 0
      ? '/owner/students/removal-requests'
      : (pendingLeavesCount || 0) > 0
      ? '/owner/leave'
      : '/owner/students/pending';

  const allBatchesMarkedToday =
    attendanceOverview.totalBatches > 0 &&
    attendanceOverview.markedBatches === attendanceOverview.totalBatches;

  const attendanceDisplayValue =
    attendanceOverview.totalBatches === 0
      ? '0 of 0'
      : allBatchesMarkedToday && attendanceOverview.overallAttendancePct !== null
      ? `${attendanceOverview.overallAttendancePct}%`
      : `${attendanceOverview.markedBatches} of ${attendanceOverview.totalBatches}`;

  const attendanceSubLabel =
    attendanceOverview.totalBatches === 0
      ? 'No active batches yet'
      : allBatchesMarkedToday
      ? `${attendanceOverview.markedBatches} of ${attendanceOverview.totalBatches} batches marked`
      : 'batches marked today';

  return (
    <DashboardShell
      userName={user.fullName}
      role="owner"
      academyName={user.academyName || 'Tuition Academy'}
      academyLogoUrl={user.academyLogoUrl}
    >
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-light tracking-[-0.02em] text-stripe-ink">
            Academy Dashboard
          </h1>
          <p className="mt-1 text-sm font-light text-stripe-ink-mute">
            Daily overview of students, teachers, attendance, and fee collections.
          </p>
        </div>

        <OwnerQuickActionsBar
          pendingRequestsCount={totalPendingRequests}
          bellHref={bellHref}
        />
      </div>

      {/* Auto-computed Getting Started card */}
      <GettingStartedCard academyId={academyId} steps={setupSteps} />

      {/* Overview Stat Boxes: 2x2 on phones, 4-in-a-row on desktop */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-5 mb-8">
        <Link
          href="/owner/students"
          className="bg-white p-4 sm:p-6 rounded-lg border border-stripe-hairline hover:border-brand-primary transition-colors block group"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] sm:text-xs font-medium uppercase tracking-wider text-stripe-ink-mute">
              Active Students
            </span>
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg border border-brand-primary bg-brand-primary-soft text-brand-primary flex items-center justify-center shrink-0">
              <Users className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
          </div>
          <div className="mt-3 sm:mt-4 text-2xl sm:text-4xl font-light tracking-tight text-stripe-ink tabular-nums">
            {studentCount || 0}
          </div>
          <p className="mt-1.5 text-xs text-stripe-ink-mute flex items-center gap-1">
            <span>Enrolled across batches</span>
            <ArrowRight className="w-3 h-3 text-brand-primary opacity-0 group-hover:opacity-100 transition-opacity hidden sm:inline" />
          </p>
        </Link>

        <Link
          href="/owner/teachers"
          className="bg-white p-4 sm:p-6 rounded-lg border border-stripe-hairline hover:border-brand-secondary transition-colors block group"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] sm:text-xs font-medium uppercase tracking-wider text-stripe-ink-mute">
              Teachers
            </span>
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg border border-brand-secondary bg-brand-secondary-soft text-brand-secondary flex items-center justify-center shrink-0">
              <GraduationCap className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
          </div>
          <div className="mt-3 sm:mt-4 text-2xl sm:text-4xl font-light tracking-tight text-stripe-ink tabular-nums">
            {teacherCount || 0}
          </div>
          <p className="mt-1.5 text-xs text-stripe-ink-mute flex items-center gap-1">
            <span>Active faculty members</span>
            <ArrowRight className="w-3 h-3 text-brand-secondary opacity-0 group-hover:opacity-100 transition-opacity hidden sm:inline" />
          </p>
        </Link>

        <Link
          href="/owner/attendance"
          className="bg-white p-4 sm:p-6 rounded-lg border border-stripe-hairline hover:border-brand-primary transition-colors block group"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] sm:text-xs font-medium uppercase tracking-wider text-stripe-ink-mute">
              Today&apos;s Attendance
            </span>
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <ClipboardCheck className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
          </div>
          <div className="mt-3 sm:mt-4 text-2xl sm:text-4xl font-light tracking-tight text-stripe-ink tabular-nums">
            {attendanceDisplayValue}
          </div>
          <p className="mt-1.5 text-xs text-stripe-ink-mute flex items-center gap-1">
            <span>{attendanceSubLabel}</span>
            <ArrowRight className="w-3 h-3 text-brand-primary opacity-0 group-hover:opacity-100 transition-opacity hidden sm:inline" />
          </p>
        </Link>

        <Link
          href="/owner/fees"
          className="bg-white p-4 sm:p-6 rounded-lg border border-stripe-hairline hover:border-brand-primary transition-colors block group"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] sm:text-xs font-medium uppercase tracking-wider text-stripe-ink-mute">
              Fees
            </span>
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg border border-amber-200 bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
              <CreditCard className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
          </div>
          <div className="mt-2.5 sm:mt-3 space-y-1">
            <div>
              <div className="text-[11px] text-stripe-ink-mute">Collected this month</div>
              <div className="text-base sm:text-xl font-medium tracking-tight text-emerald-700 tabular-nums">
                {toPkrString(collectedThisMonth)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-stripe-ink-mute">Pending</div>
              <div className="text-sm sm:text-base font-medium tracking-tight text-stripe-ink tabular-nums">
                {toPkrString(pendingFees)}
              </div>
            </div>
          </div>
        </Link>
      </div>

      {/* Operational Modules Navigation */}
      <div className="mb-4">
        <h2 className="text-lg font-normal text-stripe-ink mb-1">Academy Modules</h2>
        <p className="text-xs font-light text-stripe-ink-mute">
          Jump straight into daily academics, fee collections, requests, and settings.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        <Link
          href="/owner/attendance"
          className="bg-white p-5 rounded-lg border border-stripe-hairline hover:border-brand-primary transition-colors block group"
        >
          <div className="w-10 h-10 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-600 flex items-center justify-center mb-3.5">
            <ClipboardCheck className="w-5 h-5" />
          </div>
          <h3 className="text-base font-medium text-stripe-ink group-hover:text-brand-primary transition-colors flex items-center justify-between">
            <span>Daily Attendance</span>
            <ArrowRight className="w-4 h-4 text-stripe-ink-mute group-hover:text-brand-primary group-hover:translate-x-0.5 transition-all" />
          </h3>
          <p className="mt-1.5 text-xs font-light text-stripe-ink-mute leading-relaxed">
            Check marked batches, present/absent counts, and student registers by date.
          </p>
        </Link>

        <Link
          href="/owner/classes"
          className="bg-white p-5 rounded-lg border border-stripe-hairline hover:border-brand-primary transition-colors block group"
        >
          <div className="w-10 h-10 rounded-lg border border-brand-primary bg-brand-primary-soft text-brand-primary flex items-center justify-center mb-3.5">
            <BookOpen className="w-5 h-5" />
          </div>
          <h3 className="text-base font-medium text-stripe-ink group-hover:text-brand-primary transition-colors flex items-center justify-between">
            <span>Classes & Batches</span>
            <ArrowRight className="w-4 h-4 text-stripe-ink-mute group-hover:text-brand-primary group-hover:translate-x-0.5 transition-all" />
          </h3>
          <p className="mt-1.5 text-xs font-light text-stripe-ink-mute leading-relaxed">
            Configure batches, default monthly fees, schedules, and teacher assignments.
          </p>
        </Link>

        <Link
          href="/owner/students"
          className="bg-white p-5 rounded-lg border border-stripe-hairline hover:border-brand-primary transition-colors block group"
        >
          <div className="w-10 h-10 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-600 flex items-center justify-center mb-3.5">
            <Users className="w-5 h-5" />
          </div>
          <h3 className="text-base font-medium text-stripe-ink group-hover:text-brand-primary transition-colors flex items-center justify-between">
            <span>Students</span>
            <ArrowRight className="w-4 h-4 text-stripe-ink-mute group-hover:text-brand-primary group-hover:translate-x-0.5 transition-all" />
          </h3>
          <p className="mt-1.5 text-xs font-light text-stripe-ink-mute leading-relaxed">
            Enroll students, assign batches, adjust monthly fees, and manage statuses.
          </p>
        </Link>

        <Link
          href="/owner/fees"
          className="bg-white p-5 rounded-lg border border-stripe-hairline hover:border-brand-primary transition-colors block group"
        >
          <div className="w-10 h-10 rounded-lg border border-pink-200 bg-pink-50 text-pink-600 flex items-center justify-center mb-3.5">
            <CreditCard className="w-5 h-5" />
          </div>
          <h3 className="text-base font-medium text-stripe-ink group-hover:text-brand-primary transition-colors flex items-center justify-between">
            <span>Tuition Fees & Payments</span>
            <ArrowRight className="w-4 h-4 text-stripe-ink-mute group-hover:text-brand-primary group-hover:translate-x-0.5 transition-all" />
          </h3>
          <p className="mt-1.5 text-xs font-light text-stripe-ink-mute leading-relaxed">
            Generate monthly invoices, record payments, and verify student proofs.
          </p>
        </Link>

        <Link
          href="/owner/tests"
          className="bg-white p-5 rounded-lg border border-stripe-hairline hover:border-brand-primary transition-colors block group"
        >
          <div className="w-10 h-10 rounded-lg border border-brand-primary bg-brand-primary-soft text-brand-primary flex items-center justify-center mb-3.5">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <h3 className="text-base font-medium text-stripe-ink group-hover:text-brand-primary transition-colors flex items-center justify-between">
            <span>Tests & Exams</span>
            <ArrowRight className="w-4 h-4 text-stripe-ink-mute group-hover:text-brand-primary group-hover:translate-x-0.5 transition-all" />
          </h3>
          <p className="mt-1.5 text-xs font-light text-stripe-ink-mute leading-relaxed">
            Supervise class tests, grading sheets, and exam results across batches.
          </p>
        </Link>

        <Link
          href="/owner/leave"
          className="bg-white p-5 rounded-lg border border-stripe-hairline hover:border-brand-primary transition-colors block group"
        >
          <div className="w-10 h-10 rounded-lg border border-amber-200 bg-amber-50 text-amber-600 flex items-center justify-center mb-3.5">
            <CalendarCheck2 className="w-5 h-5" />
          </div>
          <h3 className="text-base font-medium text-stripe-ink group-hover:text-brand-primary transition-colors flex items-center justify-between">
            <span>Leave Approvals</span>
            <ArrowRight className="w-4 h-4 text-stripe-ink-mute group-hover:text-brand-primary group-hover:translate-x-0.5 transition-all" />
          </h3>
          <p className="mt-1.5 text-xs font-light text-stripe-ink-mute leading-relaxed">
            Review student leave applications and sync approved dates to attendance.
          </p>
        </Link>

        <Link
          href="/owner/teachers/attendance"
          className="bg-white p-5 rounded-lg border border-stripe-hairline hover:border-brand-primary transition-colors block group"
        >
          <div className="w-10 h-10 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-600 flex items-center justify-center mb-3.5">
            <Clock className="w-5 h-5" />
          </div>
          <h3 className="text-base font-medium text-stripe-ink group-hover:text-brand-primary transition-colors flex items-center justify-between">
            <span>Teacher Attendance</span>
            <ArrowRight className="w-4 h-4 text-stripe-ink-mute group-hover:text-brand-primary group-hover:translate-x-0.5 transition-all" />
          </h3>
          <p className="mt-1.5 text-xs font-light text-stripe-ink-mute leading-relaxed">
            Track faculty daily attendance and scheduled vs completed lectures.
          </p>
        </Link>

        <Link
          href="/owner/teachers/payments"
          className="bg-white p-5 rounded-lg border border-stripe-hairline hover:border-brand-primary transition-colors block group"
        >
          <div className="w-10 h-10 rounded-lg border border-amber-200 bg-amber-50 text-amber-600 flex items-center justify-center mb-3.5">
            <DollarSign className="w-5 h-5" />
          </div>
          <h3 className="text-base font-medium text-stripe-ink group-hover:text-brand-primary transition-colors flex items-center justify-between">
            <span>Teacher Payments</span>
            <ArrowRight className="w-4 h-4 text-stripe-ink-mute group-hover:text-brand-primary group-hover:translate-x-0.5 transition-all" />
          </h3>
          <p className="mt-1.5 text-xs font-light text-stripe-ink-mute leading-relaxed">
            Private payroll and stipend disbursements for academy teachers.
          </p>
        </Link>

        <Link
          href="/owner/reports"
          className="bg-white p-5 rounded-lg border border-stripe-hairline hover:border-brand-secondary transition-colors block group"
        >
          <div className="w-10 h-10 rounded-lg border border-brand-secondary bg-brand-secondary-soft text-brand-secondary flex items-center justify-center mb-3.5">
            <BarChart3 className="w-5 h-5" />
          </div>
          <h3 className="text-base font-medium text-stripe-ink group-hover:text-brand-primary transition-colors flex items-center justify-between">
            <span>Reports & Analytics</span>
            <ArrowRight className="w-4 h-4 text-stripe-ink-mute group-hover:text-brand-primary group-hover:translate-x-0.5 transition-all" />
          </h3>
          <p className="mt-1.5 text-xs font-light text-stripe-ink-mute leading-relaxed">
            Inspect attendance rates, test performance, fee recovery, and workloads.
          </p>
        </Link>

        <Link
          href="/owner/branding"
          className="bg-white p-5 rounded-lg border border-stripe-hairline hover:border-brand-primary transition-colors block group"
        >
          <div className="w-10 h-10 rounded-lg border border-purple-200 bg-purple-50 text-purple-600 flex items-center justify-center mb-3.5">
            <Palette className="w-5 h-5" />
          </div>
          <h3 className="text-base font-medium text-stripe-ink group-hover:text-brand-primary transition-colors flex items-center justify-between">
            <span>Academy Branding</span>
            <ArrowRight className="w-4 h-4 text-stripe-ink-mute group-hover:text-brand-primary group-hover:translate-x-0.5 transition-all" />
          </h3>
          <p className="mt-1.5 text-xs font-light text-stripe-ink-mute leading-relaxed">
            Customize academy logo, primary and secondary colors, and profile details.
          </p>
        </Link>
      </div>
    </DashboardShell>
  );
}
