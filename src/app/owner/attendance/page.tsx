import { getAuthenticatedUser } from '@/lib/auth/session';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, ClipboardCheck } from 'lucide-react';
import { DashboardHeader } from '@/components/layout/DashboardHeader';
import { OwnerAttendanceViewer } from '@/components/owner/OwnerAttendanceViewer';
import { getOwnerAttendanceOverview } from '@/lib/attendance/owner-overview';

export default async function OwnerAttendancePage({
  searchParams,
}: {
  searchParams?: { date?: string };
}) {
  const user = await getAuthenticatedUser();

  if (
    !user ||
    (!user.academyId && user.platformRole !== 'platform_admin') ||
    (user.role !== 'owner' && user.platformRole !== 'platform_admin')
  ) {
    redirect('/login');
  }

  const academyId = user.academyId!;
  const overview = await getOwnerAttendanceOverview(academyId, searchParams?.date);

  return (
    <div className="min-h-screen bg-stripe-canvas-soft flex flex-col">
      <DashboardHeader
        userName={user.fullName}
        role="owner"
        academyName={user.academyName || 'Tuition Academy'}
        academyLogoUrl={user.academyLogoUrl}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="mb-6">
          <Link
            href="/owner"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-primary hover:underline mb-2"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Dashboard
          </Link>
          <h1 className="text-2xl font-bold tracking-tight text-stripe-ink flex items-center gap-2.5">
            <ClipboardCheck className="w-6 h-6 text-brand-primary" />
            Daily Attendance Overview
          </h1>
          <p className="mt-1 text-sm text-stripe-ink-secondary">
            Check whether each batch register has been marked for the selected date and review present or absent counts.
          </p>
        </div>

        <OwnerAttendanceViewer overview={overview} />
      </main>
    </div>
  );
}
