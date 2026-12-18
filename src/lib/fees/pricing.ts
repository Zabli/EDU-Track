export interface ClassFeeInfo {
  id: string;
  class_name: string;
  default_monthly_fee?: number | null;
}

export interface StudentFeeInput {
  id: string;
  class_name: string;
  fee_adjustment?: number | null;
}

export interface BatchEnrollmentLink {
  id?: string;
  student_id: string;
  batch_id: string;
}

/**
 * Resolves the class default monthly fee for a student:
 * 1. If a target batchId is given and has a default_monthly_fee, use it.
 * 2. Otherwise check the student's active batch_students enrollments (ordered by link id ASC) for a batch with default_monthly_fee.
 * 3. Otherwise match any active batch in the academy (ordered by batch id ASC) with the same class_name (case-insensitive) that has a default_monthly_fee.
 * Returns null if no class default fee is set.
 */
export function resolveStudentClassDefaultFee(
  student: StudentFeeInput,
  batches: ClassFeeInfo[],
  batchLinks: BatchEnrollmentLink[] = [],
  targetBatchId?: string | null
): number | null {
  const sortedBatches = [...batches].sort((a, b) => a.id.localeCompare(b.id));
  const sortedLinks = [...batchLinks].sort((a, b) => {
    if (a.id && b.id) return a.id.localeCompare(b.id);
    return 0;
  });
  const batchById = new Map(sortedBatches.map((b) => [b.id, b]));

  if (targetBatchId) {
    const targetBatch = batchById.get(targetBatchId);
    if (targetBatch && targetBatch.default_monthly_fee !== null && targetBatch.default_monthly_fee !== undefined) {
      return Number(targetBatch.default_monthly_fee);
    }
  }

  for (const link of sortedLinks) {
    if (link.student_id !== student.id) continue;
    const enrolledBatch = batchById.get(link.batch_id);
    if (enrolledBatch && enrolledBatch.default_monthly_fee !== null && enrolledBatch.default_monthly_fee !== undefined) {
      return Number(enrolledBatch.default_monthly_fee);
    }
  }

  const normalizedStudentClass = student.class_name?.trim().toLowerCase() || '';
  if (normalizedStudentClass) {
    const classMatch = sortedBatches.find(
      (b) =>
        b.class_name?.trim().toLowerCase() === normalizedStudentClass &&
        b.default_monthly_fee !== null &&
        b.default_monthly_fee !== undefined
    );
    if (classMatch && classMatch.default_monthly_fee !== null && classMatch.default_monthly_fee !== undefined) {
      return Number(classMatch.default_monthly_fee);
    }
  }

  return null;
}

export interface ActiveFeePlanLookup {
  student_id: string;
  batch_id?: string | null;
  amount: number;
  is_manual?: boolean;
}

/**
 * Resolves the base monthly fee for invoice generation:
 * 1. If the student has an active pinned/manual fee_plans row, use its amount first.
 * 2. Otherwise fall back to resolveStudentClassDefaultFee.
 */
export function resolveStudentInvoiceBaseFee(
  student: StudentFeeInput,
  activeFeePlans: ActiveFeePlanLookup[],
  batches: ClassFeeInfo[],
  batchLinks: BatchEnrollmentLink[] = [],
  targetBatchId?: string | null
): number | null {
  const activePlan = activeFeePlans.find((fp) => fp.student_id === student.id);
  if (activePlan && activePlan.amount !== null && activePlan.amount !== undefined) {
    return Number(activePlan.amount);
  }
  return resolveStudentClassDefaultFee(student, batches, batchLinks, targetBatchId);
}

/**
 * Computes the monthly invoice amount for a student:
 * - Uses classDefaultFee + adjustment if the class has a default monthly fee.
 * - Falls back to formFallbackAmount (plus adjustment if set) only when classDefaultFee is null.
 * - Clamps to >= 0 so discounts never create negative invoices.
 */
export function calculateStudentMonthlyFee(
  classDefaultFee: number | null,
  feeAdjustment: number | null | undefined,
  formFallbackAmount: number
): number {
  const adjustment = Number(feeAdjustment ?? 0);
  const baseFee = classDefaultFee !== null && classDefaultFee !== undefined ? Number(classDefaultFee) : Number(formFallbackAmount);
  return Math.max(0, Number((baseFee + adjustment).toFixed(2)));
}
