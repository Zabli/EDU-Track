import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeFeeToPinOnBatchFeeSave,
  isTeacherActiveInAcademyRecords,
  parseBatchFormInput,
  shouldRecordTeacherHistory,
} from '../../src/lib/batches/batchHelpers.ts';
import {
  decideEnrollFeePlan,
  decideMoveFeePlan,
} from '../../src/lib/fees/feePinning.ts';
import {
  calculateStudentMonthlyFee,
  resolveStudentInvoiceBaseFee,
} from '../../src/lib/fees/pricing.ts';
import { assertAcademyAccess } from '../../src/lib/auth/rbac.ts';

test('Batch Management & Fee Pinning Rules (Phase 3.4)', async (t) => {
  await t.test('setting a batch fee for the first time and then changing it does not change existing students next invoice', () => {
    const academyId = 'acad-1';
    const batch = { id: 'batch-1', class_name: 'Class 10', default_monthly_fee: null };
    const existingStudent = { id: 'stu-1', class_name: 'Class 10', fee_adjustment: 0 };
    const batchLinks = [{ student_id: 'stu-1', batch_id: 'batch-1' }];
    const activeFeePlans = [];

    // Step 1: First time setting fee from null -> 5000
    const pinFirstTime = computeFeeToPinOnBatchFeeSave(batch.default_monthly_fee, 5000);
    assert.equal(pinFirstTime, 5000);
    activeFeePlans.push({
      student_id: 'stu-1',
      batch_id: 'batch-1',
      amount: pinFirstTime,
      is_manual: false,
    });
    batch.default_monthly_fee = 5000;

    // Next invoice for existingStudent is 5000
    const baseAfterFirstSet = resolveStudentInvoiceBaseFee(
      existingStudent,
      activeFeePlans,
      [batch],
      batchLinks
    );
    assert.equal(calculateStudentMonthlyFee(baseAfterFirstSet, existingStudent.fee_adjustment, 0), 5000);

    // Step 2: Change batch fee from 5000 -> 6500
    // Existing student already has an active fee_plans row (5000), so it is untouched.
    const pinOnChange = computeFeeToPinOnBatchFeeSave(batch.default_monthly_fee, 6500);
    assert.equal(pinOnChange, 5000);
    batch.default_monthly_fee = 6500;

    const baseAfterChange = resolveStudentInvoiceBaseFee(
      existingStudent,
      activeFeePlans,
      [batch],
      batchLinks
    );
    assert.equal(baseAfterChange, 5000);
    assert.equal(calculateStudentMonthlyFee(baseAfterChange, existingStudent.fee_adjustment, 0), 5000);

    // Unpinned existing student in the batch when fee changes 5000 -> 6500 gets pinned to OLD fee (5000)
    assert.equal(computeFeeToPinOnBatchFeeSave(5000, 6500), 5000);
    assert.equal(academyId, 'acad-1');
  });

  await t.test('a newly enrolled student gets the new batch fee', () => {
    const batchNewFee = 6500;
    const enrollDecision = decideEnrollFeePlan(null, batchNewFee);
    assert.deepEqual(enrollDecision, { action: 'insert', amount: 6500 });

    const newStudent = { id: 'stu-new', class_name: 'Class 10', fee_adjustment: 500 };
    const baseFee = resolveStudentInvoiceBaseFee(
      newStudent,
      [{ student_id: 'stu-new', batch_id: 'batch-1', amount: enrollDecision.amount, is_manual: false }],
      [{ id: 'batch-1', class_name: 'Class 10', default_monthly_fee: 6500 }],
      [{ student_id: 'stu-new', batch_id: 'batch-1' }]
    );
    assert.equal(baseFee, 6500);
    assert.equal(calculateStudentMonthlyFee(baseFee, newStudent.fee_adjustment, 0), 7000);

    // If student already has an active plan, enroll leaves it untouched
    const existingPlanDecision = decideEnrollFeePlan(
      { id: 'fp-1', student_id: 'stu-new', amount: 4500, is_manual: false },
      6500
    );
    assert.deepEqual(existingPlanDecision, { action: 'skip' });
  });

  await t.test('moving a student updates auto-pinned fee and preserves manual fee', () => {
    // Auto-pinned plan (is_manual = false) is deactivated and replaced with new batch fee
    const autoMove = decideMoveFeePlan(
      { id: 'fp-auto', student_id: 'stu-1', batch_id: 'batch-1', amount: 5000, is_manual: false },
      7200
    );
    assert.deepEqual(autoMove, { deactivatePlanId: 'fp-auto', insertAmount: 7200 });

    // Moving to a batch with 0/null fee deactivates auto plan without inserting a 0-amount plan
    const autoMoveToFree = decideMoveFeePlan(
      { id: 'fp-auto', student_id: 'stu-1', batch_id: 'batch-1', amount: 5000, is_manual: false },
      0
    );
    assert.deepEqual(autoMoveToFree, { deactivatePlanId: 'fp-auto' });

    // Manual plan (is_manual = true) stays untouched
    const manualMove = decideMoveFeePlan(
      { id: 'fp-manual', student_id: 'stu-2', batch_id: 'batch-1', amount: 3000, is_manual: true },
      7200
    );
    assert.deepEqual(manualMove, {});
  });

  await t.test('teacher history records on change or removal to null, and no-ops when unchanged', () => {
    assert.equal(shouldRecordTeacherHistory(null, 'teacher-1'), true);
    assert.equal(shouldRecordTeacherHistory('teacher-1', 'teacher-2'), true);
    assert.equal(shouldRecordTeacherHistory('teacher-1', null), true);
    assert.equal(shouldRecordTeacherHistory('teacher-1', ''), true);

    // Unchanged cases must not insert history
    assert.equal(shouldRecordTeacherHistory('teacher-1', 'teacher-1'), false);
    assert.equal(shouldRecordTeacherHistory(null, null), false);
    assert.equal(shouldRecordTeacherHistory(null, ''), false);
  });

  await t.test('archived or inactive or cross-academy teacher is rejected', () => {
    const memberships = [
      { academy_id: 'acad-1', user_id: 't-active', role: 'teacher', status: 'active' },
      { academy_id: 'acad-1', user_id: 't-archived-mem', role: 'teacher', status: 'suspended' },
      { academy_id: 'acad-2', user_id: 't-other-acad', role: 'teacher', status: 'active' },
    ];
    const profiles = [
      { id: 't-active', academy_id: 'acad-1', role: 'teacher', account_status: 'active', name: 'Ali' },
      { id: 't-archived-mem', academy_id: 'acad-1', role: 'teacher', account_status: 'active', name: 'Bilal' },
      { id: 't-archived-prof', academy_id: 'acad-1', role: 'teacher', account_status: 'suspended', name: 'Sara' },
      { id: 't-other-acad', academy_id: 'acad-2', role: 'teacher', account_status: 'active', name: 'Zain' },
    ];

    assert.deepEqual(
      isTeacherActiveInAcademyRecords('acad-1', 't-active', memberships, profiles),
      { active: true, teacherName: 'Ali' }
    );
    assert.deepEqual(
      isTeacherActiveInAcademyRecords('acad-1', 't-archived-mem', memberships, profiles),
      { active: false, teacherName: null }
    );
    assert.deepEqual(
      isTeacherActiveInAcademyRecords('acad-1', 't-archived-prof', memberships, profiles),
      { active: false, teacherName: null }
    );
    assert.deepEqual(
      isTeacherActiveInAcademyRecords('acad-1', 't-other-acad', memberships, profiles),
      { active: false, teacherName: null }
    );
  });

  await t.test('non-owner is rejected from managing another academy or acting as owner', () => {
    assert.throws(
      () =>
        assertAcademyAccess(
          {
            userId: 't-1',
            email: 't@example.com',
            fullName: 'Teacher',
            role: 'teacher',
            platformRole: 'user',
            academyId: 'acad-1',
            accountStatus: 'active',
            academyStatus: 'active',
            mustChangePassword: false,
          },
          'acad-1'
        ),
      /AuthorizationError|Academy Owner permissions required/
    );

    assert.throws(
      () =>
        assertAcademyAccess(
          {
            userId: 'o-1',
            email: 'o@example.com',
            fullName: 'Owner 1',
            role: 'owner',
            platformRole: 'user',
            academyId: 'acad-1',
            accountStatus: 'active',
            academyStatus: 'active',
            mustChangePassword: false,
          },
          'acad-2'
        ),
      /AuthorizationError|Access Denied/
    );
  });

  await t.test('parseBatchFormInput requires name, className, and subject and validates non-negative fee', () => {
    const bad = new FormData();
    bad.set('name', 'Batch A');
    bad.set('className', '');
    bad.set('subject', 'Math');
    assert.equal(parseBatchFormInput(bad).ok, false);

    const good = new FormData();
    good.set('name', 'Batch A');
    good.set('className', 'Class 10');
    good.set('subject', 'Math');
    good.set('schedule', 'Mon-Thu 4 PM');
    good.set('defaultMonthlyFee', '4500');
    const parsed = parseBatchFormInput(good);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.data?.defaultMonthlyFee, 4500);
  });

  await t.test('deleteAcademyAction cleans up batch_teacher_history and fee_plans before deleting batches/academies', () => {
    const actionsFile = fs.readFileSync(
      path.join(process.cwd(), 'src', 'lib', 'academies', 'actions.ts'),
      'utf8'
    );
    const tablesStart = actionsFile.indexOf('const academyTables = [');
    assert.ok(tablesStart > 0, 'academyTables must exist in deleteAcademyAction');
    const tablesBlock = actionsFile.slice(tablesStart, tablesStart + 400);
    const histIdx = tablesBlock.indexOf("'batch_teacher_history'");
    const batchesIdx = tablesBlock.indexOf("'batches'");
    const fpIdx = actionsFile.indexOf(".from('fee_plans').delete()");
    assert.ok(histIdx > 0, 'batch_teacher_history must be deleted in deleteAcademyAction');
    assert.ok(batchesIdx > histIdx, 'batch_teacher_history must be deleted before batches');
    assert.ok(fpIdx > 0, 'fee_plans must be deleted in deleteAcademyAction');
  });
});
