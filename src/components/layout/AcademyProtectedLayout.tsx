import React from 'react';
import { AcademyThemeProvider } from '@/components/layout/AcademyThemeProvider';
import { getAuthenticatedUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { ForcePasswordChangeScreen } from '@/components/common/ForcePasswordChangeScreen';
import { OwnerMobileBottomNav } from '@/components/layout/OwnerNavigation';

interface Props {
  expectedRole: 'owner' | 'teacher';
  children: React.ReactNode;
}

export async function AcademyProtectedLayout({ expectedRole, children }: Props) {
  const user = await getAuthenticatedUser();

  let mustChangePassword = false;
  if (user && user.role === expectedRole && user.platformRole !== 'platform_admin') {
    const supabase = createClient();

    const { data: profile, error: profileErr } = await supabase
      .from('profiles')
      .select('must_change_password')
      .eq('id', user.userId)
      .maybeSingle();

    if (!profileErr && profile) {
      mustChangePassword = Boolean(profile.must_change_password);
    } else {
      // Fallback to auth user_metadata if migration 013 hasn't been executed yet
      const { data: authData } = await supabase.auth.getUser();
      mustChangePassword = Boolean(authData?.user?.user_metadata?.must_change_password);
    }
  }

  return (
    <AcademyThemeProvider>
      {mustChangePassword && user ? (
        <ForcePasswordChangeScreen
          userName={user.fullName}
          userEmail={user.email}
          academyName={user.academyName}
          role={expectedRole}
        />
      ) : expectedRole === 'owner' ? (
        <div className="min-h-screen pb-20 lg:pb-0">
          {children}
          <OwnerMobileBottomNav />
        </div>
      ) : (
        children
      )}
    </AcademyThemeProvider>
  );
}
