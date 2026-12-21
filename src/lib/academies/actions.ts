'use server';

import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getAuthenticatedUser } from '@/lib/auth/session';
import { generateAcademyCode, generateSimpleAcademyCode, isValidAcademyCode } from '@/lib/utils/academyCode';
import { generateSecureTempPassword } from '@/lib/utils/password';
import {
  ALLOWED_IMAGE_MIME_TYPES as ALLOWED_LOGO_MIME_TYPES,
  PAYMENT_PROOF_BUCKET,
  detectRealImageFormat,
  isMatchingDeclaredMime,
} from '@/lib/utils/imageValidation';
import { revalidatePath } from 'next/cache';
import crypto from 'crypto';

export interface AcademyActionResult {
  success: boolean;
  message: string;
  academyCode?: string;
  setupUrl?: string;
  credentials?: {
    email: string;
    password?: string;
  };
}

/**
 * Action: Process/upload academy logo to Supabase storage or return Base64 Data URI.
 */
export async function uploadAcademyLogoAction(formData: FormData): Promise<{ success: boolean; url?: string; message: string }> {
  try {
    const file = formData.get('file') as File | null;
    if (!file || file.size === 0) {
      return { success: false, message: 'No image file provided.' };
    }

    if (file.size > 3 * 1024 * 1024) {
      return { success: false, message: 'Image size must be less than 3MB.' };
    }

    const declaredMime = file.type?.trim().toLowerCase() || '';
    const fileName = file.name?.trim().toLowerCase() || '';

    if (declaredMime.includes('svg') || fileName.endsWith('.svg')) {
      return { success: false, message: 'SVG files are not allowed. Please upload a PNG, JPG, or WebP image.' };
    }

    if (declaredMime && !ALLOWED_LOGO_MIME_TYPES.has(declaredMime)) {
      return { success: false, message: 'Only PNG, JPG, and WebP images are allowed.' };
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const detected = detectRealImageFormat(buffer);
    if (!detected) {
      const headerText = buffer.subarray(0, 256).toString('utf8').trimStart().toLowerCase();
      if (headerText.includes('<svg')) {
        return { success: false, message: 'SVG files are not allowed. Please upload a valid PNG, JPG, or WebP image.' };
      }
      return { success: false, message: 'Invalid image file. Only real PNG, JPG, and WebP files are allowed.' };
    }

    if (declaredMime && !isMatchingDeclaredMime(declaredMime, detected.ext)) {
      return {
        success: false,
        message: 'File content does not match the declared image type. Only valid PNG, JPG, and WebP files are allowed.',
      };
    }

    const supabase = createClient();
    const filePath = `logos/logo-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${detected.ext}`;

    // Try uploading to 'academy-logos' storage bucket
    const { data: uploadData, error: uploadErr } = await supabase.storage
      .from('academy-logos')
      .upload(filePath, buffer, {
        contentType: detected.mime,
        upsert: true,
      });

    if (!uploadErr && uploadData) {
      const { data: urlData } = supabase.storage
        .from('academy-logos')
        .getPublicUrl(filePath);

      return {
        success: true,
        url: urlData.publicUrl,
        message: 'Logo uploaded successfully.',
      };
    }

    // Fallback: If bucket is not yet provisioned, convert cleanly to Data URI so persistence is 100% reliable
    const base64Uri = `data:${detected.mime};base64,${buffer.toString('base64')}`;
    return {
      success: true,
      url: base64Uri,
      message: 'Logo loaded successfully.',
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Failed to process logo.',
    };
  }
}

/**
 * Public action: Submit prospective academy registration request.
 * Saves the request as 'pending' in academy_registration_requests for Platform Admin review.
 */
export async function submitAcademyRegistration(formData: FormData): Promise<AcademyActionResult> {
  const academyName = formData.get('academyName')?.toString().trim();
  const ownerName = formData.get('ownerName')?.toString().trim();
  const ownerEmail = formData.get('ownerEmail')?.toString().trim().toLowerCase();
  const ownerPhone = formData.get('ownerPhone')?.toString().trim();
  const city = formData.get('city')?.toString().trim() || null;
  const address = formData.get('address')?.toString().trim() || null;

  if (!academyName || !ownerName || !ownerEmail || !ownerPhone) {
    return { success: false, message: 'Please fill in all required fields.' };
  }

  const supabase = createClient();

  try {
    const { error: reqInsertErr } = await supabase.from('academy_registration_requests').insert({
      academy_name: academyName,
      owner_name: ownerName,
      owner_email: ownerEmail,
      owner_phone: ownerPhone,
      city: city || null,
      address: address || null,
      status: 'pending',
    });

    if (reqInsertErr) {
      return {
        success: false,
        message: reqInsertErr.message || 'Failed to submit academy registration request. Please try again.',
      };
    }

    return {
      success: true,
      message: 'Academy registration request successfully submitted! Platform Administrators will review your application.',
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Unable to submit academy registration request right now. Please try again.',
    };
  }
}

/**
 * Public query: Fetch all active registered academies for student signup selection.
 */
export async function getActiveAcademiesList(): Promise<Array<{ id: string; name: string; academyCode: string; city?: string }>> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('academies')
    .select('id, name, academy_code, address')
    .eq('status', 'active')
    .order('name', { ascending: true });

  if (error || !data) {
    return [];
  }

  return data.map((a) => ({
    id: a.id,
    name: a.name,
    academyCode: a.academy_code,
    city: a.address || undefined,
  }));
}

/**
 * Platform Admin action: Create and immediately approve an academy & owner in one click.
 * Can also customize code, owner credentials, and contact info.
 */
export async function adminCreateAcademy(input: {
  name: string;
  academyCode?: string;
  ownerName: string;
  ownerEmail: string;
  ownerPassword?: string;
  phone?: string;
  city?: string;
  address?: string;
  status?: 'active' | 'suspended';
  logoUrl?: string;
  primaryColor?: string;
  secondaryColor?: string;
  welcomeText?: string;
}): Promise<AcademyActionResult> {
  const user = await getAuthenticatedUser();
  if (!user || user.platformRole !== 'platform_admin') {
    return { success: false, message: 'Unauthorized: Platform Administrator privileges required.' };
  }

  if (!input.name || !input.ownerName || !input.ownerEmail) {
    return { success: false, message: 'Academy Name, Owner Name, and Owner Email are required.' };
  }

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return {
      success: false,
      message: 'Server configuration error: SUPABASE_SERVICE_ROLE_KEY is missing. Cannot create academy owner account.',
    };
  }

  let adminClient: ReturnType<typeof createAdminClient>;
  try {
    adminClient = createAdminClient();
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Admin service client is unavailable. Please check SUPABASE_SERVICE_ROLE_KEY.',
    };
  }

  // 1. Determine or validate academy code (simple code or generated)
  let code = input.academyCode?.trim().toUpperCase() || generateSimpleAcademyCode(input.name);
  if (!isValidAcademyCode(code)) {
    code = generateAcademyCode();
  }

  // Ensure unique code
  const { data: codeCheck } = await adminClient
    .from('academies')
    .select('id')
    .eq('academy_code', code)
    .maybeSingle();

  if (codeCheck) {
    code = `${code}-${Math.floor(10 + Math.random() * 90)}`;
  }

  // 2. Create Owner in Auth (do not reuse or reset password for existing emails)
  const normalizedEmail = input.ownerEmail.trim().toLowerCase();
  const rawPassword = input.ownerPassword?.trim() || generateSecureTempPassword();

  const { data: existingProfile, error: existingProfileErr } = await adminClient
    .from('profiles')
    .select('id')
    .eq('email', normalizedEmail)
    .maybeSingle();

  if (existingProfileErr) {
    return { success: false, message: `Failed to verify owner email availability: ${existingProfileErr.message}` };
  }
  if (existingProfile) {
    return {
      success: false,
      message: `An account with the email "${normalizedEmail}" already exists. Cannot create or approve an academy for an existing email.`,
    };
  }

  const { data: authUser, error: authErr } = await adminClient.auth.admin.createUser({
    email: normalizedEmail,
    password: rawPassword,
    email_confirm: true,
    user_metadata: { full_name: input.ownerName.trim(), must_change_password: true },
  });

  if (authErr || !authUser?.user) {
    const msg = authErr?.message || 'Failed to create owner auth account.';
    if (
      msg.toLowerCase().includes('already') ||
      msg.toLowerCase().includes('exists') ||
      msg.toLowerCase().includes('unique') ||
      msg.toLowerCase().includes('registered')
    ) {
      return {
        success: false,
        message: `An account with the email "${normalizedEmail}" already exists. Cannot create or approve an academy for an existing email.`,
      };
    }
    return { success: false, message: `Failed to create owner auth: ${msg}` };
  }

  const ownerUserId = authUser.user.id;

  // 2b. CRUCIAL: Upsert owner profile BEFORE inserting into academies!
  // This satisfies the foreign key constraint academies_owner_id_fkey (owner_id REFERENCES profiles(id)).
  const { error: profileErr } = await adminClient.from('profiles').upsert({
    id: ownerUserId,
    name: input.ownerName.trim(),
    email: normalizedEmail,
    phone_number: input.phone?.trim() || null,
    role: 'owner',
    platform_role: 'member',
    account_status: 'active',
    must_change_password: true,
    updated_at: new Date().toISOString(),
  });

  if (profileErr) {
    await adminClient.auth.admin.deleteUser(ownerUserId);
    return { success: false, message: `Failed to initialize owner profile: ${profileErr.message}` };
  }

  // Enforce valid database status ('active' | 'suspended')
  const academyStatus: 'active' | 'suspended' = input.status === 'suspended' ? 'suspended' : 'active';
  const fullAddress = input.address ? `${input.address}${input.city ? ', ' + input.city : ''}` : input.city || null;

  // 3. Insert into academies
  const { data: newAcad, error: acadErr } = await adminClient
    .from('academies')
    .insert({
      name: input.name.trim(),
      academy_code: code,
      owner_id: ownerUserId,
      phone: input.phone?.trim() || null,
      address: fullAddress,
      status: academyStatus,
      logo_url: input.logoUrl?.trim() || null,
      primary_color: input.primaryColor?.trim() || '#1565C0',
      secondary_color: input.secondaryColor?.trim() || '#00838F',
      welcome_text: input.welcomeText?.trim() || null,
    })
    .select('id')
    .single();

  if (acadErr || !newAcad) {
    await adminClient.auth.admin.deleteUser(ownerUserId);
    return { success: false, message: acadErr?.message || 'Failed to create academy record.' };
  }

  // 4. Update owner profile with academy_id & upsert membership
  await adminClient.from('profiles').update({
    academy_id: newAcad.id,
    updated_at: new Date().toISOString(),
  }).eq('id', ownerUserId);

  await adminClient.from('academy_memberships').upsert({
    academy_id: newAcad.id,
    user_id: ownerUserId,
    role: 'owner',
    status: 'active',
  });

  revalidatePath('/admin');
  revalidatePath('/admin/academies');

  return {
    success: true,
    message: `Academy "${input.name}" successfully created and activated! Code: ${code}`,
    academyCode: code,
    credentials: {
      email: input.ownerEmail,
      password: rawPassword,
    },
  };
}

/**
 * Platform Admin action: Edit information and customize data of any academy.
 */
export async function adminUpdateAcademy(input: {
  academyId: string;
  name: string;
  academyCode: string;
  phone?: string;
  address?: string;
  status: 'active' | 'suspended';
  welcomeText?: string;
  primaryColor?: string;
  secondaryColor?: string;
  logoUrl?: string;
}): Promise<AcademyActionResult> {
  const user = await getAuthenticatedUser();
  if (!user || user.platformRole !== 'platform_admin') {
    return { success: false, message: 'Unauthorized: Platform Administrator privileges required.' };
  }

  const supabase = createClient();

  const code = input.academyCode.trim().toUpperCase();
  if (!isValidAcademyCode(code)) {
    return { success: false, message: 'Invalid academy code format. Must be 2-12 characters.' };
  }

  // Enforce valid database check constraint ('active' | 'suspended')
  const validStatus: 'active' | 'suspended' = input.status === 'suspended' ? 'suspended' : 'active';

  const updatePayload: Record<string, any> = {
    name: input.name.trim(),
    academy_code: code,
    phone: input.phone?.trim() || null,
    address: input.address?.trim() || null,
    status: validStatus,
    welcome_text: input.welcomeText?.trim() || null,
    primary_color: input.primaryColor?.trim() || '#1565C0',
    secondary_color: input.secondaryColor?.trim() || '#00838F',
    updated_at: new Date().toISOString(),
  };

  if (input.logoUrl !== undefined) {
    updatePayload.logo_url = input.logoUrl?.trim() || null;
  }

  const { error } = await supabase
    .from('academies')
    .update(updatePayload)
    .eq('id', input.academyId);

  if (error) {
    return { success: false, message: error.message };
  }

  revalidatePath('/admin');
  revalidatePath('/admin/academies');

  return {
    success: true,
    message: `Academy "${input.name}" details updated successfully.`,
    academyCode: code,
  };
}

/**
 * Platform Admin action: Change / reset password of any academy principal/owner directly.
 */
export async function adminResetAcademyPassword(input: {
  userId?: string;
  email?: string;
  newPassword: string;
}): Promise<AcademyActionResult> {
  const user = await getAuthenticatedUser();
  if (!user || user.platformRole !== 'platform_admin') {
    return { success: false, message: 'Unauthorized: Platform Administrator privileges required.' };
  }

  if (!input.newPassword || input.newPassword.length < 8) {
    return { success: false, message: 'Password must be at least 8 characters long.' };
  }

  let adminClient: any = null;
  try {
    adminClient = createAdminClient();
  } catch {
    // No service role key
  }

  if (adminClient) {
    let targetUserId = input.userId;
    if (!targetUserId && input.email) {
      const { data: listUsers } = await adminClient.auth.admin.listUsers();
      const match = listUsers?.users?.find(
        (u: any) => u.email?.toLowerCase() === input.email?.toLowerCase()
      );
      if (match) {
        targetUserId = match.id;
      }
    }

    if (!targetUserId) {
      return { success: false, message: 'Unable to identify owner account by ID or email.' };
    }

    const { error } = await adminClient.auth.admin.updateUserById(targetUserId, {
      password: input.newPassword,
    });

    if (error) {
      return { success: false, message: `Failed to update password: ${error.message}` };
    }
  } else {
    // If service role not configured, report clear actionable instruction
    return {
      success: false,
      message: 'SUPABASE_SERVICE_ROLE_KEY is required in .env.local to execute direct password resets.',
    };
  }

  return {
    success: true,
    message: 'User password has been successfully updated. The user can now log in immediately.',
    credentials: {
      email: input.email || '',
      password: input.newPassword,
    },
  };
}

/**
 * Platform Admin action: Completely remove and delete an academy and all its data.
 */
export async function adminDeleteAcademy(academyId: string): Promise<AcademyActionResult> {
  const user = await getAuthenticatedUser();
  if (!user || user.platformRole !== 'platform_admin') {
    return { success: false, message: 'Unauthorized: Platform Administrator privileges required.' };
  }

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return {
      success: false,
      message: 'Server configuration error: SUPABASE_SERVICE_ROLE_KEY is required to delete an academy and its linked user accounts.',
    };
  }

  const db = createAdminClient();

  // Fetch academy owner and all linked academy members before deleting rows
  const { data: academyRow, error: academyFetchErr } = await db
    .from('academies')
    .select('id, owner_id')
    .eq('id', academyId)
    .maybeSingle();
  if (academyFetchErr) {
    return { success: false, message: `Failed to load academy record: ${academyFetchErr.message}` };
  }
  if (!academyRow) {
    return { success: false, message: 'Academy not found.' };
  }

  const { data: membershipRows, error: membershipFetchErr } = await db
    .from('academy_memberships')
    .select('user_id')
    .eq('academy_id', academyId);
  if (membershipFetchErr) {
    return { success: false, message: `Failed to load academy memberships: ${membershipFetchErr.message}` };
  }

  const candidateUserIds = Array.from(
    new Set(
      [
        academyRow.owner_id,
        ...(membershipRows || []).map((row: { user_id: string | null }) => row.user_id),
      ].filter((id): id is string => Boolean(id) && id !== user.userId)
    )
  );

  let deletableUserIds: string[] = [];
  if (candidateUserIds.length > 0) {
    const { data: linkedProfiles, error: linkedProfilesErr } = await db
      .from('profiles')
      .select('id, platform_role')
      .in('id', candidateUserIds);
    if (linkedProfilesErr) {
      return { success: false, message: `Failed to check linked user roles: ${linkedProfilesErr.message}` };
    }

    const platformAdminIds = new Set(
      (linkedProfiles || [])
        .filter((p: { id: string; platform_role: string | null }) => p.platform_role === 'platform_admin')
        .map((p: { id: string }) => p.id)
    );
    deletableUserIds = candidateUserIds.filter((uid) => !platformAdminIds.has(uid));
  }

  const { data: studentRows, error: studentFetchErr } = await db
    .from('students')
    .select('id')
    .eq('academy_id', academyId);
  if (studentFetchErr) {
    return { success: false, message: `Failed to fetch academy students: ${studentFetchErr.message}` };
  }
  const studentIds = (studentRows || []).map((s: any) => s.id);

  const { data: batchRows, error: batchFetchErr } = await db
    .from('batches')
    .select('id')
    .eq('academy_id', academyId);
  if (batchFetchErr) {
    return { success: false, message: `Failed to fetch academy batches: ${batchFetchErr.message}` };
  }
  const batchIds = (batchRows || []).map((b: any) => b.id);

  // Best-effort paginated cleanup of payment-proofs storage files for this academy.
  // Continues with database deletion even if storage listing or removal fails.
  const storageWarnings: string[] = [];
  try {
    const PAGE_SIZE = 100;
    const filesToDelete: string[] = [];
    const folderSet = new Set<string>(studentIds.map((sid: string) => `${academyId}/${sid}`));

    let topOffset = 0;
    while (true) {
      const { data: topEntries, error: topErr } = await db.storage
        .from(PAYMENT_PROOF_BUCKET)
        .list(academyId, { limit: PAGE_SIZE, offset: topOffset, sortBy: { column: 'name', order: 'asc' } });
      if (topErr) {
        storageWarnings.push(`Could not list academy proof folders: ${topErr.message}`);
        break;
      }
      if (!topEntries || topEntries.length === 0) break;

      for (const entry of topEntries) {
        if (!entry.name) continue;
        // Subfolders have id === null in Supabase Storage list()
        if (entry.id === null) {
          folderSet.add(`${academyId}/${entry.name}`);
        } else {
          filesToDelete.push(`${academyId}/${entry.name}`);
        }
      }

      if (topEntries.length < PAGE_SIZE) break;
      topOffset += PAGE_SIZE;
    }

    for (const folder of Array.from(folderSet)) {
      let fileOffset = 0;
      while (true) {
        const { data: entries, error: listErr } = await db.storage
          .from(PAYMENT_PROOF_BUCKET)
          .list(folder, { limit: PAGE_SIZE, offset: fileOffset, sortBy: { column: 'name', order: 'asc' } });
        if (listErr) {
          storageWarnings.push(`Could not list proof files in ${folder}: ${listErr.message}`);
          break;
        }
        if (!entries || entries.length === 0) break;

        for (const entry of entries) {
          if (entry.name && entry.id !== null) {
            filesToDelete.push(`${folder}/${entry.name}`);
          }
        }

        if (entries.length < PAGE_SIZE) break;
        fileOffset += PAGE_SIZE;
      }
    }

    for (let i = 0; i < filesToDelete.length; i += PAGE_SIZE) {
      const batch = filesToDelete.slice(i, i + PAGE_SIZE);
      const { error: remErr } = await db.storage.from(PAYMENT_PROOF_BUCKET).remove(batch);
      if (remErr) {
        storageWarnings.push(`Failed to remove ${batch.length} proof file(s): ${remErr.message}`);
      }
    }
  } catch (storageErr: any) {
    storageWarnings.push(storageErr?.message || 'Unexpected storage cleanup error.');
  }

  // Batch-scoped cascading deletes
  if (batchIds.length > 0) {
    const { data: testRows, error: testFetchErr } = await db
      .from('tests')
      .select('id')
      .in('batch_id', batchIds);
    if (testFetchErr) {
      return { success: false, message: `Failed to fetch academy tests: ${testFetchErr.message}` };
    }
    const testIds = (testRows || []).map((t: any) => t.id);

    if (testIds.length > 0) {
      const { error: trErr } = await db.from('test_results').delete().in('test_id', testIds);
      if (trErr) return { success: false, message: `Failed to delete test results: ${trErr.message}` };
    }

    const { error: testsErr } = await db.from('tests').delete().in('batch_id', batchIds);
    if (testsErr) return { success: false, message: `Failed to delete tests: ${testsErr.message}` };

    const { error: attAuditErr } = await db.from('attendance_audit_logs').delete().in('batch_id', batchIds);
    if (attAuditErr) return { success: false, message: `Failed to delete attendance audit logs: ${attAuditErr.message}` };

    const { error: attErr } = await db.from('attendance').delete().in('batch_id', batchIds);
    if (attErr) return { success: false, message: `Failed to delete attendance records: ${attErr.message}` };

    const { error: hwErr } = await db.from('homework').delete().in('batch_id', batchIds);
    if (hwErr) return { success: false, message: `Failed to delete homework: ${hwErr.message}` };

    const { error: bsBatchErr } = await db.from('batch_students').delete().in('batch_id', batchIds);
    if (bsBatchErr) return { success: false, message: `Failed to delete batch_students: ${bsBatchErr.message}` };
  }

  // Student-scoped deletes (before students due to ON DELETE NO ACTION on history FKs)
  if (studentIds.length > 0) {
    const { data: invoiceRows, error: invFetchErr } = await db
      .from('fee_invoices')
      .select('id')
      .in('student_id', studentIds);
    if (invFetchErr) {
      return { success: false, message: `Failed to fetch fee invoices: ${invFetchErr.message}` };
    }
    const invoiceIds = (invoiceRows || []).map((inv: any) => inv.id);

    if (invoiceIds.length > 0) {
      const { error: payInvErr } = await db.from('payments').delete().in('invoice_id', invoiceIds);
      if (payInvErr) return { success: false, message: `Failed to delete invoice payments: ${payInvErr.message}` };
    }

    const { error: payStuErr } = await db.from('payments').delete().in('student_id', studentIds);
    if (payStuErr) return { success: false, message: `Failed to delete student payments: ${payStuErr.message}` };

    const { error: invErr } = await db.from('fee_invoices').delete().in('student_id', studentIds);
    if (invErr) return { success: false, message: `Failed to delete fee invoices: ${invErr.message}` };

    const { error: fpErr } = await db.from('fee_plans').delete().in('student_id', studentIds);
    if (fpErr) return { success: false, message: `Failed to delete fee plans: ${fpErr.message}` };

    const { error: hwSubErr } = await db.from('homework_submissions').delete().in('student_id', studentIds);
    if (hwSubErr) return { success: false, message: `Failed to delete homework submissions: ${hwSubErr.message}` };

    const { error: attAuditStuErr } = await db.from('attendance_audit_logs').delete().in('student_id', studentIds);
    if (attAuditStuErr) return { success: false, message: `Failed to delete student attendance audit logs: ${attAuditStuErr.message}` };

    const { error: attStuErr } = await db.from('attendance').delete().in('student_id', studentIds);
    if (attStuErr) return { success: false, message: `Failed to delete student attendance records: ${attStuErr.message}` };

    const { error: bsStuErr } = await db.from('batch_students').delete().in('student_id', studentIds);
    if (bsStuErr) return { success: false, message: `Failed to delete batch_students: ${bsStuErr.message}` };

    const { error: trStuErr } = await db.from('test_results').delete().in('student_id', studentIds);
    if (trStuErr) return { success: false, message: `Failed to delete student test results: ${trStuErr.message}` };
  }

  // Academy-scoped deletes
  const academyTables = [
    'batch_teacher_history',
    'teacher_pay_terms',
    'teacher_attendance',
    'teacher_payments',
    'student_removal_requests',
    'leave_requests',
    'students',
    'batches',
    'teacher_invitations',
    'academy_memberships',
  ] as const;

  for (const table of academyTables) {
    const { error: tableErr } = await db.from(table).delete().eq('academy_id', academyId);
    if (tableErr) {
      return { success: false, message: `Failed to delete ${table}: ${tableErr.message}` };
    }
  }

  const { error: profErr } = await db
    .from('profiles')
    .update({ academy_id: null, updated_at: new Date().toISOString() })
    .eq('academy_id', academyId);
  if (profErr) {
    return { success: false, message: `Failed to unlink academy profiles: ${profErr.message}` };
  }

  const { error } = await db.from('academies').delete().eq('id', academyId);

  if (error) {
    return { success: false, message: `Failed to delete academy: ${error.message}` };
  }

  for (const uid of deletableUserIds) {
    const { error: delUserErr } = await db.auth.admin.deleteUser(uid);
    if (delUserErr) {
      return {
        success: false,
        message: `Academy records were deleted, but failed to delete linked auth user (${uid}): ${delUserErr.message}`,
      };
    }
  }

  revalidatePath('/admin');
  revalidatePath('/admin/academies');

  return {
    success: true,
    message:
      storageWarnings.length > 0
        ? `Academy, its associated records, and linked user accounts have been removed. Storage cleanup warning: ${storageWarnings.join(' | ')}`
        : 'Academy, its associated records, and linked user accounts have been completely removed.',
  };
}

/**
 * Platform Admin action: Approve an academy registration request.
 */
export async function approveAcademyRequest(requestId: string): Promise<AcademyActionResult> {
  const user = await getAuthenticatedUser();
  if (!user || user.platformRole !== 'platform_admin') {
    return { success: false, message: 'Unauthorized: Only Platform Administrators can approve academies.' };
  }

  const supabase = createClient();

  try {
    // Check if requestId is in academies table (fallback) or academy_registration_requests
    const { data: acadMatch, error: acadMatchErr } = await supabase
      .from('academies')
      .select('id, name, academy_code, owner_id')
      .eq('id', requestId)
      .maybeSingle();

    if (acadMatchErr) {
      return { success: false, message: acadMatchErr.message };
    }

    if (acadMatch) {
      const { error: updateErr } = await supabase
        .from('academies')
        .update({ status: 'active', updated_at: new Date().toISOString() })
        .eq('id', requestId);

      if (updateErr) {
        return { success: false, message: updateErr.message };
      }

      revalidatePath('/admin');
      revalidatePath('/admin/academies');
      return {
        success: true,
        message: `Academy "${acadMatch.name}" approved and activated.`,
        academyCode: acadMatch.academy_code,
      };
    }

    // Otherwise check academy_registration_requests table
    const { data: request, error: reqErr } = await supabase
      .from('academy_registration_requests')
      .select('*')
      .eq('id', requestId)
      .maybeSingle();

    if (reqErr) {
      return { success: false, message: reqErr.message };
    }

    if (request) {
      const code = generateSimpleAcademyCode(request.academy_name);
      const tempPassword = generateSecureTempPassword();

      const createRes = await adminCreateAcademy({
        name: request.academy_name,
        academyCode: code,
        ownerName: request.owner_name,
        ownerEmail: request.owner_email,
        ownerPassword: tempPassword,
        phone: request.owner_phone,
        city: request.city || undefined,
        address: request.address || undefined,
        status: 'active',
      });

      if (!createRes.success) {
        return createRes;
      }

      await supabase
        .from('academy_registration_requests')
        .update({
          status: 'approved',
          reviewed_by: user.userId,
          reviewed_at: new Date().toISOString(),
        })
        .eq('id', requestId);

      revalidatePath('/admin');
      revalidatePath('/admin/academies');

      return createRes;
    }

    return { success: false, message: 'Application request not found.' };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Approval failed due to an unexpected error.',
    };
  }
}

/**
 * Platform Admin action: Reject an academy registration request.
 */
export async function rejectAcademyRequest(requestId: string, adminNotes: string): Promise<AcademyActionResult> {
  const user = await getAuthenticatedUser();
  if (!user || user.platformRole !== 'platform_admin') {
    return { success: false, message: 'Unauthorized: Only Platform Administrators can reject requests.' };
  }

  const supabase = createClient();

  // Try updating academy_registration_requests if present
  try {
    await supabase
      .from('academy_registration_requests')
      .update({
        status: 'rejected',
        admin_notes: adminNotes || 'Rejected by platform admin.',
        reviewed_by: user.userId,
        reviewed_at: new Date().toISOString(),
      })
      .eq('id', requestId);
  } catch {
    // Fallback: delete or suspend from academies if stored there
    await supabase.from('academies').delete().eq('id', requestId);
  }

  revalidatePath('/admin');
  revalidatePath('/admin/academies');

  return {
    success: true,
    message: 'Application marked as rejected.',
  };
}

/**
 * Platform Admin action: Toggle academy suspension state.
 */
export async function toggleAcademySuspension(academyId: string, targetStatus: 'active' | 'suspended'): Promise<AcademyActionResult> {
  const user = await getAuthenticatedUser();
  if (!user || user.platformRole !== 'platform_admin') {
    return { success: false, message: 'Unauthorized: Only Platform Administrators can suspend academies.' };
  }

  const supabase = createClient();

  const { error } = await supabase
    .from('academies')
    .update({
      status: targetStatus,
      updated_at: new Date().toISOString(),
    })
    .eq('id', academyId);

  if (error) {
    return { success: false, message: error.message };
  }

  revalidatePath('/admin');
  revalidatePath('/admin/academies');

  return {
    success: true,
    message: `Academy status updated to ${targetStatus}.`,
  };
}
