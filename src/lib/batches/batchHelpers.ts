export interface BatchInputParseResult {
  ok: boolean;
  message?: string;
  data?: {
    name: string;
    className: string;
    subject: string;
    schedule: string | null;
    teacherId: string | null;
    defaultMonthlyFee: number | null;
  };
}

export interface MembershipRecordForTeacherCheck {
  academy_id: string;
  user_id: string;
  role: string;
  status: string;
}

export interface ProfileRecordForTeacherCheck {
  id: string;
  academy_id: string | null;
  role: string;
  account_status: string;
  name?: string | null;
}

/**
 * Validates and normalizes batch create/edit form inputs.
 */
export function parseBatchFormInput(formData: FormData): BatchInputParseResult {
  const name = formData.get('name')?.toString().trim() || '';
  const className = formData.get('className')?.toString().trim() || '';
  const subject = formData.get('subject')?.toString().trim() || '';
  const scheduleRaw = formData.get('schedule')?.toString().trim() || '';
  const teacherIdRaw = formData.get('teacherId')?.toString().trim() || '';
  const defaultFeeRaw = formData.get('defaultMonthlyFee')?.toString().trim();

  if (!name || !className || !subject) {
    return {
      ok: false,
      message: 'Batch name, grade level / class, and subject are required.',
    };
  }

  let defaultMonthlyFee: number | null = null;
  if (defaultFeeRaw !== undefined && defaultFeeRaw !== '') {
    const parsedFee = Number(defaultFeeRaw);
    if (!Number.isFinite(parsedFee) || parsedFee < 0) {
      return {
        ok: false,
        message: 'Default monthly fee must be zero or a positive number.',
      };
    }
    defaultMonthlyFee = Number(parsedFee.toFixed(2));
  }

  return {
    ok: true,
    data: {
      name,
      className,
      subject,
      schedule: scheduleRaw || null,
      teacherId: teacherIdRaw || null,
      defaultMonthlyFee,
    },
  };
}

/**
 * Mirrors public.is_active_teacher_in_academy(academyId, teacherId):
 * - Active 'teacher' membership in this academy AND active profile, OR
 * - Legacy teacher profile (academy_id = academyId, role = 'teacher', account_status = 'active')
 *   when no membership row exists for (academyId, teacherId, 'teacher').
 */
export function isTeacherActiveInAcademyRecords(
  academyId: string,
  teacherId: string,
  memberships: MembershipRecordForTeacherCheck[],
  profiles: ProfileRecordForTeacherCheck[]
): { active: boolean; teacherName: string | null } {
  const profile = profiles.find((p) => p.id === teacherId);
  if (!profile || profile.account_status !== 'active') {
    return { active: false, teacherName: null };
  }

  const teacherMembership = memberships.find(
    (m) => m.academy_id === academyId && m.user_id === teacherId && m.role === 'teacher'
  );

  if (teacherMembership) {
    if (teacherMembership.status === 'active') {
      return { active: true, teacherName: profile.name || null };
    }
    return { active: false, teacherName: null };
  }

  if (profile.academy_id === academyId && profile.role === 'teacher') {
    return { active: true, teacherName: profile.name || null };
  }

  return { active: false, teacherName: null };
}

/**
 * Returns true only when the assigned teacher actually changed (including to/from null).
 */
export function shouldRecordTeacherHistory(
  previousTeacherId: string | null | undefined,
  nextTeacherId: string | null | undefined
): boolean {
  const prevNorm = previousTeacherId ? previousTeacherId.trim() : null;
  const nextNorm = nextTeacherId ? nextTeacherId.trim() : null;
  return prevNorm !== nextNorm;
}

/**
 * IMPORTANT RULE for batch fee edits:
 * Before saving a batch's default_monthly_fee, unpinned active students in the batch
 * are pinned to the OLD fee if > 0, otherwise to the NEW fee if > 0.
 * Returns null if neither fee is > 0.
 */
export function computeFeeToPinOnBatchFeeSave(
  oldFee: number | null | undefined,
  newFee: number | null | undefined
): number | null {
  if (oldFee !== null && oldFee !== undefined && Number(oldFee) > 0) {
    return Number(Number(oldFee).toFixed(2));
  }
  if (newFee !== null && newFee !== undefined && Number(newFee) > 0) {
    return Number(Number(newFee).toFixed(2));
  }
  return null;
}
