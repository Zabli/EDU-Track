'use server';

import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getAuthenticatedUser } from '@/lib/auth/session';
import { assertAcademyAccess, assertStudentSelfAccess } from '@/lib/auth/rbac';
import {
  calculateStudentMonthlyFee,
  resolveStudentInvoiceBaseFee,
} from '@/lib/fees/pricing';
import {
  formatFeeRpcError,
  isPaymentProofStoragePath,
  isSafeHttpsProofUrl,
  validateProofImageUrl,
} from '@/lib/fees/feeSafety';
import {
  MAX_PAYMENT_PROOF_BYTES,
  PAYMENT_PROOF_BUCKET,
  PAYMENT_PROOF_SIGNED_URL_TTL_SECONDS,
  validateImageUploadBytes,
} from '@/lib/utils/imageValidation';
import { revalidatePath } from 'next/cache';
import crypto from 'crypto';

async function resolveProofDisplayUrl(
  adminDb: ReturnType<typeof createAdminClient>,
  rawValue: string | null | undefined,
  expectedAcademyId?: string,
  expectedStudentId?: string
): Promise<string | null> {
  if (!rawValue) return null;
  const trimmed = rawValue.trim();
  if (!trimmed) return null;

  if (isSafeHttpsProofUrl(trimmed)) {
    return trimmed;
  }

  if (!isPaymentProofStoragePath(trimmed, expectedAcademyId, expectedStudentId)) {
    return null;
  }

  const { data, error } = await adminDb.storage
    .from(PAYMENT_PROOF_BUCKET)
    .createSignedUrl(trimmed, PAYMENT_PROOF_SIGNED_URL_TTL_SECONDS);

  if (error || !data?.signedUrl) {
    return null;
  }
  return data.signedUrl;
}

async function cleanupUploadedProofFile(storagePath: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const adminDb = createAdminClient();
    const { error } = await adminDb.storage.from(PAYMENT_PROOF_BUCKET).remove([storagePath]);
    if (error) {
      console.error(`[payment-proofs] Failed to clean up orphan file ${storagePath}:`, error.message);
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err: any) {
    console.error(`[payment-proofs] Unexpected cleanup error for ${storagePath}:`, err?.message || err);
    return { ok: false, error: err?.message || 'Cleanup failed.' };
  }
}

const VALID_PAYMENT_METHODS = new Set<PaymentMethod>([
  'cash',
  'jazzcash',
  'easypaisa',
  'bank_transfer',
  'other',
]);

function generateReceiptNumber(): string {
  const token = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `REC-${Date.now().toString(36).toUpperCase()}-${token}`;
}

export interface FeeActionResult {
  success: boolean;
  message: string;
  data?: any;
}

export type PaymentMethod = 'jazzcash' | 'easypaisa' | 'bank_transfer' | 'cash' | 'other';
export type InvoiceStatus = 'unpaid' | 'partial' | 'paid' | 'overdue' | 'pending_verification';

/**
 * Generate monthly tuition invoices for active students in an academy or batch.
 */
export async function generateMonthlyInvoices(formData: FormData): Promise<FeeActionResult> {
  const user = await getAuthenticatedUser();
  if (!user || user.accountStatus !== 'active') {
    return { success: false, message: 'Authentication required or account suspended.' };
  }

  const academyId = formData.get('academyId')?.toString() || user.academyId!;
  try {
    assertAcademyAccess(user, academyId);
  } catch (err: any) {
    return { success: false, message: err.message || 'Unauthorized: Owner access required.' };
  }

  const billingMonth = formData.get('billingMonth')?.toString().trim(); // YYYY-MM
  const dueDate = formData.get('dueDate')?.toString().trim(); // YYYY-MM-DD
  const batchId = formData.get('batchId')?.toString().trim() || null;
  const defaultAmountStr = formData.get('defaultAmount')?.toString().trim() || '';

  if (!billingMonth || !/^\d{4}-\d{2}$/.test(billingMonth)) {
    return { success: false, message: 'Valid billing month in YYYY-MM format is required.' };
  }

  if (!dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
    return { success: false, message: 'Valid due date in YYYY-MM-DD format is required.' };
  }

  let fallbackAmount = 0;
  if (defaultAmountStr !== '') {
    fallbackAmount = parseFloat(defaultAmountStr);
    if (!Number.isFinite(fallbackAmount) || fallbackAmount <= 0) {
      return { success: false, message: 'Fallback fee amount must be a positive number.' };
    }
  }

  const supabase = createClient();

  // Fetch active students in academy (or specific batch)
  let studentQuery = supabase
    .from('students')
    .select('id, name, class_name, academy_id, fee_adjustment')
    .eq('academy_id', academyId)
    .eq('status', 'active');

  if (batchId) {
    const { data: batchLinks, error: batchLinkErr } = await supabase
      .from('batch_students')
      .select('student_id')
      .eq('batch_id', batchId)
      .is('left_at', null);

    if (batchLinkErr) {
      return { success: false, message: `Failed to load batch students: ${batchLinkErr.message}` };
    }

    const studentIds = (batchLinks || []).map((b) => b.student_id);
    if (studentIds.length === 0) {
      return { success: false, message: 'No active students found in this class.' };
    }
    studentQuery = studentQuery.in('id', studentIds);
  }

  const { data: students, error: studentErr } = await studentQuery;

  if (studentErr || !students || students.length === 0) {
    return { success: false, message: 'No active students found to invoice.' };
  }

  const studentIds = students.map((s) => s.id);

  // Fetch active fee_plans, active classes (with default_monthly_fee), and active batch_students enrollments
  const [
    { data: activeFeePlans, error: feePlansErr },
    { data: batches, error: batchesErr },
    { data: activeBatchLinks, error: linksErr },
  ] = await Promise.all([
    supabase
      .from('fee_plans')
      .select('student_id, batch_id, amount, is_manual')
      .in('student_id', studentIds)
      .eq('active', true),
    supabase
      .from('batches')
      .select('id, class_name, default_monthly_fee')
      .eq('academy_id', academyId)
      .eq('status', 'active')
      .order('id', { ascending: true }),
    supabase
      .from('batch_students')
      .select('id, student_id, batch_id')
      .in('student_id', studentIds)
      .is('left_at', null)
      .order('id', { ascending: true }),
  ]);

  if (feePlansErr) {
    return { success: false, message: `Failed to load student fee plans: ${feePlansErr.message}` };
  }
  if (batchesErr) {
    return { success: false, message: `Failed to load class fees: ${batchesErr.message}` };
  }
  if (linksErr) {
    return { success: false, message: `Failed to load class enrollments: ${linksErr.message}` };
  }

  // Ensure a fallback fee exists if any student has neither an active fee plan nor a class default_monthly_fee
  const resolvedFees = students.map((student) => {
    const classDefaultFee = resolveStudentInvoiceBaseFee(
      student,
      activeFeePlans || [],
      batches || [],
      activeBatchLinks || [],
      batchId
    );
    return { student, classDefaultFee };
  });

  const needsFallback = resolvedFees.some((entry) => entry.classDefaultFee === null);
  if (needsFallback && fallbackAmount <= 0) {
    return {
      success: false,
      message: 'Please provide a positive fallback fee amount for classes without a default fee.',
    };
  }

  // Build invoices array using class default + student adjustment (falling back only if no class default)
  const invoicePayloads = resolvedFees.map(({ student, classDefaultFee }) => {
    const amountDue = calculateStudentMonthlyFee(
      classDefaultFee,
      student.fee_adjustment,
      fallbackAmount
    );
    return {
      student_id: student.id,
      billing_month: billingMonth,
      amount_due: amountDue,
      amount_paid: 0,
      due_date: dueDate,
      status: 'unpaid',
      updated_at: new Date().toISOString(),
    };
  });

  const { error: insertErr } = await supabase
    .from('fee_invoices')
    .upsert(invoicePayloads, { onConflict: 'student_id,billing_month', ignoreDuplicates: true });

  if (insertErr) {
    return { success: false, message: insertErr.message || 'Failed to generate invoices.' };
  }

  revalidatePath('/owner/fees');
  revalidatePath('/student/fees');
  return {
    success: true,
    message: `Generated monthly invoices for ${invoicePayloads.length} students for ${billingMonth}.`,
  };
}

/**
 * Student submits proof of external payment (JazzCash / Easypaisa / Bank Transfer).
 * CRITICAL INVARIANT: Invoice status is marked 'pending_verification'. It is NEVER marked 'paid' automatically.
 */
export async function submitPaymentProof(formData: FormData): Promise<FeeActionResult> {
  const user = await getAuthenticatedUser();
  if (!user || user.accountStatus !== 'active') {
    return { success: false, message: 'Authentication required or account suspended.' };
  }

  const invoiceId = formData.get('invoiceId')?.toString().trim();
  const studentId = formData.get('studentId')?.toString().trim();
  const method = (formData.get('method')?.toString().trim() || 'jazzcash') as PaymentMethod;
  const transactionRef = formData.get('transactionRef')?.toString().trim();
  const amountStr = formData.get('amount')?.toString().trim();
  const rawProofImageUrl = formData.get('proofImageUrl')?.toString();
  const proofFileEntry = formData.get('proofFile');
  const proofFile = proofFileEntry instanceof File && proofFileEntry.size > 0 ? proofFileEntry : null;
  const notes = formData.get('notes')?.toString().trim() || null;
  const idempotencyKey = formData.get('idempotencyKey')?.toString().trim();

  if (!invoiceId || !studentId || !transactionRef || !amountStr) {
    return {
      success: false,
      message: 'Invoice ID, student ID, transaction reference, and paid amount are required.',
    };
  }

  if (!idempotencyKey) {
    return {
      success: false,
      message: 'Submission token is missing. Please close and reopen the payment form.',
    };
  }

  if (!VALID_PAYMENT_METHODS.has(method)) {
    return { success: false, message: 'Invalid payment method.' };
  }

  const amount = Number(amountStr);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { success: false, message: 'Payment amount must be greater than zero.' };
  }

  const supabase = createClient();

  // Verify student identity & linked user before uploading or calling RPC
  const { data: student, error: studentErr } = await supabase
    .from('students')
    .select('id, academy_id, linked_user_id')
    .eq('id', studentId)
    .single();

  if (studentErr || !student) {
    return { success: false, message: 'Student record not found.' };
  }

  try {
    assertStudentSelfAccess(user, student.id, student.linked_user_id);
  } catch (err: any) {
    return { success: false, message: err.message || 'Unauthorized payment submission.' };
  }

  let proofRef: string | null = null;
  let uploadedStoragePath: string | null = null;

  if (proofFile) {
    if (proofFile.size > MAX_PAYMENT_PROOF_BYTES) {
      return {
        success: false,
        message: 'Image file is too large. Maximum allowed size is 4 MB.',
      };
    }

    const arrayBuffer = await proofFile.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const validation = validateImageUploadBytes({
      size: proofFile.size,
      declaredMime: proofFile.type,
      buffer,
      maxBytes: MAX_PAYMENT_PROOF_BYTES,
      maxLabel: '4 MB',
    });

    if (!validation.ok) {
      return { success: false, message: validation.message };
    }

    // Never trust client file name: always generate a random UUID and use the detected format.
    const filePath = `${student.academy_id}/${student.id}/${crypto.randomUUID()}.${validation.format.ext}`;

    // Upload using the student's own session client so storage.objects RLS applies.
    const { data: uploadData, error: uploadErr } = await supabase.storage
      .from(PAYMENT_PROOF_BUCKET)
      .upload(filePath, buffer, {
        contentType: validation.format.mime,
        upsert: false,
      });

    if (uploadErr || !uploadData) {
      return {
        success: false,
        message: 'Failed to upload receipt screenshot. Please try again with a PNG, JPG, or WebP image under 4 MB.',
      };
    }

    uploadedStoragePath = filePath;
    proofRef = filePath;
  } else {
    const proofCheck = validateProofImageUrl(rawProofImageUrl);
    if (!proofCheck.ok) {
      return { success: false, message: proofCheck.message };
    }
    proofRef = proofCheck.url;
  }

  const { data: rpcData, error: rpcErr } = await supabase.rpc('submit_payment_proof', {
    p_invoice_id: invoiceId,
    p_amount: Number(amount.toFixed(2)),
    p_method: method,
    p_transaction_ref: transactionRef,
    p_proof_image_url: proofRef,
    p_notes: notes,
    p_idempotency_key: idempotencyKey,
  });

  if (rpcErr) {
    if (uploadedStoragePath) {
      await cleanupUploadedProofFile(uploadedStoragePath);
    }
    return { success: false, message: formatFeeRpcError(rpcErr.message) };
  }

  if (rpcData?.already_recorded) {
    if (uploadedStoragePath) {
      await cleanupUploadedProofFile(uploadedStoragePath);
    }
    revalidatePath('/student/fees');
    revalidatePath('/owner/fees');
    return {
      success: true,
      message: 'This payment proof was already submitted. No duplicate entry was created.',
      data: rpcData,
    };
  }

  revalidatePath('/student/fees');
  revalidatePath('/owner/fees');

  return {
    success: true,
    message: 'Payment proof submitted successfully. Awaiting Principal manual verification.',
    data: rpcData,
  };
}

/**
 * Principal audits, verifies, and settles or rejects a payment proof via atomic RPC.
 */
export async function verifyPaymentProof(
  paymentId: string,
  decision: 'verified' | 'rejected',
  principalNotes?: string
): Promise<FeeActionResult> {
  const user = await getAuthenticatedUser();
  if (!user || user.accountStatus !== 'active' || user.role !== 'owner' || !user.academyId) {
    return { success: false, message: 'Unauthorized: Only an active academy owner can verify payment proofs.' };
  }

  const supabase = createClient();

  const { data: rpcData, error: rpcErr } = await supabase.rpc('verify_payment_proof', {
    p_payment_id: paymentId,
    p_approve: decision === 'verified',
    p_reason: principalNotes?.trim() || null,
  });

  if (rpcErr) {
    return { success: false, message: formatFeeRpcError(rpcErr.message) };
  }

  revalidatePath('/owner/fees');
  revalidatePath('/student/fees');

  if (decision === 'verified') {
    return {
      success: true,
      message: `Payment verified successfully. Invoice marked as ${rpcData?.invoice_status || 'paid'}.`,
      data: rpcData,
    };
  }

  return {
    success: true,
    message: `Payment proof rejected. Invoice status updated to ${rpcData?.invoice_status || 'unpaid'}.`,
    data: rpcData,
  };
}

/**
 * Fetch personal fee invoices and transaction proof submissions for a student.
 */
export async function getStudentFeeLedger(studentId: string) {
  const user = await getAuthenticatedUser();
  if (!user || user.accountStatus !== 'active') {
    return { success: false, message: 'Unauthorized.', summary: null, invoices: [], payments: [] };
  }

  const supabase = createClient();

  const { data: student, error: sErr } = await supabase
    .from('students')
    .select('id, academy_id, name, class_name, linked_user_id')
    .eq('id', studentId)
    .single();

  if (sErr || !student) {
    return { success: false, message: 'Student not found.', summary: null, invoices: [], payments: [] };
  }

  try {
    assertStudentSelfAccess(user, student.id, student.linked_user_id);
  } catch (err: any) {
    return { success: false, message: err.message, summary: null, invoices: [], payments: [] };
  }

  // Fetch student invoices
  const { data: invoices } = await supabase
    .from('fee_invoices')
    .select('*')
    .eq('student_id', student.id)
    .order('billing_month', { ascending: false });

  // Fetch student payment submissions (pending, verified, failed/rejected)
  const { data: paymentsRaw } = await supabase
    .from('payments')
    .select('*')
    .eq('student_id', student.id)
    .order('created_at', { ascending: false });

  const adminDb = createAdminClient();
  const payments = await Promise.all(
    (paymentsRaw || []).map(async (pay: any) => ({
      ...pay,
      proof_signed_url: await resolveProofDisplayUrl(
        adminDb,
        pay.proof_image_url,
        student.academy_id,
        student.id
      ),
    }))
  );

  const totalBilled = (invoices || []).reduce((acc, i) => acc + Number(i.amount_due), 0);
  const totalPaid = (invoices || []).reduce((acc, i) => acc + Number(i.amount_paid), 0);
  const outstandingBalance = Math.max(0, totalBilled - totalPaid);
  const pendingCount = payments.filter((p) => p.verification_status === 'pending').length;

  return {
    success: true,
    summary: {
      totalBilled,
      totalPaid,
      outstandingBalance,
      pendingCount,
    },
    invoices: invoices || [],
    payments,
  };
}

/**
 * Academy Owner records a manual payment (cash, JazzCash, Easypaisa, bank transfer, or other)
 * directly against an unpaid or partial invoice in their own academy.
 * Saves immediately as 'verified' with a receipt number, updates invoice amount_paid & status,
 * and logs an entry in audit_logs.
 */
export async function recordManualPayment(formData: FormData): Promise<FeeActionResult> {
  const user = await getAuthenticatedUser();
  if (!user || user.accountStatus !== 'active' || user.role !== 'owner' || !user.academyId) {
    return {
      success: false,
      message: 'Unauthorized: Only an active academy owner can record manual payments.',
    };
  }

  const invoiceId = formData.get('invoiceId')?.toString().trim();
  const amountStr = formData.get('amount')?.toString().trim();
  const method = (formData.get('method')?.toString().trim() || '') as PaymentMethod;
  const paymentDate = formData.get('paymentDate')?.toString().trim();
  const notes = formData.get('notes')?.toString().trim() || null;
  const idempotencyKey = formData.get('idempotencyKey')?.toString().trim();

  if (!invoiceId || !amountStr || !method || !paymentDate) {
    return {
      success: false,
      message: 'Invoice, payment amount, payment method, and date are all required.',
    };
  }

  if (!idempotencyKey) {
    return {
      success: false,
      message: 'Submission token is missing. Please close and reopen the payment form.',
    };
  }

  if (!VALID_PAYMENT_METHODS.has(method)) {
    return {
      success: false,
      message: 'Invalid payment method. Choose cash, JazzCash, Easypaisa, bank transfer, or other.',
    };
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) {
    return { success: false, message: 'Valid payment date in YYYY-MM-DD format is required.' };
  }

  const amount = Number(amountStr);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { success: false, message: 'Payment amount must be greater than zero.' };
  }
  const normalizedAmount = Number(amount.toFixed(2));

  const supabase = createClient();

  const { data: rpcData, error: rpcErr } = await supabase.rpc('record_manual_payment', {
    p_invoice_id: invoiceId,
    p_amount: normalizedAmount,
    p_method: method,
    p_reference: `MANUAL-${paymentDate}`,
    p_notes: notes ? `[${paymentDate}] ${notes}` : `Manual payment recorded on ${paymentDate}`,
    p_idempotency_key: idempotencyKey,
  });

  if (rpcErr) {
    return { success: false, message: formatFeeRpcError(rpcErr.message) };
  }

  const { data: updatedInvoice } = await supabase
    .from('fee_invoices')
    .select('id, student_id, billing_month, amount_paid, status')
    .eq('id', invoiceId)
    .maybeSingle();

  // Record audit log entry (skip if idempotent replay)
  if (!rpcData?.already_recorded) {
    const { error: auditErr } = await supabase.from('audit_logs').insert({
      actor_id: user.userId,
      action: 'fee.manual_payment_recorded',
      record_id: rpcData?.payment_id,
      table_name: 'payments',
      details: JSON.stringify({
        academy_id: user.academyId,
        invoice_id: invoiceId,
        student_id: updatedInvoice?.student_id || null,
        billing_month: updatedInvoice?.billing_month || null,
        amount: normalizedAmount,
        method,
        payment_date: paymentDate,
        receipt_number: rpcData?.receipt_number,
        invoice_status: updatedInvoice?.status || null,
        notes,
      }),
    });

    if (auditErr) {
      return {
        success: false,
        message: `Payment recorded (${rpcData?.receipt_number}), but audit logging failed: ${auditErr.message}`,
      };
    }
  }

  revalidatePath('/owner/fees');
  revalidatePath('/student/fees');

  if (rpcData?.already_recorded) {
    return {
      success: true,
      message: `This payment was already recorded (${rpcData.receipt_number}). No duplicate entry was created.`,
      data: {
        paymentId: rpcData.payment_id,
        receiptNumber: rpcData.receipt_number,
        amountPaid: updatedInvoice?.amount_paid ?? normalizedAmount,
        status: updatedInvoice?.status ?? 'partial',
        alreadyRecorded: true,
      },
    };
  }

  return {
    success: true,
    message: `Payment of ₨ ${normalizedAmount.toLocaleString()} recorded (${rpcData?.receipt_number}). Invoice marked as ${updatedInvoice?.status || 'updated'}.`,
    data: {
      paymentId: rpcData?.payment_id,
      receiptNumber: rpcData?.receipt_number,
      amountPaid: updatedInvoice?.amount_paid ?? normalizedAmount,
      status: updatedInvoice?.status ?? 'paid',
      alreadyRecorded: false,
    },
  };
}

/**
 * Academy Owner reverses a verified payment via append-only reversal RPC.
 */
export async function reversePayment(paymentId: string, reason: string): Promise<FeeActionResult> {
  const user = await getAuthenticatedUser();
  if (!user || user.accountStatus !== 'active' || user.role !== 'owner' || !user.academyId) {
    return {
      success: false,
      message: 'Unauthorized: Only an active academy owner can reverse payments.',
    };
  }

  const trimmedReason = reason?.trim();
  if (!paymentId || !trimmedReason) {
    return { success: false, message: 'A reversal reason is required.' };
  }

  const supabase = createClient();

  const { data: rpcData, error: rpcErr } = await supabase.rpc('reverse_payment', {
    p_payment_id: paymentId,
    p_reason: trimmedReason,
  });

  if (rpcErr) {
    return { success: false, message: formatFeeRpcError(rpcErr.message) };
  }

  if (!rpcData?.already_reversed) {
    await supabase.from('audit_logs').insert({
      actor_id: user.userId,
      action: 'fee.payment_reversed',
      record_id: rpcData?.reversal_id || paymentId,
      table_name: 'payments',
      details: JSON.stringify({
        academy_id: user.academyId,
        original_payment_id: paymentId,
        reversal_receipt_number: rpcData?.receipt_number,
        reason: trimmedReason,
      }),
    });
  }

  revalidatePath('/owner/fees');
  revalidatePath('/student/fees');

  return {
    success: true,
    message: rpcData?.already_reversed
      ? `This payment was already reversed (${rpcData.receipt_number}).`
      : `Payment reversed (${rpcData?.receipt_number}). Invoice balance has been recalculated.`,
    data: rpcData,
  };
}

/**
 * Fetch academy-wide fee management data for Principal / Owner.
 */
export async function getAcademyFeeManagementData(academyId: string) {
  const user = await getAuthenticatedUser();
  if (!user || user.accountStatus !== 'active') {
    return {
      success: false,
      message: 'Unauthorized.',
      summary: null,
      invoices: [],
      pendingPayments: [],
      verifiedPayments: [],
      batches: [],
    };
  }

  try {
    assertAcademyAccess(user, academyId);
  } catch (err: any) {
    return {
      success: false,
      message: err.message,
      summary: null,
      invoices: [],
      pendingPayments: [],
      verifiedPayments: [],
      batches: [],
    };
  }

  const supabase = createClient();
  const adminDb = createAdminClient();

  // Fetch pending, verified, and rejected/failed payments scoped to this academy
  const [
    { data: pendingPaymentsRaw },
    { data: verifiedPaymentsRaw },
    { data: rejectedPaymentsRaw },
  ] = await Promise.all([
    supabase
      .from('payments')
      .select(`
        id,
        invoice_id,
        student_id,
        student_name,
        amount,
        method,
        transaction_ref,
        verification_status,
        proof_image_url,
        receipt_number,
        notes,
        created_at,
        fee_invoices!inner (
          billing_month,
          amount_due,
          students!inner (
            name,
            class_name,
            academy_id
          )
        )
      `)
      .eq('verification_status', 'pending')
      .eq('fee_invoices.students.academy_id', academyId)
      .order('created_at', { ascending: false }),
    supabase
      .from('payments')
      .select(`
        id,
        invoice_id,
        student_id,
        student_name,
        amount,
        method,
        transaction_ref,
        verification_status,
        payment_type,
        idempotency_key,
        proof_image_url,
        receipt_number,
        notes,
        verified_at,
        created_at,
        fee_invoices!inner (
          billing_month,
          amount_due,
          students!inner (
            name,
            class_name,
            academy_id
          )
        )
      `)
      .eq('verification_status', 'verified')
      .eq('fee_invoices.students.academy_id', academyId)
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('payments')
      .select(`
        id,
        invoice_id,
        student_id,
        student_name,
        amount,
        method,
        transaction_ref,
        verification_status,
        proof_image_url,
        receipt_number,
        notes,
        verified_at,
        created_at,
        fee_invoices!inner (
          billing_month,
          amount_due,
          students!inner (
            name,
            class_name,
            academy_id
          )
        )
      `)
      .eq('verification_status', 'failed')
      .eq('fee_invoices.students.academy_id', academyId)
      .order('created_at', { ascending: false })
      .limit(100),
  ]);

  // Fetch all invoices for students in this academy
  const { data: invoicesRaw } = await supabase
    .from('fee_invoices')
    .select(`
      id,
      student_id,
      billing_month,
      amount_due,
      amount_paid,
      due_date,
      status,
      created_at,
      students!inner (
        id,
        name,
        class_name,
        parent_phone,
        academy_id
      )
    `)
    .eq('students.academy_id', academyId)
    .order('created_at', { ascending: false });

  const { data: batches } = await supabase
    .from('batches')
    .select('id, name, class_name, default_monthly_fee')
    .eq('academy_id', academyId)
    .eq('status', 'active')
    .order('class_name', { ascending: true });

  const pendingPayments = await Promise.all(
    (pendingPaymentsRaw || []).map(async (pay: any) => {
      const inv = Array.isArray(pay.fee_invoices) ? pay.fee_invoices[0] : pay.fee_invoices;
      const stu = inv ? (Array.isArray(inv.students) ? inv.students[0] : inv.students) : null;
      const proofSignedUrl = await resolveProofDisplayUrl(
        adminDb,
        pay.proof_image_url,
        academyId,
        pay.student_id
      );
      return {
        ...pay,
        proof_signed_url: proofSignedUrl,
        fee_invoices: inv
          ? {
              ...inv,
              students: stu
                ? {
                    full_name: stu.name,
                    roll_no: stu.class_name || '—',
                  }
                : null,
            }
          : null,
      };
    })
  );

  const rejectedPayments = await Promise.all(
    (rejectedPaymentsRaw || []).map(async (pay: any) => {
      const inv = Array.isArray(pay.fee_invoices) ? pay.fee_invoices[0] : pay.fee_invoices;
      const stu = inv ? (Array.isArray(inv.students) ? inv.students[0] : inv.students) : null;
      const proofSignedUrl = await resolveProofDisplayUrl(
        adminDb,
        pay.proof_image_url,
        academyId,
        pay.student_id
      );
      return {
        ...pay,
        proof_signed_url: proofSignedUrl,
        fee_invoices: inv
          ? {
              ...inv,
              students: stu
                ? {
                    full_name: stu.name,
                    roll_no: stu.class_name || '—',
                  }
                : null,
            }
          : null,
      };
    })
  );

  const invoices = (invoicesRaw || []).map((inv: any) => {
    const stu = Array.isArray(inv.students) ? inv.students[0] : inv.students;
    return {
      ...inv,
      students: stu
        ? {
            id: stu.id,
            full_name: stu.name,
            roll_no: stu.class_name || '—',
            guardian_phone: stu.parent_phone || null,
          }
        : null,
    };
  });

  const totalBilled = invoices.reduce((acc: number, i: any) => acc + Number(i.amount_due), 0);
  const totalCollected = invoices.reduce((acc: number, i: any) => acc + Number(i.amount_paid), 0);
  const totalOutstanding = Math.max(0, totalBilled - totalCollected);
  const collectionRate = totalBilled > 0 ? Math.round((totalCollected / totalBilled) * 100) : 100;

  const reversedPaymentIds = new Set(
    (verifiedPaymentsRaw || [])
      .filter((p: any) => p.payment_type === 'reversal' && typeof p.idempotency_key === 'string' && p.idempotency_key.startsWith('rev-'))
      .map((p: any) => p.idempotency_key.slice(4))
  );

  const verifiedPayments = await Promise.all(
    (verifiedPaymentsRaw || [])
      .filter((p: any) => p.payment_type === 'payment')
      .map(async (pay: any) => {
        const inv = Array.isArray(pay.fee_invoices) ? pay.fee_invoices[0] : pay.fee_invoices;
        const stu = inv ? (Array.isArray(inv.students) ? inv.students[0] : inv.students) : null;
        const proofSignedUrl = await resolveProofDisplayUrl(
          adminDb,
          pay.proof_image_url,
          academyId,
          pay.student_id
        );
        return {
          ...pay,
          proof_signed_url: proofSignedUrl,
          isReversed: reversedPaymentIds.has(pay.id),
          fee_invoices: inv
            ? {
                ...inv,
                students: stu
                  ? {
                      full_name: stu.name,
                      roll_no: stu.class_name || '—',
                    }
                  : null,
              }
            : null,
        };
      })
  );

  return {
    success: true,
    summary: {
      totalBilled,
      totalCollected,
      totalOutstanding,
      collectionRate,
      pendingCount: pendingPayments.length,
    },
    invoices,
    pendingPayments,
    verifiedPayments,
    rejectedPayments,
    batches: batches || [],
  };
}
