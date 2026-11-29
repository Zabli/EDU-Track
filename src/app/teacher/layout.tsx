import React from 'react';
import { AcademyProtectedLayout } from '@/components/layout/AcademyProtectedLayout';

export default function TeacherLayout({ children }: { children: React.ReactNode }) {
  return <AcademyProtectedLayout expectedRole="teacher">{children}</AcademyProtectedLayout>;
}
