// Store inventory management page with category filtering, metadata editing, and atomic stock adjustments.
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ClipboardList, Minus, Package, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  adjustProductStock,
  createProduct,
  deleteProduct,
  getPublicStore,
  listStoreProducts,
  updateProduct,
} from "../api/endpoints.js";
import { ATTRIBUTE_KEY_REGEX } from "../lib/query.js";
import Badge from "../components/Badge.jsx";
import Button from "../components/Button.jsx";
import Card from "../components/Card.jsx";
import Dialog from "../components/Dialog.jsx";
import EmptyState from "../components/EmptyState.jsx";
import ErrorState from "../components/ErrorState.jsx";
import Field from "../components/Field.jsx";
import IconButton from "../components/IconButton.jsx";
import Input from "../components/Input.jsx";
import PageHeader from "../components/PageHeader.jsx";
import PriceText from "../components/PriceText.jsx";
import Skeleton from "../components/Skeleton.jsx";
import StockBadge from "../components/StockBadge.jsx";

const PAGE_LIMIT = 20;

const EMPTY_PRODUCT_FORM = {
  name: "",
  brand: "",
  category: "",
  sku: "",
  price: "",
  stock: "0",
  attributeRows: [],
};

function productToForm(product) {
  const attrs = product?.attributes ? Object.entries(product.attributes) : [];
  return {
    name: product?.name || "",
    brand: product?.brand || "",
    category: product?.category || "",
    sku: product?.sku || "",
    price: product?.price !== undefined ? String(product.price) : "",
    stock: product?.stock !== undefined ? String(product.stock) : "0",
    attributeRows: attrs.map(([key, value]) => ({ key, value: String(value) })),
  };
}

function StockAdjustControl({ product, onUpdated }) {
  const [deltaInput, setDeltaInput] = useState("1");
  const [busy, setBusy] = useState(false);
  const [inlineError, setInlineError] = useState("");

  async function applyDelta(rawDelta) {
    const parsed = Number(rawDelta);
    if (!Number.isInteger(parsed) || parsed === 0 || parsed < -1000000 || parsed > 1000000) {
      setInlineError("Enter a non-zero integer between -1000000 and 1000000.");
      return;
    }

    setBusy(true);
    setInlineError("");
    try {
      const updated = await adjustProductStock(product.id, parsed);
      onUpdated(updated);
      toast.success(`Stock updated to ${updated.stock}`);
    } catch (err) {
      setInlineError(err.message || "Could not adjust stock.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          aria-label={`Decrease stock for ${product.name} by 1`}
          disabled={busy || Number(product.stock) <= 0}
          onClick={() => applyDelta(-1)}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[10px] border border-[#E7E5E4] bg-white text-[#1C1917] hover:bg-[#F5F5F4] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer dark:border-[#44403C] dark:bg-[#292524] dark:text-[#F5F5F4] dark:hover:bg-[#44403C]"
        >
          <Minus className="h-4 w-4" aria-hidden="true" />
        </button>

        <input
          type="number"
          aria-label={`Stock delta for ${product.name}`}
          value={deltaInput}
          onChange={(e) => setDeltaInput(e.target.value)}
          disabled={busy}
          className="w-20 min-h-[44px] rounded-[10px] border border-[#E7E5E4] bg-white px-2 text-center text-[14px] tabular-nums text-[#1C1917] dark:border-[#44403C] dark:bg-[#1C1917] dark:text-[#F5F5F4]"
        />

        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => applyDelta(deltaInput)}
        >
          Apply
        </Button>

        <button
          type="button"
          aria-label={`Increase stock for ${product.name} by 1`}
          disabled={busy}
          onClick={() => applyDelta(1)}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[10px] border border-[#E7E5E4] bg-white text-[#1C1917] hover:bg-[#F5F5F4] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer dark:border-[#44403C] dark:bg-[#292524] dark:text-[#F5F5F4] dark:hover:bg-[#44403C]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      {inlineError ? (
        <p role="alert" className="text-[12px] font-medium text-[#B91C1C] dark:text-[#FCA5A5]">
          {inlineError}
        </p>
      ) : null}
    </div>
  );
}

export default function InventoryPage() {
  const { storeId } = useParams();

  const [store, setStore] = useState(null);
  const [categoryInput, setCategoryInput] = useState("");
  const [appliedCategory, setAppliedCategory] = useState("");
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

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [form, setForm] = useState(EMPTY_PRODUCT_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formServerError, setFormServerError] = useState("");
  const [savingProduct, setSavingProduct] = useState(false);

  const [productToDelete, setProductToDelete] = useState(null);
  const [deleteError, setDeleteError] = useState("");
  const [deletingProduct, setDeletingProduct] = useState(false);

  const loadInventory = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [storeInfo, productsPage] = await Promise.all([
        getPublicStore(storeId),
        listStoreProducts(storeId, { category: appliedCategory, page, limit: PAGE_LIMIT }),
      ]);
      setStore(storeInfo);
      setData({
        items: Array.isArray(productsPage?.items) ? productsPage.items : [],
        page: productsPage?.page || page,
        limit: productsPage?.limit || PAGE_LIMIT,
        totalItems: productsPage?.totalItems ?? 0,
        totalPages: productsPage?.totalPages ?? 0,
      });
    } catch (err) {
      setLoadError(err);
    } finally {
      setLoading(false);
    }
  }, [storeId, appliedCategory, page]);

  useEffect(() => {
    loadInventory();
  }, [loadInventory]);

  function openCreateModal() {
    setEditingProduct(null);
    setForm(EMPTY_PRODUCT_FORM);
    setFieldErrors({});
    setFormServerError("");
    setDialogOpen(true);
  }

  function openEditModal(product) {
    setEditingProduct(product);
    setForm(productToForm(product));
    setFieldErrors({});
    setFormServerError("");
    setDialogOpen(true);
  }

  function handleAddAttrRow() {
    if (form.attributeRows.length >= 20) return;
    setForm((prev) => ({
      ...prev,
      attributeRows: [...prev.attributeRows, { key: "", value: "" }],
    }));
  }

  function handleChangeAttrRow(index, field, value) {
    setForm((prev) => {
      const next = prev.attributeRows.map((row, idx) =>
        idx === index ? { ...row, [field]: value } : row
      );
      return { ...prev, attributeRows: next };
    });
  }

  function handleRemoveAttrRow(index) {
    setForm((prev) => ({
      ...prev,
      attributeRows: prev.attributeRows.filter((_, idx) => idx !== index),
    }));
  }

  async function handleSaveProduct(event) {
    event.preventDefault();

    const nextErrors = {};
    const name = form.name.trim();
    const brand = form.brand.trim();
    const category = form.category.trim().toLowerCase();
    const sku = form.sku.trim();
    const price = Number(form.price);

    if (name.length < 2 || name.length > 120) {
      nextErrors.name = "Product name must be 2 to 120 characters.";
    }
    if (brand.length < 1 || brand.length > 80) {
      nextErrors.brand = "Brand must be 1 to 80 characters.";
    }
    if (category.length < 2 || category.length > 50) {
      nextErrors.category = "Category must be 2 to 50 characters.";
    }
    if (sku.length > 64) {
      nextErrors.sku = "SKU must be at most 64 characters.";
    }
    if (form.price === "" || !Number.isFinite(price) || price < 0) {
      nextErrors.price = "Price must be a valid number 0 or higher.";
    }

    if (!editingProduct) {
      const parsedStock = form.stock === "" ? 0 : Number(form.stock);
      if (!Number.isInteger(parsedStock) || parsedStock < 0 || parsedStock > 1000000) {
        nextErrors.stock = "Initial stock must be an integer from 0 to 1000000.";
      }
    }

    const attributes = {};
    const seenKeys = new Set();
    if (form.attributeRows.length > 20) {
      nextErrors.attributes = "At most 20 attributes are allowed.";
    } else {
      for (const row of form.attributeRows) {
        const k = String(row.key || "").trim().toLowerCase();
        const v = String(row.value || "").trim();
        if (!ATTRIBUTE_KEY_REGEX.test(k)) {
          nextErrors.attributes =
            "Every attribute key must be 1 to 30 lowercase letters, numbers, or underscores.";
          break;
        }
        if (seenKeys.has(k)) {
          nextErrors.attributes = `Duplicate attribute key "${k}".`;
          break;
        }
        if (v.length < 1 || v.length > 60) {
          nextErrors.attributes = `Attribute "${k}" value must be 1 to 60 characters.`;
          break;
        }
        seenKeys.add(k);
        attributes[k] = v;
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setFormServerError("");
      return;
    }

    setFieldErrors({});
    setFormServerError("");
    setSavingProduct(true);

    try {
      if (editingProduct) {
        await updateProduct(editingProduct.id, {
          name,
          brand,
          category,
          sku,
          price,
          attributes,
        });
        toast.success("Product updated");
      } else {
        await createProduct(storeId, {
          name,
          brand,
          category,
          sku,
          price,
          stock: form.stock === "" ? 0 : Number(form.stock),
          attributes,
        });
        toast.success("Product added");
      }
      setDialogOpen(false);
      await loadInventory();
    } catch (err) {
      if (err.details?.length) {
        const mapped = {};
        for (const detail of err.details) {
          if (detail.field) mapped[detail.field] = detail.message;
        }
        setFieldErrors(mapped);
      }
      setFormServerError(err.message || "Could not save product.");
    } finally {
      setSavingProduct(false);
    }
  }

  function handleProductStockUpdated(updated) {
    setData((prev) => ({
      ...prev,
      items: prev.items.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)),
    }));
  }

  async function handleConfirmDeleteProduct() {
    if (!productToDelete) return;
    setDeletingProduct(true);
    setDeleteError("");
    try {
      await deleteProduct(productToDelete.id);
      toast.success("Product deleted");
      setProductToDelete(null);
      await loadInventory();
    } catch (err) {
      setDeleteError(err.message || "Could not delete product.");
    } finally {
      setDeletingProduct(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={store ? `${store.name} — Inventory` : "Store Inventory"}
        subtitle={
          store
            ? `${String(store.city || "").toLowerCase()} (${store.pinCode}) · ${data.totalItems} SKU${data.totalItems === 1 ? "" : "s"}`
            : undefined
        }
        backTo="/dashboard"
        backLabel="All stores"
        actions={
          <>
            <Link
              to={`/stores/${storeId}/reservations`}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] border border-[#E7E5E4] bg-white px-4 text-[14px] font-medium text-[#1C1917] hover:bg-[#F5F5F4] dark:border-[#44403C] dark:bg-[#1C1917] dark:text-[#F5F5F4] dark:hover:bg-[#292524]"
            >
              <ClipboardList className="h-4 w-4" aria-hidden="true" />
              <span>View reservations</span>
            </Link>
            <Button variant="primary" onClick={openCreateModal}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add product</span>
            </Button>
          </>
        }
      />

      <Card className="p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setAppliedCategory(categoryInput.trim().toLowerCase());
          }}
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
        >
          <div className="flex-1 sm:max-w-xs">
            <Field label="Filter by category" htmlFor="inventory-category">
              <Input
                id="inventory-category"
                maxLength={50}
                value={categoryInput}
                onChange={(e) => setCategoryInput(e.target.value)}
                placeholder="e.g. shoes, watches"
              />
            </Field>
          </div>
          <div className="flex items-center gap-2">
            <Button type="submit" variant="secondary">
              Filter
            </Button>
            {appliedCategory ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setCategoryInput("");
                  setAppliedCategory("");
                  setPage(1);
                }}
              >
                Clear
              </Button>
            ) : null}
          </div>
        </form>
      </Card>

      {loading ? <Skeleton count={4} variant="rows" /> : null}

      {!loading && loadError ? (
        <ErrorState
          title="Could not load inventory"
          message={loadError.message}
          code={loadError.code}
          onRetry={loadInventory}
        />
      ) : null}

      {!loading && !loadError && data.items.length === 0 ? (
        <EmptyState
          icon={Package}
          title="No products listed"
          description={
            appliedCategory
              ? `No products found in category "${appliedCategory}".`
              : "Add your first variant to start showing real-time stock to nearby shoppers."
          }
          actionLabel={appliedCategory ? "Show all products" : "Add product"}
          onAction={
            appliedCategory
              ? () => {
                  setCategoryInput("");
                  setAppliedCategory("");
                  setPage(1);
                }
              : openCreateModal
          }
        />
      ) : null}

      {!loading && !loadError && data.items.length > 0 ? (
        <>
          <div className="hidden lg:block stockspot-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-[#E7E5E4] bg-[#FAFAF7] text-[13px] font-semibold text-[#57534E] dark:border-[#44403C] dark:bg-[#292524] dark:text-[#A8A29E]">
                    <th className="px-4 py-3">Product</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Attributes</th>
                    <th className="px-4 py-3">Price</th>
                    <th className="px-4 py-3">Stock & adjust</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7E5E4] text-[14px] dark:divide-[#44403C]">
                  {data.items.map((product) => {
                    const attrEntries = Object.entries(product.attributes || {});
                    return (
                      <tr key={product.id} className="align-top">
                        <td className="px-4 py-3.5">
                          <div className="font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
                            {product.name}
                          </div>
                          <div className="text-[13px] text-[#57534E] dark:text-[#A8A29E]">
                            {product.brand}
                            {product.sku ? ` · SKU ${product.sku}` : ""}
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <Badge>{product.category}</Badge>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex flex-wrap gap-1 max-w-[220px]">
                            {attrEntries.length > 0 ? (
                              attrEntries.map(([k, v]) => (
                                <Badge key={k}>
                                  {k}: {v}
                                </Badge>
                              ))
                            ) : (
                              <span className="text-[#57534E] dark:text-[#A8A29E]">—</span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <PriceText value={product.price} />
                        </td>
                        <td className="px-4 py-3.5 space-y-2">
                          <StockBadge stock={product.stock} />
                          <StockAdjustControl
                            product={product}
                            onUpdated={handleProductStockUpdated}
                          />
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            <IconButton
                              label={`Edit ${product.name}`}
                              variant="outline"
                              onClick={() => openEditModal(product)}
                            >
                              <Pencil className="h-4 w-4" aria-hidden="true" />
                            </IconButton>
                            <IconButton
                              label={`Delete ${product.name}`}
                              variant="danger"
                              onClick={() => {
                                setDeleteError("");
                                setProductToDelete(product);
                              }}
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </IconButton>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:hidden">
            {data.items.map((product) => {
              const attrEntries = Object.entries(product.attributes || {});
              return (
                <Card key={product.id} className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-[13px] font-medium uppercase tracking-wide text-[#57534E] dark:text-[#A8A29E]">
                        {product.brand} · {product.category}
                      </p>
                      <h2 className="text-[17px] font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
                        {product.name}
                      </h2>
                      {product.sku ? (
                        <p className="text-[12px] text-[#57534E] dark:text-[#A8A29E]">SKU: {product.sku}</p>
                      ) : null}
                    </div>
                    <StockBadge stock={product.stock} />
                  </div>

                  {attrEntries.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {attrEntries.map(([k, v]) => (
                        <Badge key={k}>
                          {k}: {v}
                        </Badge>
                      ))}
                    </div>
                  ) : null}

                  <div className="border-t border-[#E7E5E4] pt-3 space-y-3 dark:border-[#44403C]">
                    <div className="flex items-center justify-between gap-2">
                      <PriceText value={product.price} className="text-[18px]" />
                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => openEditModal(product)}
                        >
                          Edit
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => {
                            setDeleteError("");
                            setProductToDelete(product);
                          }}
                        >
                          Delete
                        </Button>
                      </div>
                    </div>
                    <StockAdjustControl
                      product={product}
                      onUpdated={handleProductStockUpdated}
                    />
                  </div>
                </Card>
              );
            })}
          </div>

          {data.totalPages > 1 ? (
            <nav aria-label="Inventory pagination" className="flex items-center justify-between pt-2">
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
        open={dialogOpen}
        onClose={() => !savingProduct && setDialogOpen(false)}
        title={editingProduct ? "Edit product details" : "Add new product"}
        description={
          editingProduct
            ? "Update product metadata. Adjust stock using the inventory controls."
            : "Each variant (such as size or colour) is saved as its own product."
        }
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleSaveProduct} noValidate className="space-y-4">
          {formServerError ? (
            <div
              role="alert"
              className="rounded-[10px] border border-[#FECACA] bg-[#FEE2E2] px-3.5 py-2.5 text-[14px] font-medium text-[#B91C1C] dark:border-[#991B1B] dark:bg-[#450A0A] dark:text-[#FECACA]"
            >
              {formServerError}
            </div>
          ) : null}

          <Field label="Product name" htmlFor="prod-name" required error={fieldErrors.name}>
            <Input
              id="prod-name"
              data-autofocus
              maxLength={120}
              value={form.name}
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
              placeholder="e.g. Air Runner Pro"
            />
          </Field>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Brand" htmlFor="prod-brand" required error={fieldErrors.brand}>
              <Input
                id="prod-brand"
                maxLength={80}
                value={form.brand}
                onChange={(e) => setForm((prev) => ({ ...prev, brand: e.target.value }))}
                placeholder="e.g. Nike"
              />
            </Field>
            <Field label="Category" htmlFor="prod-category" required error={fieldErrors.category}>
              <Input
                id="prod-category"
                maxLength={50}
                value={form.category}
                onChange={(e) => setForm((prev) => ({ ...prev, category: e.target.value }))}
                placeholder="e.g. shoes, watches"
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="SKU" htmlFor="prod-sku" hint="Optional" error={fieldErrors.sku}>
              <Input
                id="prod-sku"
                maxLength={64}
                value={form.sku}
                onChange={(e) => setForm((prev) => ({ ...prev, sku: e.target.value }))}
                placeholder="NK-AR-09"
              />
            </Field>
            <Field label="Price (₹)" htmlFor="prod-price" required error={fieldErrors.price}>
              <Input
                id="prod-price"
                type="number"
                min="0"
                step="any"
                value={form.price}
                onChange={(e) => setForm((prev) => ({ ...prev, price: e.target.value }))}
              />
            </Field>
            {!editingProduct ? (
              <Field label="Initial stock" htmlFor="prod-stock" error={fieldErrors.stock}>
                <Input
                  id="prod-stock"
                  type="number"
                  min="0"
                  max="1000000"
                  step="1"
                  value={form.stock}
                  onChange={(e) => setForm((prev) => ({ ...prev, stock: e.target.value }))}
                />
              </Field>
            ) : null}
          </div>

          <div className="space-y-2 rounded-[10px] border border-[#E7E5E4] bg-[#FAFAF7] p-3 dark:border-[#44403C] dark:bg-[#292524]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-medium text-[#1C1917] dark:text-[#F5F5F4]">
                Variant attributes ({form.attributeRows.length}/20)
              </span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={form.attributeRows.length >= 20}
                onClick={handleAddAttrRow}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add attribute</span>
              </Button>
            </div>

            {form.attributeRows.map((row, index) => (
              <div key={index} className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <Field label={`Key ${index + 1}`} htmlFor={`prod-attr-key-${index}`}>
                    <Input
                      id={`prod-attr-key-${index}`}
                      maxLength={30}
                      value={row.key}
                      onChange={(e) => handleChangeAttrRow(index, "key", e.target.value)}
                      placeholder="size"
                    />
                  </Field>
                </div>
                <div className="flex-1">
                  <Field label={`Value ${index + 1}`} htmlFor={`prod-attr-val-${index}`}>
                    <Input
                      id={`prod-attr-val-${index}`}
                      maxLength={60}
                      value={row.value}
                      onChange={(e) => handleChangeAttrRow(index, "value", e.target.value)}
                      placeholder="UK 9"
                    />
                  </Field>
                </div>
                <IconButton
                  label={`Remove attribute row ${index + 1}`}
                  variant="danger"
                  onClick={() => handleRemoveAttrRow(index)}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </IconButton>
              </div>
            ))}

            {fieldErrors.attributes ? (
              <p role="alert" className="text-[13px] font-medium text-[#B91C1C] dark:text-[#FCA5A5]">
                {fieldErrors.attributes}
              </p>
            ) : null}
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <Button
              type="button"
              variant="secondary"
              disabled={savingProduct}
              onClick={() => setDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={savingProduct}>
              {savingProduct ? "Saving..." : editingProduct ? "Save changes" : "Add product"}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(productToDelete)}
        onClose={() => !deletingProduct && setProductToDelete(null)}
        title="Delete this product?"
        description={
          productToDelete
            ? `Delete "${productToDelete.name}". Active reservations must be settled first.`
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
              disabled={deletingProduct}
              onClick={() => setProductToDelete(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="dangerSolid"
              disabled={deletingProduct}
              onClick={handleConfirmDeleteProduct}
            >
              {deletingProduct ? "Deleting..." : "Delete product"}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
