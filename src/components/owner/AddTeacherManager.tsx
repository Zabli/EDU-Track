'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  GraduationCap,
  UserPlus,
  Copy,
  Check,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Phone,
  Mail,
  X,
  Archive,
  RotateCcw,
  Trash2,
  Search,
  Edit3,
  Wallet,
} from 'lucide-react';
import { createTeacherAccount } from '@/lib/onboarding/actions';
import {
  toggleTeacherArchiveStatus,
  deleteTeacherPermanently,
  updateTeacherDetails,
  addTeacherPayTerm,
} from '@/lib/academy/coreActions';
import { formatPakistaniMobileDisplay } from '@/lib/formatters/studentFields';
import {
  formatPayTermAmount,
  formatPayTermDate,
  formatPayTermSummary,
  getFirstDayOfMonth,
  getPayTypeLabel,
  resolveTeacherPayTermState,
  type TeacherPayTermRecord,
  type TeacherPayType,
} from '@/lib/teachers/payTerms';

export interface TeacherRecordItem {
  id: string;
  name: string;
  email: string | null;
  phone_number: string | null;
  subject?: string | null;
  account_status: 'active' | 'archived' | string;
  assignedBatches?: Array<{ id: string; name: string; className: string }>;
  hasHistory?: boolean;
  isMultiAcademy?: boolean;
  payTerms?: TeacherPayTermRecord[];
}

interface Props {
  academyId: string;
  teachers: TeacherRecordItem[];
  canPermanentDelete?: boolean;
  todayDate?: string;
}

interface CreatedTeacherCredentials {
  name: string;
  email: string;
  subject: string | null;
  tempPassword: string;
}

export function AddTeacherManager({
  academyId,
  teachers: initialTeachers,
  canPermanentDelete = false,
  todayDate = new Date().toISOString().slice(0, 10),
}: Props) {
  const [teachers, setTeachers] = useState<TeacherRecordItem[]>(initialTeachers);
  const [statusFilter, setStatusFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [createdCredentials, setCreatedCredentials] = useState<CreatedTeacherCredentials | null>(null);
  const [copiedPassword, setCopiedPassword] = useState(false);
  const [copiedAll, setCopiedAll] = useState(false);
  const [confirmArchiveTeacher, setConfirmArchiveTeacher] = useState<TeacherRecordItem | null>(null);
  const [deletingTeacher, setDeletingTeacher] = useState<TeacherRecordItem | null>(null);
  const [editingTeacher, setEditingTeacher] = useState<TeacherRecordItem | null>(null);
  const [payTermsTeacher, setPayTermsTeacher] = useState<TeacherRecordItem | null>(null);
  const [payTypeInput, setPayTypeInput] = useState<TeacherPayType>('fixed_monthly');
  const [payAmountInput, setPayAmountInput] = useState<string>('');
  const [payEffectiveInput, setPayEffectiveInput] = useState<string>(todayDate);

  async function handleAddTeacher(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFeedback(null);
    setCreatedCredentials(null);
    setCopiedPassword(false);
    setCopiedAll(false);
    setLoading(true);

    try {
      const formEl = e.currentTarget;
      const formData = new FormData(formEl);
      formData.set('academyId', academyId);

      const res = await createTeacherAccount(formData);
      if (res.success && res.tempPassword && res.teacher) {
        setFeedback({ type: 'success', message: res.message });
        setCreatedCredentials({
          name: res.teacher.name,
          email: res.teacher.email,
          subject: res.teacher.subject,
          tempPassword: res.tempPassword,
        });
        setTeachers((prev) => [
          {
            id: res.teacher!.id,
            name: res.teacher!.name,
            email: res.teacher!.email,
            phone_number: res.teacher!.phone,
            subject: res.teacher!.subject,
            account_status: 'active',
            assignedBatches: [],
            hasHistory: false,
          },
          ...prev,
        ]);
        formEl.reset();
      } else {
        setFeedback({ type: 'error', message: res.message });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to create teacher login.';
      setFeedback({ type: 'error', message: msg });
    } finally {
      setLoading(false);
    }
  }

  function handleCopyPassword(password: string) {
    navigator.clipboard.writeText(password);
    setCopiedPassword(true);
    setTimeout(() => setCopiedPassword(false), 2500);
  }

  function handleCopyAll(creds: CreatedTeacherCredentials) {
    const payload = `Teacher Name: ${creds.name}\nEmail: ${creds.email}\nOne-Time Temporary Password: ${creds.tempPassword}\nSign In URL: /login`;
    navigator.clipboard.writeText(payload);
    setCopiedAll(true);
    setTimeout(() => setCopiedAll(false), 2500);
  }

  return (
    <div className="space-y-8">
      {/* Feedback banner */}
      {feedback && (
        <div
          className={`p-4 rounded-lg border text-sm flex items-start gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* One-Time Temporary Password Box (Shown Only Once) */}
      {createdCredentials && (
        <div className="p-6 rounded-lg bg-amber-50 border border-amber-300">
          <div className="flex items-start justify-between gap-4 mb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                Teacher Login Created: {createdCredentials.name}
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                Login Email: <strong className="font-mono">{createdCredentials.email}</strong>
                {createdCredentials.subject ? ` • Subject: ${createdCredentials.subject}` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCreatedCredentials(null)}
              aria-label="Dismiss temporary password box"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-amber-100 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 rounded-lg bg-white border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800 block">
                One-Time Temporary Password
              </span>
              <div className="mt-1 font-mono text-lg font-bold text-slate-900 select-all break-all">
                {createdCredentials.tempPassword}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleCopyPassword(createdCredentials.tempPassword)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-brand-primary text-xs font-semibold text-white bg-brand-primary hover:bg-brand-primary-hover transition-colors"
              >
                {copiedPassword ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copiedPassword ? 'Copied!' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={() => handleCopyAll(createdCredentials)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition-colors"
              >
                {copiedAll ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedAll ? 'Details Copied' : 'Copy Details'}
              </button>
            </div>
          </div>

          <p className="mt-3 text-xs font-medium text-amber-900 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <span>
              This temporary password is shown only once. Copy it now and share it safely with the teacher—they will be required to change it the first time they log in.
            </span>
          </p>
        </div>
      )}

      {/* Add Teacher Form */}
      <div className="bg-white rounded-lg border border-slate-200 p-6">
        <div className="flex items-center gap-2.5 mb-5">
          <div className="w-9 h-9 rounded-lg bg-brand-primary-soft text-brand-primary flex items-center justify-center">
            <UserPlus className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">Add Teacher</h3>
            <p className="text-xs text-slate-500">
              Create a teacher login directly for your academy. A random temporary password will be generated once.
            </p>
          </div>
        </div>

        <form onSubmit={handleAddTeacher} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label htmlFor="teacherName" className="block text-xs font-semibold text-slate-700 mb-1">
              Teacher Name <span className="text-rose-600">*</span>
            </label>
            <input
              id="teacherName"
              name="teacherName"
              type="text"
              required
              placeholder="e.g. Ayesha Khan"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="phone" className="block text-xs font-semibold text-slate-700 mb-1">
              Phone <span className="text-rose-600">*</span>
            </label>
            <input
              id="phone"
              name="phone"
              type="tel"
              required
              placeholder="0300-1234567"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="email" className="block text-xs font-semibold text-slate-700 mb-1">
              Email <span className="text-rose-600">*</span>
            </label>
            <input
              id="email"
              name="email"
              type="email"
              required
              placeholder="teacher@example.com"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="subject" className="block text-xs font-semibold text-slate-700 mb-1">
              Subject <span className="text-slate-600 font-normal">(Optional)</span>
            </label>
            <input
              id="subject"
              name="subject"
              type="text"
              placeholder="e.g. Mathematics, Physics"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-4 flex justify-end pt-1">
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg border border-brand-primary text-xs font-semibold text-white bg-brand-primary hover:bg-brand-primary-hover transition-colors disabled:opacity-50"
            >
              <UserPlus className="w-4 h-4" />
              {loading ? 'Creating Login...' : 'Add Teacher & Generate Password'}
            </button>
          </div>
        </form>
      </div>

      {/* Academy Teachers List with Active / Archived / All Filter */}
      <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 mr-2">
              <GraduationCap className="w-4 h-4 text-brand-primary" />
              Faculty ({teachers.filter((t) => (statusFilter === 'all' ? true : (t.account_status === 'archived' || t.account_status === 'suspended' ? 'archived' : 'active') === statusFilter)).length})
            </h3>
            {(['active', 'archived', 'all'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-semibold capitalize transition ${
                  statusFilter === tab
                    ? 'border-brand-primary bg-brand-primary text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search teachers..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 pr-3 py-1.5 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-brand-primary focus:outline-none w-full sm:w-56"
            />
          </div>
        </div>

        {(() => {
          const filteredTeachers = teachers.filter((t) => {
            const normalizedStatus =
              t.account_status === 'archived' || t.account_status === 'suspended'
                ? 'archived'
                : 'active';
            if (statusFilter !== 'all' && normalizedStatus !== statusFilter) return false;
            if (searchQuery.trim()) {
              const q = searchQuery.trim().toLowerCase();
              return (
                t.name.toLowerCase().includes(q) ||
                (t.email && t.email.toLowerCase().includes(q)) ||
                (t.subject && t.subject.toLowerCase().includes(q))
              );
            }
            return true;
          });

          if (filteredTeachers.length === 0) {
            return (
              <div className="text-center py-12 text-slate-500 text-xs">
                {teachers.length === 0
                  ? 'No teachers added yet. Use the "Add Teacher" form above to create a teacher account.'
                  : `No ${statusFilter === 'all' ? '' : statusFilter + ' '}teachers match your filter.`}
              </div>
            );
          }

          return (
            <div className="divide-y divide-slate-100">
              {filteredTeachers.map((t) => {
                const isArchived =
                  t.account_status === 'archived' || t.account_status === 'suspended';

                return (
                  <div
                    key={t.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-slate-900">{t.name}</span>
                        {t.subject && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-2xs font-semibold bg-brand-secondary-soft text-brand-secondary border border-brand-secondary">
                            <BookOpen className="w-3 h-3" />
                            {t.subject}
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded-md border text-2xs font-semibold ${
                            isArchived
                              ? 'bg-slate-100 border-slate-300 text-slate-700'
                              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          }`}
                        >
                          {isArchived ? 'Archived' : 'Active'}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-4 gap-y-1">
                        {t.email && (
                          <span className="inline-flex items-center gap-1">
                            <Mail className="w-3.5 h-3.5 text-slate-400" />
                            {t.email}
                          </span>
                        )}
                        {t.phone_number && (
                          <span className="inline-flex items-center gap-1">
                            <Phone className="w-3.5 h-3.5 text-slate-400" />
                            {formatPakistaniMobileDisplay(t.phone_number)}
                          </span>
                        )}
                        {t.assignedBatches && t.assignedBatches.length > 0 && (
                          <span className="text-slate-600 font-medium">
                            Batches: {t.assignedBatches.map((b) => b.name).join(', ')}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-600">
                        <span className="font-semibold">Pay terms:</span>{' '}
                        {formatPayTermSummary(
                          resolveTeacherPayTermState(t.payTerms || [], todayDate).currentTerm
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setModalError(null);
                          setEditingTeacher(t);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setModalError(null);
                          const curr = resolveTeacherPayTermState(
                            t.payTerms || [],
                            todayDate
                          ).currentTerm;
                          setPayTypeInput(curr?.pay_type || 'fixed_monthly');
                          setPayAmountInput(curr ? String(curr.amount) : '');
                          setPayEffectiveInput(todayDate);
                          setPayTermsTeacher(t);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-brand-primary text-xs font-semibold text-brand-primary hover:bg-brand-primary-soft transition-colors"
                      >
                        <Wallet className="w-3.5 h-3.5" />
                        Pay Terms
                      </button>

                      {!isArchived ? (
                        <button
                          type="button"
                          onClick={() => setConfirmArchiveTeacher(t)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
                        >
                          <Archive className="w-3.5 h-3.5" />
                          Archive
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmArchiveTeacher(t)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-brand-primary text-xs font-semibold text-white bg-brand-primary hover:bg-brand-primary-hover transition-colors"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Restore
                        </button>
                      )}

                      {canPermanentDelete && !t.hasHistory && (
                        <button
                          type="button"
                          onClick={() => setDeletingTeacher(t)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-50 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete permanently
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })()}
      </div>

      {/* Archive / Restore Confirmation Modal */}
      {confirmArchiveTeacher && (() => {
        const isCurrentlyArchived =
          confirmArchiveTeacher.account_status === 'archived' ||
          confirmArchiveTeacher.account_status === 'suspended';
        const assignedBatches = confirmArchiveTeacher.assignedBatches || [];

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/35 flex items-center justify-center p-4">
            <div className="bg-white rounded-lg border border-slate-200 shadow-sm max-w-md w-full p-6">
              <div className="flex items-center gap-3 mb-3">
                <div
                  className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 ${
                    isCurrentlyArchived
                      ? 'bg-brand-primary-soft border-brand-primary text-brand-primary'
                      : 'bg-amber-50 border-amber-200 text-amber-700'
                  }`}
                >
                  {isCurrentlyArchived ? (
                    <RotateCcw className="w-5 h-5" />
                  ) : (
                    <Archive className="w-5 h-5" />
                  )}
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {isCurrentlyArchived ? 'Restore Teacher?' : 'Archive Teacher?'}
                  </h3>
                  <p className="text-xs text-slate-500">{confirmArchiveTeacher.name}</p>
                </div>
              </div>

              {!isCurrentlyArchived && assignedBatches.length > 0 && (
                <div className="mb-4 p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1.5">
                  <div className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                    This teacher is still assigned to active batches:
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5">
                    {assignedBatches.map((b) => (
                      <li key={b.id}>
                        {b.name} ({b.className})
                      </li>
                    ))}
                  </ul>
                  <p className="pt-1">
                    Please reassign these batches in{' '}
                    <Link href="/owner/classes" className="font-semibold underline">
                      Classes &amp; Batches
                    </Link>{' '}
                    so students keep an active instructor.
                  </p>
                </div>
              )}

              <p className="text-xs text-slate-600 leading-relaxed mb-5">
                {isCurrentlyArchived
                  ? 'Restoring reactivates this teacher for your academy so they can sign in and access assigned classes.'
                  : 'Archiving removes this teacher from your active faculty list and blocks their login to this academy while preserving all attendance, test, and payroll history.'}
              </p>

              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setConfirmArchiveTeacher(null)}
                  disabled={actionLoading}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={async () => {
                    setActionLoading(true);
                    setFeedback(null);
                    const targetStatus = isCurrentlyArchived ? 'active' : 'archived';
                    const res = await toggleTeacherArchiveStatus(
                      confirmArchiveTeacher.id,
                      targetStatus
                    );
                    if (res.success) {
                      setTeachers((prev) =>
                        prev.map((item) =>
                          item.id === confirmArchiveTeacher.id
                            ? { ...item, account_status: targetStatus }
                            : item
                        )
                      );
                      setFeedback({ type: 'success', message: res.message });
                    } else {
                      setFeedback({ type: 'error', message: res.message });
                    }
                    setConfirmArchiveTeacher(null);
                    setActionLoading(false);
                  }}
                  className={`px-4 py-2 rounded-lg border text-xs font-semibold text-white transition disabled:opacity-50 ${
                    isCurrentlyArchived
                      ? 'border-brand-primary bg-brand-primary hover:bg-brand-primary-hover'
                      : 'border-amber-700 bg-amber-600 hover:bg-amber-700'
                  }`}
                >
                  {actionLoading
                    ? 'Updating...'
                    : isCurrentlyArchived
                    ? 'Confirm Restore'
                    : 'Confirm Archive'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Permanent Delete Teacher Confirmation Modal */}
      {deletingTeacher && (
        <div className="fixed inset-0 z-50 bg-slate-900/35 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-rose-200 shadow-sm max-w-md w-full p-6 text-center">
            <div className="w-12 h-12 rounded-lg bg-rose-100 border border-rose-200 text-rose-600 flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-7 h-7" />
            </div>
            <h3 className="text-lg font-bold text-slate-900">Permanently Delete Teacher?</h3>
            <p className="mt-1 text-xs font-semibold text-rose-700">
              Warning: This action cannot be undone.
            </p>
            <p className="mt-3 text-xs text-slate-600 leading-relaxed mb-5">
              Teacher <strong>{deletingTeacher.name}</strong> has no attendance, payroll, test, or batch history. Removing them permanently deletes their membership in this academy.
            </p>
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setDeletingTeacher(null)}
                disabled={actionLoading}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionLoading}
                onClick={async () => {
                  setActionLoading(true);
                  setFeedback(null);
                  const res = await deleteTeacherPermanently(deletingTeacher.id);
                  if (res.success) {
                    setTeachers((prev) => prev.filter((item) => item.id !== deletingTeacher.id));
                    setFeedback({ type: 'success', message: res.message });
                  } else {
                    setFeedback({ type: 'error', message: res.message });
                  }
                  setDeletingTeacher(null);
                  setActionLoading(false);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-rose-700 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" />
                {actionLoading ? 'Deleting...' : 'Yes, Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Teacher Profile Modal */}
      {editingTeacher && (
        <div className="fixed inset-0 z-50 bg-slate-900/35 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-slate-200 shadow-sm max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-brand-primary" />
                Edit Teacher Details
              </h3>
              <button
                type="button"
                onClick={() => setEditingTeacher(null)}
                className="text-slate-400 hover:text-slate-600 text-sm font-semibold"
              >
                ✕
              </button>
            </div>

            {modalError && (
              <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{modalError}</span>
              </div>
            )}

            {editingTeacher.isMultiAcademy && (
              <div className="mb-4 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>
                  This teacher belongs to more than one academy. Shared profile details (name, phone, and subject) are read-only here so changes do not affect other academies.
                </span>
              </div>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (editingTeacher.isMultiAcademy) return;
                setModalError(null);
                setFeedback(null);
                setActionLoading(true);
                const formData = new FormData(e.currentTarget);
                formData.set('teacherId', editingTeacher.id);
                const res = await updateTeacherDetails(formData);
                if (res.success && res.data) {
                  setTeachers((prev) =>
                    prev.map((item) =>
                      item.id === editingTeacher.id
                        ? {
                            ...item,
                            name: res.data.name,
                            phone_number: res.data.phone_number,
                            subject: res.data.subject,
                          }
                        : item
                    )
                  );
                  setFeedback({ type: 'success', message: res.message });
                  setEditingTeacher(null);
                } else {
                  setModalError(res.message);
                }
                setActionLoading(false);
              }}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Teacher Email <span className="text-slate-500 font-normal">(Read-only)</span>
                </label>
                <input
                  type="email"
                  value={editingTeacher.email || ''}
                  disabled
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-slate-50 text-slate-500 cursor-not-allowed"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Teacher Name <span className="text-rose-600">*</span>
                </label>
                <input
                  name="name"
                  type="text"
                  required
                  disabled={editingTeacher.isMultiAcademy}
                  defaultValue={editingTeacher.name}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Phone Number <span className="text-rose-600">*</span>
                </label>
                <input
                  name="phone"
                  type="tel"
                  required
                  disabled={editingTeacher.isMultiAcademy}
                  placeholder="03XX-XXXXXXX"
                  defaultValue={formatPakistaniMobileDisplay(editingTeacher.phone_number)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Subject <span className="text-slate-500 font-normal">(Optional)</span>
                </label>
                <input
                  name="subject"
                  type="text"
                  disabled={editingTeacher.isMultiAcademy}
                  defaultValue={editingTeacher.subject || ''}
                  placeholder="e.g. Mathematics, Physics"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingTeacher(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
                {!editingTeacher.isMultiAcademy && (
                  <button
                    type="submit"
                    disabled={actionLoading}
                    className="px-4 py-2 rounded-lg border border-brand-primary text-xs font-semibold text-white bg-brand-primary hover:bg-brand-primary-hover disabled:opacity-50"
                  >
                    {actionLoading ? 'Saving...' : 'Save Changes'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Pay Terms & Insert-Only History Modal */}
      {payTermsTeacher && (() => {
        const termState = resolveTeacherPayTermState(
          payTermsTeacher.payTerms || [],
          todayDate
        );
        const minEffective = getFirstDayOfMonth(todayDate);

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/35 flex items-center justify-center p-4">
            <div className="bg-white rounded-lg border border-slate-200 shadow-sm max-w-lg w-full max-h-[90vh] overflow-y-auto p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Wallet className="w-4 h-4 text-brand-primary" />
                    Pay Terms — {payTermsTeacher.name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Insert-only history. Past pay terms and recorded payouts never change.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPayTermsTeacher(null)}
                  className="text-slate-400 hover:text-slate-600 text-sm font-semibold"
                >
                  ✕
                </button>
              </div>

              {modalError && (
                <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{modalError}</span>
                </div>
              )}

              {/* Current & Upcoming */}
              <div className="mb-5 space-y-2.5">
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Current Pay Terms
                  </div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {formatPayTermSummary(termState.currentTerm)}
                  </div>
                </div>

                {termState.upcomingTerms.length > 0 && (
                  <div className="p-3.5 rounded-lg bg-brand-primary-light/50 border border-brand-primary/30">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-brand-primary">
                      Upcoming Scheduled Terms
                    </div>
                    <ul className="mt-1.5 space-y-1 text-xs text-slate-800">
                      {termState.upcomingTerms.map((ut) => (
                        <li key={ut.id} className="font-medium">
                          {getPayTypeLabel(ut.pay_type)}, {formatPayTermAmount(ut.pay_type, ut.amount)}, effective {formatPayTermDate(ut.effective_from)}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Change Pay Terms Form */}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setModalError(null);
                  setFeedback(null);
                  setActionLoading(true);
                  const formData = new FormData();
                  formData.set('teacherId', payTermsTeacher.id);
                  formData.set('payType', payTypeInput);
                  formData.set('amount', payAmountInput);
                  formData.set('effectiveFrom', payEffectiveInput);

                  const res = await addTeacherPayTerm(formData);
                  if (res.success && res.data) {
                    const newTerm = res.data as TeacherPayTermRecord;
                    setTeachers((prev) =>
                      prev.map((item) =>
                        item.id === payTermsTeacher.id
                          ? {
                              ...item,
                              hasHistory: true,
                              payTerms: [newTerm, ...(item.payTerms || [])],
                            }
                          : item
                      )
                    );
                    setPayTermsTeacher((prev) =>
                      prev
                        ? {
                            ...prev,
                            hasHistory: true,
                            payTerms: [newTerm, ...(prev.payTerms || [])],
                          }
                        : prev
                    );
                    setFeedback({ type: 'success', message: res.message });
                  } else {
                    setModalError(res.message);
                  }
                  setActionLoading(false);
                }}
                className="p-4 rounded-lg border border-slate-200 bg-white space-y-3 mb-5"
              >
                <div className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                  Change Pay Terms
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Pay Type <span className="text-rose-600">*</span>
                    </label>
                    <select
                      value={payTypeInput}
                      onChange={(e) => setPayTypeInput(e.target.value as TeacherPayType)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white focus:ring-2 focus:ring-brand-primary focus:outline-none"
                    >
                      <option value="fixed_monthly">Fixed monthly</option>
                      <option value="per_lecture">Per lecture</option>
                      <option value="per_student">Per student</option>
                      <option value="percent_of_batch_fee">Percentage of batch fee</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {payTypeInput === 'percent_of_batch_fee' ? 'Percentage (0–100) *' : 'Amount (PKR) *'}
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      max={payTypeInput === 'percent_of_batch_fee' ? 100 : undefined}
                      required
                      value={payAmountInput}
                      onChange={(e) => setPayAmountInput(e.target.value)}
                      placeholder={payTypeInput === 'percent_of_batch_fee' ? 'e.g. 60' : 'e.g. 30000'}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-brand-primary focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Effective From <span className="text-rose-600">*</span>{' '}
                    <span className="text-slate-500 font-normal">(Earliest: {minEffective})</span>
                  </label>
                  <input
                    type="date"
                    required
                    min={minEffective}
                    value={payEffectiveInput}
                    onChange={(e) => setPayEffectiveInput(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-brand-primary focus:outline-none"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={actionLoading}
                    className="px-4 py-2 rounded-lg border border-brand-primary text-xs font-semibold text-white bg-brand-primary hover:bg-brand-primary-hover disabled:opacity-50"
                  >
                    {actionLoading ? 'Saving...' : 'Save New Pay Terms'}
                  </button>
                </div>
              </form>

              {/* History List */}
              <div>
                <div className="text-xs font-bold text-slate-900 uppercase tracking-wide mb-2">
                  Pay Terms History ({termState.history.length})
                </div>
                {termState.history.length === 0 ? (
                  <p className="text-xs text-slate-500">No pay terms recorded yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {termState.history.map((item) => (
                      <div key={item.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-semibold text-slate-900">
                            {getPayTypeLabel(item.pay_type)} — {formatPayTermAmount(item.pay_type, item.amount)}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Effective from {formatPayTermDate(item.effective_from)}
                          </div>
                        </div>
                        {termState.currentTerm?.id === item.id && (
                          <span className="px-2 py-0.5 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-800 text-[11px] font-semibold">
                            Current
                          </span>
                        )}
                        {item.effective_from > todayDate && (
                          <span className="px-2 py-0.5 rounded-md border border-brand-primary/30 bg-brand-primary-light/60 text-brand-primary text-[11px] font-semibold">
                            Upcoming
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
