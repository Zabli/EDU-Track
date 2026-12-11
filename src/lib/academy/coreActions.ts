'use server';

import { createClient } from '@/lib/supabase/server';
import { getAuthenticatedUser } from '@/lib/auth/session';
import { assertAcademyAccess } from '@/lib/auth/rbac';
import {
  isValidBformCnic,
  isValidPakistaniMobile,
  normalizeBformCnic,
  normalizePakistaniMobile,
} from '@/lib/formatters/studentFields';
import { revalidatePath } from 'next/cache';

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
  if (!user || (!user.academyId && user.platformRole !== 'platform_admin')) {
    return { success: false, message: 'Unauthorized: Owner access required.' };
  }

  const academyId = formData.get('academyId')?.toString() || user.academyId!;
  assertAcademyAccess(user, academyId);

  const name = formData.get('name')?.toString().trim();
  const className = formData.get('className')?.toString().trim();
  const subject = formData.get('subject')?.toString().trim();
  const schedule = formData.get('schedule')?.toString().trim();
  const teacherId = formData.get('teacherId')?.toString().trim() || null;
  const defaultFeeRaw = formData.get('defaultMonthlyFee')?.toString().trim();

  if (!name || !className || !subject) {
    return { success: false, message: 'Batch name, grade level, and subject are required.' };
  }

  let defaultMonthlyFee: number | null = null;
  if (defaultFeeRaw !== undefined && defaultFeeRaw !== '') {
    const parsedFee = Number(defaultFeeRaw);
    if (!Number.isFinite(parsedFee) || parsedFee < 0) {
      return { success: false, message: 'Default monthly fee must be a valid non-negative amount.' };
    }
    defaultMonthlyFee = Number(parsedFee.toFixed(2));
  }

  const supabase = createClient();

  // If teacher assigned, resolve teacher's name
  let teacherName: string | null = null;
  if (teacherId) {
    const { data: teacherProfile } = await supabase
      .from('profiles')
      .select('name')
      .eq('id', teacherId)
      .eq('academy_id', academyId)
      .maybeSingle();
    if (teacherProfile) {
      teacherName = teacherProfile.name;
    }
  }

  const { data: batch, error } = await supabase
    .from('batches')
    .insert({
      academy_id: academyId,
      name,
      class_name: className,
      subject,
      schedule: schedule || null,
      teacher_id: teacherId,
      teacher_name: teacherName,
      default_monthly_fee: defaultMonthlyFee,
      status: 'active',
    })
    .select('id, default_monthly_fee')
    .single();

  if (error || !batch) {
    return { success: false, message: error?.message || 'Failed to create batch.' };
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

  // If a batch was selected, link student to batch
  if (batchId) {
    await supabase.from('batch_students').insert({
      batch_id: batchId,
      student_id: newStudent.id,
      joined_at: new Date().toISOString().split('T')[0],
    });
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
    .select('academy_id, name')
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

  revalidatePath('/owner');
  revalidatePath('/owner/students');

  return {
    success: true,
    message: `Student "${student.name}" status updated to ${targetStatus}.`,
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
  const { data: batch, error: fetchErr } = await supabase
    .from('batches')
    .select('id, academy_id, name')
    .eq('id', batchId)
    .single();

  if (fetchErr || !batch) {
    return { success: false, message: 'Class record not found.' };
  }

  if (batch.academy_id !== user.academyId) {
    return { success: false, message: 'Cross-academy access denied.' };
  }

  assertAcademyAccess(user, batch.academy_id);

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
