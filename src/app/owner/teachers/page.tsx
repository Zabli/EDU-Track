import { getAuthenticatedUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { redirect } from 'next/navigation';
import { DashboardHeader } from '@/components/layout/DashboardHeader';
import {
  AddTeacherManager,
  type TeacherRecordItem,
} from '@/components/owner/AddTeacherManager';
import { getTodayKarachiDate } from '@/lib/attendance/owner-overview';
import type { TeacherPayTermRecord } from '@/lib/teachers/payTerms';
import Link from 'next/link';
import { ArrowLeft, GraduationCap, Clock, DollarSign } from 'lucide-react';

export default async function OwnerTeachersPage() {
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
  const adminClient = createAdminClient();

  // Fetch teacher memberships for this academy (covers archived teachers whose home academy switched)
  const [{ data: memberships }, { data: homeTeachers }] = await Promise.all([
    adminClient
      .from('academy_memberships')
      .select('user_id, status')
      .eq('academy_id', academyId)
      .eq('role', 'teacher'),
    adminClient
      .from('profiles')
      .select('id, name, email, phone_number, subject, account_status')
      .eq('academy_id', academyId)
      .eq('role', 'teacher')
      .order('name', { ascending: true }),
  ]);

  const membershipStatusMap = new Map<string, string>();
  const teacherIdsSet = new Set<string>();
  for (const m of memberships || []) {
    membershipStatusMap.set(m.user_id, m.status);
    teacherIdsSet.add(m.user_id);
  }
  for (const p of homeTeachers || []) {
    teacherIdsSet.add(p.id);
  }

  const allTeacherIds = Array.from(teacherIdsSet);
  const { data: profilesData } =
    allTeacherIds.length > 0
      ? await adminClient
          .from('profiles')
          .select('id, name, email, phone_number, subject, account_status')
          .in('id', allTeacherIds)
          .order('name', { ascending: true })
      : { data: [] };

  // Fetch active batches, multi-academy links, pay terms, and teacher history references
  const [
    { data: activeBatches },
    { data: otherMems },
    { data: otherStus },
    { data: payTermsRaw },
    tAttHist,
    tPayHist,
    tRemHist,
    tTestHist,
    tMarkedAttHist,
    tCorrAttHist,
    tHwHist,
    tBatchHist,
  ] =
    allTeacherIds.length > 0
      ? await Promise.all([
          supabase
            .from('batches')
            .select('id, name, class_name, teacher_id')
            .eq('academy_id', academyId)
            .eq('status', 'active'),
          adminClient
            .from('academy_memberships')
            .select('user_id')
            .in('user_id', allTeacherIds)
            .neq('academy_id', academyId),
          adminClient
            .from('students')
            .select('linked_user_id')
            .in('linked_user_id', allTeacherIds)
            .neq('academy_id', academyId),
          supabase
            .from('teacher_pay_terms')
            .select('id, teacher_id, pay_type, amount, effective_from, created_at')
            .eq('academy_id', academyId)
            .in('teacher_id', allTeacherIds)
            .order('effective_from', { ascending: false })
            .order('created_at', { ascending: false }),
          adminClient.from('teacher_attendance').select('teacher_id').in('teacher_id', allTeacherIds),
          adminClient.from('teacher_payments').select('teacher_id').in('teacher_id', allTeacherIds),
          adminClient.from('student_removal_requests').select('teacher_id').in('teacher_id', allTeacherIds),
          adminClient.from('tests').select('created_by').in('created_by', allTeacherIds),
          adminClient.from('attendance').select('marked_by').in('marked_by', allTeacherIds),
          adminClient.from('attendance').select('corrected_by').in('corrected_by', allTeacherIds),
          adminClient.from('homework').select('created_by').in('created_by', allTeacherIds),
          adminClient.from('batches').select('teacher_id').in('teacher_id', allTeacherIds),
        ])
      : [
          { data: [] },
          { data: [] },
          { data: [] },
          { data: [] },
          { data: [] },
          { data: [] },
          { data: [] },
          { data: [] },
          { data: [] },
          { data: [] },
          { data: [] },
          { data: [] },
        ];

  const multiAcademyIds = new Set<string>();
  for (const m of otherMems || []) if ((m as any).user_id) multiAcademyIds.add((m as any).user_id);
  for (const s of otherStus || []) if ((s as any).linked_user_id) multiAcademyIds.add((s as any).linked_user_id);

  const payTermsByTeacher = new Map<string, TeacherPayTermRecord[]>();
  for (const pt of payTermsRaw || []) {
    const list = payTermsByTeacher.get(pt.teacher_id) || [];
    list.push({
      id: pt.id,
      teacher_id: pt.teacher_id,
      pay_type: pt.pay_type as TeacherPayTermRecord['pay_type'],
      amount: Number(pt.amount),
      effective_from: pt.effective_from,
      created_at: pt.created_at,
    });
    payTermsByTeacher.set(pt.teacher_id, list);
  }

  const batchesByTeacher = new Map<string, Array<{ id: string; name: string; className: string }>>();
  for (const b of activeBatches || []) {
    if (!b.teacher_id) continue;
    const list = batchesByTeacher.get(b.teacher_id) || [];
    list.push({ id: b.id, name: b.name, className: b.class_name });
    batchesByTeacher.set(b.teacher_id, list);
  }

  const historyIds = new Set<string>();
  for (const r of payTermsRaw || []) if ((r as any).teacher_id) historyIds.add((r as any).teacher_id);
  for (const r of tAttHist.data || []) if ((r as any).teacher_id) historyIds.add((r as any).teacher_id);
  for (const r of tPayHist.data || []) if ((r as any).teacher_id) historyIds.add((r as any).teacher_id);
  for (const r of tRemHist.data || []) if ((r as any).teacher_id) historyIds.add((r as any).teacher_id);
  for (const r of tTestHist.data || []) if ((r as any).created_by) historyIds.add((r as any).created_by);
  for (const r of tMarkedAttHist.data || []) if ((r as any).marked_by) historyIds.add((r as any).marked_by);
  for (const r of tCorrAttHist.data || []) if ((r as any).corrected_by) historyIds.add((r as any).corrected_by);
  for (const r of tHwHist.data || []) if ((r as any).created_by) historyIds.add((r as any).created_by);
  for (const r of tBatchHist.data || []) if ((r as any).teacher_id) historyIds.add((r as any).teacher_id);

  const teachers: TeacherRecordItem[] = (profilesData || []).map((p: any) => {
    const memStatus = membershipStatusMap.get(p.id);
    const effectiveStatus: 'active' | 'archived' =
      memStatus === 'suspended' || (!memStatus && p.account_status === 'suspended')
        ? 'archived'
        : 'active';

    return {
      id: p.id,
      name: p.name,
      email: p.email || null,
      phone_number: p.phone_number || null,
      subject: p.subject || null,
      account_status: effectiveStatus,
      assignedBatches: batchesByTeacher.get(p.id) || [],
      hasHistory: historyIds.has(p.id),
      isMultiAcademy: multiAcademyIds.has(p.id),
      payTerms: payTermsByTeacher.get(p.id) || [],
    };
  });

  const todayDate = getTodayKarachiDate();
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
            <GraduationCap className="w-6 h-6 text-brand-primary" />
            Teacher Management
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Add teachers directly with one-time login credentials, archive or restore access, and manage your academy faculty.
          </p>

          <div className="flex flex-wrap items-center gap-3 mt-4">
            <Link
              href="/owner/teachers/attendance"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-primary-soft text-brand-primary border border-brand-primary-soft text-xs font-semibold hover:bg-brand-primary hover:text-white transition"
            >
              <Clock className="w-4 h-4" />
              Faculty Attendance &amp; Workload
            </Link>
            <Link
              href="/owner/teachers/payments"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-xs font-semibold hover:bg-amber-100 transition"
            >
              <DollarSign className="w-4 h-4" />
              Teacher Compensation &amp; Payroll
              <span className="text-[10px] bg-amber-200/80 text-amber-900 px-1.5 py-0.2 rounded font-bold uppercase ml-0.5">
                Confidential
              </span>
            </Link>
          </div>
        </div>

        <AddTeacherManager
          academyId={academyId}
          teachers={teachers}
          canPermanentDelete={isAcademyOwner}
          todayDate={todayDate}
        />
      </main>
    </div>
  );
}
