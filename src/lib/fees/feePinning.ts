import { computeFeeToPinOnBatchFeeSave } from '@/lib/batches/batchHelpers';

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
 * IMPORTANT RULE:
 * Before saving a batch's default_monthly_fee, find every active student in that batch
 * (batch_students.left_at IS NULL AND students.status = 'active') who has no active fee_plans row,
 * and pin them to oldFee (if > 0) or newFee (if > 0).
 * Returns insertedIds so caller can compensate (delete) if saving the batch subsequently fails.
 */
export async function pinActiveBatchStudentsBeforeFeeSave(
  adminDb: any,
  params: {
    batchId: string;
    oldFee: number | null | undefined;
    newFee: number | null | undefined;
    effectiveFrom: string;
  }
): Promise<{ success: boolean; insertedIds: string[]; error?: string }> {
  const { batchId, oldFee, newFee, effectiveFrom } = params;
  const pinAmount = computeFeeToPinOnBatchFeeSave(oldFee, newFee);

  if (!pinAmount || pinAmount <= 0) {
    return { success: true, insertedIds: [] };
  }

  const { data: links, error: linkErr } = await adminDb
    .from('batch_students')
    .select('student_id, students!inner(id, status)')
    .eq('batch_id', batchId)
    .is('left_at', null)
    .eq('students.status', 'active');

  if (linkErr) {
    return { success: false, insertedIds: [], error: linkErr.message };
  }

  const studentIds = Array.from(new Set((links || []).map((l: any) => l.student_id as string)));
  if (studentIds.length === 0) {
    return { success: true, insertedIds: [] };
  }

  const { data: existingPlans, error: planErr } = await adminDb
    .from('fee_plans')
    .select('student_id')
    .in('student_id', studentIds)
    .eq('active', true);

  if (planErr) {
    return { success: false, insertedIds: [], error: planErr.message };
  }

  const alreadyPinned = new Set((existingPlans || []).map((p: any) => p.student_id as string));
  const toInsert = studentIds
    .filter((id) => !alreadyPinned.has(id))
    .map((studentId) => ({
      student_id: studentId,
      batch_id: batchId,
      amount: pinAmount,
      billing_freq: 'monthly',
      due_day: 10,
      active: true,
      effective_from: effectiveFrom,
      is_manual: false,
    }));

  if (toInsert.length === 0) {
    return { success: true, insertedIds: [] };
  }

  const { data: inserted, error: insertErr } = await adminDb
    .from('fee_plans')
    .insert(toInsert)
    .select('id');

  if (insertErr) {
    return { success: false, insertedIds: [], error: insertErr.message };
  }

  return {
    success: true,
    insertedIds: (inserted || []).map((r: any) => r.id as string),
  };
}
