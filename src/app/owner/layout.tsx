import React from 'react';
import { AcademyProtectedLayout } from '@/components/layout/AcademyProtectedLayout';

export default function OwnerLayout({ children }: { children: React.ReactNode }) {
  return <AcademyProtectedLayout expectedRole="owner">{children}</AcademyProtectedLayout>;
}
