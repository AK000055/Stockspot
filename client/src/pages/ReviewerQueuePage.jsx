// Platform reviewer queue page for approving or rejecting pending store verification requests.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Ban, Check, Clock, FileText, MapPin, Phone, RotateCcw, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";
import {
  downloadVerificationDocument,
  listAdminVerifications,
  reviewStoreVerification,
} from "../api/endpoints.js";
import { formatDateTime } from "../lib/format.js";
import Button from "../components/Button.jsx";
import Card from "../components/Card.jsx";
import Dialog from "../components/Dialog.jsx";
import EmptyState from "../components/EmptyState.jsx";
import ErrorState from "../components/ErrorState.jsx";
import PageHeader from "../components/PageHeader.jsx";
import Skeleton from "../components/Skeleton.jsx";
import VerificationBadge from "../components/VerificationBadge.jsx";

const PAGE_LIMIT = 20;

const TABS = [
  { key: "pending", label: "Pending", emptyText: "No pending verification requests right now." },
  { key: "verified", label: "Verified", emptyText: "No verified stores found." },
  { key: "rejected", label: "Rejected", emptyText: "No rejected verification requests found." },
  { key: "suspended", label: "Suspended", emptyText: "No suspended stores right now." },
];

export default function ReviewerQueuePage() {
  const [statusTab, setStatusTab] = useState("pending");
  const [page, setPage] = useState(1);

  const [data, setData] = useState({
    items: [],
    page: 1,
    limit: PAGE_LIMIT,
    totalItems: 0,
    totalPages: 0,
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [approveTarget, setApproveTarget] = useState(null);
  const [rejectTarget, setRejectTarget] = useState(null);
  const [suspendTarget, setSuspendTarget] = useState(null);
  const [reinstateTarget, setReinstateTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectReasonError, setRejectReasonError] = useState("");
  const [actionError, setActionError] = useState("");
  const [submittingAction, setSubmittingAction] = useState(false);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await listAdminVerifications({
        status: statusTab,
        page,
        limit: PAGE_LIMIT,
      });
      setData({
        items: Array.isArray(res?.items) ? res.items : [],
        page: res?.page || page,
        limit: res?.limit || PAGE_LIMIT,
        totalItems: res?.totalItems ?? 0,
        totalPages: res?.totalPages ?? 0,
      });
    } catch (err) {
      setLoadError(err);
    } finally {
      setLoading(false);
    }
  }, [statusTab, page]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  function openApproveDialog(item) {
    setApproveTarget(item);
    setActionError("");
  }

  function openRejectDialog(item) {
    setRejectTarget(item);
    setRejectReason("");
    setRejectReasonError("");
    setActionError("");
  }

  function openSuspendDialog(item) {
    setSuspendTarget(item);
    setRejectReason("");
    setRejectReasonError("");
    setActionError("");
  }

  function openReinstateDialog(item) {
    setReinstateTarget(item);
    setActionError("");
  }

  async function handleDownloadDocument(storeId, doc) {
    try {
      const blob = await downloadVerificationDocument({ isReviewer: true, storeId, docId: doc.id });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = doc.originalName || "verification-document";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err.message || "Could not download evidence document.");
    }
  }

  async function handleConfirmApprove() {
    if (!approveTarget) return;
    setSubmittingAction(true);
    setActionError("");
    try {
      await reviewStoreVerification(approveTarget.id, { decision: "approve" });
      toast.success("Store verification approved");
      setApproveTarget(null);
      await loadQueue();
    } catch (err) {
      setActionError(err.message || "Could not approve store.");
      if (err.status === 409) {
        await loadQueue();
      }
    } finally {
      setSubmittingAction(false);
    }
  }

  async function handleConfirmReject(event) {
    event.preventDefault();
    if (!rejectTarget) return;

    const trimmedReason = rejectReason.trim();
    if (trimmedReason.length < 1 || trimmedReason.length > 300) {
      setRejectReasonError("Rejection reason must be between 1 and 300 characters.");
      return;
    }

    setRejectReasonError("");
    setActionError("");
    setSubmittingAction(true);

    try {
      await reviewStoreVerification(rejectTarget.id, {
        decision: "reject",
        reason: trimmedReason,
      });
      toast.success("Store verification rejected");
      setRejectTarget(null);
      await loadQueue();
    } catch (err) {
      if (err.details?.length) {
        const reasonDetail = err.details.find((d) => d.field === "reason");
        if (reasonDetail?.message) {
          setRejectReasonError(reasonDetail.message);
        }
      }
      setActionError(err.message || "Could not reject store.");
      if (err.status === 409) {
        await loadQueue();
      }
    } finally {
      setSubmittingAction(false);
    }
  }

  async function handleConfirmSuspend(event) {
    event.preventDefault();
    if (!suspendTarget) return;

    const trimmedReason = rejectReason.trim();
    if (trimmedReason.length < 1 || trimmedReason.length > 300) {
      setRejectReasonError("Suspension reason must be between 1 and 300 characters.");
      return;
    }

    setRejectReasonError("");
    setActionError("");
    setSubmittingAction(true);

    try {
      await reviewStoreVerification(suspendTarget.id, {
        decision: "suspend",
        reason: trimmedReason,
      });
      toast.success("Store suspended from public listings");
      setSuspendTarget(null);
      await loadQueue();
    } catch (err) {
      setActionError(err.message || "Could not suspend store.");
      if (err.status === 409) {
        await loadQueue();
      }
    } finally {
      setSubmittingAction(false);
    }
  }

  async function handleConfirmReinstate() {
    if (!reinstateTarget) return;
    setSubmittingAction(true);
    setActionError("");
    try {
      await reviewStoreVerification(reinstateTarget.id, {
        decision: "reinstate",
      });
      toast.success("Store reinstated");
      setReinstateTarget(null);
      await loadQueue();
    } catch (err) {
      setActionError(err.message || "Could not reinstate store.");
      if (err.status === 409) {
        await loadQueue();
      }
    } finally {
      setSubmittingAction(false);
    }
  }

  const pageNumbers = useMemo(() => {
    const total = data.totalPages || 0;
    const current = data.page || 1;
    if (total <= 1) return [];
    const pages = [];
    const start = Math.max(1, current - 2);
    const end = Math.min(total, start + 4);
    for (let p = start; p <= end; p += 1) {
      pages.push(p);
    }
    return pages;
  }, [data.page, data.totalPages]);

  const activeTabMeta = TABS.find((t) => t.key === statusTab) || TABS[0];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Store verification queue"
        subtitle="Review store verification requests and audit approved or rejected stores."
      />

      <div
        role="tablist"
        aria-label="Verification status tabs"
        className="flex flex-wrap gap-2 border-b border-[#E7E5E4] pb-3 dark:border-[#44403C]"
      >
        {TABS.map((tab) => {
          const active = statusTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setStatusTab(tab.key);
                setPage(1);
              }}
              className={`inline-flex min-h-[44px] items-center rounded-[10px] px-4 text-[14px] font-medium transition-colors cursor-pointer ${
                active
                  ? "bg-[#0F766E] text-white"
                  : "border border-[#E7E5E4] bg-white text-[#1C1917] hover:bg-[#F5F5F4] dark:border-[#44403C] dark:bg-[#1C1917] dark:text-[#F5F5F4] dark:hover:bg-[#292524]"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {loading ? <Skeleton count={3} variant="rows" /> : null}

      {!loading && loadError ? (
        <ErrorState
          title="Could not load verification queue"
          message={loadError.message}
          code={loadError.code}
          onRetry={loadQueue}
        />
      ) : null}

      {!loading && !loadError && data.items.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title="No stores in this view"
          description={activeTabMeta.emptyText}
        />
      ) : null}

      {!loading && !loadError && data.items.length > 0 ? (
        <>
          <div className="space-y-3">
            {data.items.map((item) => (
              <Card key={item.id} className="space-y-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[18px] font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
                        {item.name}
                      </h2>
                      <VerificationBadge status={item.verificationStatus} audience="admin" />
                    </div>

                    <div className="space-y-1 text-[14px] text-[#57534E] dark:text-[#A8A29E]">
                      <p className="flex items-start gap-2">
                        <MapPin
                          className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E] dark:text-[#5EEAD4]"
                          aria-hidden="true"
                        />
                        <span>
                          {item.address} · {item.city} ({item.pinCode})
                        </span>
                      </p>
                      <p className="flex items-center gap-2">
                        <Phone
                          className="h-4 w-4 shrink-0 text-[#0F766E] dark:text-[#5EEAD4]"
                          aria-hidden="true"
                        />
                        <span>{item.phone}</span>
                      </p>
                      {item.gstin ? (
                        <p className="font-mono text-[13px] text-[#1C1917] dark:text-[#F5F5F4]">
                          GSTIN: {item.gstin}
                        </p>
                      ) : null}
                      <p className="flex items-center gap-2 text-[13px]">
                        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Requested {formatDateTime(item.verificationRequestedAt)}</span>
                      </p>
                      {item.rejectionReason ? (
                        <p className="text-[13px] text-[#B91C1C] dark:text-[#FCA5A5]">
                          Rejection reason: {item.rejectionReason}
                        </p>
                      ) : null}
                      {item.suspendedReason ? (
                        <p className="text-[13px] text-[#B91C1C] dark:text-[#FCA5A5]">
                          Suspension reason: {item.suspendedReason}
                        </p>
                      ) : null}
                      {Array.isArray(item.verificationDocuments) &&
                      item.verificationDocuments.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {item.verificationDocuments.map((doc) => (
                            <button
                              key={doc.id}
                              type="button"
                              onClick={() => handleDownloadDocument(item.id, doc)}
                              className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#E7E5E4] bg-[#FAFAF7] px-2.5 py-1 text-[12px] font-medium text-[#1C1917] hover:bg-[#F5F5F4] cursor-pointer dark:border-[#44403C] dark:bg-[#292524] dark:text-[#F5F5F4] dark:hover:bg-[#3F3A36]"
                            >
                              <FileText className="h-3.5 w-3.5 text-[#0F766E] dark:text-[#5EEAD4]" aria-hidden="true" />
                              <span>{doc.originalName}</span>
                            </button>
                          ))}
                        </div>
                      ) : null}
                      {Array.isArray(item.verificationHistory) &&
                      item.verificationHistory.length > 0 ? (
                        <p className="text-[12px] text-[#57534E] dark:text-[#A8A29E]">
                          Review history:{" "}
                          {item.verificationHistory
                            .map((entry) => `${entry.action} (${formatDateTime(entry.createdAt)})`)
                            .join(" → ")}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    {statusTab === "pending" && item.verificationStatus === "pending" ? (
                      <>
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => openApproveDialog(item)}
                        >
                          <Check className="h-4 w-4" aria-hidden="true" />
                          <span>Approve</span>
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => openRejectDialog(item)}
                        >
                          <X className="h-4 w-4" aria-hidden="true" />
                          <span>Reject</span>
                        </Button>
                      </>
                    ) : null}
                    {(item.verificationStatus === "verified" ||
                      item.verificationStatus === "pending") ? (
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => openSuspendDialog(item)}
                      >
                        <Ban className="h-4 w-4" aria-hidden="true" />
                        <span>Suspend</span>
                      </Button>
                    ) : null}
                    {item.verificationStatus === "suspended" ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => openReinstateDialog(item)}
                      >
                        <RotateCcw className="h-4 w-4" aria-hidden="true" />
                        <span>Reinstate</span>
                      </Button>
                    ) : null}
                  </div>
                </div>
              </Card>
            ))}
          </div>

          {data.totalPages > 1 ? (
            <nav
              aria-label="Verification queue pagination"
              className="flex flex-wrap items-center justify-between gap-3 pt-2"
            >
              <Button
                variant="secondary"
                size="sm"
                disabled={data.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <div className="flex flex-wrap items-center gap-1.5">
                {pageNumbers.map((pageNum) => (
                  <button
                    key={pageNum}
                    type="button"
                    aria-current={pageNum === data.page ? "page" : undefined}
                    onClick={() => setPage(pageNum)}
                    className={`min-h-[44px] min-w-[44px] rounded-[10px] px-3 text-[14px] font-medium cursor-pointer ${
                      pageNum === data.page
                        ? "bg-[#0F766E] text-white"
                        : "border border-[#E7E5E4] bg-white text-[#1C1917] hover:bg-[#F5F5F4] dark:border-[#44403C] dark:bg-[#1C1917] dark:text-[#F5F5F4] dark:hover:bg-[#292524]"
                    }`}
                  >
                    {pageNum}
                  </button>
                ))}
              </div>
              <Button
                variant="secondary"
                size="sm"
                disabled={data.page >= data.totalPages}
                onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
              >
                Next
              </Button>
            </nav>
          ) : null}
        </>
      ) : null}

      <Dialog
        open={Boolean(approveTarget)}
        onClose={() => !submittingAction && setApproveTarget(null)}
        title={approveTarget ? `Approve ${approveTarget.name}?` : "Approve store"}
        description="Shoppers will see a Verified badge on this store's listings."
      >
        <div className="space-y-4">
          {actionError ? (
            <div
              role="alert"
              className="rounded-[10px] border border-[#FECACA] bg-[#FEE2E2] px-3.5 py-2.5 text-[14px] font-medium text-[#B91C1C] dark:border-[#991B1B] dark:bg-[#450A0A] dark:text-[#FECACA]"
            >
              {actionError}
            </div>
          ) : null}

          {approveTarget ? (
            <div className="rounded-[10px] border border-[#E7E5E4] bg-[#FAFAF7] p-3.5 text-[14px] text-[#57534E] dark:border-[#44403C] dark:bg-[#0C0A09] dark:text-[#A8A29E]">
              <p className="font-semibold text-[#1C1917] dark:text-[#F5F5F4]">{approveTarget.name}</p>
              <p>
                {approveTarget.address} · {approveTarget.city} ({approveTarget.pinCode})
              </p>
              {approveTarget.gstin ? (
                <p className="mt-1 font-mono text-[13px]">GSTIN: {approveTarget.gstin}</p>
              ) : null}
            </div>
          ) : null}

          <div className="flex justify-end gap-2.5">
            <Button
              type="button"
              variant="secondary"
              disabled={submittingAction}
              onClick={() => setApproveTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={submittingAction}
              onClick={handleConfirmApprove}
            >
              {submittingAction ? "Approving..." : "Confirm approve"}
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={Boolean(rejectTarget)}
        onClose={() => !submittingAction && setRejectTarget(null)}
        title={rejectTarget ? `Reject ${rejectTarget.name}` : "Reject verification request"}
        description="Provide a clear reason (1 to 300 characters) so the store admin can fix details and re-submit."
      >
        <form onSubmit={handleConfirmReject} noValidate className="space-y-4">
          {actionError ? (
            <div
              role="alert"
              className="rounded-[10px] border border-[#FECACA] bg-[#FEE2E2] px-3.5 py-2.5 text-[14px] font-medium text-[#B91C1C] dark:border-[#991B1B] dark:bg-[#450A0A] dark:text-[#FECACA]"
            >
              {actionError}
            </div>
          ) : null}

          <div className="space-y-1.5">
            <label
              htmlFor="reject-reason"
              className="block text-[13px] font-medium text-[#1C1917] dark:text-[#F5F5F4]"
            >
              Rejection reason <span className="text-[12px] font-normal text-[#57534E] dark:text-[#A8A29E]">(required)</span>
            </label>
            <textarea
              id="reject-reason"
              data-autofocus
              rows={4}
              maxLength={300}
              value={rejectReason}
              onChange={(e) => {
                setRejectReason(e.target.value);
                if (rejectReasonError) setRejectReasonError("");
              }}
              aria-invalid={rejectReasonError ? "true" : undefined}
              placeholder="e.g. Store desk phone could not be reached for confirmation."
              className={`w-full rounded-[10px] border bg-white px-3.5 py-2 text-[15px] text-[#1C1917] placeholder:text-[#78716C] dark:bg-[#1C1917] dark:text-[#F5F5F4] dark:placeholder:text-[#A8A29E] ${
                rejectReasonError
                  ? "border-[#B91C1C] dark:border-[#F87171]"
                  : "border-[#E7E5E4] hover:border-[#D6D3D1] dark:border-[#44403C] dark:hover:border-[#57534E]"
              }`}
            />
            <div className="flex items-center justify-between gap-2 text-[12px]">
              {rejectReasonError ? (
                <p role="alert" className="font-medium text-[#B91C1C] dark:text-[#FCA5A5]">
                  {rejectReasonError}
                </p>
              ) : (
                <span className="text-[#57534E] dark:text-[#A8A29E]">1 to 300 characters required</span>
              )}
              <span className="tabular-nums text-[#57534E] dark:text-[#A8A29E]">
                {rejectReason.trim().length} / 300
              </span>
            </div>
          </div>

          <div className="flex justify-end gap-2.5">
            <Button
              type="button"
              variant="secondary"
              disabled={submittingAction}
              onClick={() => setRejectTarget(null)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="dangerSolid" disabled={submittingAction}>
              {submittingAction ? "Rejecting..." : "Confirm reject"}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(suspendTarget)}
        onClose={() => !submittingAction && setSuspendTarget(null)}
        title={suspendTarget ? `Suspend ${suspendTarget.name}` : "Suspend store"}
        description="Suspended stores are hidden from shopper search and blocked from accepting new holds."
      >
        <form onSubmit={handleConfirmSuspend} noValidate className="space-y-4">
          {actionError ? (
            <div
              role="alert"
              className="rounded-[10px] border border-[#FECACA] bg-[#FEE2E2] px-3.5 py-2.5 text-[14px] font-medium text-[#B91C1C] dark:border-[#991B1B] dark:bg-[#450A0A] dark:text-[#FECACA]"
            >
              {actionError}
            </div>
          ) : null}
          <div className="space-y-1.5">
            <label
              htmlFor="suspend-reason"
              className="block text-[13px] font-medium text-[#1C1917] dark:text-[#F5F5F4]"
            >
              Suspension reason (required)
            </label>
            <textarea
              id="suspend-reason"
              rows={3}
              maxLength={300}
              value={rejectReason}
              onChange={(e) => {
                setRejectReason(e.target.value);
                if (rejectReasonError) setRejectReasonError("");
              }}
              placeholder="e.g. Mismatched store phone or misleading stock."
              className="w-full rounded-[10px] border border-[#E7E5E4] bg-white px-3.5 py-2 text-[15px] text-[#1C1917] dark:border-[#44403C] dark:bg-[#1C1917] dark:text-[#F5F5F4]"
            />
            {rejectReasonError ? (
              <p role="alert" className="text-[12px] font-medium text-[#B91C1C] dark:text-[#FCA5A5]">
                {rejectReasonError}
              </p>
            ) : null}
          </div>
          <div className="flex justify-end gap-2.5">
            <Button
              type="button"
              variant="secondary"
              disabled={submittingAction}
              onClick={() => setSuspendTarget(null)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="dangerSolid" disabled={submittingAction}>
              {submittingAction ? "Suspending..." : "Confirm suspend"}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(reinstateTarget)}
        onClose={() => !submittingAction && setReinstateTarget(null)}
        title={reinstateTarget ? `Reinstate ${reinstateTarget.name}?` : "Reinstate store"}
        description="Restore this store's public visibility and ability to accept holds."
      >
        <div className="space-y-4">
          {actionError ? (
            <div
              role="alert"
              className="rounded-[10px] border border-[#FECACA] bg-[#FEE2E2] px-3.5 py-2.5 text-[14px] font-medium text-[#B91C1C] dark:border-[#991B1B] dark:bg-[#450A0A] dark:text-[#FECACA]"
            >
              {actionError}
            </div>
          ) : null}
          <div className="flex justify-end gap-2.5">
            <Button
              type="button"
              variant="secondary"
              disabled={submittingAction}
              onClick={() => setReinstateTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={submittingAction}
              onClick={handleConfirmReinstate}
            >
              {submittingAction ? "Reinstating..." : "Confirm reinstate"}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
