export const GENERIC_CLAIM_MISMATCH_MESSAGE =
  'If these details match an eligible student record, your registration will proceed or be queued for academy review.';

export interface ClaimCandidateStudent {
  id: string;
  name: string;
  parent_phone: string | null;
  email: string | null;
  is_verified: boolean;
  status: string;
  linked_user_id: string | null;
}

export function normalizeAcademyCode(code: string): string {
  return code.trim().toUpperCase();
}

export function normalizeStudentName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function normalizeGuardianPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('0092') && digits.length >= 12) {
    return '0' + digits.slice(4);
  }
  if (digits.startsWith('92') && digits.length === 12) {
    return '0' + digits.slice(2);
  }
  return digits;
}

/**
 * Matches an active student record by full name and guardian phone number,
 * ignoring case, extra spaces, and common Pakistani phone formatting differences.
 */
export function findMatchingStudentRecord<T extends ClaimCandidateStudent>(
  students: T[],
  fullName: string,
  guardianPhone: string
): T | null {
  const targetName = normalizeStudentName(fullName);
  const targetPhone = normalizeGuardianPhone(guardianPhone);

  if (!targetName || targetPhone.length < 7) {
    return null;
  }

  const matches = students.filter(
    (s) =>
      s.status === 'active' &&
      normalizeStudentName(s.name || '') === targetName &&
      normalizeGuardianPhone(s.parent_phone || '') === targetPhone
  );

  if (matches.length === 0) {
    return null;
  }

  // Prefer an unlinked student record if duplicates exist
  return matches.find((s) => !s.linked_user_id) || matches[0];
}

interface RateLimitBucket {
  timestamps: number[];
}

const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_MAX_ATTEMPTS = 5;
const claimAttemptStore = new Map<string, RateLimitBucket>();

/**
 * Sliding-window rate limiter for repeated student claim attempts.
 */
export function checkAndRecordClaimAttempt(
  key: string,
  nowMs = Date.now(),
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  windowMs = DEFAULT_WINDOW_MS,
  store: Map<string, RateLimitBucket> = claimAttemptStore
): { allowed: boolean; retryAfterSeconds?: number } {
  // Prune expired buckets opportunistically
  store.forEach((bucket, bucketKey) => {
    const recent = bucket.timestamps.filter((ts) => nowMs - ts < windowMs);
    if (recent.length === 0) {
      store.delete(bucketKey);
    } else if (recent.length !== bucket.timestamps.length) {
      bucket.timestamps = recent;
    }
  });

  const existing = store.get(key);
  const recentTimestamps = existing
    ? existing.timestamps.filter((ts) => nowMs - ts < windowMs)
    : [];

  if (recentTimestamps.length >= maxAttempts) {
    const oldest = recentTimestamps[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
    return { allowed: false, retryAfterSeconds };
  }

  recentTimestamps.push(nowMs);
  store.set(key, { timestamps: recentTimestamps });
  return { allowed: true };
}
