import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { resolveStudentClassDefaultFee, calculateStudentMonthlyFee } from '../../src/lib/fees/pricing.ts';
import {
  computeRemainingBalance,
  formatFeeRpcError,
  isInvoiceOverdue,
  isPaymentProofStoragePath,
  isSafeHttpsProofUrl,
  validateProofImageUrl,
} from '../../src/lib/fees/feeSafety.ts';
import {
  MAX_PAYMENT_PROOF_BYTES,
  validateImageUploadBytes,
} from '../../src/lib/utils/imageValidation.ts';

/**
 * Pure functions modeling Fees, Invoicing & Payment Proof Invariants
 */

function generateInvoicesForStudents({ user, academyId, billingMonth, dueDate, defaultAmount, students, existingInvoices = [] }) {
  if (!user || user.accountStatus !== 'active') {
    return { success: false, error: 'Authentication required' };
  }

  if (user.platformRole !== 'platform_admin' && (user.academyId !== academyId || user.role !== 'owner')) {
    return { success: false, error: 'REQUIRES_ACADEMY_OWNER' };
  }

  if (!billingMonth || !dueDate || defaultAmount <= 0) {
    return { success: false, error: 'Invalid invoice generation parameters' };
  }

  const generated = [...existingInvoices];
  let createdCount = 0;

  for (const s of students) {
    const existing = generated.find((i) => i.student_id === s.id && i.billing_month === billingMonth);
    if (!existing) {
      const amountDue = s.customFeePlan && s.customFeePlan > 0 ? s.customFeePlan : defaultAmount;
      generated.push({
        id: `inv-${Date.now()}-${generated.length}`,
        student_id: s.id,
        billing_month: billingMonth,
        amount_due: amountDue,
        amount_paid: 0,
        due_date: dueDate,
        status: 'unpaid',
      });
      createdCount++;
    }
  }

  return { success: true, invoices: generated, createdCount };
}

function submitPaymentProofRecord({ user, student, invoice, amount, method, transactionRef, proofImageUrl = null }) {
  if (!user || user.accountStatus !== 'active') {
    return { success: false, error: 'Authentication required' };
  }

  // Cross-student security check
  if (user.platformRole !== 'platform_admin' && user.role !== 'owner') {
    if (user.userId !== student.linked_user_id) {
      return { success: false, error: 'CROSS_STUDENT_ACCESS_DENIED' };
    }
  }

  if (!transactionRef || !transactionRef.trim()) {
    return { success: false, error: 'Transaction reference is required' };
  }

  if (amount <= 0) {
    return { success: false, error: 'Payment amount must be greater than zero' };
  }

  if (invoice.status === 'paid') {
    return { success: false, error: 'Invoice is already settled' };
  }

  const paymentRecord = {
    id: `pay-${Date.now()}`,
    invoice_id: invoice.id,
    student_id: student.id,
    amount,
    method,
    transaction_ref: transactionRef.trim(),
    proof_image_url: proofImageUrl,
    verification_status: 'pending', // MUST be pending
    created_at: new Date().toISOString(),
  };

  // INVARIANT: Invoice status transitions to 'pending_verification', NEVER 'paid' directly
  const updatedInvoice = {
    ...invoice,
    status: 'pending_verification',
  };

  return { success: true, payment: paymentRecord, invoice: updatedInvoice };
}

function processPrincipalPaymentVerification({ user, academyId, payment, invoice, decision, principalNotes = null }) {
  if (!user || user.accountStatus !== 'active') {
    return { success: false, error: 'Authentication required' };
  }

  if (user.platformRole !== 'platform_admin' && (user.academyId !== academyId || user.role !== 'owner')) {
    return { success: false, error: 'REQUIRES_ACADEMY_OWNER' };
  }

  if (payment.verification_status !== 'pending') {
    return { success: false, error: 'Payment has already been finalized' };
  }

  if (decision === 'verified') {
    const updatedPayment = {
      ...payment,
      verification_status: 'verified',
      verified_by: user.userId,
      verified_at: new Date().toISOString(),
      notes: principalNotes,
    };

    const newAmountPaid = Number(invoice.amount_paid) + Number(payment.amount);
    const newStatus = newAmountPaid >= Number(invoice.amount_due) ? 'paid' : 'partial';

    const updatedInvoice = {
      ...invoice,
      amount_paid: newAmountPaid,
      status: newStatus,
    };

    return { success: true, payment: updatedPayment, invoice: updatedInvoice };
  } else {
    // Rejected
    const updatedPayment = {
      ...payment,
      verification_status: 'failed',
      verified_by: user.userId,
      verified_at: new Date().toISOString(),
      notes: principalNotes || 'Rejected by principal',
    };

    // Revert status based on due date
    const isOverdue = new Date() > new Date(invoice.due_date);
    const updatedInvoice = {
      ...invoice,
      status: isOverdue ? 'overdue' : 'unpaid',
    };

    return { success: true, payment: updatedPayment, invoice: updatedInvoice };
  }
}

test('Fees, Invoicing & Payment Proof Verification Workflows', async (t) => {
  const ownerUser = {
    userId: 'usr-owner-1',
    role: 'owner',
    academyId: 'acad-karachi-1',
    accountStatus: 'active',
    platformRole: 'user',
  };

  const studentAhmed = {
    id: 'stu-ahmed-1',
    academy_id: 'acad-karachi-1',
    linked_user_id: 'usr-student-ahmed',
    name: 'Ahmed Khan',
    customFeePlan: 4500, // Custom rate
  };

  const studentBilal = {
    id: 'stu-bilal-2',
    academy_id: 'acad-karachi-1',
    linked_user_id: 'usr-student-bilal',
    name: 'Bilal Tariq',
    customFeePlan: null, // Uses default
  };

  await t.test('Owner can generate monthly invoices with custom fee plan overrides', () => {
    const res = generateInvoicesForStudents({
      user: ownerUser,
      academyId: 'acad-karachi-1',
      billingMonth: '2026-10',
      dueDate: '2026-10-10',
      defaultAmount: 3000,
      students: [studentAhmed, studentBilal],
    });

    assert.equal(res.success, true);
    assert.equal(res.createdCount, 2);

    const invAhmed = res.invoices.find((i) => i.student_id === studentAhmed.id);
    const invBilal = res.invoices.find((i) => i.student_id === studentBilal.id);

    assert.equal(invAhmed.amount_due, 4500); // Custom rate respected
    assert.equal(invBilal.amount_due, 3000); // Default rate applied
    assert.equal(invAhmed.status, 'unpaid');
  });

  await t.test('Duplicate monthly invoice generation is safely prevented', () => {
    const initialInvoices = [
      {
        id: 'inv-existing-1',
        student_id: studentAhmed.id,
        billing_month: '2026-10',
        amount_due: 4500,
        amount_paid: 0,
        due_date: '2026-10-10',
        status: 'unpaid',
      },
    ];

    const res = generateInvoicesForStudents({
      user: ownerUser,
      academyId: 'acad-karachi-1',
      billingMonth: '2026-10',
      dueDate: '2026-10-10',
      defaultAmount: 3000,
      students: [studentAhmed, studentBilal],
      existingInvoices: initialInvoices,
    });

    assert.equal(res.success, true);
    assert.equal(res.createdCount, 1); // Only Bilal created
    assert.equal(res.invoices.length, 2);
  });

  await t.test('Student submitting payment proof sets status to pending_verification (NEVER paid)', () => {
    const studentUser = {
      userId: 'usr-student-ahmed',
      role: 'student',
      accountStatus: 'active',
      platformRole: 'user',
    };

    const targetInvoice = {
      id: 'inv-101',
      student_id: studentAhmed.id,
      billing_month: '2026-10',
      amount_due: 4500,
      amount_paid: 0,
      due_date: '2026-10-10',
      status: 'unpaid',
    };

    const res = submitPaymentProofRecord({
      user: studentUser,
      student: studentAhmed,
      invoice: targetInvoice,
      amount: 4500,
      method: 'jazzcash',
      transactionRef: 'TID-9823412',
      proofImageUrl: 'https://cdn.edutrack.pk/slips/jazz-123.jpg',
    });

    assert.equal(res.success, true);
    assert.equal(res.payment.verification_status, 'pending');
    assert.equal(res.payment.transaction_ref, 'TID-9823412');

    // CRITICAL: Invoice status must be pending_verification, NOT paid!
    assert.equal(res.invoice.status, 'pending_verification');
    assert.notEqual(res.invoice.status, 'paid');
    assert.equal(res.invoice.amount_paid, 0); // Amount paid stays 0 until principal verifies
  });

  await t.test('Cross-student payment submission is blocked', () => {
    const maliciousUser = {
      userId: 'usr-student-bilal', // Bilal trying to submit on Ahmed's invoice
      role: 'student',
      accountStatus: 'active',
      platformRole: 'user',
    };

    const targetInvoice = {
      id: 'inv-101',
      student_id: studentAhmed.id,
      amount_due: 4500,
      amount_paid: 0,
      status: 'unpaid',
    };

    const res = submitPaymentProofRecord({
      user: maliciousUser,
      student: studentAhmed,
      invoice: targetInvoice,
      amount: 4500,
      method: 'easypaisa',
      transactionRef: 'TID-000',
    });

    assert.equal(res.success, false);
    assert.equal(res.error, 'CROSS_STUDENT_ACCESS_DENIED');
  });

  await t.test('Principal verification settles invoice and marks status as paid', () => {
    const pendingPayment = {
      id: 'pay-501',
      invoice_id: 'inv-101',
      student_id: studentAhmed.id,
      amount: 4500,
      verification_status: 'pending',
    };

    const pendingInvoice = {
      id: 'inv-101',
      student_id: studentAhmed.id,
      amount_due: 4500,
      amount_paid: 0,
      due_date: '2026-10-10',
      status: 'pending_verification',
    };

    const res = processPrincipalPaymentVerification({
      user: ownerUser,
      academyId: 'acad-karachi-1',
      payment: pendingPayment,
      invoice: pendingInvoice,
      decision: 'verified',
      principalNotes: 'JazzCash transaction confirmed on merchant terminal',
    });

    assert.equal(res.success, true);
    assert.equal(res.payment.verification_status, 'verified');
    assert.equal(res.payment.verified_by, ownerUser.userId);

    // Invoice is now officially paid
    assert.equal(res.invoice.status, 'paid');
    assert.equal(res.invoice.amount_paid, 4500);
  });

  await t.test('Principal rejection reverts invoice to unpaid or overdue', () => {
    const pendingPayment = {
      id: 'pay-502',
      invoice_id: 'inv-102',
      student_id: studentAhmed.id,
      amount: 4500,
      verification_status: 'pending',
    };

    const pendingInvoice = {
      id: 'inv-102',
      student_id: studentAhmed.id,
      amount_due: 4500,
      amount_paid: 0,
      due_date: '2099-12-31', // Future due date -> should revert to 'unpaid'
      status: 'pending_verification',
    };

    const res = processPrincipalPaymentVerification({
      user: ownerUser,
      academyId: 'acad-karachi-1',
      payment: pendingPayment,
      invoice: pendingInvoice,
      decision: 'rejected',
      principalNotes: 'Invalid transaction TID',
    });

    assert.equal(res.success, true);
    assert.equal(res.payment.verification_status, 'failed');
    assert.equal(res.invoice.status, 'unpaid');
    assert.equal(res.invoice.amount_paid, 0);
  });

  await t.test('Class default fee + student adjustment calculation and form fallback', () => {
    const batches = [
      { id: 'batch-10', class_name: 'Class 10', default_monthly_fee: 4500 },
      { id: 'batch-9', class_name: 'Class 9', default_monthly_fee: null },
    ];
    const links = [{ student_id: 'stu-1', batch_id: 'batch-10' }];

    // Class default + negative sibling discount
    const stu1 = { id: 'stu-1', class_name: 'Class 10', fee_adjustment: -500 };
    const default1 = resolveStudentClassDefaultFee(stu1, batches, links);
    assert.equal(default1, 4500);
    assert.equal(calculateStudentMonthlyFee(default1, stu1.fee_adjustment, 3000), 4000);

    // Class matched by class_name + positive extra lab surcharge
    const stu2 = { id: 'stu-2', class_name: 'class 10', fee_adjustment: 750 };
    const default2 = resolveStudentClassDefaultFee(stu2, batches, []);
    assert.equal(default2, 4500);
    assert.equal(calculateStudentMonthlyFee(default2, stu2.fee_adjustment, 3000), 5250);

    // Class without default fee falls back to typed form amount
    const stu3 = { id: 'stu-3', class_name: 'Class 9', fee_adjustment: null };
    const default3 = resolveStudentClassDefaultFee(stu3, batches, []);
    assert.equal(default3, null);
    assert.equal(calculateStudentMonthlyFee(default3, stu3.fee_adjustment, 3200), 3200);

    // Large negative adjustment clamps safely to 0
    assert.equal(calculateStudentMonthlyFee(1000, -1500, 3000), 0);
  });

  await t.test('Proof URL validation accepts only https:// URLs <= 500 chars', () => {
    assert.deepEqual(validateProofImageUrl(''), { ok: true, url: null });
    assert.deepEqual(validateProofImageUrl(null), { ok: true, url: null });

    const valid = 'https://example.com/receipts/123.png';
    assert.deepEqual(validateProofImageUrl(valid), { ok: true, url: valid });
    assert.equal(isSafeHttpsProofUrl(valid), true);

    assert.equal(validateProofImageUrl('http://example.com/receipt.png').ok, false);
    assert.equal(validateProofImageUrl('javascript:alert(1)').ok, false);
    assert.equal(validateProofImageUrl('data:image/png;base64,abc').ok, false);
    assert.equal(isSafeHttpsProofUrl('http://example.com/receipt.png'), false);
    assert.equal(isSafeHttpsProofUrl('javascript:alert(1)'), false);

    const tooLong = `https://example.com/${'a'.repeat(500)}`;
    assert.equal(validateProofImageUrl(tooLong).ok, false);
    assert.equal(isSafeHttpsProofUrl(tooLong), false);
  });

  await t.test('Friendly fee RPC error mapping and overdue check (including partial invoices)', () => {
    assert.match(formatFeeRpcError('This invoice is already fully paid.'), /already been fully paid/i);
    assert.match(formatFeeRpcError('Payment amount (5000) exceeds remaining balance (2000).'), /cannot exceed the remaining balance/i);
    assert.match(formatFeeRpcError('Payment has already been marked verified.'), /already been reviewed/i);
    assert.match(formatFeeRpcError('Forbidden: only the academy owner can verify payment proofs.'), /do not have permission/i);
    assert.match(formatFeeRpcError('Idempotency key conflict: key belongs to another user or invoice.'), /another user or invoice/i);

    assert.equal(isInvoiceOverdue('partial', '2026-12-10', '2026-12-19'), true);
    assert.equal(isInvoiceOverdue('unpaid', '2026-12-10', '2026-12-19'), true);
    assert.equal(isInvoiceOverdue('paid', '2026-12-10', '2026-12-19'), false);
    assert.equal(isInvoiceOverdue('partial', '2026-12-19', '2026-12-19'), false);
  });

  await t.test('Fee server actions use 026 RPCs with zero direct payments or fee_invoices updates', () => {
    const feeActions = fs.readFileSync(
      path.join(process.cwd(), 'src', 'lib', 'fees', 'actions.ts'),
      'utf8'
    );
    assert.ok(feeActions.includes(".rpc('record_manual_payment'"));
    assert.ok(feeActions.includes(".rpc('submit_payment_proof'"));
    assert.ok(feeActions.includes(".rpc('verify_payment_proof'"));
    assert.ok(feeActions.includes(".rpc('reverse_payment'"));

    assert.equal(/\.from\(['"]payments['"]\)\s*\.\s*(insert|update|upsert|delete)\s*\(/.test(feeActions), false);
    assert.equal(/\.from\(['"]fee_invoices['"]\)\s*\.\s*(update|delete)\s*\(/.test(feeActions), false);

    const teacherActions = fs.readFileSync(
      path.join(process.cwd(), 'src', 'lib', 'teachers', 'actions.ts'),
      'utf8'
    );
    assert.equal(teacherActions.includes("status === 'pending_verification'"), false);
  });

  await t.test('computeRemainingBalance subtracts paid from due and clamps at 0', () => {
    assert.equal(computeRemainingBalance(5000, 2000), 3000);
    assert.equal(computeRemainingBalance(5000, 5000), 0);
    assert.equal(computeRemainingBalance(5000, 6000), 0);
    assert.equal(computeRemainingBalance(5000, null), 5000);
  });

  await t.test('validateImageUploadBytes accepts real PNG/JPG/WebP <= 4 MB and rejects PDF, SVG, fake .exe, and > 4 MB', () => {
    const realPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const realJpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const realWebp = Buffer.from('RIFF\x00\x00\x00\x00WEBPVP8 ', 'latin1');

    assert.equal(
      validateImageUploadBytes({ size: realPng.length, declaredMime: 'image/png', buffer: realPng, maxBytes: MAX_PAYMENT_PROOF_BYTES }).ok,
      true
    );
    assert.equal(
      validateImageUploadBytes({ size: realJpg.length, declaredMime: 'image/jpeg', buffer: realJpg, maxBytes: MAX_PAYMENT_PROOF_BYTES }).ok,
      true
    );
    assert.equal(
      validateImageUploadBytes({ size: realWebp.length, declaredMime: 'image/webp', buffer: realWebp, maxBytes: MAX_PAYMENT_PROOF_BYTES }).ok,
      true
    );

    // PDF rejected
    const fakePdf = Buffer.from('%PDF-1.7 fake content');
    assert.equal(
      validateImageUploadBytes({ size: fakePdf.length, declaredMime: 'application/pdf', buffer: fakePdf, maxBytes: MAX_PAYMENT_PROOF_BYTES }).ok,
      false
    );

    // Renamed .exe pretending to be PNG rejected by magic bytes
    const fakeExe = Buffer.from('MZ\x90\x00\x03\x00\x00\x00fake-executable', 'latin1');
    assert.equal(
      validateImageUploadBytes({ size: fakeExe.length, declaredMime: 'image/png', buffer: fakeExe, maxBytes: MAX_PAYMENT_PROOF_BYTES }).ok,
      false
    );

    // SVG rejected
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    assert.equal(
      validateImageUploadBytes({ size: svg.length, declaredMime: 'image/png', buffer: svg, maxBytes: MAX_PAYMENT_PROOF_BYTES }).ok,
      false
    );

    // Over 4 MB rejected
    assert.equal(
      validateImageUploadBytes({
        size: MAX_PAYMENT_PROOF_BYTES + 1,
        declaredMime: 'image/png',
        buffer: realPng,
        maxBytes: MAX_PAYMENT_PROOF_BYTES,
      }).ok,
      false
    );
  });

  await t.test('isPaymentProofStoragePath enforces exact academy/student/uuid.ext format and ownership', () => {
    const acad = '11111111-1111-1111-1111-111111111111';
    const otherAcad = '22222222-2222-2222-2222-222222222222';
    const stu = '33333333-3333-3333-3333-333333333333';
    const fileUuid = '44444444-4444-4444-4444-444444444444';
    const validPath = `${acad}/${stu}/${fileUuid}.jpg`;

    assert.equal(isPaymentProofStoragePath(validPath, acad, stu), true);
    assert.equal(isPaymentProofStoragePath(validPath, otherAcad, stu), false);
    assert.equal(isPaymentProofStoragePath(`${acad}/${stu}/../${fileUuid}.jpg`, acad, stu), false);
    assert.equal(isPaymentProofStoragePath(`${acad}/${stu}/${fileUuid}.pdf`, acad, stu), false);
    assert.equal(isPaymentProofStoragePath(`${acad}/${fileUuid}.png`, acad, stu), false);

    assert.match(formatFeeRpcError('Uploaded proof file not found.'), /could not be found/i);
  });

  await t.test('submitPaymentProof uses session upload, no base64 fallback, orphan cleanup, and 300s signed URLs', () => {
    const feeActions = fs.readFileSync(
      path.join(process.cwd(), 'src', 'lib', 'fees', 'actions.ts'),
      'utf8'
    );
    assert.ok(feeActions.includes('supabase.storage'), 'upload must use student session client');
    assert.equal(feeActions.includes('base64'), false, 'must never fall back to base64');
    assert.equal(feeActions.includes('getPublicUrl'), false, 'must never use public URLs for proofs');
    assert.ok(feeActions.includes('cleanupUploadedProofFile'), 'must clean up orphan uploads');
    assert.ok(feeActions.includes('createSignedUrl'), 'must create signed URLs server-side');
  });
});
