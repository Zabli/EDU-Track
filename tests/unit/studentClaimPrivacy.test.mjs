import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GENERIC_CLAIM_MISMATCH_MESSAGE,
  checkAndRecordClaimAttempt,
  findMatchingStudentRecord,
  normalizeAcademyCode,
  normalizeGuardianPhone,
  normalizeStudentName,
} from '../../src/lib/auth/studentClaim.ts';
import {
  formatBformCnicDisplay,
  formatPakistaniMobileDisplay,
  isValidBformCnic,
  isValidPakistaniMobile,
  normalizeBformCnic,
  normalizePakistaniMobile,
} from '../../src/lib/formatters/studentFields.ts';

function mockProcessStudentClaimLookup(academyCode, studentName, guardianPhone, existingRecords) {
  const academy = existingRecords.academies[normalizeAcademyCode(academyCode)];
  if (!academy || academy.status !== 'active') {
    return { success: false, message: GENERIC_CLAIM_MISMATCH_MESSAGE };
  }

  const academyStudents = existingRecords.students.filter((s) => s.academy_id === academy.id);
  const student = findMatchingStudentRecord(academyStudents, studentName, guardianPhone);

  if (!student) {
    return { success: false, message: GENERIC_CLAIM_MISMATCH_MESSAGE };
  }

  return { success: true, studentId: student.id, studentName: student.name };
}

test('Student Claim & Recovery Privacy Invariants', async (t) => {
  const existingRecords = {
    academies: {
      'BTA-7K4M9Q': { id: 'acad-1', name: 'Bright Star Academy', status: 'active' },
      'SUS-111111': { id: 'acad-2', name: 'Suspended Academy', status: 'suspended' },
    },
    students: [
      {
        id: 's-1',
        academy_id: 'acad-1',
        name: 'Ali Ahmed',
        parent_phone: '0300-1234567',
        email: 'ali@example.com',
        is_verified: false,
        status: 'active',
        linked_user_id: null,
      },
    ],
  };

  await t.test('returns identical generic privacy response for non-existent academy code', () => {
    const res = mockProcessStudentClaimLookup('NON-EXISTENT', 'Ali Ahmed', '03001234567', existingRecords);
    assert.equal(res.success, false);
    assert.equal(res.message, GENERIC_CLAIM_MISMATCH_MESSAGE);
  });

  await t.test('returns identical generic privacy response for non-matching name or guardian phone', () => {
    const res = mockProcessStudentClaimLookup('BTA-7K4M9Q', 'Ali Ahmed', '03999999999', existingRecords);
    assert.equal(res.success, false);
    assert.equal(res.message, GENERIC_CLAIM_MISMATCH_MESSAGE);
  });

  await t.test('returns identical generic privacy response for suspended academy', () => {
    const res = mockProcessStudentClaimLookup('SUS-111111', 'Ali Ahmed', '03001234567', existingRecords);
    assert.equal(res.success, false);
    assert.equal(res.message, GENERIC_CLAIM_MISMATCH_MESSAGE);
  });

  await t.test('matches ignoring case, extra spaces, and phone punctuation or +92 prefix', () => {
    assert.equal(normalizeStudentName('  aLI   aHMED '), 'ali ahmed');
    assert.equal(normalizeGuardianPhone('+92 300 123-4567'), '03001234567');

    const res = mockProcessStudentClaimLookup(
      ' bta-7k4m9q ',
      '  ali   AHMED ',
      '+92 300 123 4567',
      existingRecords
    );
    assert.equal(res.success, true);
    assert.equal(res.studentId, 's-1');
  });

  await t.test('rate limiter blocks repeated attempts after limit is reached', () => {
    const store = new Map();
    const now = 1_000_000;
    for (let i = 0; i < 5; i++) {
      assert.equal(checkAndRecordClaimAttempt('1.2.3.4:BTA-7K4M9Q', now + i * 1000, 5, 900_000, store).allowed, true);
    }
    const blocked = checkAndRecordClaimAttempt('1.2.3.4:BTA-7K4M9Q', now + 6000, 5, 900_000, store);
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSeconds && blocked.retryAfterSeconds > 0);
  });

  await t.test('matches digits-only and legacy formatted guardian phones consistently', () => {
    assert.equal(isValidPakistaniMobile('0300-1234567'), true);
    assert.equal(isValidPakistaniMobile('+92 300 1234567'), true);
    assert.equal(isValidPakistaniMobile('03001234567'), true);
    assert.equal(isValidPakistaniMobile('021-1234567'), false);
    assert.equal(normalizePakistaniMobile('0300-1234567'), '03001234567');
    assert.equal(formatPakistaniMobileDisplay('03001234567'), '0300-1234567');

    assert.equal(isValidBformCnic('42101-1234567-1'), true);
    assert.equal(normalizeBformCnic('42101-1234567-1'), '4210112345671');
    assert.equal(formatBformCnicDisplay('4210112345671'), '42101-1234567-1');

    const mixedFormatRecords = {
      academies: {
        'BTA-7K4M9Q': { id: 'acad-1', name: 'Bright Star Academy', status: 'active' },
      },
      students: [
        {
          id: 's-digits',
          academy_id: 'acad-1',
          name: 'Sara Khan',
          parent_phone: '03219876543',
          email: null,
          is_verified: false,
          status: 'active',
          linked_user_id: null,
        },
        {
          id: 's-legacy-plus92',
          academy_id: 'acad-1',
          name: 'Bilal Tariq',
          parent_phone: '+92 333-1122334',
          email: null,
          is_verified: false,
          status: 'active',
          linked_user_id: null,
        },
      ],
    };

    const match1 = mockProcessStudentClaimLookup('BTA-7K4M9Q', 'Sara Khan', '0321-9876543', mixedFormatRecords);
    assert.equal(match1.success, true);
    assert.equal(match1.studentId, 's-digits');

    const match2 = mockProcessStudentClaimLookup('BTA-7K4M9Q', 'Bilal Tariq', '03331122334', mixedFormatRecords);
    assert.equal(match2.success, true);
    assert.equal(match2.studentId, 's-legacy-plus92');
  });
});
