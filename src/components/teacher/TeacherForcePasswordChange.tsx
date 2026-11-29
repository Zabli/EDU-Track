'use client';

import { ForcePasswordChangeScreen, type ForcePasswordChangeProps } from '@/components/common/ForcePasswordChangeScreen';

export function TeacherForcePasswordChange(props: ForcePasswordChangeProps) {
  return <ForcePasswordChangeScreen {...props} role={props.role || 'teacher'} />;
}
