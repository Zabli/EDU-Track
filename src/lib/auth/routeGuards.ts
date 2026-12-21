export const PROTECTED_ROUTE_PREFIXES = ['/admin', '/owner', '/teacher', '/student'] as const;

export const PUBLIC_EXEMPT_PREFIXES = ['/student/signup', '/teacher/invite'] as const;

export const CLAIM_PENDING_APPROVAL_MESSAGE =
  'Your account claim is waiting for approval from your Academy Principal.';

export const GENERIC_SUSPENDED_MESSAGE =
  'Your account has been suspended. Please contact platform or academy support.';

/**
 * Returns true if the pathname is an explicitly public route sitting under a protected prefix.
 */
export function isPublicExemptRoute(pathname: string): boolean {
  return PUBLIC_EXEMPT_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

/**
 * Returns true only for safe internal relative paths starting with a single "/".
 * Rejects protocol-relative URLs ("//evil.com"), backslashes ("/\evil.com"),
 * absolute URLs ("http://...", "https://..."), or empty strings.
 */
export function sanitizeRedirectPath(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) return null;
  if (trimmed.startsWith('//')) return null;
  if (trimmed.startsWith('/\\')) return null;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return null;
  if (trimmed.includes('\r') || trimmed.includes('\n')) return null;
  return trimmed;
}

export type MiddlewareDecision =
  | { action: 'allow' }
  | { action: 'redirect_login'; redirectParam: string | null }
  | { action: 'redirect_suspended' }
  | { action: 'redirect_unauthorized' };

/**
 * Pure access decision matching src/middleware.ts.
 */
export function evaluateMiddlewareAccess(params: {
  pathname: string;
  isAuthenticated: boolean;
  profile: {
    role: string | null;
    platform_role: string | null;
    account_status: string | null;
  } | null;
}): MiddlewareDecision {
  const { pathname, isAuthenticated, profile } = params;

  if (isPublicExemptRoute(pathname)) {
    return { action: 'allow' };
  }

  const isProtected = PROTECTED_ROUTE_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  if (!isProtected) {
    return { action: 'allow' };
  }

  if (!isAuthenticated) {
    return { action: 'redirect_login', redirectParam: sanitizeRedirectPath(pathname) };
  }

  if (!profile || profile.account_status === 'suspended') {
    return { action: 'redirect_suspended' };
  }

  if (pathname.startsWith('/admin')) {
    if (profile.platform_role !== 'platform_admin') {
      return { action: 'redirect_unauthorized' };
    }
  } else if (pathname.startsWith('/owner')) {
    if (profile.role !== 'owner' && profile.platform_role !== 'platform_admin') {
      return { action: 'redirect_unauthorized' };
    }
  } else if (pathname.startsWith('/teacher')) {
    if (profile.role !== 'teacher' && profile.platform_role !== 'platform_admin') {
      return { action: 'redirect_unauthorized' };
    }
  } else if (pathname.startsWith('/student')) {
    if (profile.role !== 'student' && profile.platform_role !== 'platform_admin') {
      return { action: 'redirect_unauthorized' };
    }
  }

  return { action: 'allow' };
}

/**
 * Resolves the post-password-verification message for a suspended profile.
 * Caller MUST only invoke this AFTER password verification succeeded.
 */
export function getSuspendedLoginMessage(
  role: string | null | undefined,
  linkedStudentClaimStatus: string | null | undefined
): string {
  if (role === 'student' && linkedStudentClaimStatus === 'pending') {
    return CLAIM_PENDING_APPROVAL_MESSAGE;
  }
  return GENERIC_SUSPENDED_MESSAGE;
}
