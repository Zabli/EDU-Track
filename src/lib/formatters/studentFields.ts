/**
 * Shared Pakistani mobile phone and B-Form / CNIC normalization, validation,
 * and display formatting helpers for Phase 3.1.
 */

export function normalizePakistaniMobile(input: string): string {
  const digits = input.replace(/\D/g, '');
  if (digits.startsWith('0092') && digits.length >= 12) {
    return '0' + digits.slice(4);
  }
  if (digits.startsWith('92') && digits.length === 12) {
    return '0' + digits.slice(2);
  }
  return digits;
}

export function isValidPakistaniMobile(input: string): boolean {
  const normalized = normalizePakistaniMobile(input);
  return /^03[0-9]{9}$/.test(normalized);
}

export function formatPakistaniMobileDisplay(input?: string | null): string {
  if (!input) return '';
  const normalized = normalizePakistaniMobile(input);
  if (/^03[0-9]{9}$/.test(normalized)) {
    return `${normalized.slice(0, 4)}-${normalized.slice(4)}`;
  }
  return input;
}

export function normalizeBformCnic(input: string): string {
  return input.replace(/\D/g, '');
}

export function isValidBformCnic(input: string): boolean {
  const digits = normalizeBformCnic(input);
  return /^[0-9]{13}$/.test(digits);
}

export function formatBformCnicDisplay(input?: string | null): string {
  if (!input) return '';
  const digits = normalizeBformCnic(input);
  if (digits.length === 13) {
    return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
  }
  return input;
}

export function maskBformCnicDisplay(input?: string | null): string {
  if (!input) return '';
  const digits = normalizeBformCnic(input);
  if (digits.length === 13) {
    return `${digits.slice(0, 5)}-*******-${digits.slice(12)}`;
  }
  return input;
}
