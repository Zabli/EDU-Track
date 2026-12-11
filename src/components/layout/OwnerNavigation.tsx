'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  BarChart3,
  BookOpen,
  ClipboardCheck,
  FileSpreadsheet,
  Users,
  GraduationCap,
  CalendarCheck2,
  CreditCard,
  DollarSign,
  Clock,
  UserX,
  FileCheck2,
  Palette,
  Menu,
  X,
  LogOut,
  ChevronRight,
} from 'lucide-react';
import { logoutAction } from '@/lib/auth/actions';

export interface OwnerNavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
}

export interface OwnerNavGroup {
  heading: string;
  items: OwnerNavItem[];
}

export const OWNER_NAV_GROUPS: OwnerNavGroup[] = [
  {
    heading: 'Overview',
    items: [
      { label: 'Dashboard', href: '/owner', icon: LayoutDashboard },
      { label: 'Reports & Analytics', href: '/owner/reports', icon: BarChart3 },
    ],
  },
  {
    heading: 'Academics',
    items: [
      { label: 'Classes & Batches', href: '/owner/classes', icon: BookOpen },
      { label: 'Attendance', href: '/owner/attendance', icon: ClipboardCheck },
      { label: 'Tests & Exams', href: '/owner/tests', icon: FileSpreadsheet },
    ],
  },
  {
    heading: 'People',
    items: [
      { label: 'Students', href: '/owner/students', icon: Users },
      { label: 'Teachers', href: '/owner/teachers', icon: GraduationCap },
      { label: 'Teacher Attendance', href: '/owner/teachers/attendance', icon: CalendarCheck2 },
    ],
  },
  {
    heading: 'Finance',
    items: [
      { label: 'Fees', href: '/owner/fees', icon: CreditCard },
      { label: 'Teacher Payments', href: '/owner/teachers/payments', icon: DollarSign },
    ],
  },
  {
    heading: 'Requests',
    items: [
      { label: 'Account Approvals', href: '/owner/students/pending', icon: Clock },
      { label: 'Removal Requests', href: '/owner/students/removal-requests', icon: UserX },
      { label: 'Leave Requests', href: '/owner/leave', icon: FileCheck2 },
    ],
  },
  {
    heading: 'Settings',
    items: [
      { label: 'Branding', href: '/owner/branding', icon: Palette },
    ],
  },
];

function isOwnerRouteActive(pathname: string, href: string): boolean {
  if (href === '/owner') {
    return pathname === '/owner';
  }
  if (href === '/owner/students') {
    return pathname === '/owner/students';
  }
  if (href === '/owner/teachers') {
    return pathname === '/owner/teachers';
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function OwnerSidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();

  return (
    <div className="space-y-4">
      {OWNER_NAV_GROUPS.map((group) => (
        <div key={group.heading}>
          <div className="px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-white/55">
            {group.heading}
          </div>
          <div className="space-y-0.5">
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive = isOwnerRouteActive(pathname, item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] transition-colors ${
                    isActive
                      ? 'bg-white/15 text-white font-medium border border-white/15'
                      : 'text-white/80 hover:text-white hover:bg-white/10 font-normal border border-transparent'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-white/65'}`}
                  />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

const PRIMARY_MOBILE_TABS = [
  { label: 'Dashboard', href: '/owner', icon: LayoutDashboard },
  { label: 'Students', href: '/owner/students', icon: Users },
  { label: 'Attendance', href: '/owner/attendance', icon: ClipboardCheck },
  { label: 'Fees', href: '/owner/fees', icon: CreditCard },
];

const MORE_MENU_GROUPS = OWNER_NAV_GROUPS.map((group) => ({
  ...group,
  items: group.items.filter(
    (item) => !PRIMARY_MOBILE_TABS.some((tab) => tab.href === item.href)
  ),
})).filter((group) => group.items.length > 0);

export function OwnerMobileBottomNav() {
  const pathname = usePathname();
  const [moreOpen, setMoreOpen] = useState(false);

  const isPrimaryTabActive = PRIMARY_MOBILE_TABS.some((tab) =>
    isOwnerRouteActive(pathname, tab.href)
  );
  const isMoreActive = moreOpen || (!isPrimaryTabActive && pathname.startsWith('/owner/'));

  return (
    <>
      {moreOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]"
            onClick={() => setMoreOpen(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="More navigation links"
            className="fixed bottom-0 inset-x-0 bg-white rounded-t-lg border-t border-stripe-hairline max-h-[82vh] overflow-y-auto p-4 pb-6"
          >
            <div className="flex items-center justify-between pb-3 mb-3 border-b border-stripe-hairline">
              <div>
                <h2 className="text-sm font-medium text-stripe-ink">More Menu</h2>
                <p className="text-xs text-stripe-ink-mute">
                  Teachers, batches, requests, settings & account
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Close More Menu"
                className="p-2 rounded-lg border border-stripe-hairline text-stripe-ink-secondary hover:bg-stripe-canvas-soft min-h-[44px] min-w-[44px] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4">
              {MORE_MENU_GROUPS.map((group) => (
                <div key={group.heading}>
                  <div className="px-1 mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-stripe-ink-mute">
                    {group.heading}
                  </div>
                  <div className="grid grid-cols-1 gap-1.5">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active = isOwnerRouteActive(pathname, item.href);

                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={() => setMoreOpen(false)}
                          className={`flex items-center justify-between px-3 py-2.5 rounded-lg border text-sm min-h-[44px] transition-colors ${
                            active
                              ? 'border-brand-primary bg-brand-primary-light/60 text-brand-primary font-medium'
                              : 'border-stripe-hairline bg-white text-stripe-ink hover:bg-stripe-canvas-soft'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <Icon className="w-4 h-4 shrink-0 text-brand-primary" />
                            <span className="truncate">{item.label}</span>
                          </span>
                          <ChevronRight className="w-4 h-4 shrink-0 text-stripe-ink-mute" />
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-5 pt-4 border-t border-stripe-hairline">
              <form action={logoutAction}>
                <button
                  type="submit"
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-red-200 bg-red-50 text-sm font-medium text-red-700 hover:bg-red-100 min-h-[44px] transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign Out</span>
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      <nav
        aria-label="Principal mobile navigation"
        className="fixed bottom-0 inset-x-0 z-40 bg-white border-t border-stripe-hairline lg:hidden"
      >
        <div className="grid grid-cols-5 h-16">
          {PRIMARY_MOBILE_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = isOwnerRouteActive(pathname, tab.href);

            return (
              <Link
                key={tab.href}
                href={tab.href}
                className={`flex flex-col items-center justify-center gap-1 px-1 text-[11px] transition-colors min-h-[44px] ${
                  active
                    ? 'text-brand-primary font-medium'
                    : 'text-stripe-ink-secondary hover:text-stripe-ink font-normal'
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? 'text-brand-primary' : 'text-stripe-ink-mute'}`} />
                <span className="truncate max-w-full">{tab.label}</span>
              </Link>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-expanded={moreOpen}
            className={`flex flex-col items-center justify-center gap-1 px-1 text-[11px] transition-colors min-h-[44px] ${
              isMoreActive
                ? 'text-brand-primary font-medium'
                : 'text-stripe-ink-secondary hover:text-stripe-ink font-normal'
            }`}
          >
            <Menu className={`w-4 h-4 ${isMoreActive ? 'text-brand-primary' : 'text-stripe-ink-mute'}`} />
            <span>More</span>
          </button>
        </div>
      </nav>
    </>
  );
}
