import { getAuthenticatedUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import { DashboardHeader } from '@/components/layout/DashboardHeader';
import {
  PendingStudentManager,
  type StudentAccountClaimItem,
} from '@/components/owner/PendingStudentManager';
import Link from 'next/link';
import { ArrowLeft, Users } from 'lucide-react';

export default async function PendingStudentsPage() {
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

  // Fetch all student claim requests (pending, approved, rejected) without reading students.cnic
  const { data: claimRows } = await supabase
    .from('students')
    .select(
      'id, name, class_name, email, parent_name, parent_phone, is_verified, linked_user_id, claim_status, claim_reviewed_by, claim_reviewed_at, claim_review_notes, claim_requested_at, created_at, updated_at'
    )
    .eq('academy_id', academyId)
    .or('claim_status.not.is.null,linked_user_id.not.is.null')
    .order('updated_at', { ascending: false });

  const claimStudentIds = (claimRows || []).map((r: any) => r.id as string);
  const privateCnicMap = new Map<string, string>();
  if (claimStudentIds.length > 0) {
    const { data: privateRows } = await supabase
      .from('student_private_records')
      .select('student_id, bform_cnic')
      .eq('academy_id', academyId)
      .in('student_id', claimStudentIds);

    for (const priv of privateRows || []) {
      if (priv.bform_cnic) privateCnicMap.set(priv.student_id, priv.bform_cnic);
    }
  }

  const reviewerIds = Array.from(
    new Set(
      (claimRows || [])
        .map((r: any) => r.claim_reviewed_by as string | null)
        .filter((id): id is string => Boolean(id))
    )
  );

  const reviewerMap = new Map<string, string>();
  if (reviewerIds.length > 0) {
    const { data: reviewers } = await supabase
      .from('profiles')
      .select('id, name')
      .in('id', reviewerIds);

    for (const rev of reviewers || []) {
      if (rev.name) reviewerMap.set(rev.id, rev.name);
    }
  }

  const formattedClaims: StudentAccountClaimItem[] = (claimRows || []).map((row: any) => {
    const resolvedStatus: 'pending' | 'approved' | 'rejected' =
      row.claim_status === 'approved' || row.claim_status === 'rejected' || row.claim_status === 'pending'
        ? row.claim_status
        : row.is_verified
        ? 'approved'
        : 'pending';

    return {
      id: row.id,
      name: row.name,
      class_name: row.class_name,
      bform_cnic: privateCnicMap.get(row.id) || null,
      email: row.email || null,
      parent_name: row.parent_name || null,
      parent_phone: row.parent_phone || null,
      is_verified: Boolean(row.is_verified),
      claim_status: resolvedStatus,
      claim_reviewed_by_name: row.claim_reviewed_by
        ? reviewerMap.get(row.claim_reviewed_by) || null
        : null,
      claim_reviewed_at: row.claim_reviewed_at || null,
      claim_review_notes: row.claim_review_notes || null,
      claim_requested_at: row.claim_requested_at || row.updated_at || row.created_at,
    };
  });

  // Sort pending requests first, then newest first
  formattedClaims.sort((a, b) => {
    if (a.claim_status === 'pending' && b.claim_status !== 'pending') return -1;
    if (a.claim_status !== 'pending' && b.claim_status === 'pending') return 1;
    return (
      new Date(b.claim_requested_at).getTime() - new Date(a.claim_requested_at).getTime()
    );
  });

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
            Student Account Approvals
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Verify and approve student portal accounts created with a different email than the admission record.
          </p>
        </div>

        <PendingStudentManager
          students={formattedClaims}
          currentUserName={user.fullName}
        />
      </main>
    </div>
  );
}
