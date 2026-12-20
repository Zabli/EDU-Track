export const MAX_PROOF_URL_LENGTH = 500;

/**
 * Validates an optional payment proof URL on the server:
 * - Empty / null is allowed.
 * - Non-empty must be at most 500 characters, start with https://, and parse as a valid HTTPS URL.
 */
export function validateProofImageUrl(
  rawUrl: string | null | undefined
): { ok: true; url: string | null } | { ok: false; message: string } {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { ok: true, url: null };
  }

  if (trimmed.length > MAX_PROOF_URL_LENGTH) {
    return {
      ok: false,
      message: `Receipt screenshot URL must be at most ${MAX_PROOF_URL_LENGTH} characters.`,
    };
  }

  if (!trimmed.startsWith('https://')) {
    return {
      ok: false,
      message: 'Receipt screenshot URL must start with https://.',
    };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return {
        ok: false,
        message: 'Receipt screenshot URL must use https://.',
      };
    }
    return { ok: true, url: trimmed };
  } catch {
    return {
      ok: false,
      message: 'Please enter a valid https:// receipt screenshot URL.',
    };
  }
}

/**
 * Client/render guard: only render external proof links that start with https://.
 */
export function isSafeHttpsProofUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  const trimmed = url.trim();
  return trimmed.startsWith('https://') && trimmed.length <= MAX_PROOF_URL_LENGTH;
}

/**
 * Maps PostgreSQL / Supabase RPC error messages into friendly user-facing messages.
 */
export function formatFeeRpcError(rawMessage: string | null | undefined): string {
  const msg = (rawMessage || '').trim();
  const lower = msg.toLowerCase();

  if (lower.includes('already fully paid')) {
    return 'This invoice has already been fully paid.';
  }
  if (lower.includes('exceeds remaining balance')) {
    return 'The payment amount cannot exceed the remaining balance owed on this invoice.';
  }
  if (lower.includes('already been marked')) {
    return 'This payment proof has already been reviewed and cannot be changed.';
  }
  if (lower.includes('idempotency key conflict')) {
    return 'This submission token belongs to another user or invoice. Please reopen the form and try again.';
  }
  if (lower.includes('already_recorded') || lower.includes('duplicate key value')) {
    return 'This payment was already recorded. No duplicate entry was created.';
  }
  if (lower.includes('forbidden')) {
    return 'You do not have permission to perform this fee action.';
  }
  if (lower.includes('unauthorized')) {
    return 'Please sign in with an active account to continue.';
  }
  if (lower.includes('only verified payment entries can be reversed')) {
    return 'Only verified payments can be reversed.';
  }
  if (lower.includes('reversal reason is required')) {
    return 'Please enter a clear reason for reversing this payment.';
  }
  if (lower.includes('transaction reference and idempotency key are required')) {
    return 'Transaction reference and form token are required. Please reopen the form and try again.';
  }

  return msg || 'Unable to complete this fee operation. Please try again.';
}

/**
 * Returns true when an unpaid/partial invoice is past its due date in Asia/Karachi time.
 */
export function isInvoiceOverdue(
  status: string,
  dueDate: string | null | undefined,
  karachiToday: string
): boolean {
  if (!dueDate || status === 'paid') return false;
  return dueDate < karachiToday;
}

/**
 * Computes remaining invoice balance (amount_due - amount_paid, clamped >= 0).
 */
export function computeRemainingBalance(
  amountDue: number | string | null | undefined,
  amountPaid: number | string | null | undefined
): number {
  const due = Number(amountDue || 0);
  const paid = Number(amountPaid || 0);
  return Number(Math.max(0, due - paid).toFixed(2));
}
