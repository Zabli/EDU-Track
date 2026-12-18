import {
  BatchEnrollmentLink,
  ClassFeeInfo,
  resolveStudentClassDefaultFee,
} from '@/lib/fees/pricing';

export interface ActiveFeePlanSummary {
  id: string;
  student_id: string;
  batch_id?: string | null;
  amount: number;
  is_manual: boolean;
}

export interface EnrollPinDecision {
  action: 'insert' | 'skip';
  amount?: number;
}

export interface MovePinDecision {
  deactivatePlanId?: string;
  insertAmount?: number;
}

/**
 * Pure decision for enrolling a student into a batch:
 * - If they already have an active fee_plans row, leave it untouched.
 * - Otherwise, if batchDefaultFee > 0, insert an auto-pinned plan (is_manual = false).
 */
export function decideEnrollFeePlan(
  existingActivePlan: ActiveFeePlanSummary | null | undefined,
  batchDefaultFee: number | null | undefined
): EnrollPinDecision {
  if (existingActivePlan) {
    return { action: 'skip' };
  }
  if (batchDefaultFee !== null && batchDefaultFee !== undefined && Number(batchDefaultFee) > 0) {
    return {
      action: 'insert',
      amount: Number(Number(batchDefaultFee).toFixed(2)),
    };
  }
  return { action: 'skip' };
}

/**
 * Pure decision for moving a student to another batch:
 * - If existing active plan is manual (is_manual === true), leave it untouched.
 * - If existing active plan is auto (is_manual === false), deactivate it and insert a new
 *   auto-pinned plan at newBatchDefaultFee (if > 0).
 * - If no active plan exists, insert a new auto-pinned plan at newBatchDefaultFee (if > 0).
 */
export function decideMoveFeePlan(
  existingActivePlan: ActiveFeePlanSummary | null | undefined,
  newBatchDefaultFee: number | null | undefined
): MovePinDecision {
  if (existingActivePlan?.is_manual) {
    return {};
  }

  const decision: MovePinDecision = {};
  if (existingActivePlan) {
    decision.deactivatePlanId = existingActivePlan.id;
  }

  if (newBatchDefaultFee !== null && newBatchDefaultFee !== undefined && Number(newBatchDefaultFee) > 0) {
    decision.insertAmount = Number(Number(newBatchDefaultFee).toFixed(2));
  }

  return decision;
}

/**
 * Pins a student's fee plan on batch enrollment using the admin client.
 */
export async function pinFeeOnStudentEnroll(
  adminDb: any,
  params: {
    studentId: string;
    batchId: string;
    effectiveFrom: string;
  }
): Promise<{ success: boolean; error?: string }> {
  const { studentId, batchId, effectiveFrom } = params;

  const [{ data: existingPlan, error: planErr }, { data: batch, error: batchErr }] =
    await Promise.all([
      adminDb
        .from('fee_plans')
        .select('id, student_id, batch_id, amount, is_manual')
        .eq('student_id', studentId)
        .eq('active', true)
        .maybeSingle(),
      adminDb
        .from('batches')
        .select('id, default_monthly_fee')
        .eq('id', batchId)
        .maybeSingle(),
    ]);

  if (planErr) return { success: false, error: planErr.message };
  if (batchErr) return { success: false, error: batchErr.message };

  const decision = decideEnrollFeePlan(existingPlan, batch?.default_monthly_fee);
  if (decision.action === 'skip' || !decision.amount) {
    return { success: true };
  }

  const { error: insertErr } = await adminDb.from('fee_plans').insert({
    student_id: studentId,
    batch_id: batchId,
    amount: decision.amount,
    billing_freq: 'monthly',
    due_day: 10,
    active: true,
    effective_from: effectiveFrom,
    is_manual: false,
  });

  if (insertErr) return { success: false, error: insertErr.message };
  return { success: true };
}

/**
 * Updates/pins a student's fee plan when moved to another batch using the admin client.
 */
export async function pinFeeOnStudentMove(
  adminDb: any,
  params: {
    studentId: string;
    newBatchId: string;
    effectiveFrom: string;
  }
): Promise<{ success: boolean; error?: string }> {
  const { studentId, newBatchId, effectiveFrom } = params;

  const [{ data: existingPlan, error: planErr }, { data: newBatch, error: batchErr }] =
    await Promise.all([
      adminDb
        .from('fee_plans')
        .select('id, student_id, batch_id, amount, is_manual')
        .eq('student_id', studentId)
        .eq('active', true)
        .maybeSingle(),
      adminDb
        .from('batches')
        .select('id, default_monthly_fee')
        .eq('id', newBatchId)
        .maybeSingle(),
    ]);

  if (planErr) return { success: false, error: planErr.message };
  if (batchErr) return { success: false, error: batchErr.message };

  const decision = decideMoveFeePlan(existingPlan, newBatch?.default_monthly_fee);

  if (decision.deactivatePlanId) {
    const { error: deactErr } = await adminDb
      .from('fee_plans')
      .update({ active: false })
      .eq('id', decision.deactivatePlanId);

    if (deactErr) return { success: false, error: deactErr.message };
  }

  if (decision.insertAmount) {
    const { error: insertErr } = await adminDb.from('fee_plans').insert({
      student_id: studentId,
      batch_id: newBatchId,
      amount: decision.insertAmount,
      billing_freq: 'monthly',
      due_day: 10,
      active: true,
      effective_from: effectiveFrom,
      is_manual: false,
    });

    if (insertErr) {
      // Compensate deactivation if insert fails
      if (decision.deactivatePlanId) {
        await adminDb
          .from('fee_plans')
          .update({ active: true })
          .eq('id', decision.deactivatePlanId);
      }
      return { success: false, error: insertErr.message };
    }
  }

  return { success: true };
}

/**
 * Finds active students with NO active batch_students link and NO active fee_plans row
 * whose class_name resolves to targetBatchId via resolveStudentClassDefaultFee.
 */
export function findUnpinnedFallbackStudentIdsForBatch(params: {
  targetBatchId: string;
  academyBatches: ClassFeeInfo[];
  activeStudents: Array<{ id: string; class_name: string }>;
  activeBatchLinks: BatchEnrollmentLink[];
  existingActivePlanStudentIds: Set<string>;
}): string[] {
  const {
    targetBatchId,
    academyBatches,
    activeStudents,
    activeBatchLinks,
    existingActivePlanStudentIds,
  } = params;

  const sortedBatches = [...academyBatches].sort((a, b) => a.id.localeCompare(b.id));
  const targetBatch = sortedBatches.find((b) => b.id === targetBatchId);
  if (!targetBatch) return [];

  const linkedStudentIds = new Set(activeBatchLinks.map((l) => l.student_id));
  const normalizedTargetClass = targetBatch.class_name?.trim().toLowerCase() || '';
  if (!normalizedTargetClass) return [];

  // Mirror resolveStudentClassDefaultFee Step 3: first active batch (by id ASC) with matching
  // class_name that has a non-null default_monthly_fee (or targetBatch itself if none has a fee).
  const firstBatchWithFee = sortedBatches.find(
    (b) =>
      b.class_name?.trim().toLowerCase() === normalizedTargetClass &&
      b.default_monthly_fee !== null &&
      b.default_monthly_fee !== undefined
  );

  if (firstBatchWithFee && firstBatchWithFee.id !== targetBatchId) {
    return [];
  }

  return activeStudents
    .filter((s) => {
      if (existingActivePlanStudentIds.has(s.id)) return false;
      if (linkedStudentIds.has(s.id)) return false;
      if ((s.class_name?.trim().toLowerCase() || '') !== normalizedTargetClass) return false;

      if (firstBatchWithFee) {
        const resolved = resolveStudentClassDefaultFee(s, sortedBatches, []);
        return resolved !== null;
      }
      // First time setting a fee on this batch when no batch for that class_name has a fee yet
      return true;
    })
    .map((s) => s.id);
}
