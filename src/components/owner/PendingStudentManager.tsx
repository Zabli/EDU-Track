'use client';

import { useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Clock,
  ShieldCheck,
  AlertCircle,
  KeyRound,
  Search,
} from 'lucide-react';
import { approvePendingStudent, rejectPendingStudent } from '@/lib/onboarding/actions';
import { formatDatePk } from '@/lib/formatters/date';
import { maskBformCnicDisplay } from '@/lib/formatters/studentFields';

export interface StudentAccountClaimItem {
  id: string;
  name: string;
  class_name: string;
  bform_cnic: string | null;
  email: string | null;
  parent_name: string | null;
  parent_phone: string | null;
  is_verified: boolean;
  claim_status: 'pending' | 'approved' | 'rejected';
  claim_reviewed_by_name: string | null;
  claim_reviewed_at: string | null;
  claim_review_notes: string | null;
  claim_requested_at: string;
}

interface Props {
  students: StudentAccountClaimItem[];
  currentUserName?: string;
}

export function PendingStudentManager({
  students: initialStudents,
  currentUserName = 'Principal',
}: Props) {
  const [students, setStudents] = useState<StudentAccountClaimItem[]>(initialStudents);
  const [activeTab, setActiveTab] = useState<'pending' | 'all'>('pending');
  const [search, setSearch] = useState('');
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [decisionModal, setDecisionModal] = useState<{
    studentId: string;
    studentName: string;
    email: string | null;
    decision: 'approved' | 'rejected';
  } | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  async function handleConfirmDecision() {
    if (!decisionModal) return;
    const { studentId, decision } = decisionModal;
    const trimmedNotes = reviewNotes.trim();

    setProcessingId(studentId);
    setFeedback(null);

    try {
      const res =
        decision === 'approved'
          ? await approvePendingStudent(studentId, trimmedNotes || undefined)
          : await rejectPendingStudent(studentId, trimmedNotes || undefined);

      if (res.success) {
        const nowIso = new Date().toISOString();
        setFeedback({ type: 'success', message: res.message });
        setStudents((prev) =>
          prev.map((item) =>
            item.id === studentId
              ? {
                  ...item,
                  is_verified: decision === 'approved',
                  claim_status: decision,
                  claim_reviewed_by_name: currentUserName,
                  claim_reviewed_at: nowIso,
                  claim_review_notes: trimmedNotes || null,
                }
              : item
          )
        );
        setDecisionModal(null);
        setReviewNotes('');
      } else {
        setFeedback({ type: 'error', message: res.message });
      }
    } catch {
      setFeedback({ type: 'error', message: 'An unexpected error occurred.' });
    } finally {
      setProcessingId(null);
    }
  }

  const pendingCount = students.filter((s) => s.claim_status === 'pending').length;

  const filtered = students.filter((s) => {
    if (activeTab === 'pending' && s.claim_status !== 'pending') return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        s.name.toLowerCase().includes(q) ||
        s.class_name.toLowerCase().includes(q) ||
        (s.email && s.email.toLowerCase().includes(q)) ||
        (s.parent_phone && s.parent_phone.toLowerCase().includes(q))
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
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

      {/* Security notice */}
      <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
        <div className="text-xs text-amber-900 leading-relaxed">
          <strong>Identity Safeguard:</strong> Students listed below claimed portal access using their
          full name and guardian phone, with an email different from the admission record. Confirm
          their identity before approving portal login access.
        </div>
      </div>

      {/* Tabs & Search */}
      <div className="bg-white rounded-lg border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('pending')}
            className={`px-4 py-2 rounded-lg border text-sm font-semibold transition ${
              activeTab === 'pending'
                ? 'border-amber-700 bg-amber-600 text-white'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            Pending Review ({pendingCount})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('all')}
            className={`px-4 py-2 rounded-lg border text-sm font-semibold transition ${
              activeTab === 'all'
                ? 'border-brand-primary bg-brand-primary text-white'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            All Claims ({students.length})
          </button>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
          <input
            type="text"
            placeholder="Search by student, class, email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 pr-4 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary w-full sm:w-72"
          />
        </div>
      </div>

      {/* Claims List */}
      <div className="space-y-4">
        {filtered.length === 0 ? (
          <div className="bg-white rounded-lg border border-slate-200 p-12 text-center text-slate-500 text-sm">
            <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto mb-3" />
            <p className="font-medium text-slate-700">
              {activeTab === 'pending'
                ? 'No pending student claims awaiting approval.'
                : 'No student account claims match your search.'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {activeTab === 'pending'
                ? 'All registered student accounts have verified emails or have already been reviewed.'
                : 'Try clearing the search query or switching tabs.'}
            </p>
          </div>
        ) : (
          filtered.map((s) => (
            <div
              key={s.id}
              className="bg-white rounded-lg border border-slate-200 p-5 hover:border-slate-300 transition"
            >
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-900 text-base">{s.name}</span>
                    <span className="px-2 py-0.5 rounded-md border border-brand-primary text-2xs font-semibold bg-brand-primary-soft text-brand-primary">
                      Class: {s.class_name}
                    </span>

                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md border text-xs font-semibold ${
                        s.claim_status === 'approved'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : s.claim_status === 'rejected'
                          ? 'bg-rose-50 border-rose-200 text-rose-800'
                          : 'bg-amber-50 border-amber-200 text-amber-800'
                      }`}
                    >
                      {s.claim_status === 'approved' && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      )}
                      {s.claim_status === 'rejected' && (
                        <XCircle className="w-3.5 h-3.5 text-rose-600" />
                      )}
                      {s.claim_status === 'pending' && (
                        <Clock className="w-3.5 h-3.5 text-amber-600" />
                      )}
                      {s.claim_status === 'approved'
                        ? 'Approved'
                        : s.claim_status === 'rejected'
                        ? 'Rejected'
                        : 'Pending'}
                    </span>

                    {s.claim_status !== 'pending' && (
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${
                          s.is_verified
                            ? 'bg-slate-50 border-slate-200 text-slate-700'
                            : 'bg-slate-100 border-slate-200 text-slate-600'
                        }`}
                      >
                        Portal Access: {s.is_verified ? 'Verified' : 'Blocked'}
                      </span>
                    )}
                  </div>

                  <div className="text-xs text-slate-600 flex flex-wrap gap-x-4 gap-y-1">
                    {s.bform_cnic && (
                      <span className="flex items-center gap-1 font-mono">
                        <KeyRound className="w-3.5 h-3.5 text-slate-500" />
                        B-Form/CNIC: {maskBformCnicDisplay(s.bform_cnic)}
                      </span>
                    )}
                    {s.email && (
                      <span>
                        Claimed Email: <strong className="text-slate-900">{s.email}</strong>
                      </span>
                    )}
                    {s.parent_name && <span>Guardian: {s.parent_name}</span>}
                    {s.parent_phone && <span>Phone: {s.parent_phone}</span>}
                    {s.claim_requested_at && (
                      <span>Requested: {formatDatePk(s.claim_requested_at)}</span>
                    )}
                  </div>

                  {s.claim_status !== 'pending' && (
                    <div className="text-xs text-slate-600">
                      <span className="font-semibold text-slate-800">
                        {s.claim_status === 'approved' ? 'Approved' : 'Rejected'} by{' '}
                      </span>
                      {s.claim_reviewed_by_name ? (
                        <>
                          <span className="font-medium text-slate-900">
                            {s.claim_reviewed_by_name}
                          </span>
                          {s.claim_reviewed_at && (
                            <span>
                              {' '}
                              on{' '}
                              {new Date(s.claim_reviewed_at).toLocaleString('en-PK', {
                                timeZone: 'Asia/Karachi',
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              })}
                            </span>
                          )}
                        </>
                      ) : (
                        <>
                          <span>Not recorded</span>
                          {s.claim_reviewed_at && (
                            <span>
                              {' '}
                              on{' '}
                              {new Date(s.claim_reviewed_at).toLocaleString('en-PK', {
                                timeZone: 'Asia/Karachi',
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              })}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {s.claim_review_notes && (
                    <div className="text-xs text-slate-600 bg-slate-50 p-2.5 rounded-lg border border-slate-200 mt-1">
                      <span className="font-semibold text-slate-800">
                        {s.claim_status === 'rejected' ? 'Rejection Reason:' : 'Review Notes:'}
                      </span>{' '}
                      {s.claim_review_notes}
                    </div>
                  )}
                </div>

                {s.claim_status === 'pending' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setReviewNotes('');
                        setDecisionModal({
                          studentId: s.id,
                          studentName: s.name,
                          email: s.email,
                          decision: 'rejected',
                        });
                      }}
                      disabled={processingId === s.id}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-50 transition-colors disabled:opacity-50"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Reject
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setReviewNotes('');
                        setDecisionModal({
                          studentId: s.id,
                          studentName: s.name,
                          email: s.email,
                          decision: 'approved',
                        });
                      }}
                      disabled={processingId === s.id}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-brand-primary text-xs font-semibold text-white bg-brand-primary hover:bg-brand-primary-hover transition-colors disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Approve
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Styled Confirmation Modal (Approve / Reject) */}
      {decisionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4">
          <div className="bg-white rounded-lg shadow-sm border border-slate-200 w-full max-w-md p-6">
            <h3 className="font-bold text-slate-900 text-base mb-1">
              {decisionModal.decision === 'approved'
                ? 'Approve Student Account'
                : 'Reject Student Account Claim'}
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              Student:{' '}
              <span className="font-semibold text-slate-800">{decisionModal.studentName}</span>
              {decisionModal.email ? ` (${decisionModal.email})` : ''}
              {decisionModal.decision === 'approved'
                ? ' — Approving marks the student as verified and activates portal login.'
                : ' — Rejecting blocks portal access and unlinks the unverified login.'}
            </p>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  {decisionModal.decision === 'rejected'
                    ? 'Rejection Reason (Optional)'
                    : 'Approval Notes (Optional)'}
                </label>
                <textarea
                  rows={3}
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                  placeholder={
                    decisionModal.decision === 'rejected'
                      ? 'e.g. Guardian could not verify the submitted email address.'
                      : 'e.g. Verified with parent by phone.'
                  }
                  className="w-full rounded-lg border border-slate-300 p-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-primary"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setDecisionModal(null);
                    setReviewNotes('');
                  }}
                  disabled={processingId !== null}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDecision}
                  disabled={processingId !== null}
                  className={`rounded-lg border px-4 py-1.5 text-xs font-semibold text-white transition disabled:opacity-50 ${
                    decisionModal.decision === 'approved'
                      ? 'border-brand-primary bg-brand-primary hover:bg-brand-primary-hover'
                      : 'border-rose-700 bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {processingId
                    ? 'Processing...'
                    : decisionModal.decision === 'approved'
                    ? 'Confirm Approval'
                    : 'Confirm Rejection'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
