import { getAuthenticatedUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import { DashboardHeader } from '@/components/layout/DashboardHeader';
import { StudentRosterManager } from '@/components/owner/StudentRosterManager';
import Link from 'next/link';
import { ArrowLeft, Users } from 'lucide-react';

export default async function OwnerStudentsPage() {
  const user = await getAuthenticatedUser();

  if (!user || (!user.academyId && user.platformRole !== 'platform_admin') || (user.role !== 'owner' && user.platformRole !== 'platform_admin')) {
    redirect('/login');
  }

  const academyId = user.academyId!;
  const supabase = createClient();

  // Fetch students for this academy (without exposing cnic column)
  const { data: studentsRaw } = await supabase
    .from('students')
    .select(
      'id, name, class_name, email, parent_name, parent_phone, parent_phone2, student_phone, documents_status, status, is_verified, linked_user_id, enrollment_date, fee_adjustment, fee_adjustment_reason'
    )
    .eq('academy_id', academyId)
    .order('name', { ascending: true });

  // Fetch private B-form / CNIC records (owner-only RLS table)
  const { data: privateRecords } = await supabase
    .from('student_private_records')
    .select('student_id, bform_cnic')
    .eq('academy_id', academyId);

  const privateCnicMap = new Map<string, string>();
  for (const row of privateRecords || []) {
    if (row.bform_cnic) privateCnicMap.set(row.student_id, row.bform_cnic);
  }

  // Fetch batches for initial assignment dropdown and class default fees
  const { data: batches } = await supabase
    .from('batches')
    .select('id, name, class_name, default_monthly_fee')
    .eq('academy_id', academyId)
    .eq('status', 'active')
    .order('name', { ascending: true });

  // Fetch active batch_students links and student history checks for Permanent Delete
  const studentIds = (studentsRaw || []).map((s) => s.id);
  const [
    { data: batchLinks },
    { data: activeFeePlans },
    attHist,
    attAuditHist,
    testHist,
    invHist,
    payHist,
    leaveHist,
    remHist,
    hwHist,
  ] =
    studentIds.length > 0
      ? await Promise.all([
          supabase
            .from('batch_students')
            .select('id, student_id, batch_id')
            .in('student_id', studentIds)
            .is('left_at', null)
            .order('id', { ascending: true }),
          supabase
            .from('fee_plans')
            .select('student_id, batch_id, amount, is_manual')
            .in('student_id', studentIds)
            .eq('active', true),
          supabase.from('attendance').select('student_id').in('student_id', studentIds),
          supabase.from('attendance_audit_logs').select('student_id').in('student_id', studentIds),
          supabase.from('test_results').select('student_id').in('student_id', studentIds),
          supabase.from('fee_invoices').select('student_id').in('student_id', studentIds),
          supabase.from('payments').select('student_id').in('student_id', studentIds),
          supabase.from('leave_requests').select('student_id').in('student_id', studentIds),
          supabase.from('student_removal_requests').select('student_id').in('student_id', studentIds),
          supabase.from('homework_submissions').select('student_id').in('student_id', studentIds),
        ])
      : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }];

  const studentHistoryIds = new Set<string>();
  for (const res of [attHist, attAuditHist, testHist, invHist, payHist, leaveHist, remHist, hwHist]) {
    for (const row of res.data || []) {
      if ((row as any).student_id) studentHistoryIds.add((row as any).student_id);
    }
  }

  const students = (studentsRaw || []).map((s: any) => ({
    ...s,
    bform_cnic: privateCnicMap.get(s.id) || null,
    has_history: studentHistoryIds.has(s.id),
  }));

  const isAcademyOwner = user.role === 'owner' && user.academyId === academyId;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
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
            Back to Academy Dashboard
          </Link>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2.5">
            <Users className="w-6 h-6 text-brand-primary" />
            Student Enrollment &amp; Roster Management
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Enroll students, edit profiles, filter by class, and archive or permanently delete records.
          </p>
        </div>

        <StudentRosterManager
          academyId={academyId}
          students={students || []}
          batches={batches || []}
          batchLinks={batchLinks || []}
          activeFeePlans={activeFeePlans || []}
          canPermanentDelete={isAcademyOwner}
        />
      </main>
    </div>
  );
}
