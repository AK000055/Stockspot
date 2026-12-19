// Store admin reservations list with status tabs and confirmed pickup or cancel actions.
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ClipboardList, Package, Phone } from "lucide-react";
import { toast } from "sonner";
import {
  cancelReservation,
  getPublicStore,
  listStoreReservations,
  pickupReservation,
} from "../api/endpoints.js";
import { formatDateTime } from "../lib/format.js";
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

const PAGE_LIMIT = 20;

const TABS = [
  { key: "", label: "All", emptyText: "No reservations have been placed for this store yet." },
  { key: "active", label: "Active", emptyText: "No active holds waiting for pickup." },
  { key: "picked_up", label: "Picked up", emptyText: "No reservations have been picked up yet." },
  { key: "expired", label: "Expired", emptyText: "No expired reservations." },
  { key: "cancelled", label: "Cancelled", emptyText: "No cancelled reservations." },
];

export default function ReservationsPage() {
  const { storeId } = useParams();

  const [store, setStore] = useState(null);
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

  const [pendingAction, setPendingAction] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState("");

  const loadReservations = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [storeInfo, resPage] = await Promise.all([
        getPublicStore(storeId),
        listStoreReservations(storeId, {
          status: statusTab || undefined,
          page,
          limit: PAGE_LIMIT,
        }),
      ]);
      setStore(storeInfo);
      setData({
        items: Array.isArray(resPage?.items) ? resPage.items : [],
        page: resPage?.page || page,
        limit: resPage?.limit || PAGE_LIMIT,
        totalItems: resPage?.totalItems ?? 0,
        totalPages: resPage?.totalPages ?? 0,
      });
    } catch (err) {
      setLoadError(err);
    } finally {
      setLoading(false);
    }
  }, [storeId, statusTab, page]);

  useEffect(() => {
    loadReservations();
  }, [loadReservations]);

  async function handleConfirmAction() {
    if (!pendingAction) return;
    setActionBusy(true);
    setActionError("");

    try {
      if (pendingAction.type === "pickup") {
        await pickupReservation(pendingAction.reservation.id);
        toast.success("Marked as picked up");
      } else {
        await cancelReservation(pendingAction.reservation.id, { attachAuth: true });
        toast.success("Hold cancelled and stock released");
      }
      setPendingAction(null);
      await loadReservations();
    } catch (err) {
      setActionError(err.message || "Could not update reservation.");
      if (err.status === 409) {
        loadReservations();
      }
    } finally {
      setActionBusy(false);
    }
  }

  const currentTabMeta = TABS.find((t) => t.key === statusTab) || TABS[0];

  return (
    <div className="space-y-6">
      <PageHeader
        title={store ? `${store.name} — Reservations` : "Store Reservations"}
        subtitle={
          store
            ? `${String(store.city || "").toLowerCase()} (${store.pinCode}) · ${data.totalItems} total`
            : undefined
        }
        backTo="/dashboard"
        backLabel="All stores"
        actions={
          <Link
            to={`/stores/${storeId}/inventory`}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] border border-[#E7E5E4] bg-white px-4 text-[14px] font-medium text-[#1C1917] hover:bg-[#F5F5F4] dark:border-[#44403C] dark:bg-[#1C1917] dark:text-[#F5F5F4] dark:hover:bg-[#292524]"
          >
            <Package className="h-4 w-4" aria-hidden="true" />
            <span>Manage inventory</span>
          </Link>
        }
      />

      <div role="tablist" aria-label="Reservation status filter" className="flex flex-wrap gap-2">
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

      {loading ? <Skeleton count={4} variant="rows" /> : null}

      {!loading && loadError ? (
        <ErrorState
          title="Could not load reservations"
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
          actionLabel={statusTab ? "Show all reservations" : undefined}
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

              return (
                <Card key={item.id} className="space-y-3">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge status={item.status} />
                        <Badge tone="neutral">Qty {item.quantity}</Badge>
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

                  <div className="grid grid-cols-1 gap-2 border-t border-[#E7E5E4] pt-3 text-[14px] text-[#57534E] sm:grid-cols-3 dark:border-[#44403C] dark:text-[#A8A29E]">
                    <div>
                      <span className="font-medium text-[#1C1917] dark:text-[#F5F5F4]">
                        {item.shopperName}
                      </span>
                      <p className="flex items-center gap-1.5 mt-0.5">
                        <Phone className="h-3.5 w-3.5 text-[#0F766E] dark:text-[#5EEAD4]" aria-hidden="true" />
                        <span>{item.shopperPhone}</span>
                      </p>
                    </div>
                    <div>
                      <p>Created: {formatDateTime(item.createdAt)}</p>
                      <p>Expires: {formatDateTime(item.expiresAt)}</p>
                    </div>
                    <div className="flex flex-wrap items-center justify-start gap-2 sm:justify-end">
                      {isActive ? (
                        <>
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => {
                              setActionError("");
                              setPendingAction({ type: "pickup", reservation: item });
                            }}
                          >
                            Mark picked up
                          </Button>
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() => {
                              setActionError("");
                              setPendingAction({ type: "cancel", reservation: item });
                            }}
                          >
                            Cancel
                          </Button>
                        </>
                      ) : (
                        <span className="text-[13px] text-[#57534E] dark:text-[#A8A29E]">
                          {item.pickedUpAt
                            ? `Picked up ${formatDateTime(item.pickedUpAt)}`
                            : item.cancelledAt
                              ? `Cancelled ${formatDateTime(item.cancelledAt)}`
                              : item.expiredAt
                                ? `Expired ${formatDateTime(item.expiredAt)}`
                                : "Settled"}
                        </span>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>

          {data.totalPages > 1 ? (
            <nav aria-label="Reservations pagination" className="flex items-center justify-between pt-2">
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
        open={Boolean(pendingAction)}
        onClose={() => !actionBusy && setPendingAction(null)}
        title={
          pendingAction?.type === "pickup" ? "Confirm store pickup?" : "Cancel customer hold?"
        }
        description={
          pendingAction
            ? pendingAction.type === "pickup"
              ? `Mark ${pendingAction.reservation.quantity}x ${pendingAction.reservation.productSnapshot?.name} for ${pendingAction.reservation.shopperName} as picked up.`
              : `Cancel hold for ${pendingAction.reservation.shopperName} and release ${pendingAction.reservation.quantity} unit(s) back to stock.`
            : undefined
        }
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
              disabled={actionBusy}
              onClick={() => setPendingAction(null)}
            >
              Go back
            </Button>
            <Button
              type="button"
              variant={pendingAction?.type === "cancel" ? "dangerSolid" : "primary"}
              disabled={actionBusy}
              onClick={handleConfirmAction}
            >
              {actionBusy
                ? "Updating..."
                : pendingAction?.type === "pickup"
                  ? "Confirm pickup"
                  : "Cancel hold"}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
