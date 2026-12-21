import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLAIM_PENDING_APPROVAL_MESSAGE,
  GENERIC_SUSPENDED_MESSAGE,
  evaluateMiddlewareAccess,
  getSuspendedLoginMessage,
  isPublicExemptRoute,
  sanitizeRedirectPath,
} from '../../src/lib/auth/routeGuards.ts';

/**
 * Pure function mirroring the routing resolution logic of EduTrack
 */
function resolveUserDashboardRoute(profile, academy) {
  if (!profile) {
    return { authorized: false, route: '/login?error=profile_not_found' };
  }

  if (profile.account_status === 'suspended') {
    return { authorized: false, route: '/login?error=account_suspended' };
  }

  // If user belongs to an academy and it is suspended
  if (profile.academy_id && profile.platform_role !== 'platform_admin') {
    if (academy && academy.status === 'suspended') {
      return { authorized: false, route: '/login?error=academy_suspended' };
    }
  }

  if (profile.platform_role === 'platform_admin') {
    return { authorized: true, route: '/admin' };
  }

  switch (profile.role) {
    case 'owner':
      return { authorized: true, route: '/owner' };
    case 'teacher':
      return { authorized: true, route: '/teacher' };
    case 'student':
      return { authorized: true, route: '/student' };
    default:
      return { authorized: true, route: '/' };
  }
}

test('Authentication & Role-Based Dashboard Routing', async (t) => {
  await t.test('Platform Admin routes to /admin regardless of academy association', () => {
    const admin = {
      id: 'admin-1',
      platform_role: 'platform_admin',
      role: 'owner',
      account_status: 'active',
    };
    const res = resolveUserDashboardRoute(admin);
    assert.equal(res.authorized, true);
    assert.equal(res.route, '/admin');
  });

  await t.test('Academy Owner routes to /owner', () => {
    const owner = {
      id: 'owner-1',
      platform_role: 'member',
      role: 'owner',
      academy_id: 'acad-101',
      account_status: 'active',
    };
    const academy = { id: 'acad-101', status: 'active' };
    const res = resolveUserDashboardRoute(owner, academy);
    assert.equal(res.authorized, true);
    assert.equal(res.route, '/owner');
  });

  await t.test('Teacher routes to /teacher', () => {
    const teacher = {
      id: 'teacher-1',
      platform_role: 'member',
      role: 'teacher',
      academy_id: 'acad-101',
      account_status: 'active',
    };
    const academy = { id: 'acad-101', status: 'active' };
    const res = resolveUserDashboardRoute(teacher, academy);
    assert.equal(res.authorized, true);
    assert.equal(res.route, '/teacher');
  });

  await t.test('Student routes to /student', () => {
    const student = {
      id: 'student-1',
      platform_role: 'member',
      role: 'student',
      academy_id: 'acad-101',
      account_status: 'active',
    };
    const academy = { id: 'acad-101', status: 'active' };
    const res = resolveUserDashboardRoute(student, academy);
    assert.equal(res.authorized, true);
    assert.equal(res.route, '/student');
  });

  await t.test('Suspended user account is blocked from dashboard access', () => {
    const suspendedOwner = {
      id: 'owner-2',
      platform_role: 'member',
      role: 'owner',
      academy_id: 'acad-101',
      account_status: 'suspended',
    };
    const res = resolveUserDashboardRoute(suspendedOwner);
    assert.equal(res.authorized, false);
    assert.equal(res.route, '/login?error=account_suspended');
  });

  await t.test('Suspended academy blocks tenant member access', () => {
    const member = {
      id: 'teacher-2',
      platform_role: 'member',
      role: 'teacher',
      academy_id: 'acad-999',
      account_status: 'active',
    };
    const suspendedAcademy = { id: 'acad-999', status: 'suspended' };
    const res = resolveUserDashboardRoute(member, suspendedAcademy);
    assert.equal(res.authorized, false);
    assert.equal(res.route, '/login?error=academy_suspended');
  });

  await t.test('public claim and invite pages are reachable logged out and for any role', () => {
    const publicPaths = ['/student/signup', '/student/signup/confirm', '/teacher/invite', '/teacher/invite/accept'];
    const profiles = [
      null,
      { role: 'owner', platform_role: 'member', account_status: 'active' },
      { role: 'teacher', platform_role: 'member', account_status: 'active' },
      { role: 'student', platform_role: 'member', account_status: 'active' },
    ];

    for (const p of publicPaths) {
      assert.equal(isPublicExemptRoute(p), true, `${p} should be public exempt`);
      for (const profile of profiles) {
        const res = evaluateMiddlewareAccess({
          pathname: p,
          isAuthenticated: Boolean(profile),
          profile,
        });
        assert.deepEqual(res, { action: 'allow' }, `${p} must allow ${profile ? profile.role : 'logged out'}`);
      }
    }
  });

  await t.test('protected student pages still redirect logged-out to /login and non-student to /unauthorized', () => {
    for (const p of ['/student', '/student/fees', '/student/attendance']) {
      assert.equal(isPublicExemptRoute(p), false);

      const loggedOut = evaluateMiddlewareAccess({ pathname: p, isAuthenticated: false, profile: null });
      assert.deepEqual(loggedOut, { action: 'redirect_login', redirectParam: p });

      const ownerRes = evaluateMiddlewareAccess({
        pathname: p,
        isAuthenticated: true,
        profile: { role: 'owner', platform_role: 'member', account_status: 'active' },
      });
      assert.deepEqual(ownerRes, { action: 'redirect_unauthorized' });

      const teacherRes = evaluateMiddlewareAccess({
        pathname: p,
        isAuthenticated: true,
        profile: { role: 'teacher', platform_role: 'member', account_status: 'active' },
      });
      assert.deepEqual(teacherRes, { action: 'redirect_unauthorized' });

      const studentRes = evaluateMiddlewareAccess({
        pathname: p,
        isAuthenticated: true,
        profile: { role: 'student', platform_role: 'member', account_status: 'active' },
      });
      assert.deepEqual(studentRes, { action: 'allow' });
    }
  });

  await t.test('sanitizeRedirectPath allows only safe single-slash internal paths', () => {
    assert.equal(sanitizeRedirectPath('/student/fees'), '/student/fees');
    assert.equal(sanitizeRedirectPath('/owner/classes?tab=1'), '/owner/classes?tab=1');
    assert.equal(sanitizeRedirectPath('//evil.com'), null);
    assert.equal(sanitizeRedirectPath('/\\evil.com'), null);
    assert.equal(sanitizeRedirectPath('http://evil.com'), null);
    assert.equal(sanitizeRedirectPath('https://evil.com/student'), null);
    assert.equal(sanitizeRedirectPath('javascript:alert(1)'), null);
    assert.equal(sanitizeRedirectPath('student/fees'), null);
    assert.equal(sanitizeRedirectPath(''), null);
    assert.equal(sanitizeRedirectPath(null), null);
  });

  await t.test('waiting-for-approval message is shown only for suspended student with pending claim', () => {
    assert.equal(getSuspendedLoginMessage('student', 'pending'), CLAIM_PENDING_APPROVAL_MESSAGE);
    assert.equal(getSuspendedLoginMessage('student', 'approved'), GENERIC_SUSPENDED_MESSAGE);
    assert.equal(getSuspendedLoginMessage('student', 'rejected'), GENERIC_SUSPENDED_MESSAGE);
    assert.equal(getSuspendedLoginMessage('student', null), GENERIC_SUSPENDED_MESSAGE);
    assert.equal(getSuspendedLoginMessage('owner', 'pending'), GENERIC_SUSPENDED_MESSAGE);
    assert.equal(getSuspendedLoginMessage('teacher', null), GENERIC_SUSPENDED_MESSAGE);
  });
});
