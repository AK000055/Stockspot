// Protected customer reservations history page with status tabs, store contact, directions, and cancel action.
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ClipboardList, ExternalLink, MapPin, Phone, Search } from "lucide-react";
import { toast } from "sonner";
import { cancelReservation, listMyReservations } from "../api/endpoints.js";
import { formatDateTime } from "../lib/format.js";
import { buildGoogleMapsDirectionsUrl, buildTelHref } from "../lib/maps.js";
import Badge from "../components/Badge.jsx";
import Button from "../components/Button.jsx";
import Card from "../components/Card.jsx";
import Dialog from "../components/Dialog.jsx";
import EmptyState from "../components/EmptyState.jsx";
import ErrorState from "../components/ErrorState.jsx";
import PageHeader from "../components/PageHeader.jsx";
import PriceText from "../components/PriceText.jsx";
import Skeleton from "../components/Skeleton.jsx";
import StatusBadge from "../components/StatusBadge.jsx";
import VerificationBadge from "../components/VerificationBadge.jsx";

const PAGE_LIMIT = 20;

const TABS = [
  { key: "", label: "All", emptyText: "Reserve a product in stock to see your pickup holds here." },
  { key: "active", label: "Active", emptyText: "You have no active holds waiting for pickup." },
  { key: "picked_up", label: "Picked up", emptyText: "No completed pickups recorded yet." },
  { key: "expired", label: "Expired", emptyText: "No expired holds found." },
  { key: "cancelled", label: "Cancelled", emptyText: "No cancelled holds found." },
];

export default function CustomerReservationsPage() {
  const [statusTab, setStatusTab] = useState("");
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

  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState("");

  const loadReservations = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await listMyReservations({
        status: statusTab || undefined,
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
    loadReservations();
  }, [loadReservations]);

  async function handleConfirmCancel() {
    if (!cancelTarget) return;
    setCancelling(true);
    setCancelError("");
    try {
      await cancelReservation(cancelTarget.id, { attachAuth: true });
      toast.success("Hold cancelled and stock released");
      setCancelTarget(null);
      await loadReservations();
    } catch (err) {
      setCancelError(err.message || "Could not cancel hold.");
      if (err.status === 409) {
        loadReservations();
      }
    } finally {
      setCancelling(false);
    }
  }

  const currentTabMeta = TABS.find((t) => t.key === statusTab) || TABS[0];

  return (
    <div className="space-y-6">
      <PageHeader
        title="My reservations"
        subtitle={`${data.totalItems} pickup ${data.totalItems === 1 ? "hold" : "holds"} associated with your account`}
        actions={
          <Link
            to="/"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] bg-[#0F766E] px-4 text-[14px] font-medium text-white hover:bg-[#0D5D57]"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
            <span>Find nearby stock</span>
          </Link>
        }
      />

      <div role="tablist" aria-label="My reservations filter" className="flex flex-wrap gap-2">
        {TABS.map((tab) => {
          const selected = tab.key === statusTab;
          return (
            <button
              key={tab.key || "all"}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => {
                setStatusTab(tab.key);
                setPage(1);
              }}
              className={`min-h-[44px] rounded-[999px] px-4 text-[14px] font-medium transition-colors cursor-pointer ${
                selected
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
          title="Could not load your reservations"
          message={loadError.message}
          code={loadError.code}
          onRetry={loadReservations}
        />
      ) : null}

      {!loading && !loadError && data.items.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title={statusTab ? `No ${currentTabMeta.label.toLowerCase()} holds` : "No reservations yet"}
          description={currentTabMeta.emptyText}
          actionLabel={statusTab ? "Show all holds" : undefined}
          onAction={
            statusTab
              ? () => {
                  setStatusTab("");
                  setPage(1);
                }
              : undefined
          }
        />
      ) : null}

      {!loading && !loadError && data.items.length > 0 ? (
        <>
          <div className="space-y-3">
            {data.items.map((item) => {
              const snapshot = item.productSnapshot || {};
              const attrs = Object.entries(snapshot.attributes || {});
              const isActive = item.status === "active";
              const telHref = item.store?.phone ? buildTelHref(item.store.phone) : null;

              return (
                <Card key={item.id} className="space-y-3">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge status={item.status} />
                        <Badge tone="neutral">Qty {item.quantity}</Badge>
                        {item.store ? (
                          <VerificationBadge
                            status={item.store.verificationStatus}
                            audience="shopper"
                          />
                        ) : null}
                      </div>
                      <h2 className="text-[17px] font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
                        {snapshot.brand ? `${snapshot.brand} · ` : ""}
                        {snapshot.name || "Product"}
                      </h2>
                      {attrs.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {attrs.map(([k, v]) => (
                            <Badge key={k}>
                              {k}: {v}
                            </Badge>
                          ))}
                        </div>
                      ) : null}
                    </div>

                    <PriceText value={snapshot.price} className="text-[18px] shrink-0" />
                  </div>

                  <div className="grid grid-cols-1 gap-3 border-t border-[#E7E5E4] pt-3 text-[14px] text-[#57534E] sm:grid-cols-3 dark:border-[#44403C] dark:text-[#A8A29E]">
                    <div>
                      {item.store ? (
                        <div className="space-y-1">
                          <p className="flex items-start gap-1.5 font-medium text-[#1C1917] dark:text-[#F5F5F4]">
                            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F766E] dark:text-[#5EEAD4]" aria-hidden="true" />
                            <span>{item.store.name}</span>
                          </p>
                          <p className="text-[13px]">
                            {item.store.address}, {item.store.city} ({item.store.pinCode})
                          </p>
                        </div>
                      ) : (
                        <span>Store details unavailable</span>
                      )}
                    </div>

                    <div className="text-[13px] space-y-0.5">
                      <p>Created: {formatDateTime(item.createdAt)}</p>
                      <p>Expires: {formatDateTime(item.expiresAt)}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                      <Link
                        to={`/holds/${item.id}`}
                        className="inline-flex min-h-[40px] items-center rounded-[10px] border border-[#E7E5E4] bg-white px-3 text-[13px] font-medium text-[#1C1917] hover:bg-[#F5F5F4] dark:border-[#44403C] dark:bg-[#292524] dark:text-[#F5F5F4] dark:hover:bg-[#3F3A36]"
                      >
                        View details
                      </Link>
                      {item.store ? (
                        <a
                          href={buildGoogleMapsDirectionsUrl(item.store)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[40px] items-center gap-1 rounded-[10px] border border-[#E7E5E4] bg-white px-3 text-[13px] font-medium text-[#1C1917] hover:bg-[#F5F5F4] dark:border-[#44403C] dark:bg-[#292524] dark:text-[#F5F5F4] dark:hover:bg-[#3F3A36]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Directions</span>
                        </a>
                      ) : null}
                      {telHref ? (
                        <a
                          href={telHref}
                          className="inline-flex min-h-[40px] items-center gap-1 rounded-[10px] border border-[#E7E5E4] bg-white px-3 text-[13px] font-medium text-[#1C1917] hover:bg-[#F5F5F4] dark:border-[#44403C] dark:bg-[#292524] dark:text-[#F5F5F4] dark:hover:bg-[#3F3A36]"
                        >
                          <Phone className="h-3.5 w-3.5 text-[#0F766E] dark:text-[#5EEAD4]" aria-hidden="true" />
                          <span>Call</span>
                        </a>
                      ) : null}
                      {isActive ? (
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => {
                            setCancelError("");
                            setCancelTarget(item);
                          }}
                        >
                          Cancel hold
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>

          {data.totalPages > 1 ? (
            <nav aria-label="Customer reservations pagination" className="flex items-center justify-between pt-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={data.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <span className="text-[14px] text-[#57534E] dark:text-[#A8A29E]">
                Page {data.page} of {data.totalPages}
              </span>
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
        open={Boolean(cancelTarget)}
        onClose={() => !cancelling && setCancelTarget(null)}
        title="Cancel pickup hold?"
        description={
          cancelTarget
            ? `Cancel your hold for ${cancelTarget.quantity}x ${cancelTarget.productSnapshot?.name} and immediately return stock to the store.`
            : undefined
        }
      >
        <div className="space-y-4">
          {cancelError ? (
            <div
              role="alert"
              className="rounded-[10px] border border-[#FECACA] bg-[#FEE2E2] px-3.5 py-2.5 text-[14px] font-medium text-[#B91C1C] dark:border-[#991B1B] dark:bg-[#450A0A] dark:text-[#FECACA]"
            >
              {cancelError}
            </div>
          ) : null}
          <div className="flex justify-end gap-2.5">
            <Button
              type="button"
              variant="secondary"
              disabled={cancelling}
              onClick={() => setCancelTarget(null)}
            >
              Keep hold
            </Button>
            <Button
              type="button"
              variant="dangerSolid"
              disabled={cancelling}
              onClick={handleConfirmCancel}
            >
              {cancelling ? "Cancelling..." : "Yes, cancel hold"}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
