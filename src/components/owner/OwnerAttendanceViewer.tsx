'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Calendar,
  CheckCircle2,
  XCircle,
  Clock,
  ChevronDown,
  ChevronUp,
  BookOpen,
  Eye,
  Users,
} from 'lucide-react';
import type {
  OwnerAttendanceOverview,
  StudentDayAttendanceStatus,
} from '@/lib/attendance/owner-overview';

function getStatusBadge(status: StudentDayAttendanceStatus) {
  switch (status) {
    case 'present':
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 text-xs font-medium">
          <CheckCircle2 className="w-3 h-3" />
          Present
        </span>
      );
    case 'absent':
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md border border-red-200 bg-red-50 text-red-700 text-xs font-medium">
          <XCircle className="w-3 h-3" />
          Absent
        </span>
      );
    case 'late':
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md border border-amber-200 bg-amber-50 text-amber-700 text-xs font-medium">
          <Clock className="w-3 h-3" />
          Late
        </span>
      );
    case 'leave':
    case 'excused':
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md border border-sky-200 bg-sky-50 text-sky-700 text-xs font-medium capitalize">
          {status}
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md border border-stripe-hairline bg-slate-50 text-stripe-ink-mute text-xs font-medium">
          Not marked
        </span>
      );
  }
}

export function OwnerAttendanceViewer({ overview }: { overview: OwnerAttendanceOverview }) {
  const router = useRouter();
  const [expandedBatchId, setExpandedBatchId] = useState<string | null>(null);

  const handleDateChange = (nextDate: string) => {
    if (!nextDate) return;
    setExpandedBatchId(null);
    router.push(`/owner/attendance?date=${encodeURIComponent(nextDate)}`);
  };

  const allBatchesMarked =
    overview.totalBatches > 0 && overview.markedBatches === overview.totalBatches;

  return (
    <div className="space-y-6">
      {/* Date Filter & Read-Only Banner */}
      <div className="bg-white rounded-lg border border-stripe-hairline p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <label
            htmlFor="attendance-date-picker"
            className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-stripe-ink-secondary"
          >
            <Calendar className="w-4 h-4 text-brand-primary" />
            <span>Attendance Date</span>
          </label>
          <input
            id="attendance-date-picker"
            type="date"
            value={overview.date}
            onChange={(e) => handleDateChange(e.target.value)}
            className="px-3 py-2 rounded-lg border border-stripe-hairline text-sm text-stripe-ink bg-white focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/20 outline-none min-h-[40px]"
          />
          {overview.date !== overview.todayDate && (
            <button
              type="button"
              onClick={() => handleDateChange(overview.todayDate)}
              className="px-3 py-2 rounded-lg border border-stripe-hairline text-xs font-medium text-brand-primary hover:bg-brand-primary-light/50 transition-colors min-h-[40px]"
            >
              Jump to Today
            </button>
          )}
        </div>

        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-stripe-hairline bg-stripe-canvas-soft text-xs text-stripe-ink-secondary">
          <Eye className="w-3.5 h-3.5 text-brand-primary shrink-0" />
          <span>Read-only overview — Teachers mark daily registers</span>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-lg border border-stripe-hairline p-4 sm:p-5">
          <div className="text-xs font-medium text-stripe-ink-mute uppercase tracking-wide">
            Batches Marked
          </div>
          <div className="mt-2 text-2xl font-light tracking-tight text-stripe-ink">
            {overview.markedBatches} of {overview.totalBatches}
          </div>
        </div>

        <div className="bg-white rounded-lg border border-stripe-hairline p-4 sm:p-5">
          <div className="text-xs font-medium text-stripe-ink-mute uppercase tracking-wide">
            Present
          </div>
          <div className="mt-2 text-2xl font-light tracking-tight text-emerald-700">
            {overview.totalPresent}
          </div>
        </div>

        <div className="bg-white rounded-lg border border-stripe-hairline p-4 sm:p-5">
          <div className="text-xs font-medium text-stripe-ink-mute uppercase tracking-wide">
            Absent
          </div>
          <div className="mt-2 text-2xl font-light tracking-tight text-red-700">
            {overview.totalAbsent}
          </div>
        </div>

        <div className="bg-white rounded-lg border border-stripe-hairline p-4 sm:p-5">
          <div className="text-xs font-medium text-stripe-ink-mute uppercase tracking-wide">
            Overall Rate
          </div>
          <div className="mt-2 text-2xl font-light tracking-tight text-stripe-ink">
            {allBatchesMarked && overview.overallAttendancePct !== null
              ? `${overview.overallAttendancePct}%`
              : overview.totalBatches === 0
              ? '—'
              : `${overview.markedBatches}/${overview.totalBatches}`}
          </div>
        </div>
      </div>

      {/* Batches List */}
      {overview.batches.length === 0 ? (
        <div className="bg-white rounded-lg border border-stripe-hairline p-10 text-center">
          <BookOpen className="w-10 h-10 text-stripe-ink-mute mx-auto mb-3" />
          <h2 className="text-base font-medium text-stripe-ink">No active batches yet</h2>
          <p className="mt-1 text-sm text-stripe-ink-mute max-w-md mx-auto">
            Create your first class batch and enroll students so teachers can mark daily attendance.
          </p>
          <Link
            href="/owner/classes"
            className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-brand-primary hover:bg-brand-primary-hover text-white text-xs font-medium transition-colors min-h-[40px]"
          >
            Create your first batch
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {overview.batches.map((batch) => {
            const isExpanded = expandedBatchId === batch.batchId;

            return (
              <div
                key={batch.batchId}
                className="bg-white rounded-lg border border-stripe-hairline overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() =>
                    setExpandedBatchId(isExpanded ? null : batch.batchId)
                  }
                  aria-expanded={isExpanded}
                  className="w-full text-left p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-stripe-canvas-soft/60 transition-colors min-h-[56px]"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-medium text-stripe-ink truncate">
                        {batch.name}
                      </h3>
                      {batch.marked ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 text-xs font-medium">
                          <CheckCircle2 className="w-3 h-3" />
                          Marked
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-amber-200 bg-amber-50 text-amber-700 text-xs font-medium">
                          <Clock className="w-3 h-3" />
                          Not marked
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-stripe-ink-mute">
                      {batch.className}
                      {batch.subject ? ` • ${batch.subject}` : ''}
                      {batch.teacherName ? ` • Teacher: ${batch.teacherName}` : ''}
                      {` • ${batch.totalStudents} student${batch.totalStudents === 1 ? '' : 's'}`}
                    </p>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="px-2.5 py-1 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 font-medium">
                        Present: {batch.presentCount}
                      </span>
                      <span className="px-2.5 py-1 rounded-md border border-red-200 bg-red-50 text-red-700 font-medium">
                        Absent: {batch.absentCount}
                      </span>
                      {batch.lateCount > 0 && (
                        <span className="px-2.5 py-1 rounded-md border border-amber-200 bg-amber-50 text-amber-700 font-medium">
                          Late: {batch.lateCount}
                        </span>
                      )}
                      {batch.leaveCount > 0 && (
                        <span className="px-2.5 py-1 rounded-md border border-sky-200 bg-sky-50 text-sky-700 font-medium">
                          Leave: {batch.leaveCount}
                        </span>
                      )}
                    </div>

                    <span className="p-1.5 rounded-lg border border-stripe-hairline text-stripe-ink-secondary bg-white">
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </span>
                  </div>
                </button>

                {isExpanded && (
                  <div className="border-t border-stripe-hairline bg-stripe-canvas-soft/40 p-4 sm:p-5">
                    {batch.students.length === 0 ? (
                      <div className="py-6 text-center text-sm text-stripe-ink-mute flex flex-col items-center gap-2">
                        <Users className="w-6 h-6 text-stripe-ink-mute" />
                        <span>No students assigned to this batch yet.</span>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {batch.students.map((student) => (
                          <div
                            key={student.studentId}
                            className="bg-white rounded-lg border border-stripe-hairline px-3.5 py-2.5 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-stripe-ink truncate">
                                {student.name}
                              </div>
                              <div className="text-xs text-stripe-ink-mute truncate">
                                {student.className}
                                {student.note ? ` • ${student.note}` : ''}
                              </div>
                            </div>
                            <div className="shrink-0">{getStatusBadge(student.status)}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
