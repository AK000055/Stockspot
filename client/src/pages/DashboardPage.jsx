// Store admin dashboard listing owned stores with create store, staggered cards, and guarded delete dialogs.
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { ClipboardList, MapPin, Package, Phone, Plus, Store, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { createStore, deleteStore, listMyStores, listStoreProducts } from "../api/endpoints.js";
import Button from "../components/Button.jsx";
import Card from "../components/Card.jsx";
import Dialog from "../components/Dialog.jsx";
import EmptyState from "../components/EmptyState.jsx";
import ErrorState from "../components/ErrorState.jsx";
import Field from "../components/Field.jsx";
import Input from "../components/Input.jsx";
import PageHeader from "../components/PageHeader.jsx";
import Skeleton from "../components/Skeleton.jsx";

const EMPTY_STORE_FORM = {
  name: "",
  city: "",
  pinCode: "",
  mallName: "",
  address: "",
  phone: "",
};

export default function DashboardPage() {
  const shouldReduceMotion = useReducedMotion();
  const [stores, setStores] = useState([]);
  const [productCounts, setProductCounts] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_STORE_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [createServerError, setCreateServerError] = useState("");
  const [creating, setCreating] = useState(false);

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
    setForm(EMPTY_STORE_FORM);
    setFieldErrors({});
    setCreateServerError("");
    setCreateOpen(true);
  }

  async function handleCreateSubmit(event) {
    event.preventDefault();

    const nextErrors = {};
    const name = form.name.trim();
    const city = form.city.trim();
    const pinCode = form.pinCode.trim();
    const mallName = form.mallName.trim();
    const address = form.address.trim();
    const phone = form.phone.trim();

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

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setCreateServerError("");
      return;
    }

    setFieldErrors({});
    setCreateServerError("");
    setCreating(true);

    try {
      await createStore({ name, city, pinCode, mallName, address, phone });
      toast.success("Store created");
      setCreateOpen(false);
      await loadStores();
    } catch (err) {
      if (err.details?.length) {
        const mapped = {};
        for (const detail of err.details) {
          if (detail.field) mapped[detail.field] = detail.message;
        }
        setFieldErrors(mapped);
      }
      setCreateServerError(err.message || "Could not create store.");
    } finally {
      setCreating(false);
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

            return (
              <motion.div
                key={store.id}
                initial={shouldAnimateCard ? { opacity: 0, y: 8 } : false}
                animate={{ opacity: 1, y: 0 }}
                transition={
                  shouldAnimateCard
                    ? { duration: 0.2, ease: "easeOut", delay: index * 0.04 }
                    : { duration: 0 }
                }
                className="flex"
              >
                <Card interactive className="flex w-full flex-col justify-between gap-4">
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <h2 className="text-[19px] font-semibold text-[#1C1917]">{store.name}</h2>
                      {typeof count === "number" ? (
                        <span className="shrink-0 rounded-[999px] border border-[#E7E5E4] bg-[#F5F5F4] px-2.5 py-0.5 text-[12px] font-medium text-[#57534E]">
                          {count} {count === 1 ? "product" : "products"}
                        </span>
                      ) : null}
                    </div>

                    <div className="space-y-1.5 text-[14px] text-[#57534E]">
                      <p className="flex items-start gap-2">
                        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" aria-hidden="true" />
                        <span>
                          {store.address}
                          {store.mallName ? `, ${store.mallName}` : ""} · {normalizedCity} (
                          {store.pinCode})
                        </span>
                      </p>
                      <p className="flex items-center gap-2">
                        <Phone className="h-4 w-4 shrink-0 text-[#0F766E]" aria-hidden="true" />
                        <span>{store.phone}</span>
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2 border-t border-[#E7E5E4] pt-3">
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
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[10px] border border-[#E7E5E4] bg-white px-3 text-[14px] font-medium text-[#1C1917] hover:bg-[#F5F5F4]"
                      >
                        <ClipboardList className="h-4 w-4" aria-hidden="true" />
                        <span>Reservations</span>
                      </Link>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      {hasProducts ? (
                        <span className="text-[12px] text-[#57534E]">
                          Remove all products to delete
                        </span>
                      ) : (
                        <span className="text-[12px] text-[#57534E]">Ready to delete</span>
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
        open={createOpen}
        onClose={() => !creating && setCreateOpen(false)}
        title="Add a new store"
        description="Shoppers can find inventory across your city, PIN code, and mall."
      >
        <form onSubmit={handleCreateSubmit} noValidate className="space-y-4">
          {createServerError ? (
            <div
              role="alert"
              className="rounded-[10px] border border-[#FECACA] bg-[#FEE2E2] px-3.5 py-2.5 text-[14px] font-medium text-[#B91C1C]"
            >
              {createServerError}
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

          <div className="flex justify-end gap-2.5 pt-2">
            <Button
              type="button"
              variant="secondary"
              disabled={creating}
              onClick={() => setCreateOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={creating}>
              {creating ? "Saving..." : "Create store"}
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
              className="rounded-[10px] border border-[#FECACA] bg-[#FEE2E2] px-3.5 py-2.5 text-[14px] font-medium text-[#B91C1C]"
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
