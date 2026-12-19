// Shopper reservation confirmation page showing one-time token, live countdown, store pickup contact, and cancel dialog.
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { Check, Clock, Copy, ExternalLink, MapPin, Phone, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { cancelReservation, getReservation } from "../api/endpoints.js";
import { useAuth } from "../context/AuthContext.jsx";
import { formatCountdown, formatDateTime, getRemainingSeconds } from "../lib/format.js";
import { buildGoogleMapsDirectionsUrl, buildTelHref } from "../lib/maps.js";
import { getHoldToken, removeHoldToken } from "../lib/storage.js";
import Badge from "../components/Badge.jsx";
import Button from "../components/Button.jsx";
import Card from "../components/Card.jsx";
import Dialog from "../components/Dialog.jsx";
import ErrorState from "../components/ErrorState.jsx";
import PageHeader from "../components/PageHeader.jsx";
import PriceText from "../components/PriceText.jsx";
import Skeleton from "../components/Skeleton.jsx";
import StatusBadge from "../components/StatusBadge.jsx";
import VerificationBadge from "../components/VerificationBadge.jsx";

export default function ReservationConfirmationPage() {
  const { reservationId } = useParams();
  const { isAuthenticated } = useAuth();
  const shouldReduceMotion = useReducedMotion();

  const [holdToken, setHoldTokenState] = useState(() => getHoldToken(reservationId));
  const [reservation, setReservation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [copied, setCopied] = useState(false);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState("");

  const loadHold = useCallback(async () => {
    const token = getHoldToken(reservationId);
    setHoldTokenState(token);

    if (!token && !isAuthenticated) {
      setLoading(false);
      setLoadError(null);
      setReservation(null);
      return;
    }

    setLoading(true);
    setLoadError(null);

    try {
      const data = await getReservation(reservationId, {
        reservationToken: token || undefined,
        attachAuth: isAuthenticated,
      });

      if (data?.status === "expired" || data?.status === "cancelled") {
        removeHoldToken(reservationId);
        setHoldTokenState(null);
      }

      setReservation(data);
    } catch (err) {
      setLoadError(err);
    } finally {
      setLoading(false);
    }
  }, [reservationId, isAuthenticated]);

  useEffect(() => {
    loadHold();
  }, [loadHold]);

  useEffect(() => {
    if (!reservation || reservation.status !== "active") {
      return undefined;
    }

    const timer = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (getRemainingSeconds(reservation.expiresAt, current) <= 0) {
        removeHoldToken(reservationId);
        setHoldTokenState(null);
        setReservation((prev) => (prev ? { ...prev, status: "expired" } : prev));
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [reservation, reservationId]);

  async function handleCopyToken() {
    if (!holdToken) return;
    try {
      await navigator.clipboard.writeText(holdToken);
      setCopied(true);
      toast.success("Access code copied");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Copy failed — select and copy the code manually.");
    }
  }

  async function handleConfirmCancel() {
    setCancelling(true);
    setCancelError("");
    try {
      const updated = await cancelReservation(reservationId, {
        reservationToken: holdToken || undefined,
        attachAuth: isAuthenticated,
      });
      removeHoldToken(reservationId);
      setHoldTokenState(null);
      setReservation(updated);
      setConfirmCancelOpen(false);
      toast.success("Hold cancelled and stock released");
    } catch (err) {
      setCancelError(err.message || "Could not cancel hold.");
    } finally {
      setCancelling(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Reservation details" backTo="/" backLabel="Back to search" />
        <Skeleton count={2} variant="rows" />
      </div>
    );
  }

  if (!holdToken && !isAuthenticated && !reservation) {
    return (
      <div className="space-y-6">
        <PageHeader title="Pickup hold" backTo="/" backLabel="Back to search" />
        <Card className="space-y-4">
          <div className="flex items-start gap-3">
            <ShieldAlert
              className="mt-0.5 h-6 w-6 shrink-0 text-[#92400E] dark:text-[#FDE68A]"
              aria-hidden="true"
            />
            <div className="space-y-2">
              <h2 className="text-[17px] font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
                Access code unavailable
              </h2>
              <p className="text-[15px] text-[#57534E] dark:text-[#A8A29E]">
                This hold&apos;s access code was shown only once, in the tab where you reserved it.
                If you have lost it, the hold will expire automatically in 30 minutes.
              </p>
            </div>
          </div>
          <div>
            <Link
              to="/"
              className="inline-flex min-h-[44px] items-center justify-center rounded-[10px] bg-[#0F766E] px-4 text-[15px] font-medium text-white hover:bg-[#0D5D57]"
            >
              Browse local stock
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="space-y-6">
        <PageHeader title="Pickup hold" backTo="/" backLabel="Back to search" />
        <ErrorState
          title="Unable to load reservation"
          message={loadError.message}
          code={loadError.code}
          onRetry={loadHold}
        />
      </div>
    );
  }

  if (!reservation) {
    return null;
  }

  const remainingSeconds =
    reservation.status === "active" ? getRemainingSeconds(reservation.expiresAt, nowMs) : 0;
  const countdownText =
    reservation.status === "active" ? formatCountdown(reservation.expiresAt, nowMs) : "00:00";
  const isUrgent = reservation.status === "active" && remainingSeconds > 0 && remainingSeconds < 300;
  const snapshot = reservation.productSnapshot || {};
  const snapshotAttrs = Object.entries(snapshot.attributes || {});
  const store = reservation.store || null;
  const telHref = store ? buildTelHref(store.phone) : null;
  const directionsHref = store ? buildGoogleMapsDirectionsUrl(store) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pickup hold"
        subtitle={`Reservation ID ${reservation.id}`}
        backTo="/"
        backLabel="Back to search"
        actions={<StatusBadge status={reservation.status} />}
      />

      {reservation.status === "expired" ? (
        <Card className="border-[#FDE68A] bg-[#FEF3C7]/40 space-y-2 dark:border-[#92400E] dark:bg-[#451A03]/40">
          <h2 className="text-[17px] font-semibold text-[#92400E] dark:text-[#FDE68A]">
            This hold has expired
          </h2>
          <p className="text-[15px] text-[#1C1917] dark:text-[#F5F5F4]">
            The 30-minute hold window ended and the reserved units were released back into store
            inventory.
          </p>
        </Card>
      ) : null}

      {reservation.status === "cancelled" ? (
        <Card className="border-[#FECACA] bg-[#FEE2E2]/40 space-y-2 dark:border-[#991B1B] dark:bg-[#450A0A]/40">
          <h2 className="text-[17px] font-semibold text-[#B91C1C] dark:text-[#FECACA]">
            Hold cancelled
          </h2>
          <p className="text-[15px] text-[#1C1917] dark:text-[#F5F5F4]">
            This reservation was cancelled on {formatDateTime(reservation.cancelledAt)} and the stock
            has been returned.
          </p>
        </Card>
      ) : null}

      {reservation.status === "picked_up" ? (
        <Card className="border-[#99F6E4] bg-[#CCFBF1]/40 space-y-2 dark:border-[#115E59] dark:bg-[#042F2E]/50">
          <h2 className="text-[17px] font-semibold text-[#115E59] dark:text-[#5EEAD4]">
            Order picked up
          </h2>
          <p className="text-[15px] text-[#1C1917] dark:text-[#F5F5F4]">
            Marked as picked up on {formatDateTime(reservation.pickedUpAt)}.
          </p>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card className="space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-[13px] font-medium uppercase tracking-wide text-[#57534E] dark:text-[#A8A29E]">
                {snapshot.brand}
              </p>
              <h2 className="mt-0.5 text-[22px] font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
                {snapshot.name}
              </h2>
            </div>
            <PriceText value={snapshot.price} className="text-[22px]" />
          </div>

          {snapshotAttrs.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {snapshotAttrs.map(([key, val]) => (
                <Badge key={key}>
                  {key}: {val}
                </Badge>
              ))}
            </div>
          ) : null}

          <dl className="grid grid-cols-2 gap-3 border-t border-[#E7E5E4] pt-4 text-[14px] dark:border-[#44403C]">
            <div>
              <dt className="text-[#57534E] dark:text-[#A8A29E]">Reserved quantity</dt>
              <dd className="font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
                {reservation.quantity}
              </dd>
            </div>
            <div>
              <dt className="text-[#57534E] dark:text-[#A8A29E]">Shopper</dt>
              <dd className="font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
                {reservation.shopperName}
              </dd>
            </div>
            <div>
              <dt className="text-[#57534E] dark:text-[#A8A29E]">Phone</dt>
              <dd className="font-medium text-[#1C1917] dark:text-[#F5F5F4]">
                {reservation.shopperPhone}
              </dd>
            </div>
            <div>
              <dt className="text-[#57534E] dark:text-[#A8A29E]">Expires at</dt>
              <dd className="font-medium text-[#1C1917] dark:text-[#F5F5F4]">
                {formatDateTime(reservation.expiresAt)}
              </dd>
            </div>
          </dl>

          {reservation.status === "active" ? (
            <div className="rounded-[10px] border border-[#E7E5E4] bg-[#FAFAF7] p-4 flex items-center justify-between gap-4 dark:border-[#44403C] dark:bg-[#0C0A09]">
              <div className="flex items-center gap-2.5">
                <Clock
                  className={`h-5 w-5 ${
                    isUrgent
                      ? "text-[#92400E] dark:text-[#FDE68A]"
                      : "text-[#0F766E] dark:text-[#5EEAD4]"
                  }`}
                  aria-hidden="true"
                />
                <span className="text-[14px] font-medium text-[#57534E] dark:text-[#A8A29E]">
                  Time remaining
                </span>
              </div>
              <motion.span
                data-urgent={isUrgent ? "true" : "false"}
                animate={
                  isUrgent && !shouldReduceMotion ? { opacity: [1, 0.55, 1] } : { opacity: 1 }
                }
                transition={
                  isUrgent && !shouldReduceMotion
                    ? { duration: 1.6, repeat: Infinity, ease: "easeInOut" }
                    : undefined
                }
                className={`text-[24px] font-bold tabular-nums ${
                  isUrgent
                    ? "text-[#92400E] dark:text-[#FDE68A]"
                    : "text-[#1C1917] dark:text-[#F5F5F4]"
                }`}
              >
                {countdownText}
              </motion.span>
            </div>
          ) : null}
        </Card>

        <div className="space-y-5">
          {holdToken && reservation.status === "active" ? (
            <Card className="space-y-3 border-[#99F6E4] dark:border-[#115E59]">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-[17px] font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
                  One-time access code
                </h2>
                <Button variant="secondary" size="sm" onClick={handleCopyToken}>
                  {copied ? (
                    <>
                      <Check
                        className="h-4 w-4 text-[#15803D] dark:text-[#86EFAC]"
                        aria-hidden="true"
                      />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" aria-hidden="true" />
                      <span>Copy code</span>
                    </>
                  )}
                </Button>
              </div>
              <p className="break-all rounded-[10px] border border-[#E7E5E4] bg-[#FAFAF7] p-3 font-mono text-[15px] font-semibold text-[#1C1917] select-all dark:border-[#44403C] dark:bg-[#0C0A09] dark:text-[#F5F5F4]">
                {holdToken}
              </p>
              <p className="text-[13px] font-medium text-[#92400E] dark:text-[#FDE68A]">
                Shown only once. Save it now if you need to cancel this hold later.
              </p>
            </Card>
          ) : null}

          <Card className="space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[17px] font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
                Pickup store details
              </h2>
              {store ? (
                <VerificationBadge status={store.verificationStatus} audience="shopper" />
              ) : null}
            </div>

            {store ? (
              <div className="space-y-3 text-[15px]">
                <p className="font-semibold text-[#1C1917] dark:text-[#F5F5F4]">{store.name}</p>
                <p className="flex items-start gap-2 text-[#57534E] dark:text-[#A8A29E]">
                  <MapPin
                    className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E] dark:text-[#5EEAD4]"
                    aria-hidden="true"
                  />
                  <span>
                    {store.address}
                    {store.mallName ? `, ${store.mallName}` : ""} — {store.city} ({store.pinCode})
                  </span>
                </p>
                <p className="flex items-center gap-2 text-[#57534E] dark:text-[#A8A29E]">
                  <Phone
                    className="h-4 w-4 shrink-0 text-[#0F766E] dark:text-[#5EEAD4]"
                    aria-hidden="true"
                  />
                  <span>{store.phone}</span>
                </p>

                <div className="flex flex-wrap gap-2.5 pt-1">
                  {telHref ? (
                    <a
                      href={telHref}
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] border border-[#E7E5E4] bg-white px-4 text-[14px] font-medium text-[#1C1917] hover:bg-[#F5F5F4] dark:border-[#44403C] dark:bg-[#292524] dark:text-[#F5F5F4] dark:hover:bg-[#3F3A36]"
                    >
                      <Phone className="h-4 w-4" aria-hidden="true" />
                      <span>Call store</span>
                    </a>
                  ) : null}

                  {directionsHref ? (
                    <a
                      href={directionsHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] border border-[#E7E5E4] bg-white px-4 text-[14px] font-medium text-[#1C1917] hover:bg-[#F5F5F4] dark:border-[#44403C] dark:bg-[#292524] dark:text-[#F5F5F4] dark:hover:bg-[#3F3A36]"
                    >
                      <ExternalLink className="h-4 w-4" aria-hidden="true" />
                      <span>Open in Google Maps</span>
                    </a>
                  ) : null}
                </div>
              </div>
            ) : (
              <p className="text-[14px] text-[#57534E] dark:text-[#A8A29E]">
                Store ID: {reservation.storeId}
              </p>
            )}
          </Card>

          {reservation.status === "active" && (holdToken || isAuthenticated) ? (
            <div className="flex justify-end">
              <Button variant="danger" onClick={() => setConfirmCancelOpen(true)}>
                Cancel hold
              </Button>
            </div>
          ) : null}
        </div>
      </div>

      <Dialog
        open={confirmCancelOpen}
        onClose={() => !cancelling && setConfirmCancelOpen(false)}
        title="Cancel this pickup hold?"
        description="This immediately releases your held items back to the store."
      >
        <div className="space-y-4">
          {cancelError ? (
            <div
              role="alert"
              className="rounded-[10px] border border-[#FECACA] bg-[#FEE2E2] px-3.5 py-2.5 text-[14px] text-[#B91C1C] dark:border-[#991B1B] dark:bg-[#450A0A] dark:text-[#FECACA]"
            >
              {cancelError}
            </div>
          ) : null}
          <div className="flex justify-end gap-2.5">
            <Button
              variant="secondary"
              disabled={cancelling}
              onClick={() => setConfirmCancelOpen(false)}
            >
              Keep hold
            </Button>
            <Button variant="dangerSolid" disabled={cancelling} onClick={handleConfirmCancel}>
              {cancelling ? "Cancelling..." : "Yes, cancel hold"}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
