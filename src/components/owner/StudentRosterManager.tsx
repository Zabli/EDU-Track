'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Users,
  UserPlus,
  Search,
  CheckCircle2,
  AlertCircle,
  KeyRound,
  Edit3,
  Trash2,
  AlertTriangle,
  Archive,
  RotateCcw,
  Wallet,
  ArrowRightLeft,
} from 'lucide-react';
import {
  enrollStudent,
  toggleStudentStatus,
  updateStudent,
  deleteStudentPermanently,
  updateStudentFeeAdjustment,
  moveStudentBatch,
} from '@/lib/academy/coreActions';
import {
  ActiveFeePlanLookup,
  BatchEnrollmentLink,
  calculateStudentMonthlyFee,
  resolveStudentInvoiceBaseFee,
} from '@/lib/fees/pricing';
import { toPkrString } from '@/lib/formatters/currency';
import {
  formatBformCnicDisplay,
  formatPakistaniMobileDisplay,
  maskBformCnicDisplay,
} from '@/lib/formatters/studentFields';

interface StudentRecord {
  id: string;
  name: string;
  class_name: string;
  bform_cnic?: string | null;
  email: string | null;
  parent_name: string | null;
  parent_phone: string | null;
  parent_phone2?: string | null;
  student_phone?: string | null;
  documents_status?: 'complete' | 'pending' | string | null;
  status: 'active' | 'archived';
  is_verified: boolean;
  linked_user_id: string | null;
  enrollment_date: string;
  fee_adjustment?: number | null;
  fee_adjustment_reason?: string | null;
  has_history?: boolean;
}

interface BatchOption {
  id: string;
  name: string;
  class_name: string;
  default_monthly_fee?: number | null;
}

interface Props {
  academyId: string;
  students: StudentRecord[];
  batches: BatchOption[];
  batchLinks?: BatchEnrollmentLink[];
  activeFeePlans?: ActiveFeePlanLookup[];
  canPermanentDelete?: boolean;
}

export function StudentRosterManager({
  academyId,
  students: initialStudents,
  batches,
  batchLinks = [],
  activeFeePlans = [],
  canPermanentDelete = false,
}: Props) {
  const router = useRouter();
  const [students, setStudents] = useState<StudentRecord[]>(initialStudents);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedClass, setSelectedClass] = useState<string>('all');
  const [selectedBatch, setSelectedBatch] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<'all' | 'active' | 'archived'>('all');
  const [showEnrollModal, setShowEnrollModal] = useState(false);
  const [editingStudent, setEditingStudent] = useState<StudentRecord | null>(null);
  const [movingStudent, setMovingStudent] = useState<StudentRecord | null>(null);
  const [moveTargetBatchId, setMoveTargetBatchId] = useState<string>('');
  const [adjustingStudent, setAdjustingStudent] = useState<StudentRecord | null>(null);
  const [adjDirection, setAdjDirection] = useState<'increase' | 'decrease'>('decrease');
  const [adjAmount, setAdjAmount] = useState<string>('');
  const [adjReason, setAdjReason] = useState<string>('');
  const [confirmClearAdj, setConfirmClearAdj] = useState(false);
  const [confirmStatusStudent, setConfirmStatusStudent] = useState<StudentRecord | null>(null);
  const [deletingStudent, setDeletingStudent] = useState<StudentRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Filter students by name, class, batch, and status
  const filteredStudents = students.filter((s) => {
    const query = searchQuery.trim().toLowerCase();
    const matchesSearch = !query || s.name.toLowerCase().includes(query);
    const matchesClass = selectedClass === 'all' || s.class_name === selectedClass;
    const matchesBatch =
      selectedBatch === 'all' ||
      batchLinks.some((link) => link.student_id === s.id && link.batch_id === selectedBatch);
    const matchesStatus = selectedStatus === 'all' || s.status === selectedStatus;
    return matchesSearch && matchesClass && matchesBatch && matchesStatus;
  });

  // Extract unique classes for filter dropdown
  const uniqueClasses = Array.from(new Set(students.map((s) => s.class_name))).filter(Boolean);

  async function handleEnroll(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFeedback(null);
    setModalError(null);
    setLoading(true);

    try {
      const formEl = e.currentTarget;
      const formData = new FormData(formEl);
      formData.set('academyId', academyId);

      const res = await enrollStudent(formData);
      if (res.success && res.data) {
        setFeedback({ type: 'success', message: res.message });
        setShowEnrollModal(false);
        formEl.reset();
        const newRecord: StudentRecord = {
          id: res.data.id,
          name: res.data.name || formData.get('name')?.toString().trim() || '',
          class_name: res.data.class_name || formData.get('className')?.toString().trim() || '',
          bform_cnic: res.data.bform_cnic || null,
          email: res.data.email ?? (formData.get('email')?.toString().trim().toLowerCase() || null),
          parent_name: res.data.parent_name ?? (formData.get('parentName')?.toString().trim() || null),
          parent_phone: res.data.parent_phone ?? null,
          parent_phone2: res.data.parent_phone2 ?? null,
          student_phone: res.data.student_phone ?? null,
          documents_status: res.data.documents_status || 'pending',
          status: 'active',
          is_verified: false,
          linked_user_id: null,
          enrollment_date: new Date().toISOString().split('T')[0],
        };
        setStudents((prev) => [newRecord, ...prev]);
      } else {
        setModalError(res.message);
      }
    } catch {
      setModalError('An unexpected error occurred while enrolling the student.');
    } finally {
      setLoading(false);
    }
  }

  async function handleEditSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editingStudent) return;
    setFeedback(null);
    setModalError(null);
    setLoading(true);

    try {
      const formData = new FormData(e.currentTarget);
      formData.set('studentId', editingStudent.id);

      const res = await updateStudent(formData);
      if (res.success && res.data) {
        setFeedback({ type: 'success', message: res.message });
        setStudents((prev) =>
          prev.map((s) => (s.id === editingStudent.id ? { ...s, ...res.data } : s))
        );
        setEditingStudent(null);
      } else {
        setModalError(res.message);
      }
    } catch {
      setModalError('An unexpected error occurred while updating the student.');
    } finally {
      setLoading(false);
    }
  }

  async function handleMoveBatch(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!movingStudent || !moveTargetBatchId) return;
    setModalError(null);
    setFeedback(null);
    setLoading(true);

    try {
      const formData = new FormData();
      formData.set('studentId', movingStudent.id);
      formData.set('batchId', moveTargetBatchId);

      const res = await moveStudentBatch(formData);
      if (res.success) {
        setFeedback({ type: 'success', message: res.message });
        setMovingStudent(null);
        router.refresh();
      } else {
        setModalError(res.message);
      }
    } catch {
      setModalError('An unexpected error occurred while moving the student.');
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmStatusToggle() {
    if (!confirmStatusStudent) return;
    const targetStatus = confirmStatusStudent.status === 'active' ? 'archived' : 'active';
    setFeedback(null);
    setLoading(true);

    try {
      const res = await toggleStudentStatus(confirmStatusStudent.id, targetStatus);
      if (res.success) {
        setFeedback({ type: 'success', message: res.message });
        setStudents((prev) =>
          prev.map((s) =>
            s.id === confirmStatusStudent.id ? { ...s, status: targetStatus } : s
          )
        );
        setConfirmStatusStudent(null);
      } else {
        setFeedback({ type: 'error', message: res.message });
        setConfirmStatusStudent(null);
      }
    } catch {
      setFeedback({ type: 'error', message: 'An unexpected error occurred.' });
      setConfirmStatusStudent(null);
    } finally {
      setLoading(false);
    }
  }

  async function handlePermanentDeleteConfirm() {
    if (!deletingStudent) return;
    setFeedback(null);
    setLoading(true);

    try {
      const res = await deleteStudentPermanently(deletingStudent.id);
      if (res.success) {
        setFeedback({ type: 'success', message: res.message });
        setStudents((prev) => prev.filter((s) => s.id !== deletingStudent.id));
        setDeletingStudent(null);
      } else {
        setFeedback({ type: 'error', message: res.message });
        setDeletingStudent(null);
      }
    } catch {
      setFeedback({ type: 'error', message: 'Failed to permanently delete student.' });
      setDeletingStudent(null);
    } finally {
      setLoading(false);
    }
  }

  function openAdjustmentModal(student: StudentRecord) {
    setModalError(null);
    setConfirmClearAdj(false);
    const currentAdj = Number(student.fee_adjustment ?? 0);
    setAdjDirection(currentAdj > 0 ? 'increase' : 'decrease');
    setAdjAmount(currentAdj !== 0 ? String(Math.abs(currentAdj)) : '');
    setAdjReason(student.fee_adjustment_reason || '');
    setAdjustingStudent(student);
  }

  async function handleSaveAdjustment(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!adjustingStudent) return;
    setFeedback(null);
    setModalError(null);

    const trimmed = adjAmount.trim();
    let signedValue = '';
    if (trimmed !== '') {
      const num = Number(trimmed);
      if (!Number.isFinite(num) || num < 0) {
        setModalError('Adjustment amount must be zero or a positive number.');
        return;
      }
      signedValue = num === 0 ? '0' : String(adjDirection === 'decrease' ? -num : num);
    }

    setLoading(true);
    try {
      const formData = new FormData();
      formData.set('studentId', adjustingStudent.id);
      formData.set('feeAdjustment', signedValue);
      formData.set('feeAdjustmentReason', adjReason.trim());

      const res = await updateStudentFeeAdjustment(formData);
      if (res.success && res.data) {
        setStudents((prev) =>
          prev.map((s) => (s.id === adjustingStudent.id ? { ...s, ...res.data } : s))
        );
        setFeedback({ type: 'success', message: res.message });
        setAdjustingStudent(null);
      } else {
        setModalError(res.message);
      }
    } catch {
      setModalError('Failed to save monthly fee adjustment.');
    } finally {
      setLoading(false);
    }
  }

  async function handleClearAdjustment() {
    if (!adjustingStudent) return;
    setFeedback(null);
    setModalError(null);
    setLoading(true);

    try {
      const formData = new FormData();
      formData.set('studentId', adjustingStudent.id);
      formData.set('feeAdjustment', '');
      formData.set('feeAdjustmentReason', '');

      const res = await updateStudentFeeAdjustment(formData);
      if (res.success && res.data) {
        setStudents((prev) =>
          prev.map((s) => (s.id === adjustingStudent.id ? { ...s, ...res.data } : s))
        );
        setFeedback({ type: 'success', message: res.message });
        setAdjustingStudent(null);
      } else {
        setModalError(res.message);
      }
    } catch {
      setModalError('Failed to clear monthly fee adjustment.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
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

      {/* Search by Name, Filters (Class, Batch, Status), and Enroll Action Bar */}
      <div className="bg-white p-4 rounded-lg border border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px] sm:max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              aria-label="Search students by name"
              placeholder="Search students by name..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-brand-primary focus:outline-none min-h-[38px]"
            />
          </div>

          <select
            aria-label="Filter by class"
            value={selectedClass}
            onChange={(e) => setSelectedClass(e.target.value)}
            className="px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white text-slate-700 focus:ring-2 focus:ring-brand-primary focus:outline-none min-h-[38px]"
          >
            <option value="all">All Classes</option>
            {uniqueClasses.map((cls) => (
              <option key={cls} value={cls}>
                {cls}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by batch"
            value={selectedBatch}
            onChange={(e) => setSelectedBatch(e.target.value)}
            className="px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white text-slate-700 focus:ring-2 focus:ring-brand-primary focus:outline-none min-h-[38px]"
          >
            <option value="all">All Batches</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.class_name})
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={selectedStatus}
            onChange={(e) =>
              setSelectedStatus(e.target.value as 'all' | 'active' | 'archived')
            }
            className="px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white text-slate-700 focus:ring-2 focus:ring-brand-primary focus:outline-none min-h-[38px]"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="archived">Archived</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => {
            setModalError(null);
            setShowEnrollModal(true);
          }}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg border border-brand-primary text-xs font-semibold text-white bg-brand-primary hover:bg-brand-primary-hover transition-colors shrink-0 min-h-[38px]"
        >
          <UserPlus className="w-4 h-4" />
          Enroll New Student
        </button>
      </div>

      {/* Student Roster Table */}
      <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Users className="w-4 h-4 text-brand-primary" />
            Enrolled Students ({filteredStudents.length})
          </h3>
        </div>

        {filteredStudents.length === 0 ? (
          students.length === 0 ? (
            <div className="text-center py-12 px-4 text-slate-500 text-sm">
              <Users className="w-10 h-10 text-slate-300 mx-auto mb-3" />
              <p className="font-semibold text-slate-800">No students yet.</p>
              <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                Add your first student to assign batches, track daily attendance, and generate monthly fee invoices.
              </p>
              <button
                type="button"
                onClick={() => {
                  setModalError(null);
                  setShowEnrollModal(true);
                }}
                className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-brand-primary text-xs font-semibold text-white bg-brand-primary hover:bg-brand-primary-hover transition-colors"
              >
                <UserPlus className="w-4 h-4" />
                Add your first student
              </button>
            </div>
          ) : (
            <div className="text-center py-12 px-4 text-slate-500 text-sm">
              <Users className="w-10 h-10 text-slate-300 mx-auto mb-3" />
              <p className="font-semibold text-slate-800">No student records match your filters.</p>
              <p className="text-xs text-slate-500 mt-1">
                Try clearing the search box or resetting the class, batch, or status filters.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedClass('all');
                  setSelectedBatch('all');
                  setSelectedStatus('all');
                }}
                className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 transition-colors"
              >
                Reset Filters
              </button>
            </div>
          )
        ) : (
          <>
            <div className="md:hidden divide-y divide-slate-200">
              {filteredStudents.map((s) => {
                const classDefault = resolveStudentInvoiceBaseFee(
                  s,
                  activeFeePlans,
                  batches,
                  batchLinks
                );
                const adjustment = Number(s.fee_adjustment ?? 0);
                const finalFee =
                  classDefault !== null
                    ? calculateStudentMonthlyFee(classDefault, adjustment, classDefault)
                    : null;

                return (
                  <div key={s.id} className="p-4 space-y-3 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-900 text-sm">{s.name}</div>
                        {s.email && <div className="text-2xs text-slate-500">{s.email}</div>}
                      </div>
                      <span className="px-2 py-0.5 rounded-md text-2xs font-semibold bg-brand-primary-soft text-brand-primary border border-brand-primary">
                        {s.class_name}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-slate-600">
                      <div>
                        <div className="text-2xs text-slate-500 uppercase">Monthly Fee</div>
                        {finalFee !== null ? (
                          <div className="font-bold text-slate-900 tabular-nums">
                            {toPkrString(finalFee)} / mo
                          </div>
                        ) : (
                          <div className="italic text-slate-500">Default not set</div>
                        )}
                      </div>
                      <div>
                        <div className="text-2xs text-slate-500 uppercase">Guardian</div>
                        {s.parent_name ? (
                          <div className="text-slate-800">{s.parent_name}</div>
                        ) : (
                          <div className="text-amber-700 font-medium">Missing guardian</div>
                        )}
                        {s.parent_phone && (
                          <div className="text-2xs text-slate-500 font-mono">
                            {formatPakistaniMobileDisplay(s.parent_phone)}
                          </div>
                        )}
                        {s.parent_phone2 && (
                          <div className="text-2xs text-slate-500 font-mono">
                            2nd: {formatPakistaniMobileDisplay(s.parent_phone2)}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-2xs">
                      <span
                        className={`px-2 py-0.5 rounded-md border font-semibold ${
                          s.documents_status === 'complete'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-amber-50 border-amber-200 text-amber-800'
                        }`}
                      >
                        Docs: {s.documents_status === 'complete' ? 'Complete' : 'Pending'}
                      </span>
                      {s.bform_cnic && (
                        <span className="font-mono text-slate-600">
                          {maskBformCnicDisplay(s.bform_cnic)}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {s.linked_user_id ? (
                        s.is_verified ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-emerald-200 text-2xs font-semibold bg-emerald-50 text-emerald-800">
                            <CheckCircle2 className="w-3 h-3" />
                            Linked &amp; Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-amber-200 text-2xs font-semibold bg-amber-50 text-amber-800">
                            Claim Pending
                          </span>
                        )
                      ) : (
                        <span className="text-slate-500 text-2xs">Unclaimed</span>
                      )}
                      {s.status === 'archived' && (
                        <span className="px-2 py-0.5 rounded-md border border-slate-300 text-2xs font-semibold bg-slate-100 text-slate-700">
                          Archived
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => openAdjustmentModal(s)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-brand-primary text-2xs font-semibold text-brand-primary hover:bg-brand-primary-soft transition-colors"
                      >
                        <Wallet className="w-3 h-3" />
                        Adjust Fee
                      </button>
                      {s.status === 'active' && batches.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setModalError(null);
                            const currentLink = batchLinks.find((l) => l.student_id === s.id);
                            setMoveTargetBatchId(currentLink?.batch_id || batches[0]?.id || '');
                            setMovingStudent(s);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-2xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
                        >
                          <ArrowRightLeft className="w-3 h-3" />
                          Move Batch
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setModalError(null);
                          setEditingStudent(s);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-2xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
                      >
                        <Edit3 className="w-3 h-3" />
                        Edit
                      </button>
                      {s.status === 'active' ? (
                        <button
                          type="button"
                          onClick={() => setConfirmStatusStudent(s)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-2xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors"
                        >
                          <Archive className="w-3 h-3" />
                          Archive
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmStatusStudent(s)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-brand-primary text-2xs font-semibold text-white bg-brand-primary hover:bg-brand-primary-hover transition-colors"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Re-enroll
                        </button>
                      )}
                      {canPermanentDelete && !s.has_history && (
                        <button
                          type="button"
                          onClick={() => setDeletingStudent(s)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 text-2xs font-semibold text-rose-700 hover:bg-rose-50 transition-colors"
                        >
                          <Trash2 className="w-3 h-3" />
                          Permanent Delete
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-2xs font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">Student</th>
                    <th className="py-3 px-4">Grade / Class</th>
                    <th className="py-3 px-4">Monthly Fee</th>
                    <th className="py-3 px-4">B-Form / Docs</th>
                    <th className="py-3 px-4">Guardian Contact</th>
                    <th className="py-3 px-4">Portal &amp; Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredStudents.map((s) => {
                    const classDefault = resolveStudentInvoiceBaseFee(
                      s,
                      activeFeePlans,
                      batches,
                      batchLinks
                    );
                    const adjustment = Number(s.fee_adjustment ?? 0);
                    const finalFee =
                      classDefault !== null
                        ? calculateStudentMonthlyFee(classDefault, adjustment, classDefault)
                        : null;

                    return (
                    <tr key={s.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{s.name}</div>
                        {s.email && <div className="text-2xs text-slate-500">{s.email}</div>}
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded-md text-2xs font-semibold bg-brand-primary-soft text-brand-primary border border-brand-primary">
                          {s.class_name}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        {finalFee !== null ? (
                          <div>
                            <div className="font-bold text-slate-900 tabular-nums">
                              {toPkrString(finalFee)} / mo
                            </div>
                            {adjustment !== 0 ? (
                              <div className="text-2xs text-slate-600 mt-0.5">
                                Class: {toPkrString(classDefault!)} • Adj:{' '}
                                <span className={adjustment > 0 ? 'text-amber-700 font-semibold' : 'text-emerald-700 font-semibold'}>
                                  {adjustment > 0 ? `+${toPkrString(adjustment)}` : `-${toPkrString(Math.abs(adjustment))}`}
                                </span>
                                {s.fee_adjustment_reason && ` (${s.fee_adjustment_reason})`}
                              </div>
                            ) : (
                              <div className="text-2xs text-slate-500">Class default rate</div>
                            )}
                          </div>
                        ) : (
                          <div>
                            <div className="text-slate-500 italic">Class default not set</div>
                            {adjustment !== 0 && (
                              <div className="text-2xs text-slate-600 mt-0.5">
                                Adj:{' '}
                                <span className={adjustment > 0 ? 'text-amber-700 font-semibold' : 'text-emerald-700 font-semibold'}>
                                  {adjustment > 0 ? `+${toPkrString(adjustment)}` : `-${toPkrString(Math.abs(adjustment))}`}
                                </span>
                                {s.fee_adjustment_reason && ` (${s.fee_adjustment_reason})`}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="space-y-1">
                          <div>
                            <span
                              className={`inline-flex px-2 py-0.5 rounded-md border text-2xs font-semibold ${
                                s.documents_status === 'complete'
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                  : 'bg-amber-50 border-amber-200 text-amber-800'
                              }`}
                            >
                              {s.documents_status === 'complete' ? 'Docs: Complete' : 'Docs: Pending'}
                            </span>
                          </div>
                          {s.bform_cnic ? (
                            <span className="font-mono text-slate-700 flex items-center gap-1">
                              <KeyRound className="w-3.5 h-3.5 text-slate-400" />
                              {maskBformCnicDisplay(s.bform_cnic)}
                            </span>
                          ) : (
                            <span className="text-slate-500 italic text-2xs">B-form not entered</span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        {s.parent_name ? (
                          <div>{s.parent_name}</div>
                        ) : (
                          <div className="text-amber-700 font-medium text-2xs">Missing guardian details</div>
                        )}
                        {s.parent_phone && (
                          <div className="text-2xs text-slate-500 font-mono">
                            {formatPakistaniMobileDisplay(s.parent_phone)}
                          </div>
                        )}
                        {s.parent_phone2 && (
                          <div className="text-2xs text-slate-500 font-mono">
                            2nd: {formatPakistaniMobileDisplay(s.parent_phone2)}
                          </div>
                        )}
                        {s.student_phone && (
                          <div className="text-2xs text-slate-500 font-mono">
                            Student: {formatPakistaniMobileDisplay(s.student_phone)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {s.linked_user_id ? (
                            s.is_verified ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-emerald-200 text-2xs font-semibold bg-emerald-50 text-emerald-800">
                                <CheckCircle2 className="w-3 h-3" />
                                Linked &amp; Active
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-amber-200 text-2xs font-semibold bg-amber-50 text-amber-800">
                                Claim Pending
                              </span>
                            )
                          ) : (
                            <span className="text-slate-500 text-2xs">Unclaimed</span>
                          )}
                          {s.status === 'archived' && (
                            <span className="px-2 py-0.5 rounded-md border border-slate-300 text-2xs font-semibold bg-slate-100 text-slate-700">
                              Archived
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => openAdjustmentModal(s)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-brand-primary text-2xs font-semibold text-brand-primary hover:bg-brand-primary-soft transition-colors"
                            title="Adjust Monthly Fee"
                          >
                            <Wallet className="w-3 h-3" />
                            Adjust Fee
                          </button>

                          {s.status === 'active' && batches.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setModalError(null);
                                const currentLink = batchLinks.find((l) => l.student_id === s.id);
                                setMoveTargetBatchId(currentLink?.batch_id || batches[0]?.id || '');
                                setMovingStudent(s);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 text-2xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
                              title="Move Student to Another Batch"
                            >
                              <ArrowRightLeft className="w-3 h-3" />
                              Move Batch
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setModalError(null);
                              setEditingStudent(s);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 text-2xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
                            title="Edit Student Details"
                          >
                            <Edit3 className="w-3 h-3" />
                            Edit
                          </button>

                          {s.status === 'active' ? (
                            <button
                              type="button"
                              onClick={() => setConfirmStatusStudent(s)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 text-2xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors"
                            >
                              <Archive className="w-3 h-3" />
                              Archive
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmStatusStudent(s)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-brand-primary text-2xs font-semibold text-white bg-brand-primary hover:bg-brand-primary-hover transition-colors"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Re-enroll
                            </button>
                          )}

                          {canPermanentDelete && !s.has_history && (
                            <button
                              type="button"
                              onClick={() => setDeletingStudent(s)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 text-2xs font-semibold text-rose-700 hover:bg-rose-50 transition-colors"
                              title="Permanently Delete Student"
                            >
                              <Trash2 className="w-3 h-3" />
                              Permanent Delete
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Enroll Student Modal */}
      {showEnrollModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/35 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-slate-200 shadow-sm max-w-lg w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-brand-primary" />
                Enroll New Student
              </h3>
              <button
                type="button"
                onClick={() => setShowEnrollModal(false)}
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

            <form onSubmit={handleEnroll} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Student Full Name <span className="text-rose-600">*</span>
                </label>
                <input
                  name="name"
                  type="text"
                  required
                  placeholder="e.g. Ali Raza"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Grade / Class <span className="text-rose-600">*</span>
                  </label>
                  <input
                    name="className"
                    type="text"
                    required
                    placeholder="e.g. Matric / Class 10"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Documents Status <span className="text-rose-600">*</span>
                  </label>
                  <select
                    name="documentsStatus"
                    defaultValue="pending"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-brand-primary focus:outline-none"
                  >
                    <option value="pending">Pending (B-form optional)</option>
                    <option value="complete">Complete (13-digit B-form required)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  B-form / CNIC Number <span className="text-slate-500 font-normal">(13 digits: XXXXX-XXXXXXX-X)</span>
                </label>
                <input
                  name="bformCnic"
                  type="text"
                  placeholder="XXXXX-XXXXXXX-X"
                  maxLength={15}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono focus:ring-2 focus:ring-brand-primary focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Guardian Name <span className="text-rose-600">*</span>
                  </label>
                  <input
                    name="parentName"
                    type="text"
                    required
                    placeholder="Father / Mother Name"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Guardian Phone <span className="text-rose-600">*</span>
                  </label>
                  <input
                    name="parentPhone"
                    type="tel"
                    required
                    placeholder="03XX-XXXXXXX"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Second Parent Phone <span className="text-slate-500 font-normal">(Optional)</span>
                  </label>
                  <input
                    name="parentPhone2"
                    type="tel"
                    placeholder="03XX-XXXXXXX"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Student Phone <span className="text-slate-500 font-normal">(Optional)</span>
                  </label>
                  <input
                    name="studentPhone"
                    type="tel"
                    placeholder="03XX-XXXXXXX"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Student Email <span className="text-slate-600 font-normal">(Optional - used for immediate verification)</span>
                </label>
                <input
                  name="email"
                  type="email"
                  placeholder="student@example.com"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none"
                />
              </div>

              {batches.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Assign to Initial Batch / Section
                  </label>
                  <select
                    name="batchId"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none bg-white"
                  >
                    <option value="">None (Assign Later)</option>
                    {batches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.class_name} — {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowEnrollModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="px-5 py-2 rounded-lg border border-brand-primary text-xs font-semibold text-white bg-brand-primary hover:bg-brand-primary-hover transition-colors disabled:opacity-50"
                >
                  {loading ? 'Enrolling...' : 'Enroll Student'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Student Modal */}
      {editingStudent && (
        <div className="fixed inset-0 z-50 bg-slate-900/35 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-slate-200 shadow-sm max-w-lg w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Edit3 className="w-5 h-5 text-brand-primary" />
                Edit Student Profile
              </h3>
              <button
                type="button"
                onClick={() => setEditingStudent(null)}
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

            {(!editingStudent.parent_name || !editingStudent.parent_phone) && (
              <div className="mb-4 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>
                  This student record is missing required guardian details. Please enter Guardian Name and Guardian Phone before saving.
                </span>
              </div>
            )}

            <form onSubmit={handleEditSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Student Full Name <span className="text-rose-600">*</span>
                </label>
                <input
                  name="name"
                  type="text"
                  required
                  defaultValue={editingStudent.name}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Grade / Class <span className="text-rose-600">*</span>
                  </label>
                  <input
                    name="className"
                    type="text"
                    required
                    defaultValue={editingStudent.class_name}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Documents Status <span className="text-rose-600">*</span>
                  </label>
                  <select
                    name="documentsStatus"
                    defaultValue={editingStudent.documents_status === 'complete' ? 'complete' : 'pending'}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-brand-primary focus:outline-none"
                  >
                    <option value="pending">Pending (B-form optional)</option>
                    <option value="complete">Complete (13-digit B-form required)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  B-form / CNIC Number <span className="text-slate-500 font-normal">(13 digits: XXXXX-XXXXXXX-X)</span>
                </label>
                <input
                  name="bformCnic"
                  type="text"
                  placeholder="XXXXX-XXXXXXX-X"
                  defaultValue={formatBformCnicDisplay(editingStudent.bform_cnic)}
                  maxLength={15}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono focus:ring-2 focus:ring-brand-primary focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Guardian Name <span className="text-rose-600">*</span>
                  </label>
                  <input
                    name="parentName"
                    type="text"
                    required
                    defaultValue={editingStudent.parent_name || ''}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Guardian Phone <span className="text-rose-600">*</span>
                  </label>
                  <input
                    name="parentPhone"
                    type="tel"
                    required
                    placeholder="03XX-XXXXXXX"
                    defaultValue={formatPakistaniMobileDisplay(editingStudent.parent_phone)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Second Parent Phone <span className="text-slate-500 font-normal">(Optional)</span>
                  </label>
                  <input
                    name="parentPhone2"
                    type="tel"
                    placeholder="03XX-XXXXXXX"
                    defaultValue={formatPakistaniMobileDisplay(editingStudent.parent_phone2)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Student Phone <span className="text-slate-500 font-normal">(Optional)</span>
                  </label>
                  <input
                    name="studentPhone"
                    type="tel"
                    placeholder="03XX-XXXXXXX"
                    defaultValue={formatPakistaniMobileDisplay(editingStudent.student_phone)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Student Email <span className="text-slate-600 font-normal">(Optional)</span>
                </label>
                <input
                  name="email"
                  type="email"
                  defaultValue={editingStudent.email || ''}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingStudent(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="px-5 py-2 rounded-lg border border-brand-primary text-xs font-semibold text-white bg-brand-primary hover:bg-brand-primary-hover transition-colors disabled:opacity-50"
                >
                  {loading ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Move Batch Modal */}
      {movingStudent && (
        <div className="fixed inset-0 z-50 bg-slate-900/35 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-slate-200 shadow-sm max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <ArrowRightLeft className="w-5 h-5 text-brand-primary" />
                Move Student to Another Batch
              </h3>
              <button
                type="button"
                onClick={() => setMovingStudent(null)}
                className="text-slate-500 hover:text-slate-700 text-sm font-semibold"
              >
                ✕
              </button>
            </div>
            <p className="text-xs text-slate-600 mb-4">
              Student: <strong className="text-slate-900">{movingStudent.name}</strong> ({movingStudent.class_name})
            </p>

            {modalError && (
              <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{modalError}</span>
              </div>
            )}

            <form onSubmit={handleMoveBatch} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Target Batch <span className="text-rose-600">*</span>
                </label>
                <select
                  value={moveTargetBatchId}
                  onChange={(e) => setMoveTargetBatchId(e.target.value)}
                  required
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 bg-white focus:ring-2 focus:ring-brand-primary focus:outline-none"
                >
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.class_name} — {b.name}
                      {b.default_monthly_fee !== null && b.default_monthly_fee !== undefined
                        ? ` (${toPkrString(Number(b.default_monthly_fee))})`
                        : ''}
                    </option>
                  ))}
                </select>
                <p className="text-2xs text-slate-600 mt-1">
                  Auto-pinned fees update to the new batch&apos;s fee. Manual fee plans stay untouched.
                </p>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setMovingStudent(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="px-5 py-2 rounded-lg border border-brand-primary text-xs font-semibold text-white bg-brand-primary hover:bg-brand-primary-hover transition-colors disabled:opacity-50"
                >
                  {loading ? 'Moving...' : 'Confirm Move'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Student Monthly Fee Adjustment Modal */}
      {adjustingStudent && (() => {
        const classDefault = resolveStudentInvoiceBaseFee(
          adjustingStudent,
          activeFeePlans,
          batches,
          batchLinks
        );
        const parsedAmount = Number(adjAmount);
        const signedPreview =
          adjAmount.trim() !== '' && Number.isFinite(parsedAmount) && parsedAmount > 0
            ? adjDirection === 'decrease'
              ? -parsedAmount
              : parsedAmount
            : 0;
        const finalFeePreview =
          classDefault !== null
            ? calculateStudentMonthlyFee(classDefault, signedPreview, classDefault)
            : null;

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/35 flex items-center justify-center p-4">
            <div className="bg-white rounded-lg border border-slate-200 shadow-sm max-w-md w-full p-6">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Wallet className="w-5 h-5 text-brand-primary" />
                  Adjust Monthly Fee
                </h3>
                <button
                  type="button"
                  onClick={() => setAdjustingStudent(null)}
                  className="text-slate-500 hover:text-slate-700 text-sm font-semibold"
                >
                  ✕
                </button>
              </div>
              <p className="text-xs text-slate-600 mb-4">
                Student: <strong className="text-slate-900">{adjustingStudent.name}</strong> ({adjustingStudent.class_name})
              </p>

              {modalError && (
                <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{modalError}</span>
                </div>
              )}

              <form onSubmit={handleSaveAdjustment} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Adjustment Type
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setAdjDirection('decrease')}
                      className={`py-2 px-3 rounded-lg text-xs font-semibold border transition-colors ${
                        adjDirection === 'decrease'
                          ? 'bg-emerald-50 border-emerald-500 text-emerald-800'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      Decrease Fee (-)
                    </button>
                    <button
                      type="button"
                      onClick={() => setAdjDirection('increase')}
                      className={`py-2 px-3 rounded-lg text-xs font-semibold border transition-colors ${
                        adjDirection === 'increase'
                          ? 'bg-amber-50 border-amber-500 text-amber-800'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      Increase Fee (+)
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Adjustment Amount (PKR)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    value={adjAmount}
                    onChange={(e) => setAdjAmount(e.target.value)}
                    placeholder="e.g. 500"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 placeholder-slate-500 focus:ring-2 focus:ring-brand-primary focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Short Reason <span className="text-slate-600 font-normal">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={adjReason}
                    onChange={(e) => setAdjReason(e.target.value)}
                    placeholder="e.g. Sibling discount, merit scholarship, extra lab"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 placeholder-slate-500 focus:ring-2 focus:ring-brand-primary focus:outline-none"
                  />
                </div>

                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Class Default Fee:</span>
                    <span className="font-semibold text-slate-900">
                      {classDefault !== null ? toPkrString(classDefault) : 'Not set'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Adjustment:</span>
                    <span className="font-semibold text-slate-900">
                      {signedPreview === 0
                        ? 'None'
                        : signedPreview > 0
                        ? `+${toPkrString(signedPreview)}`
                        : `-${toPkrString(Math.abs(signedPreview))}`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-1.5 border-t border-slate-200 text-sm font-bold text-slate-900">
                    <span>Final Monthly Fee:</span>
                    <span className="text-brand-primary">
                      {finalFeePreview !== null ? `${toPkrString(finalFeePreview)} / mo` : 'Uses invoice fallback'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  {adjustingStudent.fee_adjustment ? (
                    confirmClearAdj ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleClearAdjustment}
                          disabled={loading}
                          className="px-3 py-2 rounded-lg border border-rose-700 bg-rose-600 text-xs font-semibold text-white hover:bg-rose-700 transition-colors disabled:opacity-50"
                        >
                          Confirm Clear
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClearAdj(false)}
                          disabled={loading}
                          className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                        >
                          Keep
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmClearAdj(true)}
                        disabled={loading}
                        className="px-3 py-2 rounded-lg text-xs font-semibold text-rose-700 hover:bg-rose-50 transition-colors"
                      >
                        Clear Adjustment
                      </button>
                    )
                  ) : (
                    <span />
                  )}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setAdjustingStudent(null)}
                      className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={loading}
                      className="px-5 py-2 rounded-lg border border-brand-primary text-xs font-semibold text-white bg-brand-primary hover:bg-brand-primary-hover transition-colors disabled:opacity-50"
                    >
                      {loading ? 'Saving...' : 'Save Adjustment'}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Permanent Delete Confirmation Modal (Owner Only) */}
      {deletingStudent && (
        <div className="fixed inset-0 z-50 bg-slate-900/35 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-rose-200 shadow-sm max-w-md w-full p-6 text-center">
            <div className="w-12 h-12 rounded-lg bg-rose-100 border border-rose-200 text-rose-600 flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-7 h-7" />
            </div>

            <h3 className="text-lg font-bold text-slate-900">Permanently Delete Student?</h3>
            <p className="mt-1 text-xs font-semibold text-rose-700">
              Warning: This action cannot be undone.
            </p>

            <div className="my-4 p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-left text-xs text-slate-700 space-y-1">
              <p>
                <strong>Student:</strong> {deletingStudent.name}
              </p>
              <p>
                <strong>Grade / Class:</strong> {deletingStudent.class_name}
              </p>
              <p className="text-[11px] text-rose-800 pt-1 leading-relaxed">
                All attendance logs, test results, fee invoices, payment records, and batch enrollments for this student will be permanently erased. If you only want to deactivate them and keep history, use Archive instead.
              </p>
            </div>

            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setDeletingStudent(null)}
                disabled={loading}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handlePermanentDeleteConfirm}
                disabled={loading}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-rose-700 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 transition-colors disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" />
                {loading ? 'Deleting...' : 'Yes, Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Archive / Reactivate Confirmation Modal */}
      {confirmStatusStudent && (
        <div className="fixed inset-0 z-50 bg-slate-900/35 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-slate-200 shadow-sm max-w-md w-full p-6">
            <div className="flex items-center gap-3 mb-3">
              <div
                className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 ${
                  confirmStatusStudent.status === 'active'
                    ? 'bg-amber-50 border-amber-200 text-amber-700'
                    : 'bg-brand-primary-soft border-brand-primary text-brand-primary'
                }`}
              >
                {confirmStatusStudent.status === 'active' ? (
                  <Archive className="w-5 h-5" />
                ) : (
                  <RotateCcw className="w-5 h-5" />
                )}
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {confirmStatusStudent.status === 'active'
                    ? 'Archive Student Record?'
                    : 'Re-enroll Student?'}
                </h3>
                <p className="text-xs text-slate-500">
                  {confirmStatusStudent.name} ({confirmStatusStudent.class_name})
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed mb-5">
              {confirmStatusStudent.status === 'active'
                ? 'Archiving hides this student from active attendance registers and future monthly invoice runs while preserving all historical attendance, test marks, and fee records.'
                : 'Re-enrolling restores this student to active status so they appear in registers and future billing.'}
            </p>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmStatusStudent(null)}
                disabled={loading}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmStatusToggle}
                disabled={loading}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border text-xs font-semibold text-white transition-colors disabled:opacity-50 ${
                  confirmStatusStudent.status === 'active'
                    ? 'border-amber-700 bg-amber-600 hover:bg-amber-700'
                    : 'border-brand-primary bg-brand-primary hover:bg-brand-primary-hover'
                }`}
              >
                {loading
                  ? 'Updating...'
                  : confirmStatusStudent.status === 'active'
                  ? 'Confirm Archive'
                  : 'Confirm Re-enroll'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
