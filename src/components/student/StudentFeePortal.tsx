'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { submitPaymentProof, PaymentMethod } from '@/lib/fees/actions';
import {
  computeRemainingBalance,
  isInvoiceOverdue,
  isSafeHttpsProofUrl,
} from '@/lib/fees/feeSafety';
import { toPkrString } from '@/lib/formatters/currency';
import {
  CreditCard,
  UploadCloud,
  CheckCircle2,
  Clock,
  AlertCircle,
  FileText,
  DollarSign,
  TrendingDown,
  ShieldCheck,
  ExternalLink,
  CheckCheck,
} from 'lucide-react';

interface InvoiceItem {
  id: string;
  billing_month: string;
  amount_due: number;
  amount_paid: number;
  due_date: string;
  status: 'unpaid' | 'partial' | 'paid' | 'overdue' | 'pending_verification';
  created_at: string;
}

interface PaymentItem {
  id: string;
  invoice_id: string;
  amount: number;
  method: string;
  transaction_ref: string | null;
  verification_status: 'pending' | 'verified' | 'failed' | 'reversed';
  proof_image_url: string | null;
  proof_signed_url?: string | null;
  receipt_number: string | null;
  notes: string | null;
  created_at: string;
}

const MAX_PROOF_BYTES = 4 * 1024 * 1024; // 4 MB
const SHRINK_THRESHOLD_BYTES = 1.5 * 1024 * 1024; // 1.5 MB
const MAX_DIMENSION_PX = 1600;
const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function shrinkImageIfNeeded(file: File): Promise<{ file: File; resized: boolean }> {
  if (file.size <= SHRINK_THRESHOLD_BYTES) {
    return { file, resized: false };
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const { naturalWidth, naturalHeight } = img;
      const longest = Math.max(naturalWidth, naturalHeight);
      const scale = longest > MAX_DIMENSION_PX ? MAX_DIMENSION_PX / longest : 1;
      const targetW = Math.max(1, Math.round(naturalWidth * scale));
      const targetH = Math.max(1, Math.round(naturalHeight * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Could not process image in browser.'));
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);

      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('Could not compress image.'));
            return;
          }
          const resizedFile = new File([blob], 'receipt.jpg', { type: 'image/jpeg' });
          resolve({ file: resizedFile, resized: true });
        },
        'image/jpeg',
        0.85
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not read the selected image. Please upload a valid PNG, JPG, or WebP photo.'));
    };
    img.src = objectUrl;
  });
}

interface FeeSummary {
  totalBilled: number;
  totalPaid: number;
  outstandingBalance: number;
  pendingCount: number;
}

export function StudentFeePortal({
  summary,
  invoices,
  payments,
  studentId,
  studentName,
  rollNo,
  academyName,
  academyLogoUrl,
  karachiToday = new Date().toISOString().slice(0, 10),
}: {
  summary: FeeSummary;
  invoices: InvoiceItem[];
  payments: PaymentItem[];
  studentId: string;
  studentName: string;
  rollNo: string;
  academyName?: string | null;
  academyLogoUrl?: string | null;
  karachiToday?: string;
}) {
  const router = useRouter();
  const [selectedInvoice, setSelectedInvoice] = useState<InvoiceItem | null>(null);
  const [method, setMethod] = useState<PaymentMethod>('jazzcash');
  const [amount, setAmount] = useState<string>('');
  const [transactionRef, setTransactionRef] = useState<string>('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreviewUrl, setProofPreviewUrl] = useState<string | null>(null);
  const [proofFileNote, setProofFileNote] = useState<string | null>(null);
  const [processingFile, setProcessingFile] = useState<boolean>(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [notes, setNotes] = useState<string>('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const pendingInvoiceIds = new Set(
    payments.filter((p) => p.verification_status === 'pending').map((p) => p.invoice_id)
  );

  function clearSelectedProofFile() {
    if (proofPreviewUrl) {
      URL.revokeObjectURL(proofPreviewUrl);
    }
    setProofFile(null);
    setProofPreviewUrl(null);
    setProofFileNote(null);
    setFileError(null);
  }

  function openPaymentModal(inv: InvoiceItem) {
    clearSelectedProofFile();
    setSelectedInvoice(inv);
    const balance = inv.amount_due - inv.amount_paid;
    setAmount(balance > 0 ? balance.toString() : inv.amount_due.toString());
    setTransactionRef('');
    setNotes('');
    setIdempotencyKey(crypto.randomUUID());
    setMessage(null);
  }

  async function handleProofFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0];
    clearSelectedProofFile();
    if (!picked) return;

    const mime = (picked.type || '').toLowerCase();
    if (!ALLOWED_MIME_TYPES.has(mime)) {
      setFileError('Wrong file type. Please choose a PNG, JPG, or WebP screenshot.');
      e.target.value = '';
      return;
    }

    setProcessingFile(true);
    try {
      const originalSize = picked.size;
      const { file: readyFile, resized } = await shrinkImageIfNeeded(picked);
      if (readyFile.size > MAX_PROOF_BYTES) {
        setFileError(
          `Image is still too large (${formatFileSize(readyFile.size)}). Maximum allowed size is 4 MB.`
        );
        e.target.value = '';
        return;
      }

      setProofFile(readyFile);
      setProofPreviewUrl(URL.createObjectURL(readyFile));
      setProofFileNote(
        resized
          ? `Resized from ${formatFileSize(originalSize)} to ${formatFileSize(readyFile.size)} (JPEG)`
          : `${formatFileSize(readyFile.size)}`
      );
    } catch (err: any) {
      setFileError(err?.message || 'Could not process the selected image.');
      e.target.value = '';
    } finally {
      setProcessingFile(false);
    }
  }

  async function handleSubmitProof(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedInvoice || processingFile) return;

    setSubmitting(true);
    setMessage(null);

    const formData = new FormData();
    formData.append('invoiceId', selectedInvoice.id);
    formData.append('studentId', studentId);
    formData.append('method', method);
    formData.append('amount', amount);
    formData.append('transactionRef', transactionRef.trim());
    formData.append('idempotencyKey', idempotencyKey);
    if (proofFile) {
      formData.append('proofFile', proofFile);
    }
    if (notes.trim()) {
      formData.append('notes', notes.trim());
    }

    try {
      const res = await submitPaymentProof(formData);
      if (res.success) {
        setMessage({ type: 'success', text: res.message });
        clearSelectedProofFile();
        setSelectedInvoice(null);
        router.refresh();
      } else {
        setMessage({ type: 'error', text: res.message });
      }
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Error submitting payment proof.' });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Overview Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="bg-white p-5 rounded-lg border border-slate-200">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">
              Outstanding Dues
            </span>
            <div className="w-8 h-8 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center">
              <TrendingDown className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-rose-600">
            {toPkrString(summary.outstandingBalance)}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {summary.outstandingBalance === 0 ? 'All fees settled' : 'Unsettled fee balance'}
          </p>
        </div>

        <div className="bg-white p-5 rounded-lg border border-slate-200">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Total Paid</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-emerald-600">
            {toPkrString(summary.totalPaid)}
          </div>
          <p className="mt-1 text-xs text-slate-500">Verified institutional fees</p>
        </div>

        <div className="bg-white p-5 rounded-lg border border-slate-200">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Total Invoiced</span>
            <div className="w-8 h-8 rounded-lg bg-brand-primary-soft text-brand-primary flex items-center justify-center">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-slate-900">
            {toPkrString(summary.totalBilled)}
          </div>
          <p className="mt-1 text-xs text-slate-500">Total lifetime billing</p>
        </div>

        <div className="bg-white p-5 rounded-lg border border-slate-200">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Pending Verification</span>
            <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-amber-600">{summary.pendingCount}</div>
          <p className="mt-1 text-xs text-slate-500">Proofs awaiting review</p>
        </div>
      </div>

      {/* Notifications */}
      {message && (
        <div
          className={`p-4 rounded-lg text-sm flex items-center gap-2 ${
            message.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : 'bg-rose-50 text-rose-800 border border-rose-200'
          }`}
        >
          {message.type === 'success' ? (
            <CheckCheck className="w-5 h-5 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
          )}
          {message.text}
        </div>
      )}

      {/* Invoices List */}
      <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-3">
            {academyLogoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={academyLogoUrl}
                alt={academyName ? `${academyName} logo` : 'Academy logo'}
                className="w-10 h-10 rounded-lg object-contain bg-slate-50 border border-slate-200 p-0.5"
              />
            ) : (
              <div className="w-10 h-10 rounded-lg bg-brand-primary flex items-center justify-center text-white">
                <CreditCard className="w-5 h-5" />
              </div>
            )}
            <div>
              <h3 className="font-bold text-slate-900">
                {academyName ? `${academyName} • Tuition Invoices` : 'Tuition Fee Invoices'}
              </h3>
              <p className="text-xs text-slate-500">
                Student: {studentName} (Roll #{rollNo})
              </p>
            </div>
          </div>
        </div>

        {invoices.length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-sm">
            No fee invoices generated on record.
          </div>
        ) : (
          <>
            <div className="md:hidden divide-y divide-slate-200">
              {invoices.map((inv) => (
                <div key={inv.id} className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-slate-900 text-sm">{inv.billing_month}</div>
                      <div className="text-slate-500">
                        Due{' '}
                        {new Date(inv.due_date).toLocaleDateString('en-GB', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-1">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold capitalize ${
                          inv.status === 'paid'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : inv.status === 'overdue'
                            ? 'bg-rose-50 border-rose-200 text-rose-800'
                            : inv.status === 'partial'
                            ? 'bg-brand-primary-soft border-brand-primary text-brand-primary'
                            : 'bg-slate-50 border-slate-200 text-slate-800'
                        }`}
                      >
                        {inv.status.replace('_', ' ')}
                      </span>
                      {isInvoiceOverdue(inv.status, inv.due_date, karachiToday) && inv.status !== 'overdue' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border bg-rose-50 border-rose-200 text-rose-800 text-[11px] font-semibold">
                          Overdue
                        </span>
                      )}
                      {pendingInvoiceIds.has(inv.id) && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border bg-amber-50 border-amber-200 text-amber-800 text-[11px] font-semibold">
                          Pending Verification
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="space-y-0.5">
                    <div className="flex items-center justify-between text-slate-700">
                      <span>Still Owed:</span>
                      <strong className="font-mono text-slate-900">
                        {computeRemainingBalance(inv.amount_due, inv.amount_paid) <= 0
                          ? 'Settled'
                          : toPkrString(computeRemainingBalance(inv.amount_due, inv.amount_paid))}
                      </strong>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      of {toPkrString(inv.amount_due)} - paid {toPkrString(inv.amount_paid || 0)}
                    </div>
                  </div>
                  {inv.status !== 'paid' && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => openPaymentModal(inv)}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-700 bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition"
                      >
                        <UploadCloud className="w-3.5 h-3.5" />
                        Submit Proof
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="px-6 py-3">Billing Month</th>
                    <th className="px-6 py-3">Due Date</th>
                    <th className="px-6 py-3">Still Owed</th>
                    <th className="px-6 py-3">Amount Paid</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {invoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50/50 transition">
                      <td className="px-6 py-4 font-semibold text-slate-900">
                        {inv.billing_month}
                      </td>
                      <td className="px-6 py-4 text-xs text-slate-600">
                        {new Date(inv.due_date).toLocaleDateString('en-GB', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </td>
                      <td className="px-6 py-4">
                        <div className="font-mono font-semibold text-slate-900">
                          {computeRemainingBalance(inv.amount_due, inv.amount_paid) <= 0
                            ? 'Settled'
                            : toPkrString(computeRemainingBalance(inv.amount_due, inv.amount_paid))}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          of {toPkrString(inv.amount_due)} - paid {toPkrString(inv.amount_paid || 0)}
                        </div>
                      </td>
                      <td className="px-6 py-4 font-mono text-slate-600">
                        {toPkrString(inv.amount_paid)}
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border text-xs font-semibold capitalize ${
                              inv.status === 'paid'
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : inv.status === 'overdue'
                                ? 'bg-rose-50 border-rose-200 text-rose-800'
                                : inv.status === 'partial'
                                ? 'bg-brand-primary-soft border-brand-primary text-brand-primary'
                                : 'bg-slate-50 border-slate-200 text-slate-800'
                            }`}
                          >
                            {inv.status === 'paid' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
                            {inv.status === 'overdue' && <AlertCircle className="w-3.5 h-3.5 text-rose-600" />}
                            {inv.status.replace('_', ' ')}
                          </span>
                          {isInvoiceOverdue(inv.status, inv.due_date, karachiToday) && inv.status !== 'overdue' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border bg-rose-50 border-rose-200 text-rose-800 text-[11px] font-semibold">
                              <AlertCircle className="w-3 h-3 text-rose-600" />
                              Overdue
                            </span>
                          )}
                          {pendingInvoiceIds.has(inv.id) && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border bg-amber-50 border-amber-200 text-amber-800 text-[11px] font-semibold">
                              <Clock className="w-3 h-3 text-amber-600" />
                              Pending Verification
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4 text-right">
                        {inv.status !== 'paid' && (
                          <button
                            type="button"
                            onClick={() => openPaymentModal(inv)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-700 bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition"
                          >
                            <UploadCloud className="w-3.5 h-3.5" />
                            Submit Proof
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Payment Proof Submission Modal */}
      {selectedInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4">
          <div className="bg-white rounded-lg shadow-sm border border-slate-200 w-full max-w-lg p-6">
            <h3 className="font-bold text-slate-900 text-lg mb-1">Submit Payment Proof</h3>
            <p className="text-xs text-slate-500 mb-4">
              Invoice for <span className="font-semibold text-slate-800">{selectedInvoice.billing_month}</span> • Due:{' '}
              {toPkrString(selectedInvoice.amount_due - selectedInvoice.amount_paid)}
            </p>

            <form onSubmit={handleSubmitProof} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Payment Method
                </label>
                <select
                  value={method}
                  onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                  className="w-full rounded-lg border border-slate-300 p-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="jazzcash">JazzCash (Till / Account)</option>
                  <option value="easypaisa">Easypaisa (Till / Account)</option>
                  <option value="bank_transfer">Bank Transfer (IBFT)</option>
                  <option value="cash">Cash Paid at Academy Reception</option>
                  <option value="other">Other External Channel</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Amount Transferred (PKR)
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 p-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Transaction Reference / TID
                </label>
                <input
                  type="text"
                  required
                  value={transactionRef}
                  onChange={(e) => setTransactionRef(e.target.value)}
                  placeholder="e.g. 03248912384 or TRX-982312"
                  className="w-full rounded-lg border border-slate-300 p-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Receipt Screenshot (PNG, JPG, WebP — max 4 MB)
                </label>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleProofFileChange}
                  disabled={submitting || processingFile}
                  className="block w-full text-xs text-slate-700 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-slate-300 file:text-xs file:font-semibold file:bg-slate-50 file:text-slate-700 hover:file:bg-slate-100"
                />
                {processingFile && (
                  <p className="mt-1 text-xs text-slate-600">Optimizing image for upload...</p>
                )}
                {fileError && (
                  <p className="mt-1 text-xs font-medium text-rose-700">{fileError}</p>
                )}
                {proofPreviewUrl && (
                  <div className="mt-2 flex items-center gap-3 p-2 rounded-lg border border-slate-200 bg-slate-50">
                    <img
                      src={proofPreviewUrl}
                      alt="Payment receipt preview"
                      className="w-16 h-16 object-cover rounded-md border border-slate-200"
                    />
                    <div className="flex-1 min-w-0 text-xs">
                      <p className="font-semibold text-slate-800 truncate">
                        {proofFile?.name || 'Receipt image'}
                      </p>
                      {proofFileNote && <p className="text-slate-500">{proofFileNote}</p>}
                    </div>
                    <button
                      type="button"
                      onClick={clearSelectedProofFile}
                      className="text-xs font-semibold text-rose-600 hover:underline px-2 py-1"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Sender Notes / Account Title (Optional)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Transferred from JazzCash / EasyPaisa / Bank Account"
                  className="w-full rounded-lg border border-slate-300 p-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="bg-amber-50 p-3 rounded-lg border border-amber-200 text-xs text-amber-800">
                <span className="font-semibold">Verification Notice:</span> Submitting this proof sets your invoice status to{' '}
                <span className="font-bold">Pending Verification</span>. The Academy Principal will manually audit the transaction ID against institution statements before settling the balance.
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedInvoice(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || processingFile}
                  className="rounded-lg border border-emerald-700 bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition disabled:opacity-50"
                >
                  {submitting ? 'Submitting...' : 'Confirm Submission'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Submitted Proofs History Table */}
      <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
        <div className="p-5 border-b border-slate-100">
          <h3 className="font-bold text-slate-900">Submitted Payment History</h3>
          <p className="text-xs text-slate-500">
            Log of all payment transactions submitted for verification.
          </p>
        </div>

        {payments.length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-sm">
            No payment transaction records submitted yet.
          </div>
        ) : (
          <>
            <div className="md:hidden divide-y divide-slate-200">
              {payments.map((pay) => (
                <div key={pay.id} className="p-4 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-mono font-semibold text-slate-900 text-sm">
                        {toPkrString(pay.amount)}
                      </div>
                      <div className="text-slate-500">
                        {new Date(pay.created_at).toLocaleDateString()} • {pay.method.replace('_', ' ')}
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold capitalize ${
                        pay.verification_status === 'verified'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : pay.verification_status === 'pending'
                          ? 'bg-amber-50 border-amber-200 text-amber-800'
                          : 'bg-rose-50 border-rose-200 text-rose-800'
                      }`}
                    >
                      {pay.verification_status}
                    </span>
                  </div>
                  <div className="font-mono text-slate-700">TID: {pay.transaction_ref || '—'}</div>
                  {(() => {
                    const proofUrl = pay.proof_signed_url || (isSafeHttpsProofUrl(pay.proof_image_url) ? pay.proof_image_url : null);
                    if (proofUrl && proofUrl.startsWith('https://')) {
                      return (
                        <a
                          href={proofUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-emerald-700 underline font-medium inline-flex items-center gap-1"
                        >
                          <ExternalLink className="w-3 h-3" /> View Slip
                        </a>
                      );
                    }
                    return pay.notes ? <div className="text-slate-500">{pay.notes}</div> : null;
                  })()}
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="px-6 py-3">Date</th>
                    <th className="px-6 py-3">Amount</th>
                    <th className="px-6 py-3">Channel</th>
                    <th className="px-6 py-3">Transaction TID</th>
                    <th className="px-6 py-3">Verification Status</th>
                    <th className="px-6 py-3">Proof / Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.map((pay) => (
                    <tr key={pay.id} className="hover:bg-slate-50/50 transition">
                      <td className="px-6 py-3.5 text-xs text-slate-600">
                        {new Date(pay.created_at).toLocaleDateString()}
                      </td>
                      <td className="px-6 py-3.5 font-mono font-semibold text-slate-900">
                        {toPkrString(pay.amount)}
                      </td>
                      <td className="px-6 py-3.5 text-xs font-medium uppercase text-slate-700">
                        {pay.method.replace('_', ' ')}
                      </td>
                      <td className="px-6 py-3.5 font-mono text-xs text-slate-800">
                        {pay.transaction_ref || '—'}
                      </td>
                      <td className="px-6 py-3.5">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md border text-xs font-semibold capitalize ${
                            pay.verification_status === 'verified'
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : pay.verification_status === 'pending'
                              ? 'bg-amber-50 border-amber-200 text-amber-800'
                              : 'bg-rose-50 border-rose-200 text-rose-800'
                          }`}
                        >
                          {pay.verification_status === 'verified' && <CheckCircle2 className="w-3 h-3 text-emerald-600" />}
                          {pay.verification_status === 'pending' && <Clock className="w-3 h-3 text-amber-600" />}
                          {pay.verification_status === 'failed' && <AlertCircle className="w-3 h-3 text-rose-600" />}
                          {pay.verification_status}
                        </span>
                      </td>
                      <td className="px-6 py-3.5 text-xs text-slate-500">
                        {(() => {
                          const proofUrl = pay.proof_signed_url || (isSafeHttpsProofUrl(pay.proof_image_url) ? pay.proof_image_url : null);
                          if (proofUrl && proofUrl.startsWith('https://')) {
                            return (
                              <a
                                href={proofUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-emerald-600 underline font-medium inline-flex items-center gap-1"
                              >
                                <ExternalLink className="w-3 h-3" /> View Slip
                              </a>
                            );
                          }
                          return pay.notes || '—';
                        })()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
