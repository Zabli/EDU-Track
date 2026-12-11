'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Bell,
  Plus,
  ChevronDown,
  UserPlus,
  GraduationCap,
  BookOpen,
  CheckCircle2,
  ArrowRight,
  X,
} from 'lucide-react';

export interface SetupStepItem {
  id: string;
  label: string;
  done: boolean;
  href: string;
}

export function GettingStartedCard({
  academyId,
  steps,
}: {
  academyId: string;
  steps: SetupStepItem[];
}) {
  const completedCount = steps.filter((s) => s.done).length;
  const totalCount = steps.length;
  const allDone = completedCount === totalCount;
  const firstPending = steps.find((s) => !s.done);
  const progressPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  // For completed setup: display "Setup complete" once per academy, then hide permanently
  const [completeBannerVisible, setCompleteBannerVisible] = useState(false);

  useEffect(() => {
    if (!allDone) return;
    const storageKey = `edutrack_owner_setup_complete_${academyId}`;
    try {
      const alreadySeen = window.localStorage.getItem(storageKey);
      if (!alreadySeen) {
        setCompleteBannerVisible(true);
        window.localStorage.setItem(storageKey, '1');
      }
    } catch {
      // Ignore storage access errors in restricted browsers
    }
  }, [academyId, allDone]);

  if (allDone) {
    if (!completeBannerVisible) return null;

    return (
      <div className="mb-6 bg-emerald-50 border border-emerald-200 rounded-lg p-4 sm:p-5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-emerald-100 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-emerald-900">Setup complete</h2>
            <p className="text-xs text-emerald-800">
              Your academy profile, batches, fee structure, faculty, and initial students are all ready.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setCompleteBannerVisible(false)}
          aria-label="Dismiss setup complete banner"
          className="p-2 rounded-lg text-emerald-800 hover:bg-emerald-100 transition-colors shrink-0 min-h-[40px] min-w-[40px] flex items-center justify-center"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="mb-6 bg-white rounded-lg border border-stripe-hairline p-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h2 className="text-base font-medium text-stripe-ink">Getting Started</h2>
            <span className="px-2 py-0.5 rounded-md border border-brand-primary/30 bg-brand-primary-light/60 text-brand-primary text-xs font-medium tabular-nums">
              {completedCount} of {totalCount} done
            </span>
          </div>
          <p className="mt-1 text-xs text-stripe-ink-mute">
            Complete these five essentials to get your academy running smoothly.
          </p>
        </div>

        {firstPending && (
          <Link
            href={firstPending.href}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-brand-primary hover:bg-brand-primary-hover text-white text-xs font-medium transition-colors shrink-0 min-h-[40px]"
          >
            <span>Continue setup</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        )}
      </div>

      {/* Single progress bar */}
      <div className="mt-4 w-full h-2 rounded-full bg-slate-100 overflow-hidden">
        <div
          className="h-full bg-brand-primary transition-all duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
        {steps.map((step, index) => (
          <Link
            key={step.id}
            href={step.href}
            className={`px-3 py-2 rounded-lg border text-xs flex items-center gap-2 transition-colors ${
              step.done
                ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800'
                : 'border-stripe-hairline bg-stripe-canvas-soft/60 text-stripe-ink hover:border-brand-primary'
            }`}
          >
            {step.done ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            ) : (
              <span className="w-4 h-4 rounded-full border border-slate-300 bg-white text-[10px] font-semibold text-stripe-ink-secondary flex items-center justify-center shrink-0">
                {index + 1}
              </span>
            )}
            <span className="truncate font-medium">{step.label}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

export function OwnerQuickActionsBar({
  pendingRequestsCount,
  bellHref,
}: {
  pendingRequestsCount: number;
  bellHref: string;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  return (
    <div className="flex items-center gap-2.5">
      {/* Notification Bell linking to pending requests */}
      <Link
        href={bellHref}
        aria-label={`Account Approvals, Removal Requests, Leave Requests (${pendingRequestsCount} pending)`}
        title="View Account Approvals, Removal Requests & Leave Requests"
        className="relative inline-flex items-center justify-center w-10 h-10 rounded-lg border border-stripe-hairline bg-white text-stripe-ink-secondary hover:border-brand-primary hover:text-brand-primary transition-colors"
      >
        <Bell className="w-4 h-4" />
        {pendingRequestsCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1 rounded-full bg-amber-600 text-white text-[11px] font-semibold flex items-center justify-center tabular-nums">
            {pendingRequestsCount > 99 ? '99+' : pendingRequestsCount}
          </span>
        )}
      </Link>

      {/* Desktop quick actions */}
      <div className="hidden sm:flex items-center gap-2.5">
        <Link
          href="/owner/students"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium text-stripe-ink-secondary bg-white border border-stripe-hairline hover:bg-stripe-canvas-soft hover:border-brand-primary hover:text-brand-primary transition-colors min-h-[40px]"
        >
          <UserPlus className="w-3.5 h-3.5 text-brand-primary" />
          <span>New Admission</span>
        </Link>
        <Link
          href="/owner/teachers"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-brand-primary text-xs font-medium text-white bg-brand-primary hover:bg-brand-primary-hover transition-colors min-h-[40px]"
        >
          <GraduationCap className="w-3.5 h-3.5" />
          <span>Invite Teacher</span>
        </Link>
      </div>

      {/* Phone single "+ New" dropdown menu */}
      <div ref={menuRef} className="relative sm:hidden">
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-expanded={menuOpen}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-brand-primary text-xs font-medium text-white bg-brand-primary hover:bg-brand-primary-hover transition-colors min-h-[40px]"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New</span>
          <ChevronDown className="w-3.5 h-3.5" />
        </button>

        {menuOpen && (
          <div
            role="menu"
            className="absolute right-0 mt-2 w-48 bg-white rounded-lg border border-slate-300 py-1.5 z-30"
          >
            <Link
              href="/owner/students"
              onClick={() => setMenuOpen(false)}
              className="flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-medium text-stripe-ink hover:bg-stripe-canvas-soft"
            >
              <UserPlus className="w-3.5 h-3.5 text-brand-primary" />
              <span>New Admission</span>
            </Link>
            <Link
              href="/owner/teachers"
              onClick={() => setMenuOpen(false)}
              className="flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-medium text-stripe-ink hover:bg-stripe-canvas-soft"
            >
              <GraduationCap className="w-3.5 h-3.5 text-brand-primary" />
              <span>Invite Teacher</span>
            </Link>
            <Link
              href="/owner/classes"
              onClick={() => setMenuOpen(false)}
              className="flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-medium text-stripe-ink hover:bg-stripe-canvas-soft"
            >
              <BookOpen className="w-3.5 h-3.5 text-brand-primary" />
              <span>Create Batch</span>
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
