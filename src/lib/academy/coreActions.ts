'use server';

import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getAuthenticatedUser } from '@/lib/auth/session';
import { assertAcademyAccess } from '@/lib/auth/rbac';
import { syncUserAccessForAcademy } from '@/lib/academy/archiveHelpers';
import {
  isValidBformCnic,
  isValidPakistaniMobile,
  normalizeBformCnic,
  normalizePakistaniMobile,
} from '@/lib/formatters/studentFields';
import { validateTeacherPayTermInput } from '@/lib/teachers/payTerms';
import { getTodayKarachiDate } from '@/lib/attendance/owner-overview';
import {
  isTeacherActiveInAcademyRecords,
  parseBatchFormInput,
  shouldRecordTeacherHistory,
} from '@/lib/batches/batchHelpers';
import {
  pinActiveBatchStudentsBeforeFeeSave,
  pinFeeOnStudentEnroll,
  pinFeeOnStudentMove,
} from '@/lib/fees/feePinning';
import { revalidatePath } from 'next/cache';

async function verifyActiveTeacherInAcademy(
  adminDb: any,
  academyId: string,
  teacherId: string
): Promise<{ active: boolean; teacherName: string | null }> {
  const [{ data: memberships }, { data: profiles }] = await Promise.all([
    adminDb
      .from('academy_memberships')
      .select('academy_id, user_id, role, status')
      .eq('academy_id', academyId)
      .eq('user_id', teacherId)
      .eq('role', 'teacher'),
    adminDb
      .from('profiles')
      .select('id, academy_id, role, account_status, name')
      .eq('id', teacherId),
  ]);

  return isTeacherActiveInAcademyRecords(
    academyId,
    teacherId,
    memberships || [],
    profiles || []
  );
}

export interface CoreActionResult {
  success: boolean;
  message: string;
  data?: any;
}

/**
 * Create a new class section / batch with teacher assignment.
 */
export async function createBatch(formData: FormData): Promise<CoreActionResult> {
  const user = await getAuthenticatedUser();
  if (!user || user.role !== 'owner' || !user.academyId || user.accountStatus !== 'active') {
    return { success: false, message: 'Unauthorized: Active academy owner access required.' };
  }

  const academyId = user.academyId;
  assertAcademyAccess(user, academyId);

  const parsed = parseBatchFormInput(formData);
  if (!parsed.ok || !parsed.data) {
    return { success: false, message: parsed.message || 'Invalid batch details.' };
  }

  const { name, className, subject, schedule, teacherId, defaultMonthlyFee } = parsed.data;
  const supabase = createClient();
  const adminDb = createAdminClient();

  let teacherName: string | null = null;
  if (teacherId) {
    const teacherCheck = await verifyActiveTeacherInAcademy(adminDb, academyId, teacherId);
    if (!teacherCheck.active) {
      return {
        success: false,
        message: 'Selected teacher is archived or not an active teacher in this academy.',
      };
    }
    teacherName = teacherCheck.teacherName;
  }

  const { data: batch, error } = await supabase
    .from('batches')
    .insert({
      academy_id: academyId,
      name,
      class_name: className,
      subject,
      schedule,
      teacher_id: teacherId,
      teacher_name: teacherName,
      default_monthly_fee: defaultMonthlyFee,
      status: 'active',
    })
    .select('id, default_monthly_fee, teacher_id, teacher_name')
    .single();

  if (error || !batch) {
    return { success: false, message: error?.message || 'Failed to create batch.' };
  }

  if (teacherId) {
    const { error: histErr } = await supabase.from('batch_teacher_history').insert({
      academy_id: academyId,
      batch_id: batch.id,
      teacher_id: teacherId,
      effective_from: getTodayKarachiDate(),
      created_by: user.userId,
    });
    if (histErr) {
      return {
        success: false,
        message: `Batch created, but failed to record teacher history: ${histErr.message}`,
      };
    }
  }

  revalidatePath('/owner');
  revalidatePath('/owner/classes');
  revalidatePath('/teacher');

  return {
    success: true,
    message: `Batch "${name}" created successfully.`,
    data: batch,
  };
}

/**
 * Full edit of a class/batch (never changes academy_id or student_count).
 * Pins unpinned active students BEFORE saving a fee, and records teacher history when teacher changes.
 */
export async function updateBatch(formData: FormData): Promise<CoreActionResult> {
  const user = await getAuthenticatedUser();
  if (!user || user.role !== 'owner' || !user.academyId || user.accountStatus !== 'active') {
    return { success: false, message: 'Unauthorized: Active academy owner access required.' };
  }

  const batchId = formData.get('batchId')?.toString().trim();
  if (!batchId) {
    return { success: false, message: 'Batch ID is required.' };
  }

  const parsed = parseBatchFormInput(formData);
  if (!parsed.ok || !parsed.data) {
    return { success: false, message: parsed.message || 'Invalid batch details.' };
  }

  const { name, className, subject, schedule, teacherId, defaultMonthlyFee } = parsed.data;
  const supabase = createClient();
  const adminDb = createAdminClient();

  const { data: existing, error: fetchErr } = await supabase
    .from('batches')
    .select('id, academy_id, teacher_id, teacher_name, default_monthly_fee, student_count')
    .eq('id', batchId)
    .single();

  if (fetchErr || !existing) {
    return { success: false, message: 'Class/batch record not found.' };
  }

  if (existing.academy_id !== user.academyId) {
    return { success: false, message: 'Cross-academy access denied.' };
  }
  assertAcademyAccess(user, existing.academy_id);

  let teacherName: string | null = null;
  if (teacherId) {
    const teacherCheck = await verifyActiveTeacherInAcademy(adminDb, existing.academy_id, teacherId);
    if (!teacherCheck.active) {
      return {
        success: false,
        message: 'Selected teacher is archived or not an active teacher in this academy.',
      };
    }
    teacherName = teacherCheck.teacherName;
  }

  const karachiDate = getTodayKarachiDate();
  const pinRes = await pinActiveBatchStudentsBeforeFeeSave(adminDb, {
    batchId: existing.id,
    oldFee: existing.default_monthly_fee,
    newFee: defaultMonthlyFee,
    effectiveFrom: karachiDate,
  });

  if (!pinRes.success) {
    return {
      success: false,
      message: `Failed to pin existing students' fees before updating batch: ${pinRes.error}`,
    };
  }

  const { data: updated, error: updateErr } = await supabase
    .from('batches')
    .update({
      name,
      class_name: className,
      subject,
      schedule,
      teacher_id: teacherId,
      teacher_name: teacherName,
      default_monthly_fee: defaultMonthlyFee,
      updated_at: new Date().toISOString(),
    })
    .eq('id', existing.id)
    .eq('academy_id', user.academyId)
    .select('id, name, class_name, subject, schedule, teacher_id, teacher_name, student_count, default_monthly_fee, status')
    .single();

  if (updateErr || !updated) {
    if (pinRes.insertedIds.length > 0) {
      await adminDb.from('fee_plans').delete().in('id', pinRes.insertedIds);
    }
    return { success: false, message: updateErr?.message || 'Failed to update batch.' };
  }

  if (shouldRecordTeacherHistory(existing.teacher_id, teacherId)) {
    const { error: histErr } = await supabase.from('batch_teacher_history').insert({
      academy_id: existing.academy_id,
      batch_id: existing.id,
      teacher_id: teacherId,
      effective_from: karachiDate,
      created_by: user.userId,
    });
    if (histErr) {
      return {
        success: false,
        message: `Batch updated, but failed to record teacher history: ${histErr.message}`,
      };
    }
  }

  revalidatePath('/owner');
  revalidatePath('/owner/classes');
  revalidatePath('/owner/students');
  revalidatePath('/owner/fees');
  revalidatePath('/teacher');

  return {
    success: true,
    message: `Batch "${name}" updated successfully.`,
    data: updated,
  };
}

/**
 * Enroll a new student into the academy and assign to initial batch.
 */
interface ValidatedStudentFields {
  name: string;
  className: string;
  parentName: string;
  parentPhone: string;
  parentPhone2: string | null;
  studentPhone: string | null;
  documentsStatus: 'complete' | 'pending';
  bformCnic: string | null;
  email: string | null;
  address: string | null;
}

function validateAndNormalizeStudentInputs(
  formData: FormData
): { ok: true; data: ValidatedStudentFields } | { ok: false; message: string } {
  const name = formData.get('name')?.toString().trim() || '';
  const className = formData.get('className')?.toString().trim() || '';
  const parentName = formData.get('parentName')?.toString().trim() || '';
  const rawParentPhone = formData.get('parentPhone')?.toString().trim() || '';
  const rawParentPhone2 = formData.get('parentPhone2')?.toString().trim() || '';
  const rawStudentPhone = formData.get('studentPhone')?.toString().trim() || '';
  const rawDocsStatus = formData.get('documentsStatus')?.toString().trim() || 'pending';
  const rawBform =
    formData.get('bformCnic')?.toString().trim() ||
    formData.get('cnic')?.toString().trim() ||
    '';
  const email = formData.get('email')?.toString().trim().toLowerCase() || null;
  const address = formData.get('address')?.toString().trim() || null;

  if (!name || !className || !parentName || !rawParentPhone) {
    return {
      ok: false,
      message: 'Student Full Name, Grade/Class, Guardian Name, and Guardian Phone are all required.',
    };
  }

  if (!isValidPakistaniMobile(rawParentPhone)) {
    return {
      ok: false,
      message: 'Guardian Phone must be a valid Pakistani mobile number (03XX-XXXXXXX).',
    };
  }
  const parentPhone = normalizePakistaniMobile(rawParentPhone);

  let parentPhone2: string | null = null;
  if (rawParentPhone2) {
    if (!isValidPakistaniMobile(rawParentPhone2)) {
      return {
        ok: false,
        message: 'Second Parent Phone must be a valid Pakistani mobile number (03XX-XXXXXXX).',
      };
    }
    parentPhone2 = normalizePakistaniMobile(rawParentPhone2);
  }

  let studentPhone: string | null = null;
  if (rawStudentPhone) {
    if (!isValidPakistaniMobile(rawStudentPhone)) {
      return {
        ok: false,
        message: 'Student Phone must be a valid Pakistani mobile number (03XX-XXXXXXX).',
      };
    }
    studentPhone = normalizePakistaniMobile(rawStudentPhone);
  }

  const documentsStatus: 'complete' | 'pending' =
    rawDocsStatus === 'complete' ? 'complete' : 'pending';

  const normalizedBform = rawBform ? normalizeBformCnic(rawBform) : '';
  if (normalizedBform && !isValidBformCnic(normalizedBform)) {
    return {
      ok: false,
      message: 'B-form / CNIC Number must be 13 digits (XXXXX-XXXXXXX-X).',
    };
  }

  if (documentsStatus === 'complete' && !normalizedBform) {
    return {
      ok: false,
      message:
        'B-form / CNIC Number (13 digits) is required when Documents Status is Complete. Choose Pending if not available yet.',
    };
  }

  return {
    ok: true,
    data: {
      name,
      className,
      parentName,
      parentPhone,
      parentPhone2,
      studentPhone,
      documentsStatus,
      bformCnic: normalizedBform || null,
      email,
      address,
    },
  };
}

/**
 * Enroll a new student and optionally assign to a batch.
 */
export async function enrollStudent(formData: FormData): Promise<CoreActionResult> {
  const user = await getAuthenticatedUser();
  if (!user || (!user.academyId && user.platformRole !== 'platform_admin')) {
    return { success: false, message: 'Unauthorized: Owner access required.' };
  }

  const academyId =
    user.platformRole === 'platform_admin'
      ? formData.get('academyId')?.toString() || user.academyId!
      : user.academyId!;
  assertAcademyAccess(user, academyId);

  const parsed = validateAndNormalizeStudentInputs(formData);
  if (!parsed.ok) {
    return { success: false, message: parsed.message };
  }

  const {
    name,
    className,
    parentName,
    parentPhone,
    parentPhone2,
    studentPhone,
    documentsStatus,
    bformCnic,
    email,
    address,
  } = parsed.data;
  const batchId = formData.get('batchId')?.toString().trim() || null;

  const supabase = createClient();

  if (bformCnic) {
    const { data: existingCnic } = await supabase
      .from('student_private_records')
      .select('student_id')
      .eq('academy_id', academyId)
      .eq('bform_cnic', bformCnic)
      .maybeSingle();

    if (existingCnic) {
      return {
        success: false,
        message: 'A student with this B-form / CNIC is already registered in this academy.',
      };
    }
  }

  // Insert student record without writing CNIC into public.students
  const { data: newStudent, error: studentErr } = await supabase
    .from('students')
    .insert({
      academy_id: academyId,
      name,
      class_name: className,
      email,
      parent_name: parentName,
      parent_phone: parentPhone,
      parent_phone2: parentPhone2,
      student_phone: studentPhone,
      documents_status: documentsStatus,
      address,
      status: 'active',
      is_verified: false,
    })
    .select('*')
    .single();

  if (studentErr || !newStudent) {
    return { success: false, message: studentErr?.message || 'Failed to enroll student.' };
  }

  // Store B-form / CNIC in owner-only private table
  if (bformCnic) {
    const { error: privErr } = await supabase
      .from('student_private_records')
      .insert({
        student_id: newStudent.id,
        academy_id: academyId,
        bform_cnic: bformCnic,
      });

    if (privErr) {
      await supabase.from('students').delete().eq('id', newStudent.id);
      const isUnique = privErr.code === '23505' || privErr.message.toLowerCase().includes('unique');
      return {
        success: false,
        message: isUnique
          ? 'A student with this B-form / CNIC is already registered in this academy.'
          : privErr.message || 'Failed to save student B-form / CNIC.',
      };
    }
  }

  // If a batch was selected, verify it belongs to this academy, link student, and pin fee
  if (batchId) {
    const { data: targetBatch } = await supabase
      .from('batches')
      .select('id, academy_id, status')
      .eq('id', batchId)
      .eq('academy_id', academyId)
      .maybeSingle();

    if (targetBatch && targetBatch.status === 'active') {
      const karachiDate = getTodayKarachiDate();
      const { error: bsErr } = await supabase.from('batch_students').insert({
        batch_id: batchId,
        student_id: newStudent.id,
        joined_at: karachiDate,
      });

      if (!bsErr) {
        await pinFeeOnStudentEnroll(createAdminClient(), {
          studentId: newStudent.id,
          batchId,
          effectiveFrom: karachiDate,
        });
      }
    }
  }

  revalidatePath('/owner');
  revalidatePath('/owner/students');
  revalidatePath('/owner/classes');

  return {
    success: true,
    message: `Student "${name}" enrolled successfully!`,
    data: { ...newStudent, bform_cnic: bformCnic },
  };
}

/**
 * Deactivate or archive a student (preserving historical marks/attendance).
 */
export async function toggleStudentStatus(
  studentId: string,
  targetStatus: 'active' | 'archived'
): Promise<CoreActionResult> {
  const user = await getAuthenticatedUser();
  if (!user || (!user.academyId && user.platformRole !== 'platform_admin')) {
    return { success: false, message: 'Unauthorized: Owner access required.' };
  }

  const supabase = createClient();
  const { data: student } = await supabase
    .from('students')
    .select('academy_id, name, linked_user_id')
    .eq('id', studentId)
    .single();

  if (!student) {
    return { success: false, message: 'Student not found.' };
  }

  assertAcademyAccess(user, student.academy_id);

  const { error } = await supabase
    .from('students')
    .update({ status: targetStatus, updated_at: new Date().toISOString() })
    .eq('id', studentId);

  if (error) {
    return { success: false, message: error.message };
  }

  if (student.linked_user_id) {
    const syncRes = await syncUserAccessForAcademy(
      student.linked_user_id,
      student.academy_id,
      targetStatus === 'archived' ? 'archive' : 'restore',
      'student'
    );
    if (!syncRes.success) {
      return {
        success: false,
        message: syncRes.message || 'Updated student status, but failed to update portal login access.',
      };
    }
  }

  revalidatePath('/owner');
  revalidatePath('/owner/students');
  revalidatePath('/owner/students/removal-requests');
  revalidatePath('/teacher/attendance');
  revalidatePath('/teacher/tests');

  return {
    success: true,
    message: `Student "${student.name}" ${targetStatus === 'archived' ? 'archived' : 'restored'} successfully.`,
  };
}

/**
 * Update an enrolled student's profile details.
 */
export async function updateStudent(formData: FormData): Promise<CoreActionResult> {
  const user = await getAuthenticatedUser();
  if (!user || (!user.academyId && user.platformRole !== 'platform_admin')) {
    return { success: false, message: 'Unauthorized: Owner access required.' };
  }

  const studentId = formData.get('studentId')?.toString().trim();
  if (!studentId) {
    return { success: false, message: 'Student ID is required.' };
  }

  const parsed = validateAndNormalizeStudentInputs(formData);
  if (!parsed.ok) {
    return { success: false, message: parsed.message };
  }

  const {
    name,
    className,
    parentName,
    parentPhone,
    parentPhone2,
    studentPhone,
    documentsStatus,
    bformCnic,
    email,
  } = parsed.data;

  const supabase = createClient();
  const { data: existing } = await supabase
    .from('students')
    .select('id, academy_id')
    .eq('id', studentId)
    .single();

  if (!existing) {
    return { success: false, message: 'Student record not found.' };
  }

  assertAcademyAccess(user, existing.academy_id);

  if (bformCnic) {
    const { data: duplicateCnic } = await supabase
      .from('student_private_records')
      .select('student_id')
      .eq('academy_id', existing.academy_id)
      .eq('bform_cnic', bformCnic)
      .neq('student_id', studentId)
      .maybeSingle();

    if (duplicateCnic) {
      return {
        success: false,
        message: 'Another student in this academy already uses this B-form / CNIC number.',
      };
    }
  }

  const nowIso = new Date().toISOString();
  const { data: updated, error } = await supabase
    .from('students')
    .update({
      name,
      class_name: className,
      cnic: null,
      email,
      parent_name: parentName,
      parent_phone: parentPhone,
      parent_phone2: parentPhone2,
      student_phone: studentPhone,
      documents_status: documentsStatus,
      updated_at: nowIso,
    })
    .eq('id', studentId)
    .select('*')
    .single();

  if (error || !updated) {
    return { success: false, message: error?.message || 'Failed to update student record.' };
  }

  if (bformCnic) {
    const { error: privErr } = await supabase
      .from('student_private_records')
      .upsert(
        {
          student_id: studentId,
          academy_id: existing.academy_id,
          bform_cnic: bformCnic,
          updated_at: nowIso,
        },
        { onConflict: 'student_id' }
      );

    if (privErr) {
      const isUnique = privErr.code === '23505' || privErr.message.toLowerCase().includes('unique');
      return {
        success: false,
        message: isUnique
          ? 'Another student in this academy already uses this B-form / CNIC number.'
          : privErr.message || 'Failed to update B-form / CNIC.',
      };
    }
  } else {
    await supabase
      .from('student_private_records')
      .delete()
      .eq('student_id', studentId)
      .eq('academy_id', existing.academy_id);
  }

  revalidatePath('/owner');
  revalidatePath('/owner/students');

  return {
    success: true,
    message: `Student "${name}" updated successfully.`,
    data: { ...updated, bform_cnic: bformCnic },
  };
}

/**
 * Permanently delete a student and all associated records.
 * Strictly restricted to the Academy Owner of the student's own academy.
 */
export async function deleteStudentPermanently(studentId: string): Promise<CoreActionResult> {
  const user = await getAuthenticatedUser();
  if (!user || user.role !== 'owner' || !user.academyId || user.accountStatus !== 'active') {
    return {
      success: false,
      message: 'Unauthorized: Only the active academy owner can permanently delete students.',
    };
  }

  const supabase = createClient();
  const { data: student } = await supabase
    .from('students')
    .select('id, academy_id, name')
    .eq('id', studentId)
    .single();

  if (!student) {
    return { success: false, message: 'Student record not found.' };
  }

  if (student.academy_id !== user.academyId) {
    return {
      success: false,
      message: 'Cross-academy access denied. You can only delete students in your own academy.',
    };
  }

  assertAcademyAccess(user, student.academy_id);

  // Enforce server-side history check across all student history tables
  const historyChecks = await Promise.all([
    supabase.from('attendance').select('id', { count: 'exact', head: true }).eq('student_id', studentId),
    supabase.from('attendance_audit_logs').select('id', { count: 'exact', head: true }).eq('student_id', studentId),
    supabase.from('test_results').select('id', { count: 'exact', head: true }).eq('student_id', studentId),
    supabase.from('fee_invoices').select('id', { count: 'exact', head: true }).eq('student_id', studentId),
    supabase.from('payments').select('id', { count: 'exact', head: true }).eq('student_id', studentId),
    supabase.from('leave_requests').select('id', { count: 'exact', head: true }).eq('student_id', studentId),
    supabase.from('student_removal_requests').select('id', { count: 'exact', head: true }).eq('student_id', studentId),
    supabase.from('homework_submissions').select('id', { count: 'exact', head: true }).eq('student_id', studentId),
  ]);

  const hasHistory = historyChecks.some((r) => (r.count || 0) > 0);
  if (hasHistory) {
    return {
      success: false,
      message:
        'This student has attendance, test marks, fee, payment, leave, removal, or homework history and cannot be permanently deleted. Use Archive instead.',
    };
  }

  const { error } = await supabase
    .from('students')
    .delete()
    .eq('id', studentId)
    .eq('academy_id', user.academyId);

  if (error) {
    return { success: false, message: `Failed to delete student: ${error.message}` };
  }

  revalidatePath('/owner');
  revalidatePath('/owner/students');
  revalidatePath('/owner/classes');

  return {
    success: true,
    message: `Student "${student.name}" was permanently deleted.`,
  };
}

/**
 * Archive or restore a teacher strictly within the owner's academy.
 */
export async function toggleTeacherArchiveStatus(
  teacherId: string,
  targetStatus: 'active' | 'archived'
): Promise<CoreActionResult> {
  const user = await getAuthenticatedUser();
  if (!user || (!user.academyId && user.platformRole !== 'platform_admin')) {
    return { success: false, message: 'Unauthorized: Owner access required.' };
  }

  const academyId = user.academyId!;
  assertAcademyAccess(user, academyId);

  const adminClient = createAdminClient();
  const [{ data: membership }, { data: profile }] = await Promise.all([
    adminClient
      .from('academy_memberships')
      .select('id, role')
      .eq('academy_id', academyId)
      .eq('user_id', teacherId)
      .maybeSingle(),
    adminClient
      .from('profiles')
      .select('id, name, role, academy_id, platform_role')
      .eq('id', teacherId)
      .maybeSingle(),
  ]);

  const belongsToAcademy =
    (membership && membership.role === 'teacher') ||
    (profile && profile.academy_id === academyId && profile.role === 'teacher');

  if (!belongsToAcademy || !profile || profile.platform_role === 'platform_admin') {
    return { success: false, message: 'Teacher not found in this academy.' };
  }

  const syncRes = await syncUserAccessForAcademy(
    teacherId,
    academyId,
    targetStatus === 'archived' ? 'archive' : 'restore',
    'teacher'
  );

  if (!syncRes.success) {
    return { success: false, message: syncRes.message || 'Failed to update teacher access status.' };
  }

  revalidatePath('/owner');
  revalidatePath('/owner/teachers');
  revalidatePath('/owner/classes');

  return {
    success: true,
    message: `Teacher "${profile.name}" ${targetStatus === 'archived' ? 'archived' : 'restored'} successfully.`,
  };
}

/**
 * Permanently delete a teacher only when they have zero history records and no batches.
 */
export async function deleteTeacherPermanently(teacherId: string): Promise<CoreActionResult> {
  const user = await getAuthenticatedUser();
  if (!user || user.role !== 'owner' || !user.academyId || user.accountStatus !== 'active') {
    return {
      success: false,
      message: 'Unauthorized: Only the active academy owner can permanently delete teachers.',
    };
  }

  const academyId = user.academyId;
  assertAcademyAccess(user, academyId);

  const adminClient = createAdminClient();
  const [{ data: membership }, { data: profile }] = await Promise.all([
    adminClient
      .from('academy_memberships')
      .select('id, role')
      .eq('academy_id', academyId)
      .eq('user_id', teacherId)
      .maybeSingle(),
    adminClient
      .from('profiles')
      .select('id, name, role, academy_id, platform_role')
      .eq('id', teacherId)
      .maybeSingle(),
  ]);

  const belongsToAcademy =
    (membership && membership.role === 'teacher') ||
    (profile && profile.academy_id === academyId && profile.role === 'teacher');

  if (!belongsToAcademy || !profile || profile.platform_role === 'platform_admin') {
    return { success: false, message: 'Teacher not found in this academy.' };
  }

  const historyChecks = await Promise.all([
    adminClient.from('teacher_attendance').select('id', { count: 'exact', head: true }).eq('teacher_id', teacherId),
    adminClient.from('teacher_payments').select('id', { count: 'exact', head: true }).eq('teacher_id', teacherId),
    adminClient.from('teacher_pay_terms').select('id', { count: 'exact', head: true }).eq('teacher_id', teacherId),
    adminClient.from('student_removal_requests').select('id', { count: 'exact', head: true }).eq('teacher_id', teacherId),
    adminClient.from('attendance').select('id', { count: 'exact', head: true }).eq('marked_by', teacherId),
    adminClient.from('attendance').select('id', { count: 'exact', head: true }).eq('corrected_by', teacherId),
    adminClient.from('tests').select('id', { count: 'exact', head: true }).eq('created_by', teacherId),
    adminClient.from('homework').select('id', { count: 'exact', head: true }).eq('created_by', teacherId),
    adminClient.from('batches').select('id', { count: 'exact', head: true }).eq('teacher_id', teacherId),
  ]);

  const hasHistory = historyChecks.some((r) => (r.count || 0) > 0);
  if (hasHistory) {
    return {
      success: false,
      message:
        'This teacher has attendance, payroll, pay terms, test, removal request, homework, or batch records and cannot be permanently deleted. Use Archive instead.',
    };
  }

  await adminClient
    .from('academy_memberships')
    .delete()
    .eq('academy_id', academyId)
    .eq('user_id', teacherId);

  // Check if teacher has memberships or student links in any other academy
  const [{ data: otherMems }, { data: otherStus }] = await Promise.all([
    adminClient.from('academy_memberships').select('academy_id, role').eq('user_id', teacherId).neq('academy_id', academyId),
    adminClient.from('students').select('academy_id').eq('linked_user_id', teacherId).neq('academy_id', academyId),
  ]);

  if ((otherMems || []).length > 0 || (otherStus || []).length > 0) {
    if (profile.academy_id === academyId) {
      await adminClient
        .from('profiles')
        .update({
          academy_id: otherMems?.[0]?.academy_id || otherStus?.[0]?.academy_id || null,
          role: otherMems?.[0]?.role || 'student',
          updated_at: new Date().toISOString(),
        })
        .eq('id', teacherId);
    }
  } else {
    const { error: delAuthErr } = await adminClient.auth.admin.deleteUser(teacherId);
    if (delAuthErr) {
      return { success: false, message: `Failed to delete teacher login: ${delAuthErr.message}` };
    }
  }

  revalidatePath('/owner');
  revalidatePath('/owner/teachers');

  return {
    success: true,
    message: `Teacher "${profile.name}" was permanently deleted.`,
  };
}

/**
 * Edit teacher profile details (name, phone, subject) ONLY if the teacher belongs
 * solely to this academy. Email is never editable here.
 */
export async function updateTeacherDetails(formData: FormData): Promise<CoreActionResult> {
  const user = await getAuthenticatedUser();
  if (
    !user ||
    user.accountStatus !== 'active' ||
    (!user.academyId && user.platformRole !== 'platform_admin') ||
    (user.role !== 'owner' && user.platformRole !== 'platform_admin')
  ) {
    return { success: false, message: 'Unauthorized: Owner access required.' };
  }

  const academyId =
    user.platformRole === 'platform_admin'
      ? formData.get('academyId')?.toString() || user.academyId!
      : user.academyId!;
  assertAcademyAccess(user, academyId);

  const teacherId = formData.get('teacherId')?.toString().trim() || '';
  const name = formData.get('name')?.toString().trim() || '';
  const rawPhone = formData.get('phone')?.toString().trim() || '';
  const subject = formData.get('subject')?.toString().trim() || null;

  if (!teacherId) {
    return { success: false, message: 'Teacher ID is required.' };
  }

  const adminClient = createAdminClient();
  const [{ data: membership }, { data: profile }, { data: otherMems }, { data: otherStus }] =
    await Promise.all([
      adminClient
        .from('academy_memberships')
        .select('id, role')
        .eq('academy_id', academyId)
        .eq('user_id', teacherId)
        .maybeSingle(),
      adminClient
        .from('profiles')
        .select('id, name, role, academy_id, platform_role')
        .eq('id', teacherId)
        .maybeSingle(),
      adminClient
        .from('academy_memberships')
        .select('id')
        .eq('user_id', teacherId)
        .neq('academy_id', academyId),
      adminClient
        .from('students')
        .select('id')
        .eq('linked_user_id', teacherId)
        .neq('academy_id', academyId),
    ]);

  const belongsToAcademy =
    (membership && membership.role === 'teacher') ||
    (profile && profile.academy_id === academyId && profile.role === 'teacher');

  if (!belongsToAcademy || !profile || profile.platform_role === 'platform_admin') {
    return { success: false, message: 'Teacher not found in this academy.' };
  }

  if ((otherMems || []).length > 0 || (otherStus || []).length > 0) {
    return {
      success: false,
      message:
        'This teacher belongs to multiple academies, so shared profile fields (name, phone, subject) cannot be edited from one academy.',
    };
  }

  if (!name || !rawPhone) {
    return { success: false, message: 'Teacher Name and Phone are required.' };
  }

  if (!isValidPakistaniMobile(rawPhone)) {
    return {
      success: false,
      message: 'Teacher Phone must be a valid Pakistani mobile number (03XX-XXXXXXX).',
    };
  }

  const phone = normalizePakistaniMobile(rawPhone);
  const nowIso = new Date().toISOString();

  const { error: updateErr } = await adminClient
    .from('profiles')
    .update({
      name,
      phone_number: phone,
      subject,
      updated_at: nowIso,
    })
    .eq('id', teacherId);

  if (updateErr) {
    return { success: false, message: updateErr.message || 'Failed to update teacher details.' };
  }

  // Keep cached batches.teacher_name in sync for this academy
  if (profile.name !== name) {
    await adminClient
      .from('batches')
      .update({ teacher_name: name, updated_at: nowIso })
      .eq('academy_id', academyId)
      .eq('teacher_id', teacherId);
  }

  revalidatePath('/owner');
  revalidatePath('/owner/teachers');
  revalidatePath('/owner/classes');
  revalidatePath('/owner/teachers/payments');

  return {
    success: true,
    message: `Teacher "${name}" updated successfully.`,
    data: { id: teacherId, name, phone_number: phone, subject },
  };
}

/**
 * Insert-only compensation terms for a teacher in the owner's academy.
 * Never updates or deletes existing teacher_pay_terms rows.
 */
export async function addTeacherPayTerm(formData: FormData): Promise<CoreActionResult> {
  const user = await getAuthenticatedUser();
  if (
    !user ||
    user.accountStatus !== 'active' ||
    (!user.academyId && user.platformRole !== 'platform_admin') ||
    (user.role !== 'owner' && user.platformRole !== 'platform_admin')
  ) {
    return { success: false, message: 'Unauthorized: Owner access required.' };
  }

  const academyId =
    user.platformRole === 'platform_admin'
      ? formData.get('academyId')?.toString() || user.academyId!
      : user.academyId!;
  assertAcademyAccess(user, academyId);

  const teacherId = formData.get('teacherId')?.toString().trim() || '';
  const payType = formData.get('payType')?.toString().trim() || '';
  const rawAmount = formData.get('amount')?.toString().trim() || '';
  const effectiveFrom = formData.get('effectiveFrom')?.toString().trim() || '';

  if (!teacherId) {
    return { success: false, message: 'Teacher ID is required.' };
  }

  const parsedAmount = Number(rawAmount);
  if (rawAmount === '' || Number.isNaN(parsedAmount)) {
    return { success: false, message: 'Please enter a valid pay amount.' };
  }

  const validation = validateTeacherPayTermInput({
    payType,
    amount: parsedAmount,
    effectiveFrom,
    todayDate: getTodayKarachiDate(),
  });

  if (!validation.ok) {
    return { success: false, message: validation.message };
  }

  const adminClient = createAdminClient();
  const [{ data: membership }, { data: profile }] = await Promise.all([
    adminClient
      .from('academy_memberships')
      .select('id, role')
      .eq('academy_id', academyId)
      .eq('user_id', teacherId)
      .maybeSingle(),
    adminClient
      .from('profiles')
      .select('id, role, academy_id')
      .eq('id', teacherId)
      .maybeSingle(),
  ]);

  const belongsToAcademy =
    (membership && membership.role === 'teacher') ||
    (profile && profile.academy_id === academyId && profile.role === 'teacher');

  if (!belongsToAcademy) {
    return { success: false, message: 'Teacher does not belong to this academy.' };
  }

  const supabase = createClient();
  const { data: inserted, error: insertErr } = await supabase
    .from('teacher_pay_terms')
    .insert({
      academy_id: academyId,
      teacher_id: teacherId,
      pay_type: validation.payType,
      amount: validation.amount,
      effective_from: validation.effectiveFrom,
      created_by: user.userId,
    })
    .select('id, teacher_id, pay_type, amount, effective_from, created_at')
    .single();

  if (insertErr || !inserted) {
    return { success: false, message: insertErr?.message || 'Failed to save pay terms.' };
  }

  revalidatePath('/owner/teachers');
  revalidatePath('/owner/teachers/payments');

  return {
    success: true,
    message: 'New pay terms recorded.',
    data: {
      ...inserted,
      amount: Number(inserted.amount),
    },
  };
}

/**
 * Update white-label academy branding.
 */
export async function updateAcademyBranding(formData: FormData): Promise<CoreActionResult> {
  const user = await getAuthenticatedUser();
  if (!user || (!user.academyId && user.platformRole !== 'platform_admin')) {
    return { success: false, message: 'Unauthorized: Owner access required.' };
  }

  const academyId = formData.get('academyId')?.toString() || user.academyId!;
  assertAcademyAccess(user, academyId);

  const academyName = formData.get('academyName')?.toString().trim();
  const primaryColor = formData.get('primaryColor')?.toString().trim();
  const secondaryColor = formData.get('secondaryColor')?.toString().trim();
  const welcomeText = formData.get('welcomeText')?.toString().trim();
  const phone = formData.get('phone')?.toString().trim();
  const address = formData.get('address')?.toString().trim();
  const whatsappEnabled = formData.get('whatsappEnabled') === 'true';
  const logoUrl = formData.get('logoUrl')?.toString().trim() || null;

  if (!academyName) {
    return { success: false, message: 'Academy name is required.' };
  }

  // Basic hex color validation (#RRGGBB)
  const hexRegex = /^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/;
  const validPrimary = primaryColor && hexRegex.test(primaryColor) ? primaryColor : '#1565C0';
  const validSecondary = secondaryColor && hexRegex.test(secondaryColor) ? secondaryColor : '#00838F';

  const supabase = createClient();

  const { error } = await supabase
    .from('academies')
    .update({
      name: academyName,
      logo_url: logoUrl,
      primary_color: validPrimary,
      secondary_color: validSecondary,
      welcome_text: welcomeText || null,
      phone: phone || null,
      address: address || null,
      whatsapp_enabled: whatsappEnabled,
      updated_at: new Date().toISOString(),
    })
    .eq('id', academyId);

  if (error) {
    return { success: false, message: error.message };
  }

  revalidatePath('/', 'layout');
  revalidatePath('/owner');
  revalidatePath('/owner/branding');
  revalidatePath('/teacher');
  revalidatePath('/student');

  return {
    success: true,
    message: 'Academy branding updated successfully! Color tokens and details saved.',
  };
}

/**
 * Set or update the default monthly fee for a class/batch.
 */
export async function updateBatchDefaultFee(formData: FormData): Promise<CoreActionResult> {
  const user = await getAuthenticatedUser();
  if (!user || user.role !== 'owner' || !user.academyId || user.accountStatus !== 'active') {
    return { success: false, message: 'Unauthorized: Only the active academy owner can set class fees.' };
  }

  const batchId = formData.get('batchId')?.toString().trim();
  const rawFee = formData.get('defaultMonthlyFee')?.toString().trim();

  if (!batchId) {
    return { success: false, message: 'Class/batch ID is required.' };
  }

  let defaultMonthlyFee: number | null = null;
  if (rawFee !== undefined && rawFee !== '') {
    const parsed = Number(rawFee);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return { success: false, message: 'Default monthly fee must be zero or a positive number.' };
    }
    defaultMonthlyFee = Number(parsed.toFixed(2));
  }

  const supabase = createClient();
  const adminDb = createAdminClient();
  const { data: batch, error: fetchErr } = await supabase
    .from('batches')
    .select('id, academy_id, name, default_monthly_fee')
    .eq('id', batchId)
    .single();

  if (fetchErr || !batch) {
    return { success: false, message: 'Class record not found.' };
  }

  if (batch.academy_id !== user.academyId) {
    return { success: false, message: 'Cross-academy access denied.' };
  }

  assertAcademyAccess(user, batch.academy_id);

  const karachiDate = getTodayKarachiDate();
  const pinRes = await pinActiveBatchStudentsBeforeFeeSave(adminDb, {
    batchId: batch.id,
    oldFee: batch.default_monthly_fee,
    newFee: defaultMonthlyFee,
    effectiveFrom: karachiDate,
  });

  if (!pinRes.success) {
    return {
      success: false,
      message: `Failed to pin existing students' fees before saving: ${pinRes.error}`,
    };
  }

  const { data: updated, error: updateErr } = await supabase
    .from('batches')
    .update({
      default_monthly_fee: defaultMonthlyFee,
      updated_at: new Date().toISOString(),
    })
    .eq('id', batchId)
    .eq('academy_id', user.academyId)
    .select('id, default_monthly_fee')
    .single();

  if (updateErr || !updated) {
    if (pinRes.insertedIds.length > 0) {
      await adminDb.from('fee_plans').delete().in('id', pinRes.insertedIds);
    }
    return { success: false, message: updateErr?.message || 'Failed to update class default fee.' };
  }

  revalidatePath('/owner/classes');
  revalidatePath('/owner/students');
  revalidatePath('/owner/fees');

  return {
    success: true,
    message:
      defaultMonthlyFee === null
        ? `Cleared default monthly fee for "${batch.name}".`
        : `Default monthly fee for "${batch.name}" updated to ₨ ${defaultMonthlyFee.toLocaleString()}.`,
    data: updated,
  };
}

/**
 * Set, update, or clear a student's positive or negative monthly fee adjustment.
 */
export async function updateStudentFeeAdjustment(formData: FormData): Promise<CoreActionResult> {
  const user = await getAuthenticatedUser();
  if (!user || user.role !== 'owner' || !user.academyId || user.accountStatus !== 'active') {
    return {
      success: false,
      message: 'Unauthorized: Only the active academy owner can adjust student monthly fees.',
    };
  }

  const studentId = formData.get('studentId')?.toString().trim();
  const rawAdjustment = formData.get('feeAdjustment')?.toString().trim();
  const rawReason = formData.get('feeAdjustmentReason')?.toString().trim() || null;

  if (!studentId) {
    return { success: false, message: 'Student ID is required.' };
  }

  let feeAdjustment: number | null = null;
  if (rawAdjustment !== undefined && rawAdjustment !== '') {
    const parsed = Number(rawAdjustment);
    if (!Number.isFinite(parsed)) {
      return { success: false, message: 'Fee adjustment must be a valid number.' };
    }
    if (parsed !== 0) {
      feeAdjustment = Number(parsed.toFixed(2));
    }
  }

  const feeAdjustmentReason = feeAdjustment === null ? null : rawReason;

  const supabase = createClient();
  const { data: student, error: fetchErr } = await supabase
    .from('students')
    .select('id, academy_id, name')
    .eq('id', studentId)
    .single();

  if (fetchErr || !student) {
    return { success: false, message: 'Student record not found.' };
  }

  if (student.academy_id !== user.academyId) {
    return { success: false, message: 'Cross-academy access denied.' };
  }

  assertAcademyAccess(user, student.academy_id);

  const { data: updated, error: updateErr } = await supabase
    .from('students')
    .update({
      fee_adjustment: feeAdjustment,
      fee_adjustment_reason: feeAdjustmentReason,
      updated_at: new Date().toISOString(),
    })
    .eq('id', studentId)
    .eq('academy_id', user.academyId)
    .select('*')
    .single();

  if (updateErr || !updated) {
    return { success: false, message: updateErr?.message || 'Failed to update student fee adjustment.' };
  }

  revalidatePath('/owner/students');
  revalidatePath('/owner/fees');

  return {
    success: true,
    message:
      feeAdjustment === null
        ? `Cleared fee adjustment for "${student.name}".`
        : `Updated monthly fee adjustment for "${student.name}".`,
    data: updated,
  };
}

/**
 * Move an active student from their current batch(es) to a target active batch in the same academy.
 * Auto-pinned fee plans (is_manual = false) are replaced with the new batch's fee (if > 0);
 * manual fee plans (is_manual = true) are preserved untouched.
 */
export async function moveStudentBatch(formData: FormData): Promise<CoreActionResult> {
  const user = await getAuthenticatedUser();
  if (!user || user.role !== 'owner' || !user.academyId || user.accountStatus !== 'active') {
    return {
      success: false,
      message: 'Unauthorized: Only the active academy owner can move students between batches.',
    };
  }

  const studentId = formData.get('studentId')?.toString().trim();
  const targetBatchId = formData.get('batchId')?.toString().trim();

  if (!studentId || !targetBatchId) {
    return { success: false, message: 'Student ID and target batch ID are required.' };
  }

  const supabase = createClient();
  const adminDb = createAdminClient();

  const [{ data: student, error: stuErr }, { data: targetBatch, error: batchErr }] =
    await Promise.all([
      supabase
        .from('students')
        .select('id, academy_id, name, status')
        .eq('id', studentId)
        .single(),
      supabase
        .from('batches')
        .select('id, academy_id, name, status')
        .eq('id', targetBatchId)
        .single(),
    ]);

  if (stuErr || !student) {
    return { success: false, message: 'Student record not found.' };
  }
  if (batchErr || !targetBatch) {
    return { success: false, message: 'Target batch not found.' };
  }

  if (student.academy_id !== user.academyId || targetBatch.academy_id !== user.academyId) {
    return { success: false, message: 'Cross-academy access denied.' };
  }
  assertAcademyAccess(user, student.academy_id);

  if (targetBatch.status !== 'active') {
    return { success: false, message: 'Cannot move a student into an archived batch.' };
  }

  const karachiDate = getTodayKarachiDate();

  // Check if student is already actively enrolled in targetBatchId
  const { data: alreadyActive } = await supabase
    .from('batch_students')
    .select('id')
    .eq('student_id', studentId)
    .eq('batch_id', targetBatchId)
    .is('left_at', null)
    .maybeSingle();

  // Close other active batch enrollments
  const { error: leaveErr } = await supabase
    .from('batch_students')
    .update({ left_at: karachiDate })
    .eq('student_id', studentId)
    .neq('batch_id', targetBatchId)
    .is('left_at', null);

  if (leaveErr) {
    return { success: false, message: `Failed to close previous batch enrollment: ${leaveErr.message}` };
  }

  if (!alreadyActive) {
    const { data: sameDayRow } = await supabase
      .from('batch_students')
      .select('id')
      .eq('student_id', studentId)
      .eq('batch_id', targetBatchId)
      .eq('joined_at', karachiDate)
      .maybeSingle();

    if (sameDayRow) {
      const { error: rejoinErr } = await supabase
        .from('batch_students')
        .update({ left_at: null })
        .eq('id', sameDayRow.id);
      if (rejoinErr) {
        return { success: false, message: `Failed to move student to batch: ${rejoinErr.message}` };
      }
    } else {
      const { error: joinErr } = await supabase.from('batch_students').insert({
        batch_id: targetBatchId,
        student_id: studentId,
        joined_at: karachiDate,
      });
      if (joinErr) {
        return { success: false, message: `Failed to enroll student in new batch: ${joinErr.message}` };
      }
    }
  }

  const pinRes = await pinFeeOnStudentMove(adminDb, {
    studentId,
    newBatchId: targetBatchId,
    effectiveFrom: karachiDate,
  });

  if (!pinRes.success) {
    return {
      success: false,
      message: `Moved student to "${targetBatch.name}", but failed to update pinned fee plan: ${pinRes.error}`,
    };
  }

  revalidatePath('/owner/students');
  revalidatePath('/owner/classes');
  revalidatePath('/owner/fees');
  revalidatePath('/teacher/students');

  return {
    success: true,
    message: `Moved "${student.name}" to "${targetBatch.name}".`,
    data: { studentId, batchId: targetBatchId },
  };
}
