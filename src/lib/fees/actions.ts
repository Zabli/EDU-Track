'use server';

import { createClient } from '@/lib/supabase/server';
import { getAuthenticatedUser } from '@/lib/auth/session';
import { assertAcademyAccess, assertStudentSelfAccess } from '@/lib/auth/rbac';
import {
  calculateStudentMonthlyFee,
  resolveStudentInvoiceBaseFee,
} from '@/lib/fees/pricing';
import { revalidatePath } from 'next/cache';
import crypto from 'crypto';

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

  const invoiceId = formData.get('invoiceId')?.toString();
  const studentId = formData.get('studentId')?.toString();
  const method = (formData.get('method')?.toString() || 'jazzcash') as PaymentMethod;
  const transactionRef = formData.get('transactionRef')?.toString().trim();
  const amountStr = formData.get('amount')?.toString().trim();
  const proofImageUrl = formData.get('proofImageUrl')?.toString().trim() || null;
  const notes = formData.get('notes')?.toString().trim() || null;

  if (!invoiceId || !studentId || !transactionRef || !amountStr) {
    return {
      success: false,
      message: 'Invoice ID, student ID, transaction reference, and paid amount are required.',
    };
  }

  const amount = parseFloat(amountStr);
  if (isNaN(amount) || amount <= 0) {
    return { success: false, message: 'Payment amount must be greater than zero.' };
  }

  const supabase = createClient();

  // Verify student identity & linked user
  const { data: student, error: studentErr } = await supabase
    .from('students')
    .select('id, name, academy_id, linked_user_id')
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

  // Fetch target invoice
  const { data: invoice, error: invErr } = await supabase
    .from('fee_invoices')
    .select('id, student_id, amount_due, amount_paid, status')
    .eq('id', invoiceId)
    .eq('student_id', student.id)
    .single();

  if (invErr || !invoice) {
    return { success: false, message: 'Target invoice not found for this student.' };
  }

  if (invoice.status === 'paid') {
    return { success: false, message: 'This invoice has already been fully settled.' };
  }

  // Insert payment record with pending status
  const idempotencyKey = `tx-${student.id}-${invoice.id}-${transactionRef}-${Date.now()}`;
  const receiptNumber = generateReceiptNumber();

  const { data: payment, error: payErr } = await supabase
    .from('payments')
    .insert({
      invoice_id: invoice.id,
      student_id: student.id,
      student_name: student.name,
      amount,
      method,
      transaction_ref: transactionRef,
      verification_status: 'pending',
      proof_image_url: proofImageUrl,
      receipt_number: receiptNumber,
      notes,
      payment_type: 'payment',
      idempotency_key: idempotencyKey,
    })
    .select('id')
    .single();

  if (payErr || !payment) {
    return { success: false, message: payErr?.message || 'Failed to record payment proof.' };
  }

  // Update invoice status to 'pending_verification' (NEVER 'paid' automatically)
  const { error: updateErr } = await supabase
    .from('fee_invoices')
    .update({
      status: 'pending_verification',
      updated_at: new Date().toISOString(),
    })
    .eq('id', invoice.id);

  if (updateErr) {
    return { success: false, message: updateErr.message };
  }

  revalidatePath('/student/fees');
  revalidatePath('/owner/fees');
  return {
    success: true,
    message: 'Payment proof submitted successfully. Awaiting Principal manual verification.',
  };
}

/**
 * Principal audits, verifies, and settles or rejects a payment proof.
 */
export async function verifyPaymentProof(
  paymentId: string,
  decision: 'verified' | 'rejected',
  principalNotes?: string
): Promise<FeeActionResult> {
  const user = await getAuthenticatedUser();
  if (!user || user.accountStatus !== 'active') {
    return { success: false, message: 'Unauthorized.' };
  }

  const supabase = createClient();

  // Fetch payment with invoice and student academy details
  const { data: payment, error: payErr } = await supabase
    .from('payments')
    .select(`
      id,
      invoice_id,
      student_id,
      amount,
      verification_status,
      notes,
      fee_invoices (
        id,
        amount_due,
        amount_paid,
        due_date,
        status,
        students (
          id,
          academy_id
        )
      )
    `)
    .eq('id', paymentId)
    .single();

  if (payErr || !payment) {
    return { success: false, message: 'Payment record not found.' };
  }

  const academyId = (payment as any).fee_invoices?.students?.academy_id;
  try {
    assertAcademyAccess(user, academyId);
  } catch (err: any) {
    return { success: false, message: err.message || 'Principal access required.' };
  }

  if (payment.verification_status !== 'pending') {
    return { success: false, message: `Payment has already been marked ${payment.verification_status}.` };
  }

  const invoice = (payment as any).fee_invoices;
  if (!invoice) {
    return { success: false, message: 'Associated invoice not found.' };
  }

  if (decision === 'verified') {
    // 1. Update payment record to 'verified'
    await supabase
      .from('payments')
      .update({
        verification_status: 'verified',
        verified_by: user.userId,
        verified_at: new Date().toISOString(),
        notes: principalNotes ? `${payment.notes || ''} [Verified: ${principalNotes}]` : payment.notes,
      })
      .eq('id', payment.id);

    // 2. Settle or partially pay invoice
    const newAmountPaid = Number(invoice.amount_paid || 0) + Number(payment.amount);
    const newStatus: InvoiceStatus = newAmountPaid >= Number(invoice.amount_due) ? 'paid' : 'partial';

    await supabase
      .from('fee_invoices')
      .update({
        amount_paid: newAmountPaid,
        status: newStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', invoice.id);

    revalidatePath('/owner/fees');
    revalidatePath('/student/fees');
    return {
      success: true,
      message: `Payment verified successfully. Invoice marked as ${newStatus}.`,
    };
  } else {
    // Decision is 'rejected'
    await supabase
      .from('payments')
      .update({
        verification_status: 'failed',
        verified_by: user.userId,
        verified_at: new Date().toISOString(),
        notes: principalNotes ? `[Rejected: ${principalNotes}]` : 'Payment rejected by principal',
      })
      .eq('id', payment.id);

    // Revert invoice back to unpaid or overdue depending on due_date
    const isOverdue = new Date() > new Date(invoice.due_date);
    const revertStatus: InvoiceStatus = isOverdue ? 'overdue' : 'unpaid';

    await supabase
      .from('fee_invoices')
      .update({
        status: revertStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', invoice.id);

    revalidatePath('/owner/fees');
    revalidatePath('/student/fees');
    return {
      success: true,
      message: `Payment proof rejected. Invoice reverted to ${revertStatus}.`,
    };
  }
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
    .select('id, name, class_name, linked_user_id')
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
  const { data: invoices, error: invErr } = await supabase
    .from('fee_invoices')
    .select('*')
    .eq('student_id', student.id)
    .order('billing_month', { ascending: false });

  // Fetch student payment submissions
  const { data: payments, error: payErr } = await supabase
    .from('payments')
    .select('*')
    .eq('student_id', student.id)
    .order('created_at', { ascending: false });

  const totalBilled = (invoices || []).reduce((acc, i) => acc + Number(i.amount_due), 0);
  const totalPaid = (invoices || []).reduce((acc, i) => acc + Number(i.amount_paid), 0);
  const outstandingBalance = Math.max(0, totalBilled - totalPaid);
  const pendingCount = (invoices || []).filter((i) => i.status === 'pending_verification').length;

  return {
    success: true,
    summary: {
      totalBilled,
      totalPaid,
      outstandingBalance,
      pendingCount,
    },
    invoices: invoices || [],
    payments: payments || [],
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

  if (!invoiceId || !amountStr || !method || !paymentDate) {
    return {
      success: false,
      message: 'Invoice, payment amount, payment method, and date are all required.',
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

  // Fetch invoice and ensure the student belongs strictly to this owner's academy
  const { data: invoice, error: invErr } = await supabase
    .from('fee_invoices')
    .select(`
      id,
      student_id,
      billing_month,
      amount_due,
      amount_paid,
      due_date,
      status,
      students!inner (
        id,
        name,
        academy_id
      )
    `)
    .eq('id', invoiceId)
    .single();

  if (invErr || !invoice) {
    return { success: false, message: 'Target invoice not found.' };
  }

  const student = Array.isArray((invoice as any).students)
    ? (invoice as any).students[0]
    : (invoice as any).students;

  if (!student || student.academy_id !== user.academyId) {
    return {
      success: false,
      message: 'Cross-academy access denied. You can only record payments for your own academy.',
    };
  }

  const amountDue = Number(invoice.amount_due || 0);
  const currentlyPaid = Number(invoice.amount_paid || 0);
  const remaining = Number(Math.max(0, amountDue - currentlyPaid).toFixed(2));

  if (invoice.status === 'paid' || remaining <= 0) {
    return { success: false, message: 'This invoice is already fully paid.' };
  }

  if (Math.round(normalizedAmount * 100) > Math.round(remaining * 100)) {
    return {
      success: false,
      message: `Payment amount (₨ ${normalizedAmount.toLocaleString()}) cannot exceed the remaining balance owed (₨ ${remaining.toLocaleString()}).`,
    };
  }

  const receiptNumber = generateReceiptNumber();
  const idempotencyKey = `manual-${invoice.id}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const nowIso = new Date().toISOString();

  // 1. Insert verified manual payment
  const { data: payment, error: payErr } = await supabase
    .from('payments')
    .insert({
      invoice_id: invoice.id,
      student_id: student.id,
      student_name: student.name,
      amount: normalizedAmount,
      method,
      transaction_ref: `MANUAL-${paymentDate}`,
      verification_status: 'verified',
      verified_by: user.userId,
      verified_at: nowIso,
      recorded_by: user.userId,
      receipt_number: receiptNumber,
      notes: notes ? `[${paymentDate}] ${notes}` : `Manual payment recorded on ${paymentDate}`,
      payment_type: 'payment',
      idempotency_key: idempotencyKey,
    })
    .select('id, receipt_number')
    .single();

  if (payErr || !payment) {
    return { success: false, message: payErr?.message || 'Failed to save manual payment.' };
  }

  // 2. Update invoice amount_paid and status
  const newAmountPaid = Number((currentlyPaid + normalizedAmount).toFixed(2));
  const newStatus: InvoiceStatus = newAmountPaid >= amountDue ? 'paid' : 'partial';

  const { error: invUpdateErr } = await supabase
    .from('fee_invoices')
    .update({
      amount_paid: newAmountPaid,
      status: newStatus,
      updated_at: nowIso,
    })
    .eq('id', invoice.id);

  if (invUpdateErr) {
    return {
      success: false,
      message: `Payment saved (${receiptNumber}), but failed to update invoice: ${invUpdateErr.message}`,
    };
  }

  // 3. Record audit log entry
  const { error: auditErr } = await supabase.from('audit_logs').insert({
    actor_id: user.userId,
    action: 'fee.manual_payment_recorded',
    record_id: payment.id,
    table_name: 'payments',
    details: JSON.stringify({
      academy_id: user.academyId,
      invoice_id: invoice.id,
      student_id: student.id,
      student_name: student.name,
      billing_month: invoice.billing_month,
      amount: normalizedAmount,
      method,
      payment_date: paymentDate,
      receipt_number: receiptNumber,
      invoice_status: newStatus,
      notes,
    }),
  });

  if (auditErr) {
    return {
      success: false,
      message: `Payment recorded (${receiptNumber}), but audit logging failed: ${auditErr.message}`,
    };
  }

  revalidatePath('/owner/fees');
  revalidatePath('/student/fees');

  return {
    success: true,
    message: `Payment of ₨ ${normalizedAmount.toLocaleString()} recorded (${receiptNumber}). Invoice marked as ${newStatus}.`,
    data: {
      paymentId: payment.id,
      receiptNumber,
      amountPaid: newAmountPaid,
      status: newStatus,
    },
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
      batches: [],
    };
  }

  const supabase = createClient();

  // Fetch pending verification payments scoped to this academy
  const { data: pendingPaymentsRaw } = await supabase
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
    .order('created_at', { ascending: false });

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

  const pendingPayments = (pendingPaymentsRaw || []).map((pay: any) => {
    const inv = Array.isArray(pay.fee_invoices) ? pay.fee_invoices[0] : pay.fee_invoices;
    const stu = inv ? (Array.isArray(inv.students) ? inv.students[0] : inv.students) : null;
    return {
      ...pay,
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
  });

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
    batches: batches || [],
  };
}
