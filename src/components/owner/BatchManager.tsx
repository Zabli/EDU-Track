'use client';

import { useState } from 'react';
import {
  BookOpen,
  Plus,
  Users,
  GraduationCap,
  Clock,
  CheckCircle2,
  AlertCircle,
  FolderPlus,
  Wallet,
  Edit3,
} from 'lucide-react';
import { createBatch, updateBatchDefaultFee } from '@/lib/academy/coreActions';
import { toPkrString } from '@/lib/formatters/currency';

interface TeacherOption {
  id: string;
  name: string;
}

interface BatchRecord {
  id: string;
  name: string;
  class_name: string;
  subject: string;
  schedule: string | null;
  teacher_id: string | null;
  teacher_name: string | null;
  student_count: number;
  default_monthly_fee?: number | null;
  status: 'active' | 'archived';
}

interface Props {
  academyId: string;
  batches: BatchRecord[];
  teachers: TeacherOption[];
}

export function BatchManager({ academyId, batches: initialBatches, teachers }: Props) {
  const [batches, setBatches] = useState<BatchRecord[]>(initialBatches);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingFeeBatch, setEditingFeeBatch] = useState<BatchRecord | null>(null);
  const [feeInput, setFeeInput] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  async function handleCreate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFeedback(null);
    setLoading(true);

    try {
      const formEl = e.currentTarget;
      const formData = new FormData(formEl);
      formData.set('academyId', academyId);

      const res = await createBatch(formData);
      if (res.success) {
        setFeedback({ type: 'success', message: res.message });
        setShowCreateModal(false);
        const rawFee = formData.get('defaultMonthlyFee')?.toString().trim();
        const parsedFee =
          rawFee !== undefined && rawFee !== '' && !isNaN(Number(rawFee))
            ? Number(Number(rawFee).toFixed(2))
            : null;
        formEl.reset();
        // Optimistically add batch
        const newBatch: BatchRecord = {
          id: res.data?.id || `b-${Date.now()}`,
          name: formData.get('name')?.toString() || '',
          class_name: formData.get('className')?.toString() || '',
          subject: formData.get('subject')?.toString() || '',
          schedule: formData.get('schedule')?.toString() || null,
          teacher_id: formData.get('teacherId')?.toString() || null,
          teacher_name: teachers.find((t) => t.id === formData.get('teacherId')?.toString())?.name || null,
          student_count: 0,
          default_monthly_fee: res.data?.default_monthly_fee ?? parsedFee,
          status: 'active',
        };
        setBatches((prev) => [newBatch, ...prev]);
      } else {
        setFeedback({ type: 'error', message: res.message });
      }
    } catch {
      setFeedback({ type: 'error', message: 'An unexpected error occurred.' });
    } finally {
      setLoading(false);
    }
  }

  async function handleUpdateFee(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editingFeeBatch) return;
    setFeedback(null);
    setLoading(true);

    try {
      const formData = new FormData();
      formData.set('batchId', editingFeeBatch.id);
      formData.set('defaultMonthlyFee', feeInput.trim());

      const res = await updateBatchDefaultFee(formData);
      if (res.success) {
        const nextFee = res.data?.default_monthly_fee ?? null;
        setBatches((prev) =>
          prev.map((item) =>
            item.id === editingFeeBatch.id ? { ...item, default_monthly_fee: nextFee } : item
          )
        );
        setFeedback({ type: 'success', message: res.message });
        setEditingFeeBatch(null);
        setFeeInput('');
      } else {
        setFeedback({ type: 'error', message: res.message });
      }
    } catch {
      setFeedback({ type: 'error', message: 'Failed to update class default monthly fee.' });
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

      {/* Top action row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Configured Batches & Sections</h2>
          <p className="text-xs text-slate-500">
            Total active classroom groups: {batches.length}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreateModal(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-brand-primary text-xs font-semibold text-white bg-brand-primary hover:bg-brand-primary-hover transition-colors"
        >
          <Plus className="w-4 h-4" />
          Create New Batch
        </button>
      </div>

      {/* Batches Grid */}
      {batches.length === 0 ? (
        <div className="bg-white rounded-lg border border-slate-200 p-12 text-center">
          <BookOpen className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-bold text-slate-800">No Batches Configured Yet</h3>
          <p className="mt-1 text-xs text-slate-500 max-w-sm mx-auto">
            Create classes and batches (e.g. 10th Grade Matric - Physics Batch A) to assign teachers and enroll students.
          </p>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="mt-6 inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-brand-primary text-xs font-semibold text-brand-primary bg-brand-primary-soft hover:bg-brand-primary hover:text-white transition-colors"
          >
            <Plus className="w-4 h-4" />
            Create First Batch
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {batches.map((b) => (
            <div
              key={b.id}
              className="bg-white rounded-lg border border-slate-200 p-5 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="px-2.5 py-0.5 rounded-md text-2xs font-semibold bg-brand-primary-soft text-brand-primary border border-brand-primary">
                    {b.class_name}
                  </span>
                  <span className="text-2xs font-semibold text-slate-500 flex items-center gap-1">
                    <Users className="w-3.5 h-3.5" />
                    {b.student_count} students
                  </span>
                </div>

                <h3 className="text-base font-bold text-slate-900">{b.name}</h3>
                <div className="mt-1 text-xs font-medium text-slate-700 flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5 text-brand-secondary" />
                  Subject: {b.subject}
                </div>

                <div className="mt-3 pt-3 border-t border-slate-100 space-y-1.5 text-xs text-slate-600">
                  <div className="flex items-center gap-2">
                    <GraduationCap className="w-4 h-4 text-emerald-600" />
                    <span>
                      Teacher:{' '}
                      <strong>{b.teacher_name || 'Unassigned (Principal managed)'}</strong>
                    </span>
                  </div>
                  {b.schedule && (
                    <div className="flex items-center gap-2">
                      <Clock className="w-4 h-4 text-slate-500" />
                      <span>{b.schedule}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 pt-1.5">
                    <div className="flex items-center gap-2">
                      <Wallet className="w-4 h-4 text-brand-primary" />
                      <span>
                        Default Fee:{' '}
                        <strong className="text-slate-900">
                          {b.default_monthly_fee !== null && b.default_monthly_fee !== undefined
                            ? `${toPkrString(Number(b.default_monthly_fee))} / mo`
                            : 'Not set'}
                        </strong>
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingFeeBatch(b);
                        setFeeInput(
                          b.default_monthly_fee !== null && b.default_monthly_fee !== undefined
                            ? String(b.default_monthly_fee)
                            : ''
                        );
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 text-2xs font-semibold text-brand-primary hover:bg-brand-primary-soft transition-colors"
                    >
                      <Edit3 className="w-3 h-3" />
                      {b.default_monthly_fee !== null && b.default_monthly_fee !== undefined
                        ? 'Edit Fee'
                        : 'Set Fee'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create Batch Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/35 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-slate-200 shadow-sm max-w-lg w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <FolderPlus className="w-5 h-5 text-brand-primary" />
                Add New Class Batch / Section
              </h3>
              <button
                onClick={() => setShowCreateModal(false)}
                className="text-slate-400 hover:text-slate-600 text-sm font-semibold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreate} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Batch / Section Name *
                </label>
                <input
                  name="name"
                  type="text"
                  required
                  placeholder="e.g. Matric 10-A (Morning Session)"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Grade Level / Class *
                  </label>
                  <input
                    name="className"
                    type="text"
                    required
                    placeholder="e.g. Class 10 / Matric"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Subject *
                  </label>
                  <input
                    name="subject"
                    type="text"
                    required
                    placeholder="e.g. Physics"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Assign Teacher-in-Charge
                </label>
                <select
                  name="teacherId"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none bg-white"
                >
                  <option value="">None (Principal Managed)</option>
                  {teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Default Monthly Fee (PKR) <span className="text-slate-600 font-normal">(Optional)</span>
                </label>
                <input
                  name="defaultMonthlyFee"
                  type="number"
                  min={0}
                  step="1"
                  placeholder="e.g. 3500"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 placeholder-slate-500 focus:ring-2 focus:ring-brand-primary focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Schedule / Timings
                </label>
                <input
                  name="schedule"
                  type="text"
                  placeholder="e.g. Mon-Thu, 4:00 PM - 5:30 PM"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-primary focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="px-5 py-2 rounded-lg border border-brand-primary text-xs font-semibold text-white bg-brand-primary hover:bg-brand-primary-hover transition-colors disabled:opacity-50"
                >
                  {loading ? 'Creating...' : 'Create Batch'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Class Default Monthly Fee Modal */}
      {editingFeeBatch && (
        <div className="fixed inset-0 z-50 bg-slate-900/35 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-slate-200 shadow-sm max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Wallet className="w-5 h-5 text-brand-primary" />
                Set Class Default Monthly Fee
              </h3>
              <button
                type="button"
                onClick={() => setEditingFeeBatch(null)}
                className="text-slate-500 hover:text-slate-700 text-sm font-semibold"
              >
                ✕
              </button>
            </div>
            <p className="text-xs text-slate-600 mb-4">
              Class: <strong className="text-slate-900">{editingFeeBatch.class_name}</strong> — {editingFeeBatch.name}
            </p>

            <form onSubmit={handleUpdateFee} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Default Monthly Fee (PKR)
                </label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={feeInput}
                  onChange={(e) => setFeeInput(e.target.value)}
                  placeholder="Leave blank to clear default fee"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 placeholder-slate-500 focus:ring-2 focus:ring-brand-primary focus:outline-none"
                />
                <p className="text-2xs text-slate-600 mt-1">
                  Monthly invoices for students in this class use this default plus any individual student fee adjustment.
                </p>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingFeeBatch(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="px-5 py-2 rounded-lg border border-brand-primary text-xs font-semibold text-white bg-brand-primary hover:bg-brand-primary-hover transition-colors disabled:opacity-50"
                >
                  {loading ? 'Saving...' : 'Save Class Fee'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
