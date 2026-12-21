'use server';

import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  GENERIC_CLAIM_MISMATCH_MESSAGE,
  checkAndRecordClaimAttempt,
  findMatchingStudentRecord,
  normalizeAcademyCode,
  normalizeGuardianPhone,
  normalizeStudentName,
} from '@/lib/auth/studentClaim';
import {
  GENERIC_SUSPENDED_MESSAGE,
  getSuspendedLoginMessage,
} from '@/lib/auth/routeGuards';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';

export interface ActionResult {
  success: boolean;
  message?: string;
  redirectUrl?: string;
}

/**
 * Single unified login server action.
 * Resolves role from database and routes to correct dashboard.
 */
export async function loginAction(formData: FormData): Promise<ActionResult> {
  const email = formData.get('email')?.toString().trim();
  const password = formData.get('password')?.toString();

  if (!email || !password) {
    return { success: false, message: 'Please enter both your email address and password.' };
  }

  const supabase = createClient();

  const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (authError || !authData.user) {
    return {
      success: false,
      message: 'Invalid credentials. Please verify your email and password.',
    };
  }

  // Fetch profile to verify account status and determine destination
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, name, role, platform_role, account_status, academy_id')
    .eq('id', authData.user.id)
    .single();

  if (profileError || !profile) {
    return {
      success: false,
      message: 'Account profile not found. Please contact your academy administrator.',
    };
  }

  if (profile.account_status === 'suspended') {
    let claimStatus: string | null = null;
    if (profile.role === 'student' && process.env.SUPABASE_SERVICE_ROLE_KEY) {
      try {
        const adminClient = createAdminClient();
        const { data: linkedStudent } = await adminClient
          .from('students')
          .select('claim_status')
          .eq('linked_user_id', authData.user.id)
          .maybeSingle();
        claimStatus = linkedStudent?.claim_status || null;
      } catch {
        claimStatus = null;
      }
    }

    await supabase.auth.signOut();
    return {
      success: false,
      message: getSuspendedLoginMessage(profile.role, claimStatus) || GENERIC_SUSPENDED_MESSAGE,
    };
  }

  // Check academy status if user is tied to an academy
  if (profile.academy_id && profile.platform_role !== 'platform_admin') {
    const { data: academy } = await supabase
      .from('academies')
      .select('status')
      .eq('id', profile.academy_id)
      .single();

    if (academy && academy.status === 'suspended') {
      await supabase.auth.signOut();
      return {
        success: false,
        message: 'Your academy access has been temporarily suspended. Contact administration.',
      };
    }
  }

  // Determine authorized destination route
  let targetUrl = '/';
  if (profile.platform_role === 'platform_admin') {
    targetUrl = '/admin';
  } else if (profile.role === 'owner') {
    targetUrl = '/owner';
  } else if (profile.role === 'teacher') {
    targetUrl = '/teacher';
  } else if (profile.role === 'student') {
    targetUrl = '/student';
  }

  return {
    success: true,
    redirectUrl: targetUrl,
  };
}

/**
 * Logout server action. Clears server session & cookies.
 */
export async function logoutAction() {
  const supabase = createClient();
  await supabase.auth.signOut();
  revalidatePath('/', 'layout');
  redirect('/login');
}

/**
 * Request password recovery.
 * Generic response: never confirms whether an arbitrary email is registered.
 */
export async function requestPasswordReset(formData: FormData): Promise<ActionResult> {
  const email = formData.get('email')?.toString().trim();

  if (!email) {
    return { success: false, message: 'Please enter a valid email address.' };
  }

  const supabase = createClient();
  const origin = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';

  // Fire reset request; Supabase won't error if user doesn't exist when email confirmation is active
  await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${origin}/reset-password`,
  });

  // Always return identical success message to prevent user enumeration
  return {
    success: true,
    message: 'If an account exists with this email address, password reset instructions have been sent.',
  };
}

/**
 * Update password from reset link or initial onboarding.
 */
export async function updatePassword(formData: FormData): Promise<ActionResult> {
  const password = formData.get('password')?.toString();
  const confirmPassword = formData.get('confirmPassword')?.toString();

  if (!password || password.length < 8) {
    return { success: false, message: 'Password must be at least 8 characters long.' };
  }

  if (password !== confirmPassword) {
    return { success: false, message: 'Passwords do not match.' };
  }

  const supabase = createClient();

  const { error } = await supabase.auth.updateUser({
    password,
  });

  if (error) {
    return { success: false, message: error.message };
  }

  return {
    success: true,
    message: 'Your password has been successfully updated. You may now proceed to your dashboard.',
    redirectUrl: '/login',
  };
}

/**
 * First-time student account claim via Academy Code + Full Name + Guardian Phone.
 * Runs lookup, Auth account creation (email_confirm: true), profile upsert, and
 * student linking entirely via the server admin client, rolling back the login
 * if any later database step fails.
 */
export async function claimStudentAccount(formData: FormData): Promise<ActionResult> {
  const rawAcademyCode = formData.get('academyCode')?.toString() || '';
  const rawStudentName =
    formData.get('studentName')?.toString() ||
    formData.get('fullName')?.toString() ||
    formData.get('name')?.toString() ||
    '';
  const rawGuardianPhone =
    formData.get('guardianPhone')?.toString() ||
    formData.get('parentPhone')?.toString() ||
    '';
  const email = formData.get('email')?.toString().trim().toLowerCase() || '';
  const password = formData.get('password')?.toString() || '';

  const academyCode = normalizeAcademyCode(rawAcademyCode);
  const normalizedName = normalizeStudentName(rawStudentName);
  const normalizedPhone = normalizeGuardianPhone(rawGuardianPhone);

  if (!academyCode || !normalizedName || !normalizedPhone || !email || !password) {
    return {
      success: false,
      message: 'Academy code, student full name, guardian phone, email, and password are all required.',
    };
  }

  if (normalizedPhone.length < 7) {
    return {
      success: false,
      message: 'Please enter a valid guardian phone number.',
    };
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return {
      success: false,
      message: 'Please enter a valid email address.',
    };
  }

  if (password.length < 8) {
    return { success: false, message: 'Password must be at least 8 characters long.' };
  }

  // Rate limit repeated claim attempts per IP / academy
  let clientIp = 'unknown';
  try {
    const hdrs = headers();
    clientIp =
      hdrs.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      hdrs.get('x-real-ip')?.trim() ||
      'unknown';
  } catch {
    // Non-request context fallback
  }

  const scopedLimit = checkAndRecordClaimAttempt(`${clientIp}:${academyCode}`);
  const globalLimit = checkAndRecordClaimAttempt(`ip:${clientIp}`, Date.now(), 10);
  if (!scopedLimit.allowed || !globalLimit.allowed) {
    return {
      success: false,
      message: 'Too many registration attempts. Please wait 15 minutes before trying again.',
    };
  }

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return {
      success: false,
      message: 'Server configuration error: student registration service is currently unavailable.',
    };
  }

  let adminClient: ReturnType<typeof createAdminClient>;
  try {
    adminClient = createAdminClient();
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Student registration service is currently unavailable.',
    };
  }

  // 1. Resolve active academy by unique code using admin client
  const { data: academy, error: academyErr } = await adminClient
    .from('academies')
    .select('id, name, status')
    .eq('academy_code', academyCode)
    .maybeSingle();

  if (academyErr) {
    return {
      success: false,
      message: 'Unable to process student registration right now. Please try again.',
    };
  }

  if (!academy || academy.status !== 'active') {
    return {
      success: false,
      message: GENERIC_CLAIM_MISMATCH_MESSAGE,
    };
  }

  // 2. Lookup active students in this academy and match by normalized name + guardian phone
  const { data: academyStudents, error: studentsErr } = await adminClient
    .from('students')
    .select('id, name, parent_phone, email, is_verified, status, linked_user_id')
    .eq('academy_id', academy.id)
    .eq('status', 'active');

  if (studentsErr) {
    return {
      success: false,
      message: 'Unable to process student registration right now. Please try again.',
    };
  }

  const studentRecord = findMatchingStudentRecord(
    academyStudents || [],
    rawStudentName,
    rawGuardianPhone
  );

  if (!studentRecord) {
    return {
      success: false,
      message: GENERIC_CLAIM_MISMATCH_MESSAGE,
    };
  }

  if (studentRecord.linked_user_id) {
    return {
      success: false,
      message: 'An account has already been linked to this student record. Please sign in or use password recovery.',
    };
  }

  // 3. Ensure email is not already used by an existing profile
  const { data: existingProfile, error: existingProfileErr } = await adminClient
    .from('profiles')
    .select('id')
    .eq('email', email)
    .maybeSingle();

  if (existingProfileErr) {
    return {
      success: false,
      message: 'Unable to verify email availability. Please try again.',
    };
  }

  if (existingProfile) {
    return {
      success: false,
      message: 'An account with this email address already exists. Please sign in instead.',
    };
  }

  // 4. Create confirmed Auth user with admin client (no confirmation email needed)
  const { data: createdAuth, error: createUserErr } = await adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      full_name: studentRecord.name,
    },
  });

  if (createUserErr || !createdAuth?.user) {
    const msg = createUserErr?.message || 'Failed to create student login.';
    if (
      msg.toLowerCase().includes('already') ||
      msg.toLowerCase().includes('exists') ||
      msg.toLowerCase().includes('registered')
    ) {
      return {
        success: false,
        message: 'An account with this email address already exists. Please sign in instead.',
      };
    }
    return {
      success: false,
      message: msg,
    };
  }

  const userId = createdAuth.user.id;
  const isPreVerifiedEmail = Boolean(
    studentRecord.email && studentRecord.email.trim().toLowerCase() === email
  );

  const rollbackCreatedLogin = async () => {
    await adminClient.auth.admin.deleteUser(userId);
  };

  // 5. Create student profile using admin client
  const { error: profileErr } = await adminClient.from('profiles').upsert({
    id: userId,
    name: studentRecord.name,
    email,
    role: 'student',
    platform_role: 'member',
    academy_id: academy.id,
    account_status: isPreVerifiedEmail ? 'active' : 'suspended',
    updated_at: new Date().toISOString(),
  });

  if (profileErr) {
    await rollbackCreatedLogin();
    return {
      success: false,
      message: `Failed to create student profile: ${profileErr.message}`,
    };
  }

  // 6. Link student record to the newly created login
  const nowIso = new Date().toISOString();
  const { error: linkErr } = await adminClient
    .from('students')
    .update({
      linked_user_id: userId,
      email,
      is_verified: isPreVerifiedEmail,
      claim_status: isPreVerifiedEmail ? 'approved' : 'pending',
      claim_requested_at: nowIso,
      claim_reviewed_by: null,
      claim_reviewed_at: null,
      claim_review_notes: null,
      updated_at: nowIso,
    })
    .eq('id', studentRecord.id)
    .eq('academy_id', academy.id);

  if (linkErr) {
    await rollbackCreatedLogin();
    return {
      success: false,
      message: `Failed to link student enrollment record: ${linkErr.message}`,
    };
  }

  revalidatePath('/owner');
  revalidatePath('/owner/students');
  revalidatePath('/owner/students/pending');

  if (!isPreVerifiedEmail) {
    return {
      success: true,
      message:
        'Registration submitted! Your account is awaiting approval from your Academy Principal before sign-in is enabled.',
      redirectUrl: '/login?notice=awaiting_approval',
    };
  }

  // Sign the active student in on the server and redirect straight to /student
  const supabase = createClient();
  const { error: signInErr } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (signInErr) {
    return {
      success: true,
      message: 'Student account registered and activated! You can sign in now.',
      redirectUrl: '/login?notice=registered',
    };
  }

  revalidatePath('/', 'layout');
  return {
    success: true,
    message: 'Student account verified and activated!',
    redirectUrl: '/student',
  };
}
