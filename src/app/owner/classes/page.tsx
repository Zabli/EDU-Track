import { getAuthenticatedUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { redirect } from 'next/navigation';
import { DashboardHeader } from '@/components/layout/DashboardHeader';
import { BatchManager } from '@/components/owner/BatchManager';
import { isTeacherActiveInAcademyRecords } from '@/lib/batches/batchHelpers';
import Link from 'next/link';
import { ArrowLeft, BookOpen } from 'lucide-react';

export default async function OwnerClassesPage() {
  const user = await getAuthenticatedUser();

  if (!user || (!user.academyId && user.platformRole !== 'platform_admin') || (user.role !== 'owner' && user.platformRole !== 'platform_admin')) {
    redirect('/login');
  }

  const academyId = user.academyId!;
  const supabase = createClient();
  const adminDb = createAdminClient();

  const [
    { data: batches },
    { data: memberships },
    { data: academyProfiles },
    { data: historyRows },
  ] = await Promise.all([
    supabase
      .from('batches')
      .select('*')
      .eq('academy_id', academyId)
      .order('class_name', { ascending: true }),
    adminDb
      .from('academy_memberships')
      .select('academy_id, user_id, role, status')
      .eq('academy_id', academyId)
      .eq('role', 'teacher'),
    adminDb
      .from('profiles')
      .select('id, academy_id, role, account_status, name')
      .eq('academy_id', academyId),
    supabase
      .from('batch_teacher_history')
      .select('id, batch_id, teacher_id, effective_from, created_at')
      .eq('academy_id', academyId)
      .order('effective_from', { ascending: false })
      .order('created_at', { ascending: false }),
  ]);

  // Also load profiles for any multi-academy teachers in memberships or history
  const extraIds = Array.from(
    new Set([
      ...(memberships || []).map((m: any) => m.user_id),
      ...(historyRows || []).map((h: any) => h.teacher_id).filter(Boolean),
      ...(batches || []).map((b: any) => b.teacher_id).filter(Boolean),
    ])
  );
  const existingProfileIds = new Set((academyProfiles || []).map((p: any) => p.id));
  const missingIds = extraIds.filter((id) => !existingProfileIds.has(id));

  let extraProfiles: any[] = [];
  if (missingIds.length > 0) {
    const { data } = await adminDb
      .from('profiles')
      .select('id, academy_id, role, account_status, name')
      .in('id', missingIds);
    extraProfiles = data || [];
  }

  const allProfiles = [...(academyProfiles || []), ...extraProfiles];
  const profileNameMap = new Map<string, string>(
    allProfiles.map((p: any) => [p.id, p.name || 'Unknown Teacher'])
  );

  // Active teachers only (mirrors is_active_teacher_in_academy)
  const candidateTeacherIds = Array.from(
    new Set([
      ...(memberships || []).map((m: any) => m.user_id),
      ...(academyProfiles || [])
        .filter((p: any) => p.role === 'teacher')
        .map((p: any) => p.id),
    ])
  );

  const activeTeachers = candidateTeacherIds
    .filter(
      (id) =>
        isTeacherActiveInAcademyRecords(academyId, id, memberships || [], allProfiles).active
    )
    .map((id) => ({
      id,
      name: profileNameMap.get(id) || 'Teacher',
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const activeTeacherIds = activeTeachers.map((t) => t.id);

  const teacherHistoryByBatch: Record<
    string,
    Array<{
      id: string;
      teacher_id: string | null;
      teacher_name: string | null;
      effective_from: string;
      created_at: string;
    }>
  > = {};

  for (const row of historyRows || []) {
    const list = teacherHistoryByBatch[row.batch_id] || [];
    list.push({
      id: row.id,
      teacher_id: row.teacher_id,
      teacher_name: row.teacher_id ? profileNameMap.get(row.teacher_id) || 'Former Teacher' : null,
      effective_from: row.effective_from,
      created_at: row.created_at,
    });
    teacherHistoryByBatch[row.batch_id] = list;
  }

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
            <BookOpen className="w-6 h-6 text-brand-primary" />
            Classes, Sections & Teacher Assignments
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Define grade levels, batch sections, subjects, schedules, and assign teachers-in-charge.
          </p>
        </div>

        <BatchManager
          academyId={academyId}
          batches={batches || []}
          teachers={activeTeachers}
          activeTeacherIds={activeTeacherIds}
          teacherHistoryByBatch={teacherHistoryByBatch}
        />
      </main>
    </div>
  );
}
