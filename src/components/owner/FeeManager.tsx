'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  generateMonthlyInvoices,
  verifyPaymentProof,
  recordManualPayment,
  reversePayment,
  PaymentMethod,
} from '@/lib/fees/actions';
import {
  computeRemainingBalance,
  isInvoiceOverdue,
  isSafeHttpsProofUrl,
} from '@/lib/fees/feeSafety';
import { toPkrString } from '@/lib/formatters/currency';
import {
  CreditCard,
  CheckCircle2,
  XCircle,
  Clock,
  AlertCircle,
  Plus,
  ExternalLink,
  Search,
  Filter,
  DollarSign,
  TrendingUp,
  FileText,
  ShieldCheck,
  CheckCheck,
  Banknote,
  RotateCcw,
} from 'lucide-react';

interface PendingPayment {
  id: string;
  invoice_id: string;
  student_id: string;
  student_name: string;
  amount: number;
  method: string;
  transaction_ref: string | null;
  verification_status: string;
  proof_image_url: string | null;
  proof_signed_url?: string | null;
  receipt_number: string | null;
  notes: string | null;
  created_at: string;
  fee_invoices?: {
    billing_month: string;
    amount_due: number;
    students?: {
      full_name: string;
      roll_no: string;
    } | null;
  } | null;
}

interface InvoiceRow {
  id: string;
  student_id: string;
  billing_month: string;
  amount_due: number;
  amount_paid: number;
  due_date: string;
  status: string;
  created_at: string;
  students?: {
    id?: string;
    full_name: string;
    roll_no: string;
    guardian_phone?: string | null;
  } | null;
}

interface AcademyFeeSummary {
  totalBilled: number;
  totalCollected: number;
  totalOutstanding: number;
  collectionRate: number;
  pendingCount: number;
}

interface BatchFeeOption {
  id: string;
  name: string;
  class_name: string;
  default_monthly_fee?: number | null;
}

interface VerifiedPaymentRow {
  id: string;
  invoice_id: string;
  student_id: string;
  student_name: string;
  amount: number;
  method: string;
  proof_image_url?: string | null;
  proof_signed_url?: string | null;
  receipt_number: string | null;
  notes: string | null;
  verified_at: string | null;
  created_at: string;
  isReversed?: boolean;
  fee_invoices?: {
    billing_month: string;
    amount_due: number;
    students?: {
      full_name: string;
      roll_no: string;
    } | null;
  } | null;
}

export function FeeManager({
  academyId,
  summary,
  invoices: initialInvoices,
  pendingPayments: initialPending,
  verifiedPayments: initialVerified = [],
  rejectedPayments: initialRejected = [],
  batches = [],
  karachiToday = new Date().toISOString().slice(0, 10),
  canRecordManualPayment = false,
}: {
  academyId: string;
  summary: AcademyFeeSummary;
  invoices: InvoiceRow[];
  pendingPayments: PendingPayment[];
  verifiedPayments?: VerifiedPaymentRow[];
  rejectedPayments?: PendingPayment[];
  batches?: BatchFeeOption[];
  karachiToday?: string;
  canRecordManualPayment?: boolean;
}) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<'pending' | 'invoices' | 'verified' | 'rejected'>('pending');
  const [pendingList, setPendingList] = useState<PendingPayment[]>(initialPending);
  const [verifiedList, setVerifiedList] = useState<VerifiedPaymentRow[]>(initialVerified);
  const [rejectedList, setRejectedList] = useState<PendingPayment[]>(initialRejected);
  const [invoices, setInvoices] = useState<InvoiceRow[]>(initialInvoices);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  // Reverse payment modal state
  const [reverseModal, setReverseModal] = useState<VerifiedPaymentRow | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [reversing, setReversing] = useState(false);

  // Verify modal state
  const [verifyModal, setVerifyModal] = useState<{
    paymentId: string;
    decision: 'verified' | 'rejected';
    studentName: string;
    amount: number;
  } | null>(null);
  const [principalNotes, setPrincipalNotes] = useState('');
  const [verifying, setVerifying] = useState(false);

  // Manual Payment Recording modal state
  const [manualPayInvoice, setManualPayInvoice] = useState<InvoiceRow | null>(null);
  const [manualAmount, setManualAmount] = useState<string>('');
  const [manualMethod, setManualMethod] = useState<PaymentMethod>('cash');
  const [manualDate, setManualDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [manualNotes, setManualNotes] = useState<string>('');
  const [manualIdempotencyKey, setManualIdempotencyKey] = useState<string>('');
  const [recordingPayment, setRecordingPayment] = useState(false);

  // Generate Invoices modal state
  const [showGenModal, setShowGenModal] = useState(false);
  const [genMonth, setGenMonth] = useState(new Date().toISOString().slice(0, 7)); // YYYY-MM
  const [genDueDate, setGenDueDate] = useState(
    new Date(new Date().getFullYear(), new Date().getMonth(), 10).toISOString().split('T')[0]
  );
  const [genBatchId, setGenBatchId] = useState('');
  const [genDefaultAmount, setGenDefaultAmount] = useState('3000');
  const [generating, setGenerating] = useState(false);

  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  async function handleConfirmVerification() {
    if (!verifyModal) return;
    setVerifying(true);
    setMessage(null);

    try {
      const res = await verifyPaymentProof(
        verifyModal.paymentId,
        verifyModal.decision,
        principalNotes.trim() || undefined
      );

      if (res.success) {
        setMessage({ type: 'success', text: res.message });
        const reviewed = pendingList.find((p) => p.id === verifyModal.paymentId);
        setPendingList((prev) => prev.filter((p) => p.id !== verifyModal.paymentId));
        if (verifyModal.decision === 'rejected' && reviewed) {
          setRejectedList((prev) => [
            {
              ...reviewed,
              verification_status: 'failed',
              notes: principalNotes.trim()
                ? `[Rejected: ${principalNotes.trim()}]`
                : 'Payment rejected by principal',
            },
            ...prev,
          ]);
        }
        setVerifyModal(null);
        setPrincipalNotes('');
        router.refresh();
      } else {
        setMessage({ type: 'error', text: res.message });
      }
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Error updating payment status.' });
    } finally {
      setVerifying(false);
    }
  }

  function openManualPaymentModal(inv: InvoiceRow) {
    const remaining = Number(Math.max(0, Number(inv.amount_due) - Number(inv.amount_paid || 0)).toFixed(2));
    setManualPayInvoice(inv);
    setManualAmount(remaining > 0 ? String(remaining) : '');
    setManualMethod('cash');
    setManualDate(karachiToday);
    setManualNotes('');
    setManualIdempotencyKey(crypto.randomUUID());
    setMessage(null);
  }

  async function handleConfirmReverse(e: React.FormEvent) {
    e.preventDefault();
    if (!reverseModal || !reverseReason.trim()) return;
    setReversing(true);
    setMessage(null);

    try {
      const res = await reversePayment(reverseModal.id, reverseReason.trim());
      if (res.success) {
        setVerifiedList((prev) =>
          prev.map((p) => (p.id === reverseModal.id ? { ...p, isReversed: true } : p))
        );
        setMessage({ type: 'success', text: res.message });
        setReverseModal(null);
        setReverseReason('');
        router.refresh();
      } else {
        setMessage({ type: 'error', text: res.message });
      }
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Failed to reverse payment.' });
    } finally {
      setReversing(false);
    }
  }

  async function handleRecordManualPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!manualPayInvoice) return;

    const remaining = Number(
      Math.max(0, Number(manualPayInvoice.amount_due) - Number(manualPayInvoice.amount_paid || 0)).toFixed(2)
    );
    const amountNum = Number(manualAmount);

    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      setMessage({ type: 'error', text: 'Payment amount must be greater than zero.' });
      return;
    }
    if (Math.round(amountNum * 100) > Math.round(remaining * 100)) {
      setMessage({
        type: 'error',
        text: `Payment amount cannot exceed what is still owed (${toPkrString(remaining)}).`,
      });
      return;
    }

    setRecordingPayment(true);
    setMessage(null);

    const formData = new FormData();
    formData.append('invoiceId', manualPayInvoice.id);
    formData.append('amount', String(amountNum));
    formData.append('method', manualMethod);
    formData.append('paymentDate', manualDate);
    formData.append('idempotencyKey', manualIdempotencyKey);
    if (manualNotes.trim()) {
      formData.append('notes', manualNotes.trim());
    }

    try {
      const res = await recordManualPayment(formData);
      if (res.success && res.data) {
        setInvoices((prev) =>
          prev.map((inv) =>
            inv.id === manualPayInvoice.id
              ? {
                  ...inv,
                  amount_paid: res.data.amountPaid,
                  status: res.data.status,
                }
              : inv
          )
        );
        setMessage({ type: 'success', text: res.message });
        setManualPayInvoice(null);
        router.refresh();
      } else {
        setMessage({ type: 'error', text: res.message });
      }
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Failed to record manual payment.' });
    } finally {
      setRecordingPayment(false);
    }
  }

  async function handleGenerateInvoices(e: React.FormEvent) {
    e.preventDefault();
    setGenerating(true);
    setMessage(null);

    const formData = new FormData();
    formData.append('academyId', academyId);
    formData.append('billingMonth', genMonth);
    formData.append('dueDate', genDueDate);
    if (genBatchId) {
      formData.append('batchId', genBatchId);
    }
    formData.append('defaultAmount', genDefaultAmount);

    try {
      const res = await generateMonthlyInvoices(formData);
      if (res.success) {
        setMessage({ type: 'success', text: res.message });
        setShowGenModal(false);
        router.refresh();
      } else {
        setMessage({ type: 'error', text: res.message });
      }
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Error generating invoices.' });
    } finally {
      setGenerating(false);
    }
  }

  const pendingInvoiceIds = new Set(pendingList.map((p) => p.invoice_id));

  const filteredInvoices = invoices.filter((inv) => {
    if (statusFilter === 'pending_verification') {
      if (!pendingInvoiceIds.has(inv.id)) return false;
    } else if (statusFilter === 'overdue') {
      if (!isInvoiceOverdue(inv.status, inv.due_date, karachiToday) && inv.status !== 'overdue') {
        return false;
      }
    } else if (statusFilter !== 'all' && inv.status !== statusFilter) {
      return false;
    }
    if (search) {
      const q = search.toLowerCase();
      const sName = inv.students?.full_name?.toLowerCase() || '';
      const rNo = inv.students?.roll_no?.toLowerCase() || '';
      const bMonth = inv.billing_month.toLowerCase();
      return sName.includes(q) || rNo.includes(q) || bMonth.includes(q);
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Overview Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white p-5 rounded-lg border border-slate-200">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase">Pending Audits</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold text-amber-600">{pendingList.length}</div>
          <p className="mt-1 text-xs text-slate-500">Proofs awaiting review</p>
        </div>

        <div className="bg-white p-5 rounded-lg border border-slate-200">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase">Total Billed</span>
            <DollarSign className="w-4 h-4 text-brand-primary" />
          </div>
          <div className="text-2xl font-bold text-slate-900">
            {toPkrString(summary.totalBilled)}
          </div>
          <p className="mt-1 text-xs text-slate-500">Issued tuition invoices</p>
        </div>

        <div className="bg-white p-5 rounded-lg border border-slate-200">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase">Total Collected</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-emerald-600">
            {toPkrString(summary.totalCollected)}
          </div>
          <p className="mt-1 text-xs text-slate-500">Verified cash & digital</p>
        </div>

        <div className="bg-white p-5 rounded-lg border border-slate-200">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase">Arrears Due</span>
            <AlertCircle className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-2xl font-bold text-rose-600">
            {toPkrString(summary.totalOutstanding)}
          </div>
          <p className="mt-1 text-xs text-slate-500">Unsettled fee balance</p>
        </div>

        <div className="bg-white p-5 rounded-lg border border-slate-200">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase">Collection Rate</span>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900">{summary.collectionRate}%</div>
          <span className="inline-block mt-1 px-2 py-0.5 rounded-md border border-emerald-200 text-[10px] font-bold uppercase bg-emerald-50 text-emerald-800">
            Efficiency
          </span>
        </div>
      </div>

      {/* Message Notifications */}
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

      {/* Tabs and Action Header */}
      <div className="bg-white rounded-lg border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('pending')}
            className={`px-4 py-2 rounded-lg border text-sm font-semibold transition ${
              activeTab === 'pending'
                ? 'border-emerald-700 bg-emerald-600 text-white'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            Pending Verifications ({pendingList.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('invoices')}
            className={`px-4 py-2 rounded-lg border text-sm font-semibold transition ${
              activeTab === 'invoices'
                ? 'border-emerald-700 bg-emerald-600 text-white'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            All Invoices ({invoices.length})
          </button>
          {canRecordManualPayment && (
            <button
              type="button"
              onClick={() => setActiveTab('verified')}
              className={`px-4 py-2 rounded-lg border text-sm font-semibold transition ${
                activeTab === 'verified'
                  ? 'border-emerald-700 bg-emerald-600 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              Verified Payments ({verifiedList.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('rejected')}
            className={`px-4 py-2 rounded-lg border text-sm font-semibold transition ${
              activeTab === 'rejected'
                ? 'border-emerald-700 bg-emerald-600 text-white'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            Rejected Proofs ({rejectedList.length})
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowGenModal(true)}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-emerald-700 bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 transition"
        >
          <Plus className="w-4 h-4" />
          Generate Monthly Invoices
        </button>
      </div>

      {/* Pending Proofs Queue Tab */}
      {activeTab === 'pending' && (
        <div className="space-y-4">
          {pendingList.length === 0 ? (
            <div className="bg-white rounded-lg border border-slate-200 p-10 text-center text-slate-500 text-sm">
              <p className="font-semibold text-slate-800">No pending payment proofs</p>
              <p className="mt-1 text-xs text-slate-500 max-w-sm mx-auto">
                Student fee screenshots submitted for review will appear here.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('invoices')}
                className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 transition-colors"
              >
                View All Invoices
              </button>
            </div>
          ) : (
            pendingList.map((pay) => (
              <div
                key={pay.id}
                className="bg-white rounded-lg border border-slate-200 p-6 hover:border-slate-300 transition"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900 text-base">
                        {pay.student_name || pay.fee_invoices?.students?.full_name || 'Student'}
                      </span>
                      {pay.fee_invoices?.students?.roll_no && (
                        <span className="font-mono text-xs text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200">
                          Roll #{pay.fee_invoices.students.roll_no}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md border border-amber-200 text-xs font-semibold bg-amber-50 text-amber-800 capitalize">
                        <Clock className="w-3 h-3 text-amber-600" /> Pending Audit
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                      <span className="font-semibold text-slate-900 text-sm">
                        Amount: {toPkrString(pay.amount)}
                      </span>
                      <span>Channel: <strong className="uppercase">{pay.method.replace('_', ' ')}</strong></span>
                      <span>Month: <strong>{pay.fee_invoices?.billing_month || 'Current'}</strong></span>
                      <span>Submitted: {new Date(pay.created_at).toLocaleDateString()}</span>
                    </div>

                    <div className="text-xs text-slate-700 pt-1">
                      <span className="font-semibold text-slate-800">Transaction TID / Ref:</span>{' '}
                      <span className="font-mono font-medium text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                        {pay.transaction_ref || 'None'}
                      </span>
                    </div>

                    {pay.notes && (
                      <p className="text-xs text-slate-500 italic">
                        Student Remarks: &quot;{pay.notes}&quot;
                      </p>
                    )}

                    {(() => {
                      const proofUrl = pay.proof_signed_url || (isSafeHttpsProofUrl(pay.proof_image_url) ? pay.proof_image_url : null);
                      if (!proofUrl || !proofUrl.startsWith('https://')) return null;
                      return (
                        <div className="pt-1">
                          <a
                            href={proofUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-emerald-600 hover:text-emerald-700 font-semibold underline"
                          >
                            <ExternalLink className="w-3.5 h-3.5" /> View Uploaded Screenshot / Proof Slip
                          </a>
                        </div>
                      );
                    })()}
                  </div>

                  <div className="flex items-center gap-2 lg:flex-col lg:items-end shrink-0 pt-2 lg:pt-0">
                    <button
                      type="button"
                      onClick={() =>
                        setVerifyModal({
                          paymentId: pay.id,
                          decision: 'verified',
                          studentName: pay.student_name,
                          amount: pay.amount,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-emerald-700 bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Verify & Settle
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setVerifyModal({
                          paymentId: pay.id,
                          decision: 'rejected',
                          studentName: pay.student_name,
                          amount: pay.amount,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-xs font-semibold hover:bg-rose-100 transition"
                    >
                      <XCircle className="w-4 h-4" />
                      Reject Proof
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* All Invoices Tab */}
      {activeTab === 'invoices' && (
        <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
          <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
              <input
                type="text"
                placeholder="Search by student, roll no, month..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 pr-4 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 w-full sm:w-64"
              />
            </div>

            <div className="flex items-center gap-2">
              <Filter className="w-4 h-4 text-slate-400" />
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="all">All Statuses</option>
                <option value="unpaid">Unpaid</option>
                <option value="partial">Partial</option>
                <option value="pending_verification">Pending Verification</option>
                <option value="paid">Paid</option>
                <option value="overdue">Overdue</option>
              </select>
            </div>
          </div>

          {filteredInvoices.length === 0 ? (
            invoices.length === 0 ? (
              <div className="p-10 text-center text-slate-500 text-sm">
                <p className="font-semibold text-slate-800">No fee invoices yet.</p>
                <p className="mt-1 text-xs text-slate-500 max-w-sm mx-auto">
                  Generate monthly invoices to start tracking fees collected and balances due.
                </p>
                <button
                  type="button"
                  onClick={() => setShowGenModal(true)}
                  className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-emerald-700 bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  Generate Monthly Invoices
                </button>
              </div>
            ) : (
              <div className="p-10 text-center text-slate-500 text-sm">
                <p className="font-semibold text-slate-800">No invoices match your filter.</p>
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setStatusFilter('all');
                  }}
                  className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 transition-colors"
                >
                  Reset Filters
                </button>
              </div>
            )
          ) : (
            <>
              <div className="md:hidden divide-y divide-slate-200">
                {filteredInvoices.map((inv) => {
                  const remaining = Number(
                    Math.max(0, Number(inv.amount_due) - Number(inv.amount_paid || 0)).toFixed(2)
                  );
                  const hasPendingProof = pendingInvoiceIds.has(inv.id);
                  const overdueFlag = isInvoiceOverdue(inv.status, inv.due_date, karachiToday);
                  const canRecord =
                    canRecordManualPayment &&
                    remaining > 0 &&
                    inv.status !== 'paid';

                  return (
                    <div key={inv.id} className="p-4 space-y-2.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-semibold text-slate-900 text-sm">
                            {inv.students?.full_name || 'Student'}
                          </div>
                          <div className="text-slate-500">
                            {inv.students?.roll_no ? `Roll #${inv.students.roll_no} • ` : ''}
                            {inv.billing_month}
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
                          {overdueFlag && inv.status !== 'overdue' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border bg-rose-50 border-rose-200 text-rose-800 text-[11px] font-semibold">
                              Overdue
                            </span>
                          )}
                          {hasPendingProof && (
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
                            {remaining <= 0 ? 'Settled' : toPkrString(remaining)}
                          </strong>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          of {toPkrString(inv.amount_due)} - paid {toPkrString(inv.amount_paid || 0)}
                        </div>
                      </div>
                      <div className="text-slate-500">
                        Due Date: {new Date(inv.due_date).toLocaleDateString()}
                      </div>
                      {canRecordManualPayment && canRecord && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => openManualPaymentModal(inv)}
                            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-brand-primary bg-brand-primary hover:bg-brand-primary-hover text-white text-xs font-semibold transition-colors"
                          >
                            <Banknote className="w-3.5 h-3.5" />
                            Record Payment
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-600">
                    <tr>
                      <th className="px-6 py-3">Class / Batch</th>
                      <th className="px-6 py-3">Student Name</th>
                      <th className="px-6 py-3">Month</th>
                      <th className="px-6 py-3">Due Date</th>
                      <th className="px-6 py-3">Still Owed</th>
                      <th className="px-6 py-3">Paid</th>
                      <th className="px-6 py-3">Status</th>
                      {canRecordManualPayment && <th className="px-6 py-3 text-right">Action</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredInvoices.map((inv) => {
                      const remaining = Number(
                        Math.max(0, Number(inv.amount_due) - Number(inv.amount_paid || 0)).toFixed(2)
                      );
                      const hasPendingProof = pendingInvoiceIds.has(inv.id);
                      const overdueFlag = isInvoiceOverdue(inv.status, inv.due_date, karachiToday);
                      const canRecord =
                        canRecordManualPayment &&
                        remaining > 0 &&
                        inv.status !== 'paid';

                      return (
                      <tr key={inv.id} className="hover:bg-slate-50/50 transition">
                        <td className="px-6 py-3.5 font-mono text-slate-700">
                          {inv.students?.roll_no || '—'}
                        </td>
                        <td className="px-6 py-3.5">
                          <div className="font-semibold text-slate-900">
                            {inv.students?.full_name || 'Student'}
                          </div>
                          {inv.students?.guardian_phone && (
                            <div className="text-xs text-slate-500">
                              {inv.students.guardian_phone}
                            </div>
                          )}
                        </td>
                        <td className="px-6 py-3.5 font-medium text-slate-800">
                          {inv.billing_month}
                        </td>
                        <td className="px-6 py-3.5 text-xs text-slate-500">
                          {new Date(inv.due_date).toLocaleDateString()}
                        </td>
                        <td className="px-6 py-3.5">
                          <div className="font-mono font-semibold text-slate-900">
                            {remaining <= 0 ? 'Settled' : toPkrString(remaining)}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            of {toPkrString(inv.amount_due)} - paid {toPkrString(inv.amount_paid || 0)}
                          </div>
                        </td>
                        <td className="px-6 py-3.5 font-mono text-emerald-700">
                          {toPkrString(inv.amount_paid)}
                        </td>
                        <td className="px-6 py-3.5">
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
                            {overdueFlag && inv.status !== 'overdue' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border bg-rose-50 border-rose-200 text-rose-800 text-[11px] font-semibold">
                                <AlertCircle className="w-3 h-3 text-rose-600" />
                                Overdue
                              </span>
                            )}
                            {hasPendingProof && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border bg-amber-50 border-amber-200 text-amber-800 text-[11px] font-semibold">
                                <Clock className="w-3 h-3 text-amber-600" />
                                Pending Verification
                              </span>
                            )}
                          </div>
                        </td>
                        {canRecordManualPayment && (
                          <td className="px-6 py-3.5 text-right">
                            {canRecord ? (
                              <button
                                type="button"
                                onClick={() => openManualPaymentModal(inv)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-brand-primary bg-brand-primary hover:bg-brand-primary-hover text-white text-xs font-semibold transition-colors"
                              >
                                <Banknote className="w-3.5 h-3.5" />
                                Record Payment
                              </button>
                            ) : (
                              <span className="text-xs text-slate-500">
                                {inv.status === 'paid' ? 'Settled' : '—'}
                              </span>
                            )}
                          </td>
                        )}
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* Verified Payments Tab (with Reverse Payment) */}
      {activeTab === 'verified' && canRecordManualPayment && (
        <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
          <div className="p-5 border-b border-slate-100">
            <h3 className="text-base font-bold text-slate-900">Verified Payments</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Verified payments cannot be edited or deleted. Use Reverse payment to append a reversal entry with a reason.
            </p>
          </div>
          {verifiedList.length === 0 ? (
            <div className="p-10 text-center text-slate-500 text-sm">
              No verified payments recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="px-6 py-3">Receipt</th>
                    <th className="px-6 py-3">Student</th>
                    <th className="px-6 py-3">Month</th>
                    <th className="px-6 py-3">Method</th>
                    <th className="px-6 py-3">Amount</th>
                    <th className="px-6 py-3">Proof</th>
                    <th className="px-6 py-3">Date</th>
                    <th className="px-6 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {verifiedList.map((pay) => {
                    const proofUrl = pay.proof_signed_url || (isSafeHttpsProofUrl(pay.proof_image_url) ? pay.proof_image_url : null);
                    return (
                    <tr key={pay.id} className="hover:bg-slate-50/50">
                      <td className="px-6 py-3.5 font-mono font-semibold text-slate-800">
                        {pay.receipt_number || '—'}
                      </td>
                      <td className="px-6 py-3.5 font-semibold text-slate-900">
                        {pay.fee_invoices?.students?.full_name || pay.student_name}
                      </td>
                      <td className="px-6 py-3.5 text-slate-700">
                        {pay.fee_invoices?.billing_month || '—'}
                      </td>
                      <td className="px-6 py-3.5 uppercase font-semibold text-slate-600">
                        {pay.method}
                      </td>
                      <td className="px-6 py-3.5 font-mono font-bold text-emerald-700">
                        {toPkrString(pay.amount)}
                      </td>
                      <td className="px-6 py-3.5">
                        {proofUrl && proofUrl.startsWith('https://') ? (
                          <a
                            href={proofUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-emerald-600 hover:text-emerald-700 font-semibold underline"
                          >
                            <ExternalLink className="w-3 h-3" /> Slip
                          </a>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-6 py-3.5 text-slate-500">
                        {new Date(pay.verified_at || pay.created_at).toLocaleDateString()}
                      </td>
                      <td className="px-6 py-3.5 text-right">
                        {pay.isReversed ? (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-md border border-slate-200 bg-slate-100 text-slate-600 font-semibold">
                            Reversed
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setReverseModal(pay);
                              setReverseReason('');
                              setMessage(null);
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-300 text-rose-700 hover:bg-rose-50 font-semibold transition-colors"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Reverse payment
                          </button>
                        )}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Rejected Proofs Tab (keeps proof images viewable to owner) */}
      {activeTab === 'rejected' && (
        <div className="space-y-4">
          {rejectedList.length === 0 ? (
            <div className="bg-white rounded-lg border border-slate-200 p-10 text-center text-slate-500 text-sm">
              <p className="font-semibold text-slate-800">No rejected payment proofs</p>
              <p className="mt-1 text-xs text-slate-500 max-w-sm mx-auto">
                Proofs that were rejected during verification will remain listed here with their screenshot.
              </p>
            </div>
          ) : (
            rejectedList.map((pay) => {
              const proofUrl = pay.proof_signed_url || (isSafeHttpsProofUrl(pay.proof_image_url) ? pay.proof_image_url : null);
              return (
                <div
                  key={pay.id}
                  className="bg-white rounded-lg border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900 text-sm">
                        {pay.student_name || pay.fee_invoices?.students?.full_name || 'Student'}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-rose-200 bg-rose-50 text-rose-800 font-semibold">
                        <XCircle className="w-3 h-3 text-rose-600" /> Rejected
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-slate-600">
                      <span>Amount: <strong className="text-slate-900 font-mono">{toPkrString(pay.amount)}</strong></span>
                      <span>Channel: <strong className="uppercase">{pay.method.replace('_', ' ')}</strong></span>
                      <span>Month: <strong>{pay.fee_invoices?.billing_month || '—'}</strong></span>
                      <span>Ref: <strong className="font-mono">{pay.transaction_ref || '—'}</strong></span>
                    </div>
                    {pay.notes && <p className="text-slate-500 italic">{pay.notes}</p>}
                  </div>
                  {proofUrl && proofUrl.startsWith('https://') && (
                    <a
                      href={proofUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> View Proof Slip
                    </a>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Reverse Payment Confirmation Modal */}
      {reverseModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4">
          <div className="bg-white rounded-lg shadow-sm border border-slate-200 w-full max-w-md p-6">
            <h3 className="font-bold text-slate-900 text-base mb-1 flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-rose-600" />
              Reverse Payment
            </h3>
            <p className="text-xs text-slate-600 mb-4">
              This creates a permanent reversal entry for{' '}
              <strong className="text-slate-900">
                {reverseModal.fee_invoices?.students?.full_name || reverseModal.student_name}
              </strong>{' '}
              ({toPkrString(reverseModal.amount)}, receipt{' '}
              <span className="font-mono">{reverseModal.receipt_number || '—'}</span>) and recalculates the invoice balance.
            </p>
            <form onSubmit={handleConfirmReverse} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Reason for Reversal *
                </label>
                <textarea
                  rows={3}
                  required
                  value={reverseReason}
                  onChange={(e) => setReverseReason(e.target.value)}
                  placeholder="e.g. Duplicate entry or bounced transfer"
                  className="w-full rounded-lg border border-slate-300 p-2.5 text-xs text-slate-900 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setReverseModal(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reversing || !reverseReason.trim()}
                  className="rounded-lg border border-rose-700 bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 transition disabled:opacity-50"
                >
                  {reversing ? 'Reversing...' : 'Confirm Reversal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Decision Verification Modal */}
      {verifyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4">
          <div className="bg-white rounded-lg shadow-sm border border-slate-200 w-full max-w-md p-6">
            <h3 className="font-bold text-slate-900 text-base mb-1">
              {verifyModal.decision === 'verified' ? 'Confirm Payment Verification' : 'Reject Payment Proof'}
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              Student: <span className="font-semibold text-slate-800">{verifyModal.studentName}</span> • Amount:{' '}
              <span className="font-semibold text-slate-800">{toPkrString(verifyModal.amount)}</span>
            </p>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Principal Audit Notes (Optional)
                </label>
                <textarea
                  rows={3}
                  value={principalNotes}
                  onChange={(e) => setPrincipalNotes(e.target.value)}
                  placeholder={
                    verifyModal.decision === 'verified'
                      ? 'e.g. Verified on JazzCash business portal (Batch Oct-2026).'
                      : 'e.g. Transaction TID not found on academy account statement.'
                  }
                  className="w-full rounded-lg border border-slate-300 p-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setVerifyModal(null);
                    setPrincipalNotes('');
                  }}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmVerification}
                  disabled={verifying}
                  className={`rounded-lg border px-4 py-1.5 text-xs font-semibold text-white transition disabled:opacity-50 ${
                    verifyModal.decision === 'verified'
                      ? 'border-emerald-700 bg-emerald-600 hover:bg-emerald-700'
                      : 'border-rose-700 bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {verifying ? 'Updating...' : `Confirm ${verifyModal.decision}`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Generate Invoices Modal */}
      {showGenModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4">
          <div className="bg-white rounded-lg shadow-sm border border-slate-200 w-full max-w-md p-6">
            <h3 className="font-bold text-slate-900 text-base mb-1">Generate Monthly Invoices</h3>
            <p className="text-xs text-slate-500 mb-4">
              Create monthly tuition fee bills for all active students in your academy.
            </p>

            <form onSubmit={handleGenerateInvoices} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Billing Month (YYYY-MM)
                </label>
                <input
                  type="month"
                  required
                  value={genMonth}
                  onChange={(e) => setGenMonth(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 p-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Due Date
                </label>
                <input
                  type="date"
                  required
                  value={genDueDate}
                  onChange={(e) => setGenDueDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 p-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {batches.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Class / Batch (Optional)
                  </label>
                  <select
                    value={genBatchId}
                    onChange={(e) => setGenBatchId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white p-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-primary"
                  >
                    <option value="">All Active Classes &amp; Students</option>
                    {batches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.class_name} — {b.name}
                        {b.default_monthly_fee !== null && b.default_monthly_fee !== undefined
                          ? ` (${toPkrString(Number(b.default_monthly_fee))})`
                          : ' (No default fee)'}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Fallback Fee Amount (PKR)
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  value={genDefaultAmount}
                  onChange={(e) => setGenDefaultAmount(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 p-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-primary"
                />
                <p className="text-[11px] text-slate-600 mt-1">
                  Invoices use each student&apos;s class default monthly fee plus their adjustment. This amount is used only when a class has no default fee set.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowGenModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={generating}
                  className="rounded-lg border border-emerald-700 bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition disabled:opacity-50"
                >
                  {generating ? 'Generating...' : 'Issue Invoices'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manual Payment Recording Modal (Owner Only) */}
      {manualPayInvoice && (() => {
        const remaining = Number(
          Math.max(0, Number(manualPayInvoice.amount_due) - Number(manualPayInvoice.amount_paid || 0)).toFixed(2)
        );
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4">
            <div className="bg-white rounded-lg shadow-sm border border-slate-200 w-full max-w-md p-6">
              <div className="flex items-center justify-between mb-1">
                <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                  <Banknote className="w-5 h-5 text-brand-primary" />
                  Record Manual Payment
                </h3>
                <button
                  type="button"
                  onClick={() => setManualPayInvoice(null)}
                  className="text-slate-500 hover:text-slate-700 text-sm font-semibold"
                >
                  ✕
                </button>
              </div>
              <p className="text-xs text-slate-600 mb-4">
                Student: <strong className="text-slate-900">{manualPayInvoice.students?.full_name || 'Student'}</strong> • Month:{' '}
                <strong className="text-slate-900">{manualPayInvoice.billing_month}</strong>
              </p>

              <div className="mb-4 p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
                <div className="flex justify-between text-slate-600">
                  <span>Invoice Amount:</span>
                  <span className="font-mono font-semibold text-slate-900">{toPkrString(manualPayInvoice.amount_due)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Already Paid:</span>
                  <span className="font-mono font-semibold text-emerald-700">{toPkrString(manualPayInvoice.amount_paid || 0)}</span>
                </div>
                <div className="flex justify-between pt-1 border-t border-slate-200 font-bold text-slate-900">
                  <span>Still Owed:</span>
                  <span className="font-mono text-rose-700">{toPkrString(remaining)}</span>
                </div>
              </div>

              <form onSubmit={handleRecordManualPayment} className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                      Amount (PKR) *
                    </label>
                    <input
                      type="number"
                      required
                      min={1}
                      max={remaining}
                      step="0.01"
                      value={manualAmount}
                      onChange={(e) => setManualAmount(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 p-2 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-primary"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                      Payment Date *
                    </label>
                    <input
                      type="date"
                      required
                      value={manualDate}
                      onChange={(e) => setManualDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 p-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-primary"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Payment Method *
                  </label>
                  <select
                    value={manualMethod}
                    onChange={(e) => setManualMethod(e.target.value as PaymentMethod)}
                    className="w-full rounded-lg border border-slate-300 bg-white p-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-primary"
                  >
                    <option value="cash">Cash</option>
                    <option value="jazzcash">JazzCash</option>
                    <option value="easypaisa">Easypaisa</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="other">Other</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Note <span className="text-slate-600 font-normal">(Optional)</span>
                  </label>
                  <textarea
                    rows={2}
                    value={manualNotes}
                    onChange={(e) => setManualNotes(e.target.value)}
                    placeholder="e.g. Received cash at front desk"
                    className="w-full rounded-lg border border-slate-300 p-2.5 text-xs text-slate-900 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-brand-primary"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setManualPayInvoice(null)}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={recordingPayment}
                    className="rounded-lg border border-brand-primary bg-brand-primary hover:bg-brand-primary-hover px-5 py-2 text-xs font-semibold text-white transition disabled:opacity-50"
                  >
                    {recordingPayment ? 'Saving...' : 'Save Verified Payment'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
