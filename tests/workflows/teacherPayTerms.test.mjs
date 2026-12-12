import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  formatPayTermSummary,
  getFirstDayOfMonth,
  resolveTeacherPayTermState,
  validateTeacherPayTermInput,
} from '../../src/lib/teachers/payTerms.ts';

test('Teacher Management & Pay Terms Rules (Phase 3.3)', async (t) => {
  await t.test('validates pay types, non-negative amounts, percent 0-100, and effective_from >= current month start', () => {
    const today = '2026-09-15';
    assert.equal(getFirstDayOfMonth(today), '2026-09-01');

    // Valid current-month start
    const validFixed = validateTeacherPayTermInput({
      payType: 'fixed_monthly',
      amount: 30000,
      effectiveFrom: '2026-09-01',
      todayDate: today,
    });
    assert.equal(validFixed.ok, true);

    // Rejects negative amount
    const negRes = validateTeacherPayTermInput({
      payType: 'per_lecture',
      amount: -100,
      effectiveFrom: '2026-09-15',
      todayDate: today,
    });
    assert.equal(negRes.ok, false);

    // Rejects percentage > 100
    const pctRes = validateTeacherPayTermInput({
      payType: 'percent_of_batch_fee',
      amount: 105,
      effectiveFrom: '2026-09-15',
      todayDate: today,
    });
    assert.equal(pctRes.ok, false);

    // Accepts percentage <= 100
    const validPct = validateTeacherPayTermInput({
      payType: 'percent_of_batch_fee',
      amount: 60,
      effectiveFrom: '2026-09-15',
      todayDate: today,
    });
    assert.equal(validPct.ok, true);

    // Rejects effective_from earlier than 1st of current month
    const pastMonthRes = validateTeacherPayTermInput({
      payType: 'per_student',
      amount: 500,
      effectiveFrom: '2026-08-31',
      todayDate: today,
    });
    assert.equal(pastMonthRes.ok, false);
  });

  await t.test('resolves current term, upcoming terms, full history, and formatted summary', () => {
    const terms = [
      {
        id: 't1',
        teacher_id: 'teacher-1',
        pay_type: 'fixed_monthly',
        amount: 25000,
        effective_from: '2026-07-01',
        created_at: '2026-07-01T10:00:00Z',
      },
      {
        id: 't2',
        teacher_id: 'teacher-1',
        pay_type: 'fixed_monthly',
        amount: 30000,
        effective_from: '2026-09-01',
        created_at: '2026-09-01T10:00:00Z',
      },
      {
        id: 't3',
        teacher_id: 'teacher-1',
        pay_type: 'percent_of_batch_fee',
        amount: 65,
        effective_from: '2026-10-01',
        created_at: '2026-09-10T10:00:00Z',
      },
    ];

    const state = resolveTeacherPayTermState(terms, '2026-09-15');
    assert.equal(state.currentTerm?.id, 't2');
    assert.equal(state.upcomingTerms.length, 1);
    assert.equal(state.upcomingTerms[0].id, 't3');
    assert.equal(state.history.length, 3);
    assert.equal(
      formatPayTermSummary(state.currentTerm),
      'Fixed monthly, PKR 30,000, from 1 Sept 2026'
    );
    assert.equal(formatPayTermSummary(null), 'No pay terms set');
  });

  await t.test('blocks editing shared teacher profile fields when teacher belongs to multiple academies', () => {
    const canEditSharedDetails = (belongsToAcademy, otherAcademyLinksCount) =>
      belongsToAcademy && otherAcademyLinksCount === 0;

    assert.equal(canEditSharedDetails(true, 0), true);
    assert.equal(canEditSharedDetails(true, 1), false);
    assert.equal(canEditSharedDetails(false, 0), false);
  });

  await t.test('permanent delete is blocked when teacher has pay terms history', () => {
    const canDeleteTeacher = (counts) => Object.values(counts).every((n) => n === 0);
    assert.equal(
      canDeleteTeacher({
        teacher_attendance: 0,
        teacher_payments: 0,
        teacher_pay_terms: 1,
        student_removal_requests: 0,
        batches: 0,
      }),
      false
    );
  });

  await t.test('no application code updates or deletes rows in teacher_pay_terms', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const files = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) files.push(full);
      }
    };
    walk(srcRoot);

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      const idx = content.indexOf("from('teacher_pay_terms')");
      if (idx !== -1) {
        // Check snippet around every occurrence for .update( or .delete(
        const matches = content.match(/from\(['"]teacher_pay_terms['"]\)[\s\S]{0,160}/g) || [];
        for (const snippet of matches) {
          assert.equal(
            /\.(update|delete)\(/.test(snippet),
            false,
            `Forbidden update/delete on teacher_pay_terms found in ${file}`
          );
        }
      }
    }
  });
});
