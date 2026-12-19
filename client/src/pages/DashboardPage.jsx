// Store admin dashboard listing owned stores with coordinates, verification requests, and guarded delete dialogs.
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import {
  ClipboardList,
  Crosshair,
  MapPin,
  Package,
  Pencil,
  Phone,
  Plus,
  ShieldCheck,
  Store,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  createStore,
  deleteStore,
  listMyStores,
  listStoreProducts,
  requestStoreVerification,
  updateStore,
} from "../api/endpoints.js";
import Button from "../components/Button.jsx";
import Card from "../components/Card.jsx";
import Dialog from "../components/Dialog.jsx";
import EmptyState from "../components/EmptyState.jsx";
import ErrorState from "../components/ErrorState.jsx";
import Field from "../components/Field.jsx";
import Input from "../components/Input.jsx";
import PageHeader from "../components/PageHeader.jsx";
import Skeleton from "../components/Skeleton.jsx";
import VerificationBadge from "../components/VerificationBadge.jsx";

const GSTIN_REGEX = /^[0-9A-Z]{15}$/;

const EMPTY_STORE_FORM = {
  name: "",
  city: "",
  pinCode: "",
  mallName: "",
  address: "",
  phone: "",
  latitude: "",
  longitude: "",
};

function storeToForm(store) {
  const coords = Array.isArray(store?.location?.coordinates) ? store.location.coordinates : null;
  const hasCoords =
    coords &&
    coords.length === 2 &&
    Number.isFinite(Number(coords[0])) &&
    Number.isFinite(Number(coords[1]));

  return {
    name: store?.name || "",
    city: store?.city || "",
    pinCode: store?.pinCode || "",
    mallName: store?.mallName || "",
    address: store?.address || "",
    phone: store?.phone || "",
    latitude: hasCoords ? String(coords[1]) : "",
    longitude: hasCoords ? String(coords[0]) : "",
  };
}

function validateStoreForm(form) {
  const nextErrors = {};
  const name = form.name.trim();
  const city = form.city.trim();
  const pinCode = form.pinCode.trim();
  const mallName = form.mallName.trim();
  const address = form.address.trim();
  const phone = form.phone.trim();
  const rawLat = form.latitude.trim();
  const rawLng = form.longitude.trim();

  if (name.length < 2 || name.length > 100) {
    nextErrors.name = "Store name must be 2 to 100 characters.";
  }
  if (city.length < 2 || city.length > 60) {
    nextErrors.city = "City must be 2 to 60 characters.";
  }
  if (!/^\d{6}$/.test(pinCode)) {
    nextErrors.pinCode = "PIN code must be a 6-digit number.";
  }
  if (mallName.length > 100) {
    nextErrors.mallName = "Mall name must be at most 100 characters.";
  }
  if (address.length < 5 || address.length > 200) {
    nextErrors.address = "Address must be 5 to 200 characters.";
  }
  if (!/^\d{10}$/.test(phone)) {
    nextErrors.phone = "Phone must be a 10-digit number.";
  }

  let latitude;
  let longitude;
  const hasLat = rawLat !== "";
  const hasLng = rawLng !== "";

  if (hasLat !== hasLng) {
    if (!hasLat) {
      nextErrors.latitude = "Enter both latitude and longitude, or leave both blank.";
    }
    if (!hasLng) {
      nextErrors.longitude = "Enter both latitude and longitude, or leave both blank.";
    }
  } else if (hasLat && hasLng) {
    const parsedLat = Number(rawLat);
    const parsedLng = Number(rawLng);
    if (!Number.isFinite(parsedLat) || parsedLat < -90 || parsedLat > 90) {
      nextErrors.latitude = "Latitude must be between -90 and 90.";
    }
    if (!Number.isFinite(parsedLng) || parsedLng < -180 || parsedLng > 180) {
      nextErrors.longitude = "Longitude must be between -180 and 180.";
    }
    if (!nextErrors.latitude && !nextErrors.longitude) {
      latitude = parsedLat;
      longitude = parsedLng;
    }
  }

  return {
    errors: nextErrors,
    payload: {
      name,
      city,
      pinCode,
      mallName,
      address,
      phone,
      ...(latitude !== undefined && longitude !== undefined ? { latitude, longitude } : {}),
    },
  };
}

export default function DashboardPage() {
  const shouldReduceMotion = useReducedMotion();
  const [stores, setStores] = useState([]);
  const [productCounts, setProductCounts] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [storeDialogMode, setStoreDialogMode] = useState(null); // "create" | "edit" | null
  const [editingStoreId, setEditingStoreId] = useState(null);
  const [form, setForm] = useState(EMPTY_STORE_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formServerError, setFormServerError] = useState("");
  const [savingStore, setSavingStore] = useState(false);
  const [locatingStoreCoords, setLocatingStoreCoords] = useState(false);
  const [coordLocationNote, setCoordLocationNote] = useState("");

  const [verifyTarget, setVerifyTarget] = useState(null);
  const [gstinInput, setGstinInput] = useState("");
  const [declarationChecked, setDeclarationChecked] = useState(false);
  const [verifyFieldErrors, setVerifyFieldErrors] = useState({});
  const [verifyServerError, setVerifyServerError] = useState("");
  const [requestingVerification, setRequestingVerification] = useState(false);

  const [storeToDelete, setStoreToDelete] = useState(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);

  const loadStores = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const list = await listMyStores();
      const storeList = Array.isArray(list) ? list : [];
      setStores(storeList);

      if (storeList.length > 0) {
        const countResults = await Promise.allSettled(
          storeList.map((store) => listStoreProducts(store.id, { limit: 1 }))
        );
        const nextCounts = {};
        storeList.forEach((store, index) => {
          const outcome = countResults[index];
          if (outcome.status === "fulfilled" && typeof outcome.value?.totalItems === "number") {
            nextCounts[store.id] = outcome.value.totalItems;
          }
        });
        setProductCounts(nextCounts);
      } else {
        setProductCounts({});
      }
    } catch (err) {
      setLoadError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStores();
  }, [loadStores]);

  function openCreateDialog() {
    setStoreDialogMode("create");
    setEditingStoreId(null);
    setForm(EMPTY_STORE_FORM);
    setFieldErrors({});
    setFormServerError("");
    setCoordLocationNote("");
  }

  function openEditDialog(store) {
    setStoreDialogMode("edit");
    setEditingStoreId(store.id);
    setForm(storeToForm(store));
    setFieldErrors({});
    setFormServerError("");
    setCoordLocationNote("");
  }

  function handleFillStoreLocation() {
    setCoordLocationNote("");
    if (typeof navigator === "undefined" || !navigator.geolocation?.getCurrentPosition) {
      setCoordLocationNote("Location unavailable. You can enter coordinates manually.");
      return;
    }

    setLocatingStoreCoords(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = Number(position?.coords?.latitude);
        const lng = Number(position?.coords?.longitude);
        setLocatingStoreCoords(false);

        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
          setCoordLocationNote("Location unavailable. You can enter coordinates manually.");
          return;
        }

        setForm((prev) => ({
          ...prev,
          latitude: String(Number(lat.toFixed(6))),
          longitude: String(Number(lng.toFixed(6))),
        }));
        setFieldErrors((prev) => {
          const next = { ...prev };
          delete next.latitude;
          delete next.longitude;
          return next;
        });
        setCoordLocationNote("You can change these values.");
      },
      () => {
        setLocatingStoreCoords(false);
        setCoordLocationNote("Location unavailable. You can enter coordinates manually.");
      },
      { timeout: 10000 }
    );
  }

  async function handleStoreSubmit(event) {
    event.preventDefault();

    const { errors, payload } = validateStoreForm(form);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setFormServerError("");
      return;
    }

    setFieldErrors({});
    setFormServerError("");
    setSavingStore(true);

    try {
      if (storeDialogMode === "edit" && editingStoreId) {
        await updateStore(editingStoreId, payload);
        toast.success("Store updated");
      } else {
        await createStore(payload);
        toast.success("Store created");
      }
      setStoreDialogMode(null);
      setEditingStoreId(null);
      await loadStores();
    } catch (err) {
      if (err.details?.length) {
        const mapped = {};
        for (const detail of err.details) {
          if (detail.field) mapped[detail.field] = detail.message;
        }
        setFieldErrors(mapped);
      }
      setFormServerError(err.message || "Could not save store.");
    } finally {
      setSavingStore(false);
    }
  }

  function openVerificationDialog(store) {
    setVerifyTarget(store);
    setGstinInput(store?.gstin || "");
    setDeclarationChecked(false);
    setVerifyFieldErrors({});
    setVerifyServerError("");
  }

  async function handleRequestVerificationSubmit(event) {
    event.preventDefault();
    if (!verifyTarget) return;

    const nextErrors = {};
    const upperGstin = gstinInput.trim().toUpperCase();
    if (upperGstin && !GSTIN_REGEX.test(upperGstin)) {
      nextErrors.gstin = "GSTIN must be 15 uppercase letters or numbers (A–Z, 0–9).";
    }
    if (!declarationChecked) {
      nextErrors.declaration = "You must confirm you are authorised to manage this store.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setVerifyFieldErrors(nextErrors);
      setVerifyServerError("");
      return;
    }

    setVerifyFieldErrors({});
    setVerifyServerError("");
    setRequestingVerification(true);

    try {
      await requestStoreVerification(verifyTarget.id, {
        gstin: upperGstin || undefined,
        declaration: true,
      });
      toast.success("Verification request submitted");
      setVerifyTarget(null);
      await loadStores();
    } catch (err) {
      if (err.details?.length) {
        const mapped = {};
        for (const detail of err.details) {
          if (detail.field) mapped[detail.field] = detail.message;
        }
        setVerifyFieldErrors(mapped);
      }
      setVerifyServerError(err.message || "Could not submit verification request.");
      if (err.status === 409) {
        await loadStores();
      }
    } finally {
      setRequestingVerification(false);
    }
  }

  async function handleConfirmDelete() {
    if (!storeToDelete) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await deleteStore(storeToDelete.id);
      toast.success("Store deleted");
      setStoreToDelete(null);
      await loadStores();
    } catch (err) {
      setDeleteError(err.message || "Could not delete store.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Your stores"
        subtitle="Manage store locations, live product inventory, and incoming pickup holds."
        actions={
          <Button variant="primary" onClick={openCreateDialog}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add store</span>
          </Button>
        }
      />

      {loading ? <Skeleton count={3} variant="card" /> : null}

      {!loading && loadError ? (
        <ErrorState
          title="Could not load your stores"
          message={loadError.message}
          code={loadError.code}
          onRetry={loadStores}
        />
      ) : null}

      {!loading && !loadError && stores.length === 0 ? (
        <EmptyState
          icon={Store}
          title="No stores yet"
          description="Add your first store to start publishing stock."
          actionLabel="Add store"
          onAction={openCreateDialog}
        />
      ) : null}

      {!loading && !loadError && stores.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {stores.map((store, index) => {
            const count = productCounts[store.id];
            const hasProducts = typeof count === "number" && count > 0;
            const normalizedCity = String(store.city || "").toLowerCase();
            const shouldAnimateCard = !shouldReduceMotion && index < 8;
            const verificationStatus = store.verificationStatus || "unverified";
            const canRequestVerification =
              verificationStatus === "unverified" || verificationStatus === "rejected";

            return (
              <motion.div
                key={store.id}
                initial={shouldAnimateCard ? { opacity: 0, y: 8 } : false}
                animate={shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
                transition={
                  shouldAnimateCard
                    ? { duration: 0.2, ease: "easeOut", delay: index * 0.04 }
                    : { duration: 0 }
                }
                className="flex"
              >
                <Card interactive className="flex w-full flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <h2 className="text-[19px] font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
                        {store.name}
                      </h2>
                      {typeof count === "number" ? (
                        <span className="shrink-0 rounded-[999px] border border-[#E7E5E4] bg-[#F5F5F4] px-2.5 py-0.5 text-[12px] font-medium text-[#57534E] dark:border-[#44403C] dark:bg-[#292524] dark:text-[#D6D3D1]">
                          {count} {count === 1 ? "product" : "products"}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <VerificationBadge status={verificationStatus} audience="admin" />
                    </div>

                    {verificationStatus === "rejected" && store.rejectionReason ? (
                      <div className="rounded-[10px] border border-[#FECACA] bg-[#FEE2E2]/50 px-3 py-2 text-[13px] text-[#B91C1C] dark:border-[#991B1B] dark:bg-[#450A0A]/50 dark:text-[#FECACA]">
                        <span className="font-semibold">Reason: </span>
                        <span>{store.rejectionReason}</span>
                      </div>
                    ) : null}

                    <div className="space-y-1.5 text-[14px] text-[#57534E] dark:text-[#A8A29E]">
                      <p className="flex items-start gap-2">
                        <MapPin
                          className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E] dark:text-[#5EEAD4]"
                          aria-hidden="true"
                        />
                        <span>
                          {store.address}
                          {store.mallName ? `, ${store.mallName}` : ""} · {normalizedCity} (
                          {store.pinCode})
                        </span>
                      </p>
                      <p className="flex items-center gap-2">
                        <Phone
                          className="h-4 w-4 shrink-0 text-[#0F766E] dark:text-[#5EEAD4]"
                          aria-hidden="true"
                        />
                        <span>{store.phone}</span>
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2 border-t border-[#E7E5E4] pt-3 dark:border-[#44403C]">
                    <div className="flex flex-wrap gap-2">
                      <Link
                        to={`/stores/${store.id}/inventory`}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[10px] bg-[#0F766E] px-3 text-[14px] font-medium text-white hover:bg-[#0D5D57]"
                      >
                        <Package className="h-4 w-4" aria-hidden="true" />
                        <span>Inventory</span>
                      </Link>
                      <Link
                        to={`/stores/${store.id}/reservations`}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[10px] border border-[#E7E5E4] bg-white px-3 text-[14px] font-medium text-[#1C1917] hover:bg-[#F5F5F4] dark:border-[#44403C] dark:bg-[#292524] dark:text-[#F5F5F4] dark:hover:bg-[#3F3A36]"
                      >
                        <ClipboardList className="h-4 w-4" aria-hidden="true" />
                        <span>Reservations</span>
                      </Link>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => openEditDialog(store)}
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                        <span>Edit</span>
                      </Button>

                      {canRequestVerification ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => openVerificationDialog(store)}
                        >
                          <ShieldCheck className="h-4 w-4 text-[#0F766E] dark:text-[#5EEAD4]" aria-hidden="true" />
                          <span>Request verification</span>
                        </Button>
                      ) : null}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      {hasProducts ? (
                        <span className="text-[12px] text-[#57534E] dark:text-[#A8A29E]">
                          Remove all products to delete
                        </span>
                      ) : (
                        <span className="text-[12px] text-[#57534E] dark:text-[#A8A29E]">
                          Ready to delete
                        </span>
                      )}
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={hasProducts}
                        onClick={() => {
                          setDeleteError("");
                          setStoreToDelete(store);
                        }}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                        <span>Delete</span>
                      </Button>
                    </div>
                  </div>
                </Card>
              </motion.div>
            );
          })}
        </div>
      ) : null}

      <Dialog
        open={Boolean(storeDialogMode)}
        onClose={() => !savingStore && setStoreDialogMode(null)}
        title={storeDialogMode === "edit" ? "Edit store" : "Add a new store"}
        description="Shoppers can find inventory across your city, PIN code, mall, or coordinates."
      >
        <form onSubmit={handleStoreSubmit} noValidate className="space-y-4">
          {formServerError ? (
            <div
              role="alert"
              className="rounded-[10px] border border-[#FECACA] bg-[#FEE2E2] px-3.5 py-2.5 text-[14px] font-medium text-[#B91C1C] dark:border-[#991B1B] dark:bg-[#450A0A] dark:text-[#FECACA]"
            >
              {formServerError}
            </div>
          ) : null}

          <Field label="Store name" htmlFor="store-name" required error={fieldErrors.name}>
            <Input
              id="store-name"
              data-autofocus
              maxLength={100}
              value={form.name}
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
              placeholder="e.g. Metro Kicks Indiranagar"
            />
          </Field>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="City" htmlFor="store-city" required error={fieldErrors.city}>
              <Input
                id="store-city"
                maxLength={60}
                value={form.city}
                onChange={(e) => setForm((prev) => ({ ...prev, city: e.target.value }))}
                placeholder="bengaluru"
              />
            </Field>
            <Field label="PIN code" htmlFor="store-pin" required error={fieldErrors.pinCode}>
              <Input
                id="store-pin"
                inputMode="numeric"
                maxLength={6}
                value={form.pinCode}
                onChange={(e) => setForm((prev) => ({ ...prev, pinCode: e.target.value }))}
                placeholder="560038"
              />
            </Field>
          </div>

          <Field
            label="Mall name"
            htmlFor="store-mall"
            hint="Optional — leave blank for standalone high-street stores"
            error={fieldErrors.mallName}
          >
            <Input
              id="store-mall"
              maxLength={100}
              value={form.mallName}
              onChange={(e) => setForm((prev) => ({ ...prev, mallName: e.target.value }))}
              placeholder="e.g. Phoenix Marketcity"
            />
          </Field>

          <Field label="Street address" htmlFor="store-address" required error={fieldErrors.address}>
            <Input
              id="store-address"
              maxLength={200}
              value={form.address}
              onChange={(e) => setForm((prev) => ({ ...prev, address: e.target.value }))}
              placeholder="100 Feet Road, HAL 2nd Stage"
            />
          </Field>

          <Field
            label="Store phone"
            htmlFor="store-phone"
            required
            hint="10-digit store desk phone"
            error={fieldErrors.phone}
          >
            <Input
              id="store-phone"
              type="tel"
              inputMode="numeric"
              maxLength={10}
              value={form.phone}
              onChange={(e) => setForm((prev) => ({ ...prev, phone: e.target.value }))}
              placeholder="9880011223"
            />
          </Field>

          <div className="rounded-[10px] border border-[#E7E5E4] bg-[#FAFAF7] p-3.5 space-y-3 dark:border-[#44403C] dark:bg-[#0C0A09]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] font-medium text-[#1C1917] dark:text-[#F5F5F4]">
                Store coordinates (optional, enter both or neither)
              </span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={locatingStoreCoords}
                onClick={handleFillStoreLocation}
              >
                <Crosshair className="h-4 w-4 text-[#0F766E] dark:text-[#5EEAD4]" aria-hidden="true" />
                <span>{locatingStoreCoords ? "Locating..." : "Use current location"}</span>
              </Button>
            </div>

            {coordLocationNote ? (
              <p className="text-[12px] text-[#57534E] dark:text-[#A8A29E]">{coordLocationNote}</p>
            ) : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field
                label="Latitude"
                htmlFor="store-latitude"
                hint="-90 to 90"
                error={fieldErrors.latitude}
              >
                <Input
                  id="store-latitude"
                  type="number"
                  step="any"
                  value={form.latitude}
                  onChange={(e) => setForm((prev) => ({ ...prev, latitude: e.target.value }))}
                  placeholder="e.g. 12.9716"
                />
              </Field>
              <Field
                label="Longitude"
                htmlFor="store-longitude"
                hint="-180 to 180"
                error={fieldErrors.longitude}
              >
                <Input
                  id="store-longitude"
                  type="number"
                  step="any"
                  value={form.longitude}
                  onChange={(e) => setForm((prev) => ({ ...prev, longitude: e.target.value }))}
                  placeholder="e.g. 77.5946"
                />
              </Field>
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <Button
              type="button"
              variant="secondary"
              disabled={savingStore}
              onClick={() => setStoreDialogMode(null)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={savingStore}>
              {savingStore
                ? "Saving..."
                : storeDialogMode === "edit"
                  ? "Save changes"
                  : "Create store"}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(verifyTarget)}
        onClose={() => !requestingVerification && setVerifyTarget(null)}
        title={verifyTarget ? `Request verification for ${verifyTarget.name}` : "Request verification"}
        description="Verification is a manual review by the StockSpot team to confirm store details and is not legal proof of ownership."
      >
        <form onSubmit={handleRequestVerificationSubmit} noValidate className="space-y-4">
          {verifyServerError ? (
            <div
              role="alert"
              className="rounded-[10px] border border-[#FECACA] bg-[#FEE2E2] px-3.5 py-2.5 text-[14px] font-medium text-[#B91C1C] dark:border-[#991B1B] dark:bg-[#450A0A] dark:text-[#FECACA]"
            >
              {verifyServerError}
            </div>
          ) : null}

          <Field
            label="GSTIN"
            htmlFor="verify-gstin"
            hint="Optional — 15 uppercase letters or numbers"
            error={verifyFieldErrors.gstin}
          >
            <Input
              id="verify-gstin"
              data-autofocus
              maxLength={15}
              value={gstinInput}
              onChange={(e) => setGstinInput(e.target.value.toUpperCase())}
              placeholder="e.g. 29ABCDE1234F1Z5"
            />
          </Field>

          <div className="space-y-1.5">
            <label className="flex items-start gap-2.5 rounded-[10px] border border-[#E7E5E4] bg-[#FAFAF7] p-3 text-[14px] text-[#1C1917] cursor-pointer dark:border-[#44403C] dark:bg-[#0C0A09] dark:text-[#F5F5F4]">
              <input
                type="checkbox"
                checked={declarationChecked}
                onChange={(e) => setDeclarationChecked(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[#0F766E]"
              />
              <span>I confirm I am authorised to manage this store and the details are correct.</span>
            </label>
            {verifyFieldErrors.declaration ? (
              <p role="alert" className="text-[13px] font-medium text-[#B91C1C] dark:text-[#FCA5A5]">
                {verifyFieldErrors.declaration}
              </p>
            ) : null}
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <Button
              type="button"
              variant="secondary"
              disabled={requestingVerification}
              onClick={() => setVerifyTarget(null)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={requestingVerification}>
              {requestingVerification ? "Submitting..." : "Submit verification request"}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(storeToDelete)}
        onClose={() => !deleting && setStoreToDelete(null)}
        title="Delete this store?"
        description={
          storeToDelete
            ? `Remove "${storeToDelete.name}". Historical reservations remain preserved.`
            : undefined
        }
      >
        <div className="space-y-4">
          {deleteError ? (
            <div
              role="alert"
              className="rounded-[10px] border border-[#FECACA] bg-[#FEE2E2] px-3.5 py-2.5 text-[14px] font-medium text-[#B91C1C] dark:border-[#991B1B] dark:bg-[#450A0A] dark:text-[#FECACA]"
            >
              {deleteError}
            </div>
          ) : null}
          <div className="flex justify-end gap-2.5">
            <Button
              type="button"
              variant="secondary"
              disabled={deleting}
              onClick={() => setStoreToDelete(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="dangerSolid"
              disabled={deleting}
              onClick={handleConfirmDelete}
            >
              {deleting ? "Deleting..." : "Delete store"}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
