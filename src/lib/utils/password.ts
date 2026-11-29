import crypto from 'crypto';

const UPPERCASE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LOWERCASE_CHARS = 'abcdefghijklmnopqrstuvwxyz';
const DIGIT_CHARS = '0123456789';
const SYMBOL_CHARS = '!@#$%^&*()-_=+';
const ALL_PASSWORD_CHARS = UPPERCASE_CHARS + LOWERCASE_CHARS + DIGIT_CHARS + SYMBOL_CHARS;

function pickRandomChar(charset: string): string {
  return charset[crypto.randomInt(0, charset.length)];
}

/**
 * Generates a cryptographically secure random password using Node's crypto module.
 * Guarantees at least `minLength` characters (minimum 12) and at least one
 * uppercase letter, lowercase letter, digit, and symbol, shuffled with Fisher-Yates.
 */
export function generateSecureTempPassword(length = 14): string {
  const targetLength = Math.max(12, length);
  const chars: string[] = [
    pickRandomChar(UPPERCASE_CHARS),
    pickRandomChar(LOWERCASE_CHARS),
    pickRandomChar(DIGIT_CHARS),
    pickRandomChar(SYMBOL_CHARS),
  ];

  while (chars.length < targetLength) {
    chars.push(pickRandomChar(ALL_PASSWORD_CHARS));
  }

  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  return chars.join('');
}
