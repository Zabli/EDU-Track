import { createAdminClient } from '@/lib/supabase/admin';

/**
 * Shared multi-academy archive/restore helper.
 *
 * - On archive:
 *   1. Suspends academy_memberships.status for (academyId, userId).
 *   2. Checks if the user still has any active membership or active linked student record
 *      in ANY other academy.
 *   3. If yes: keeps profiles.account_status = 'active', and if profiles.academy_id was
 *      academyId, switches profiles.academy_id (and role if needed) to the remaining active academy.
 *   4. If no: sets profiles.account_status = 'suspended'.
 *
 * - On restore:
 *   1. Activates academy_memberships.status for (academyId, userId) if present.
 *   2. Ensures profiles.account_status = 'active' and sets profiles.academy_id = academyId
 *      if it was previously null.
 */
export async function syncUserAccessForAcademy(
  userId: string,
  academyId: string,
  mode: 'archive' | 'restore',
  roleInAcademy: 'teacher' | 'student'
): Promise<{ success: boolean; message?: string }> {
  const adminClient = createAdminClient();
  const nowIso = new Date().toISOString();

  if (mode === 'archive') {
    const { error: memErr } = await adminClient
      .from('academy_memberships')
      .update({ status: 'suspended', updated_at: nowIso })
      .eq('academy_id', academyId)
      .eq('user_id', userId);

    if (memErr) {
      return { success: false, message: memErr.message };
    }

    const [{ data: otherMemberships }, { data: otherStudents }, { data: profile }] =
      await Promise.all([
        adminClient
          .from('academy_memberships')
          .select('academy_id, role')
          .eq('user_id', userId)
          .eq('status', 'active')
          .neq('academy_id', academyId),
        adminClient
          .from('students')
          .select('academy_id')
          .eq('linked_user_id', userId)
          .eq('status', 'active')
          .neq('academy_id', academyId),
        adminClient
          .from('profiles')
          .select('academy_id, role, platform_role')
          .eq('id', userId)
          .maybeSingle(),
      ]);

    const activeOtherMem = (otherMemberships || [])[0];
    const activeOtherStu = (otherStudents || [])[0];

    if (activeOtherMem || activeOtherStu) {
      if (
        profile &&
        profile.platform_role !== 'platform_admin' &&
        profile.academy_id === academyId
      ) {
        const nextAcademyId = activeOtherMem?.academy_id || activeOtherStu?.academy_id;
        const nextRole = activeOtherMem?.role || 'student';
        const { error: profErr } = await adminClient
          .from('profiles')
          .update({
            academy_id: nextAcademyId,
            role: nextRole,
            account_status: 'active',
            updated_at: nowIso,
          })
          .eq('id', userId);

        if (profErr) {
          return { success: false, message: profErr.message };
        }
      }
      return { success: true };
    }

    const { error: suspendErr } = await adminClient
      .from('profiles')
      .update({ account_status: 'suspended', updated_at: nowIso })
      .eq('id', userId);

    if (suspendErr) {
      return { success: false, message: suspendErr.message };
    }

    return { success: true };
  }

  // Restore mode
  const { data: existingMem } = await adminClient
    .from('academy_memberships')
    .select('id')
    .eq('academy_id', academyId)
    .eq('user_id', userId)
    .maybeSingle();

  if (existingMem) {
    const { error: memErr } = await adminClient
      .from('academy_memberships')
      .update({ status: 'active', updated_at: nowIso })
      .eq('id', existingMem.id);

    if (memErr) {
      return { success: false, message: memErr.message };
    }
  } else if (roleInAcademy === 'teacher') {
    await adminClient.from('academy_memberships').upsert({
      academy_id: academyId,
      user_id: userId,
      role: 'teacher',
      status: 'active',
    });
  }

  const { data: profile } = await adminClient
    .from('profiles')
    .select('academy_id, account_status')
    .eq('id', userId)
    .maybeSingle();

  const updatePayload: Record<string, any> = {
    account_status: 'active',
    updated_at: nowIso,
  };
  if (!profile?.academy_id) {
    updatePayload.academy_id = academyId;
  }

  const { error: profErr } = await adminClient
    .from('profiles')
    .update(updatePayload)
    .eq('id', userId);

  if (profErr) {
    return { success: false, message: profErr.message };
  }

  return { success: true };
}
