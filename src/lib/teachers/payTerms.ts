export type TeacherPayType =
  | 'per_lecture'
  | 'fixed_monthly'
  | 'per_student'
  | 'percent_of_batch_fee';

export interface TeacherPayTermRecord {
  id: string;
  teacher_id: string;
  pay_type: TeacherPayType;
  amount: number;
  effective_from: string;
  created_at: string;
}

const VALID_PAY_TYPES: ReadonlySet<string> = new Set([
  'per_lecture',
  'fixed_monthly',
  'per_student',
  'percent_of_batch_fee',
]);

export function getPayTypeLabel(payType: TeacherPayType | string): string {
  switch (payType) {
    case 'per_lecture':
      return 'Per lecture';
    case 'fixed_monthly':
      return 'Fixed monthly';
    case 'per_student':
      return 'Per student';
    case 'percent_of_batch_fee':
      return 'Percentage of batch fee';
    default:
      return String(payType);
  }
}

export function getFirstDayOfMonth(dateStr: string): string {
  return `${dateStr.slice(0, 7)}-01`;
}

export function validateTeacherPayTermInput(input: {
  payType: string;
  amount: number;
  effectiveFrom: string;
  todayDate: string;
}): { ok: true; payType: TeacherPayType; amount: number; effectiveFrom: string } | { ok: false; message: string } {
  if (!VALID_PAY_TYPES.has(input.payType)) {
    return { ok: false, message: 'Invalid pay type selected.' };
  }
  const payType = input.payType as TeacherPayType;

  if (!Number.isFinite(input.amount) || input.amount < 0) {
    return { ok: false, message: 'Amount cannot be negative.' };
  }

  if (payType === 'percent_of_batch_fee' && input.amount > 100) {
    return { ok: false, message: 'Percentage must be between 0 and 100.' };
  }

  const effectiveFrom = input.effectiveFrom.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom)) {
    return { ok: false, message: 'Valid Effective From date (YYYY-MM-DD) is required.' };
  }

  const minEffectiveDate = getFirstDayOfMonth(input.todayDate);
  if (effectiveFrom < minEffectiveDate) {
    return {
      ok: false,
      message: `Effective from date cannot be earlier than the first day of the current month (${minEffectiveDate}).`,
    };
  }

  return {
    ok: true,
    payType,
    amount: Number(input.amount.toFixed(2)),
    effectiveFrom,
  };
}

export function resolveTeacherPayTermState(
  terms: TeacherPayTermRecord[],
  todayDate: string
): {
  currentTerm: TeacherPayTermRecord | null;
  upcomingTerms: TeacherPayTermRecord[];
  history: TeacherPayTermRecord[];
} {
  const sorted = [...terms].sort((a, b) => {
    if (a.effective_from !== b.effective_from) {
      return b.effective_from.localeCompare(a.effective_from);
    }
    return b.created_at.localeCompare(a.created_at);
  });

  const currentTerm = sorted.find((t) => t.effective_from <= todayDate) || null;
  const upcomingTerms = sorted
    .filter((t) => t.effective_from > todayDate)
    .sort((a, b) => a.effective_from.localeCompare(b.effective_from));

  return {
    currentTerm,
    upcomingTerms,
    history: sorted,
  };
}

export function formatPayTermAmount(payType: TeacherPayType | string, amount: number): string {
  const num = Number(amount);
  if (payType === 'percent_of_batch_fee') {
    return `${Number.isInteger(num) ? num : num.toFixed(2)}%`;
  }
  return `PKR ${num.toLocaleString('en-PK')}`;
}

export function formatPayTermDate(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(dt);
}

export function formatPayTermSummary(term: TeacherPayTermRecord | null): string {
  if (!term) return 'No pay terms set';
  return `${getPayTypeLabel(term.pay_type)}, ${formatPayTermAmount(
    term.pay_type,
    term.amount
  )}, from ${formatPayTermDate(term.effective_from)}`;
}
