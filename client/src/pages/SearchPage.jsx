// Shopper product search page with allowlisted filters, staggered result grid, and Reserve sheet.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import {
  Crosshair,
  ExternalLink,
  MapPin,
  PackageSearch,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { createReservation, getPublicProduct, searchProducts } from "../api/endpoints.js";
import { buildGoogleMapsDirectionsUrl } from "../lib/maps.js";
import {
  ATTRIBUTE_KEY_REGEX,
  DEFAULT_SEARCH_RADIUS_KM,
  SEARCH_RADIUS_OPTIONS,
} from "../lib/query.js";
import { useAuth } from "../context/AuthContext.jsx";
import Badge from "../components/Badge.jsx";
import BottomSheet from "../components/BottomSheet.jsx";
import Button from "../components/Button.jsx";
import Card from "../components/Card.jsx";
import EmptyState from "../components/EmptyState.jsx";
import ErrorState from "../components/ErrorState.jsx";
import Field from "../components/Field.jsx";
import Input from "../components/Input.jsx";
import PriceText from "../components/PriceText.jsx";
import Select from "../components/Select.jsx";
import Skeleton from "../components/Skeleton.jsx";
import Stepper from "../components/Stepper.jsx";
import StockBadge from "../components/StockBadge.jsx";
import VerificationBadge from "../components/VerificationBadge.jsx";

const PAGE_LIMIT = 20;

const INITIAL_FILTERS = {
  q: "",
  city: "",
  pinCode: "",
  mallName: "",
  category: "",
  brand: "",
  minPrice: "",
  maxPrice: "",
  attributes: [],
  inStockOnly: true,
  sort: "price_asc",
  page: 1,
};

function validateSearchDraft(draft) {
  if (draft.pinCode.trim() && !/^\d{6}$/.test(draft.pinCode.trim())) {
    return "PIN code must be a 6-digit number.";
  }
  const hasMin = draft.minPrice !== "";
  const hasMax = draft.maxPrice !== "";
  const minVal = hasMin ? Number(draft.minPrice) : null;
  const maxVal = hasMax ? Number(draft.maxPrice) : null;
  if (hasMin && (!Number.isFinite(minVal) || minVal < 0)) {
    return "Minimum price must be 0 or higher.";
  }
  if (hasMax && (!Number.isFinite(maxVal) || maxVal < 0)) {
    return "Maximum price must be 0 or higher.";
  }
  if (minVal !== null && maxVal !== null && minVal > maxVal) {
    return "Minimum price cannot be greater than maximum price.";
  }
  return "";
}

const CATEGORY_DISCOVERY_ITEMS = [
  { label: "All categories", value: "" },
  { label: "Shoes", value: "shoes" },
  { label: "Watches", value: "watches" },
  { label: "Clothing", value: "clothing" },
  { label: "Luggage", value: "luggage" },
];

export default function SearchPage() {
  const navigate = useNavigate();
  const { isAuthenticated, user } = useAuth();
  const isCustomer = isAuthenticated && user?.role === "customer";
  const shouldReduceMotion = useReducedMotion();

  const [draft, setDraft] = useState(INITIAL_FILTERS);
  const [applied, setApplied] = useState(INITIAL_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filterValidationError, setFilterValidationError] = useState("");

  const [attrKeyInput, setAttrKeyInput] = useState("");
  const [attrValueInput, setAttrValueInput] = useState("");
  const [attrInputError, setAttrInputError] = useState("");

  // Browser geolocation stays strictly in component React state (never stored in localStorage).
  const [userLocation, setUserLocation] = useState(null);
  const [radiusKm, setRadiusKm] = useState(DEFAULT_SEARCH_RADIUS_KM);
  const [locating, setLocating] = useState(false);
  const [locationNotice, setLocationNotice] = useState("");
  const [locationError, setLocationError] = useState("");

  const [results, setResults] = useState({
    items: [],
    page: 1,
    limit: PAGE_LIMIT,
    totalItems: 0,
    totalPages: 0,
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [reserveItem, setReserveItem] = useState(null);
  const [shopperName, setShopperName] = useState("");
  const [shopperPhone, setShopperPhone] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [reserveErrors, setReserveErrors] = useState({});
  const [reserveServerError, setReserveServerError] = useState("");
  const [submittingReserve, setSubmittingReserve] = useState(false);

  const hasLocation =
    userLocation !== null &&
    Number.isFinite(userLocation.lat) &&
    Number.isFinite(userLocation.lng);

  const runSearch = useCallback(async (queryFilters, coords = userLocation, activeRadius = radiusKm) => {
    setLoading(true);
    setLoadError(null);
    try {
      const payload = { ...queryFilters, limit: PAGE_LIMIT };
      if (coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lng)) {
        payload.lat = coords.lat;
        payload.lng = coords.lng;
        payload.radiusKm = activeRadius;
      } else if (payload.sort === "distance") {
        payload.sort = "price_asc";
      }

      const data = await searchProducts(payload);
      setResults({
        items: Array.isArray(data?.items) ? data.items : [],
        page: data?.page || queryFilters.page || 1,
        limit: data?.limit || PAGE_LIMIT,
        totalItems: data?.totalItems ?? 0,
        totalPages: data?.totalPages ?? 0,
      });
    } catch (err) {
      setLoadError(err);
    } finally {
      setLoading(false);
    }
  }, [userLocation, radiusKm]);

  useEffect(() => {
    runSearch(applied, userLocation, radiusKm);
  }, [applied, userLocation, radiusKm, runSearch]);

  function handleApplySearch(event) {
    if (event) event.preventDefault();
    const msg = validateSearchDraft(draft);
    if (msg) {
      setFilterValidationError(msg);
      return;
    }
    setFilterValidationError("");
    setApplied({ ...draft, page: 1 });
  }

  function handleResetFilters() {
    setDraft(INITIAL_FILTERS);
    setAttrKeyInput("");
    setAttrValueInput("");
    setAttrInputError("");
    setFilterValidationError("");
    setUserLocation(null);
    setRadiusKm(DEFAULT_SEARCH_RADIUS_KM);
    setLocationNotice("");
    setLocationError("");
    setApplied(INITIAL_FILTERS);
  }

  function handleUseLocation() {
    setLocationError("");
    setLocationNotice("");

    if (typeof navigator === "undefined" || !navigator.geolocation?.getCurrentPosition) {
      setLocationError("Location unavailable. Search by city or PIN code instead.");
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = Number(position?.coords?.latitude);
        const lng = Number(position?.coords?.longitude);
        setLocating(false);

        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
          setLocationError("Location unavailable. Search by city or PIN code instead.");
          return;
        }

        setUserLocation({ lat, lng });
        setRadiusKm(DEFAULT_SEARCH_RADIUS_KM);
        setLocationNotice("Location set for distance search.");
        setApplied((prev) => ({ ...prev, page: 1 }));
      },
      () => {
        setLocating(false);
        setLocationError("Location unavailable. Search by city or PIN code instead.");
      },
      { timeout: 10000 }
    );
  }

  function handleClearLocation() {
    const wasNearest = draft.sort === "distance" || applied.sort === "distance";
    setUserLocation(null);
    setRadiusKm(DEFAULT_SEARCH_RADIUS_KM);
    setLocationError("");

    if (wasNearest) {
      setLocationNotice("Location cleared — sorted by price low to high.");
      setDraft((prev) => ({ ...prev, sort: "price_asc", page: 1 }));
      setApplied((prev) => ({ ...prev, sort: "price_asc", page: 1 }));
    } else {
      setLocationNotice("");
      setApplied((prev) => ({ ...prev, page: 1 }));
    }
  }

  function handleAddAttribute() {
    const cleanKey = attrKeyInput.trim().toLowerCase();
    const cleanVal = attrValueInput.trim();
    if (!cleanKey || !ATTRIBUTE_KEY_REGEX.test(cleanKey)) {
      setAttrInputError("Key must be 1 to 30 lowercase letters, numbers, or underscores.");
      return;
    }
    if (!cleanVal || cleanVal.length > 60) {
      setAttrInputError("Value must be 1 to 60 characters.");
      return;
    }
    if (draft.attributes.length >= 10 && !draft.attributes.some((a) => a.key === cleanKey)) {
      setAttrInputError("At most 10 attribute filters can be added.");
      return;
    }

    const withoutDup = draft.attributes.filter((a) => a.key !== cleanKey);
    const nextAttrs = [...withoutDup, { key: cleanKey, value: cleanVal }];
    const nextDraft = { ...draft, attributes: nextAttrs, page: 1 };
    setDraft(nextDraft);
    setAttrKeyInput("");
    setAttrValueInput("");
    setAttrInputError("");

    const msg = validateSearchDraft(nextDraft);
    if (!msg) {
      setFilterValidationError("");
      setApplied(nextDraft);
    }
  }

  function handleRemoveAttribute(keyToRemove) {
    const nextAttrs = draft.attributes.filter((a) => a.key !== keyToRemove);
    const nextDraft = { ...draft, attributes: nextAttrs, page: 1 };
    setDraft(nextDraft);
    const msg = validateSearchDraft(nextDraft);
    if (!msg) {
      setFilterValidationError("");
      setApplied(nextDraft);
    }
  }

  function openReserveSheet(item) {
    setReserveItem(item);
    setShopperName(isCustomer && user?.name ? user.name : "");
    setShopperPhone("");
    setQuantity(1);
    setReserveErrors({});
    setReserveServerError("");
  }

  async function handleSubmitReserve(event) {
    event.preventDefault();
    if (!reserveItem) return;

    const nextErrors = {};
    const trimmedName = shopperName.trim();
    const trimmedPhone = shopperPhone.trim();
    const maxQty = Math.min(10, Math.max(0, Number(reserveItem.stock || 0)));
    const parsedQty = Number(quantity);

    if (trimmedName.length < 2 || trimmedName.length > 80) {
      nextErrors.shopperName = "Enter your full name (2 to 80 characters).";
    }
    if (!/^\d{10}$/.test(trimmedPhone)) {
      nextErrors.shopperPhone = "Enter a valid 10-digit mobile number.";
    }
    if (!Number.isInteger(parsedQty) || parsedQty < 1 || parsedQty > maxQty) {
      nextErrors.quantity =
        maxQty > 0
          ? `Choose a quantity between 1 and ${maxQty}.`
          : "This item is no longer in stock.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setReserveErrors(nextErrors);
      return;
    }

    setReserveErrors({});
    setReserveServerError("");
    setSubmittingReserve(true);

    try {
      const created = await createReservation({
        productId: reserveItem.id,
        shopperName: trimmedName,
        shopperPhone: trimmedPhone,
        quantity: parsedQty,
      });

      toast.success("Hold created for 30 minutes");
      setReserveItem(null);
      navigate(`/holds/${created.id}`);
    } catch (err) {
      if (err.status === 409) {
        let latestStock = null;
        try {
          const latestProduct = await getPublicProduct(reserveItem.id);
          if (typeof latestProduct?.stock === "number") {
            latestStock = latestProduct.stock;
          }
        } catch {
          latestStock = null;
        }

        if (latestStock !== null) {
          setReserveItem((prev) => (prev ? { ...prev, stock: latestStock } : prev));
          setQuantity((prevQty) =>
            latestStock > 0 ? Math.min(Number(prevQty) || 1, Math.min(10, latestStock)) : 1
          );
          setReserveServerError(
            latestStock > 0
              ? `Only ${latestStock} left in stock right now.`
              : "Only 0 left — this item just went out of stock."
          );
        } else {
          setReserveServerError(err.message || "Only 0 left for this quantity.");
        }
        runSearch(applied);
      } else if (err.details?.length) {
        const mapped = {};
        for (const detail of err.details) {
          if (detail.field) mapped[detail.field] = detail.message;
        }
        setReserveErrors(mapped);
        setReserveServerError(err.message || "Check your reservation details.");
      } else {
        setReserveServerError(err.message || "Could not create reservation.");
      }
    } finally {
      setSubmittingReserve(false);
    }
  }

  const activeChipCount = useMemo(() => {
    let count = applied.attributes.length;
    for (const key of ["city", "pinCode", "mallName", "category", "brand", "minPrice", "maxPrice"]) {
      if (String(applied[key] || "").trim()) count += 1;
    }
    if (!applied.inStockOnly) count += 1;
    return count;
  }, [applied]);

  const discoveredStores = useMemo(() => {
    const byId = new Map();
    for (const item of results.items || []) {
      if (!item?.store?.id || byId.has(item.store.id)) continue;
      byId.set(item.store.id, {
        ...item.store,
        distanceKm:
          typeof item.distanceKm === "number" && Number.isFinite(item.distanceKm)
            ? item.distanceKm
            : undefined,
      });
    }
    return [...byId.values()].slice(0, 6);
  }, [results.items]);

  const pageNumbers = useMemo(() => {
    const total = results.totalPages || 0;
    const current = results.page || 1;
    if (total <= 1) return [];
    const pages = [];
    const start = Math.max(1, current - 2);
    const end = Math.min(total, start + 4);
    for (let p = start; p <= end; p += 1) {
      pages.push(p);
    }
    return pages;
  }, [results.page, results.totalPages]);

  return (
    <div className="space-y-6">
      <section className="hero-ambient-bg relative overflow-hidden rounded-[18px] border border-[#E7E5E4] p-6 sm:p-8 shadow-xs dark:border-[#44403C]">
        <div className="max-w-2xl space-y-2.5">
          <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[#0F766E] dark:text-[#5EEAD4]">
            Live retail stock nearby
          </p>
          <h1 className="text-[28px] sm:text-[38px] font-bold leading-tight tracking-tight text-[#1C1917] dark:text-[#F5F5F4]">
            Find nearby store stock right now
          </h1>
          <p className="text-[15px] leading-relaxed text-[#57534E] dark:text-[#D6D3D1]">
            Search real-time local inventory across shoes, watches, clothing, luggage, and more.
            Hold what is on the shelf for 30 minutes—free and ready for pickup.
          </p>
          <div
            role="group"
            aria-label="Category discovery"
            className="flex flex-wrap gap-2 pt-2"
          >
            {CATEGORY_DISCOVERY_ITEMS.map((cat) => {
              const selected = (applied.category || "").toLowerCase() === cat.value;
              return (
                <button
                  key={cat.label}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    const nextDraft = { ...draft, category: cat.value, page: 1 };
                    setDraft(nextDraft);
                    setFilterValidationError("");
                    setApplied(nextDraft);
                  }}
                  className={`min-h-[38px] rounded-[999px] px-3.5 text-[13px] font-medium transition-colors cursor-pointer ${
                    selected
                      ? "bg-[#0F766E] text-white shadow-xs"
                      : "border border-[#E7E5E4] bg-white/90 text-[#1C1917] hover:bg-white dark:border-[#44403C] dark:bg-[#1C1917]/90 dark:text-[#F5F5F4] dark:hover:bg-[#292524]"
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <section
        aria-label="Search and filter products"
        className="sticky top-16 z-20 rounded-[14px] border border-[#E7E5E4] bg-white/95 p-4 shadow-sm backdrop-blur-md dark:border-[#44403C] dark:bg-[#1C1917]/95"
      >
        <form onSubmit={handleApplySearch} className="space-y-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
            <div className="flex-1">
              <label htmlFor="search-q" className="sr-only">
                Search products or brands
              </label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57534E] dark:text-[#A8A29E]"
                  aria-hidden="true"
                />
                <Input
                  id="search-q"
                  value={draft.q}
                  maxLength={100}
                  onChange={(e) => setDraft((prev) => ({ ...prev, q: e.target.value }))}
                  placeholder="Search product or brand (e.g. Nike, Casio, Samsonite)"
                  className="pl-10"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:flex lg:items-center">
              <div className="sm:w-52">
                <label htmlFor="search-sort" className="sr-only">
                  Sort order
                </label>
                <Select
                  id="search-sort"
                  value={draft.sort}
                  onChange={(e) => {
                    const nextSort = e.target.value;
                    const nextDraft = { ...draft, sort: nextSort, page: 1 };
                    setDraft(nextDraft);
                    if (!validateSearchDraft(nextDraft)) {
                      setFilterValidationError("");
                      setApplied(nextDraft);
                    }
                  }}
                >
                  <option value="price_asc">Price low to high</option>
                  <option value="price_desc">Price high to low</option>
                  <option value="stock_desc">Most stock</option>
                  <option value="newest">Newest</option>
                  <option value="distance" disabled={!hasLocation}>
                    Nearest to me
                  </option>
                </Select>
              </div>

              <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-[10px] border border-[#E7E5E4] bg-white px-3.5 text-[14px] font-medium text-[#1C1917] hover:bg-[#F5F5F4] dark:border-[#44403C] dark:bg-[#1C1917] dark:text-[#F5F5F4] dark:hover:bg-[#292524]">
                <input
                  type="checkbox"
                  checked={draft.inStockOnly}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    const nextDraft = { ...draft, inStockOnly: checked, page: 1 };
                    setDraft(nextDraft);
                    if (!validateSearchDraft(nextDraft)) {
                      setFilterValidationError("");
                      setApplied(nextDraft);
                    }
                  }}
                  className="h-4 w-4 accent-[#0F766E]"
                />
                <span>In stock only</span>
              </label>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  aria-expanded={filtersOpen}
                  onClick={() => setFiltersOpen((prev) => !prev)}
                  className="flex-1 lg:flex-none"
                >
                  <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                  <span>Filters{activeChipCount > 0 ? ` (${activeChipCount})` : ""}</span>
                </Button>
                <Button type="submit" variant="primary">
                  Search
                </Button>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2.5 border-t border-[#E7E5E4] pt-3 sm:flex-row sm:items-start sm:justify-between dark:border-[#44403C]">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={locating}
                  onClick={handleUseLocation}
                >
                  <Crosshair className="h-4 w-4 text-[#0F766E] dark:text-[#5EEAD4]" aria-hidden="true" />
                  <span>{locating ? "Locating..." : "Use my location"}</span>
                </Button>

                {hasLocation ? (
                  <Button type="button" variant="ghost" size="sm" onClick={handleClearLocation}>
                    Clear location
                  </Button>
                ) : null}
              </div>
              <p className="text-[12px] text-[#57534E] dark:text-[#A8A29E]">
                Your location is used only in this browser to sort results.
              </p>
              {locationError ? (
                <p role="alert" className="text-[13px] font-medium text-[#92400E] dark:text-[#FDE68A]">
                  {locationError}
                </p>
              ) : null}
              {locationNotice ? (
                <p aria-live="polite" className="text-[13px] font-medium text-[#0F766E] dark:text-[#5EEAD4]">
                  {locationNotice}
                </p>
              ) : null}
            </div>

            <div className="flex items-center gap-2 sm:shrink-0">
              <label
                htmlFor="search-radius"
                className="text-[13px] font-medium text-[#57534E] whitespace-nowrap dark:text-[#A8A29E]"
              >
                Radius
              </label>
              <Select
                id="search-radius"
                aria-label="Search radius"
                value={radiusKm}
                disabled={!hasLocation}
                onChange={(e) => {
                  setRadiusKm(Number(e.target.value));
                  setApplied((prev) => ({ ...prev, page: 1 }));
                }}
                className="w-32"
              >
                {SEARCH_RADIUS_OPTIONS.map((km) => (
                  <option key={km} value={km}>
                    {km} km
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {filtersOpen ? (
            <div className="space-y-4 border-t border-[#E7E5E4] pt-4 dark:border-[#44403C]">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="City" htmlFor="filter-city">
                  <Input
                    id="filter-city"
                    maxLength={60}
                    placeholder="e.g. bengaluru"
                    value={draft.city}
                    onChange={(e) => setDraft((prev) => ({ ...prev, city: e.target.value }))}
                  />
                </Field>

                <Field label="PIN code" htmlFor="filter-pin">
                  <Input
                    id="filter-pin"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="e.g. 560001"
                    value={draft.pinCode}
                    onChange={(e) => setDraft((prev) => ({ ...prev, pinCode: e.target.value }))}
                  />
                </Field>

                <Field label="Mall name" htmlFor="filter-mall">
                  <Input
                    id="filter-mall"
                    maxLength={100}
                    placeholder="e.g. Orion Mall"
                    value={draft.mallName}
                    onChange={(e) => setDraft((prev) => ({ ...prev, mallName: e.target.value }))}
                  />
                </Field>

                <Field label="Category" htmlFor="filter-category">
                  <Input
                    id="filter-category"
                    maxLength={50}
                    placeholder="e.g. shoes, watches"
                    value={draft.category}
                    onChange={(e) => setDraft((prev) => ({ ...prev, category: e.target.value }))}
                  />
                </Field>

                <Field label="Brand" htmlFor="filter-brand">
                  <Input
                    id="filter-brand"
                    maxLength={80}
                    placeholder="e.g. Nike"
                    value={draft.brand}
                    onChange={(e) => setDraft((prev) => ({ ...prev, brand: e.target.value }))}
                  />
                </Field>

                <Field label="Min price (₹)" htmlFor="filter-min-price">
                  <Input
                    id="filter-min-price"
                    type="number"
                    min="0"
                    placeholder="0"
                    value={draft.minPrice}
                    onChange={(e) => setDraft((prev) => ({ ...prev, minPrice: e.target.value }))}
                  />
                </Field>

                <Field label="Max price (₹)" htmlFor="filter-max-price">
                  <Input
                    id="filter-max-price"
                    type="number"
                    min="0"
                    placeholder="Any"
                    value={draft.maxPrice}
                    onChange={(e) => setDraft((prev) => ({ ...prev, maxPrice: e.target.value }))}
                  />
                </Field>
              </div>

              <div className="rounded-[10px] border border-[#E7E5E4] bg-[#FAFAF7] p-3 dark:border-[#44403C] dark:bg-[#0C0A09]">
                <p className="mb-2 text-[13px] font-medium text-[#1C1917] dark:text-[#F5F5F4]">
                  Variant attribute filter (optional, max 10)
                </p>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                  <div className="flex-1">
                    <Field label="Attribute key" htmlFor="attr-key-input">
                      <Input
                        id="attr-key-input"
                        maxLength={30}
                        placeholder="e.g. size, color, strap"
                        value={attrKeyInput}
                        onChange={(e) => setAttrKeyInput(e.target.value)}
                      />
                    </Field>
                  </div>
                  <div className="flex-1">
                    <Field label="Attribute value" htmlFor="attr-value-input">
                      <Input
                        id="attr-value-input"
                        maxLength={60}
                        placeholder="e.g. UK 9, resin"
                        value={attrValueInput}
                        onChange={(e) => setAttrValueInput(e.target.value)}
                      />
                    </Field>
                  </div>
                  <Button type="button" variant="secondary" onClick={handleAddAttribute}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Add attribute</span>
                  </Button>
                </div>
                {attrInputError ? (
                  <p role="alert" className="mt-2 text-[13px] text-[#B91C1C] dark:text-[#FCA5A5]">
                    {attrInputError}
                  </p>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <Button type="button" variant="ghost" size="sm" onClick={handleResetFilters}>
                  Reset all filters
                </Button>
                <Button type="submit" variant="primary" size="sm">
                  Apply filters
                </Button>
              </div>
            </div>
          ) : null}

          {draft.attributes.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {draft.attributes.map((attr) => (
                <span
                  key={attr.key}
                  className="inline-flex items-center gap-1.5 rounded-[999px] border border-[#99F6E4] bg-[#CCFBF1] pl-3 pr-1 py-0.5 text-[13px] font-medium text-[#115E59] dark:border-[#115E59] dark:bg-[#042F2E] dark:text-[#5EEAD4]"
                >
                  <span>
                    {attr.key}: {attr.value}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove attribute ${attr.key}`}
                    onClick={() => handleRemoveAttribute(attr.key)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full hover:bg-[#99F6E4]/60 cursor-pointer dark:hover:bg-[#115E59]/60"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}

          {filterValidationError ? (
            <p role="alert" className="text-[13px] font-medium text-[#B91C1C] dark:text-[#FCA5A5]">
              {filterValidationError}
            </p>
          ) : null}
        </form>
      </section>

      {!loading && !loadError ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[14px] text-[#57534E] dark:text-[#A8A29E]">
          <span>
            {results.totalItems} {results.totalItems === 1 ? "product" : "products"} found
          </span>
          {activeChipCount > 0 || applied.q || hasLocation ? (
            <button
              type="button"
              onClick={handleResetFilters}
              className="min-h-[44px] px-2 font-medium text-[#0F766E] hover:underline cursor-pointer dark:text-[#5EEAD4]"
            >
              Clear filters
            </button>
          ) : null}
        </div>
      ) : null}

      {loading ? <Skeleton count={6} variant="card" /> : null}

      {!loading && loadError ? (
        <ErrorState
          title="Could not search local inventory"
          message={loadError.message}
          code={loadError.code}
          onRetry={() => runSearch(applied)}
        />
      ) : null}

      {!loading && !loadError && results.items.length === 0 ? (
        <EmptyState
          icon={PackageSearch}
          title="Nothing found"
          description="No products match these filters. Try widening your location or removing a filter."
          actionLabel="Clear filters"
          onAction={handleResetFilters}
        />
      ) : null}

      {!loading && !loadError && discoveredStores.length > 0 ? (
        <section aria-label="Participating nearby stores" className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[14px] font-semibold uppercase tracking-wide text-[#57534E] dark:text-[#A8A29E]">
              Stores with matching stock
            </h2>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-1">
            {discoveredStores.map((store) => (
              <div
                key={store.id}
                className="min-w-[230px] max-w-[280px] shrink-0 rounded-[12px] border border-[#E7E5E4] bg-white p-3 text-[13px] shadow-2xs dark:border-[#44403C] dark:bg-[#1C1917]"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold text-[#1C1917] truncate dark:text-[#F5F5F4]">
                    {store.name}
                  </p>
                  {typeof store.distanceKm === "number" ? (
                    <span className="shrink-0 text-[12px] font-medium text-[#0F766E] dark:text-[#5EEAD4]">
                      {store.distanceKm.toFixed(1)} km
                    </span>
                  ) : null}
                </div>
                <p className="mt-0.5 text-[12px] text-[#57534E] truncate dark:text-[#A8A29E]">
                  {store.address} · {store.city} ({store.pinCode})
                </p>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const nextDraft = {
                        ...draft,
                        city: store.city || "",
                        pinCode: store.pinCode || "",
                        page: 1,
                      };
                      setDraft(nextDraft);
                      setApplied(nextDraft);
                    }}
                    className="text-[12px] font-medium text-[#1C1917] hover:text-[#0F766E] cursor-pointer dark:text-[#D6D3D1] dark:hover:text-[#5EEAD4]"
                  >
                    Filter this area
                  </button>
                  <a
                    href={buildGoogleMapsDirectionsUrl(store, userLocation)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[12px] font-medium text-[#0F766E] hover:underline dark:text-[#5EEAD4]"
                  >
                    Directions
                  </a>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {!loading && !loadError && results.items.length > 0 ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {results.items.map((item, index) => {
              const attrPairs = Object.entries(item.attributes || {});
              const shouldAnimateCard = !shouldReduceMotion && index < 8;
              return (
                <motion.div
                  key={item.id}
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
                        <div className="min-w-0">
                          <p className="text-[13px] font-medium uppercase tracking-wide text-[#57534E] dark:text-[#A8A29E]">
                            {item.brand} · {item.category}
                          </p>
                          <h2 className="mt-0.5 text-[17px] font-semibold leading-snug text-[#1C1917] dark:text-[#F5F5F4]">
                            {item.name}
                          </h2>
                        </div>
                        <StockBadge stock={item.stock} className="shrink-0" />
                      </div>

                      {attrPairs.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {attrPairs.map(([key, val]) => (
                            <Badge key={key}>
                              {key}: {val}
                            </Badge>
                          ))}
                        </div>
                      ) : null}
                    </div>

                    <div className="space-y-3 border-t border-[#E7E5E4] pt-3 dark:border-[#44403C]">
                      <div className="flex items-center justify-between gap-2">
                        <PriceText value={item.price} className="text-[20px]" />
                        {typeof item.distanceKm === "number" && Number.isFinite(item.distanceKm) ? (
                          <span className="rounded-[999px] border border-[#99F6E4] bg-[#CCFBF1]/70 px-2.5 py-0.5 text-[12px] font-medium text-[#115E59] dark:border-[#115E59] dark:bg-[#042F2E] dark:text-[#5EEAD4]">
                            {item.distanceKm.toFixed(1)} km away
                          </span>
                        ) : null}
                      </div>

                      {item.store ? (
                        <div className="space-y-2 text-[13px] text-[#57534E] dark:text-[#A8A29E]">
                          <div className="flex items-start gap-2">
                            <MapPin
                              className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E] dark:text-[#5EEAD4]"
                              aria-hidden="true"
                            />
                            <div className="min-w-0 space-y-1">
                              <p>
                                <strong className="font-medium text-[#1C1917] dark:text-[#F5F5F4]">
                                  {item.store.name}
                                </strong>
                                {" · "}
                                {item.store.mallName
                                  ? `${item.store.mallName}, ${item.store.city} (${item.store.pinCode})`
                                  : `${item.store.city} (${item.store.pinCode})`}
                              </p>
                              <VerificationBadge
                                status={item.store.verificationStatus}
                                audience="shopper"
                              />
                            </div>
                          </div>
                        </div>
                      ) : null}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={Number(item.stock) <= 0}
                          onClick={() => openReserveSheet(item)}
                          className="flex-1"
                        >
                          {Number(item.stock) > 0 ? "Reserve" : "Out of stock"}
                        </Button>
                        {item.store ? (
                          <a
                            href={buildGoogleMapsDirectionsUrl(item.store, userLocation)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] border border-[#E7E5E4] bg-white px-3 text-[13px] font-medium text-[#1C1917] hover:bg-[#F5F5F4] dark:border-[#44403C] dark:bg-[#292524] dark:text-[#F5F5F4] dark:hover:bg-[#3F3A36]"
                          >
                            <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Open in Google Maps</span>
                          </a>
                        ) : null}
                      </div>
                    </div>
                  </Card>
                </motion.div>
              );
            })}
          </div>

          {results.totalPages > 1 ? (
            <nav
              aria-label="Search pagination"
              className="flex flex-wrap items-center justify-between gap-3 pt-2"
            >
              <Button
                variant="secondary"
                size="sm"
                disabled={results.page <= 1}
                onClick={() => setApplied((prev) => ({ ...prev, page: Math.max(1, prev.page - 1) }))}
              >
                Previous
              </Button>

              <div className="flex flex-wrap items-center gap-1.5">
                {pageNumbers.map((pageNum) => (
                  <button
                    key={pageNum}
                    type="button"
                    aria-current={pageNum === results.page ? "page" : undefined}
                    onClick={() => setApplied((prev) => ({ ...prev, page: pageNum }))}
                      className={`min-h-[44px] min-w-[44px] rounded-[10px] px-3 text-[14px] font-medium cursor-pointer ${
                      pageNum === results.page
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
                disabled={results.page >= results.totalPages}
                onClick={() =>
                  setApplied((prev) => ({
                    ...prev,
                    page: Math.min(results.totalPages, prev.page + 1),
                  }))
                }
              >
                Next
              </Button>
            </nav>
          ) : null}
        </>
      ) : null}

      <BottomSheet
        open={Boolean(reserveItem)}
        onClose={() => !submittingReserve && setReserveItem(null)}
        title={reserveItem ? `Reserve ${reserveItem.name}` : "Reserve item"}
        description="Free 30-minute store pickup hold. Pay when you collect in store."
      >
        {reserveItem ? (
          !isCustomer ? (
            <div className="space-y-4">
              <div className="rounded-[10px] border border-[#E7E5E4] bg-[#FAFAF7] p-3.5 space-y-1.5 dark:border-[#44403C] dark:bg-[#0C0A09]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[14px] font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
                    {reserveItem.brand} · {reserveItem.name}
                  </span>
                  <PriceText value={reserveItem.price} />
                </div>
                <div className="flex items-center justify-between gap-2 text-[13px] text-[#57534E] dark:text-[#A8A29E]">
                  <span>{reserveItem.store?.name}</span>
                  <StockBadge stock={reserveItem.stock} />
                </div>
              </div>

              <div className="rounded-[10px] border border-[#E7E5E4] bg-white p-4 space-y-2 dark:border-[#44403C] dark:bg-[#1C1917]">
                <h3 className="text-[15px] font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
                  {isAuthenticated ? "Customer account required" : "Sign in to reserve this item"}
                </h3>
                <p className="text-[14px] text-[#57534E] dark:text-[#A8A29E]">
                  {isAuthenticated
                    ? "Pickup reservations require a customer account. Sign in with a customer account to reserve stock."
                    : "Shopper reservations require a customer account so your holds stay linked to your reservation history."}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                <Button type="button" variant="secondary" onClick={() => setReserveItem(null)}>
                  Close
                </Button>
                <Link
                  to="/register"
                  onClick={() => setReserveItem(null)}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-[10px] border border-[#E7E5E4] bg-white px-4 text-[14px] font-medium text-[#1C1917] hover:bg-[#F5F5F4] dark:border-[#44403C] dark:bg-[#292524] dark:text-[#F5F5F4] dark:hover:bg-[#3F3A36]"
                >
                  Create account
                </Link>
                <Link
                  to="/login"
                  onClick={() => setReserveItem(null)}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-[10px] bg-[#0F766E] px-4 text-[14px] font-medium text-white hover:bg-[#0D5D57]"
                >
                  Customer sign-in
                </Link>
              </div>
            </div>
          ) : (
          <form onSubmit={handleSubmitReserve} noValidate className="space-y-4">
            <div className="rounded-[10px] border border-[#E7E5E4] bg-[#FAFAF7] p-3.5 space-y-1.5 dark:border-[#44403C] dark:bg-[#0C0A09]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[14px] font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
                  {reserveItem.brand} · {reserveItem.name}
                </span>
                <PriceText value={reserveItem.price} />
              </div>
              <div className="flex items-center justify-between gap-2 text-[13px] text-[#57534E] dark:text-[#A8A29E]">
                <span>{reserveItem.store?.name}</span>
                <StockBadge stock={reserveItem.stock} />
              </div>
            </div>

            {reserveServerError ? (
              <div
                role="alert"
                className="rounded-[10px] border border-[#FECACA] bg-[#FEE2E2] px-3.5 py-2.5 text-[14px] font-medium text-[#B91C1C] dark:border-[#991B1B] dark:bg-[#450A0A] dark:text-[#FECACA]"
              >
                {reserveServerError}
              </div>
            ) : null}

            <Field label="Your name" htmlFor="reserve-name" required error={reserveErrors.shopperName}>
              <Input
                id="reserve-name"
                data-autofocus
                maxLength={80}
                value={shopperName}
                onChange={(e) => setShopperName(e.target.value)}
                placeholder="e.g. Aarav Mehta"
              />
            </Field>

            <Field
              label="Phone number"
              htmlFor="reserve-phone"
              required
              hint="10-digit mobile number for store pickup check-in"
              error={reserveErrors.shopperPhone}
            >
              <Input
                id="reserve-phone"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={shopperPhone}
                onChange={(e) => setShopperPhone(e.target.value)}
                placeholder="9876543210"
              />
            </Field>

            <Field label="Quantity" htmlFor="reserve-quantity" required error={reserveErrors.quantity}>
              <Stepper
                id="reserve-quantity"
                label="Reservation quantity"
                value={quantity}
                min={1}
                max={Math.max(1, Math.min(10, Number(reserveItem.stock || 1)))}
                onChange={setQuantity}
              />
            </Field>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <Button
                type="button"
                variant="secondary"
                disabled={submittingReserve}
                onClick={() => setReserveItem(null)}
              >
                Close
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={submittingReserve || Number(reserveItem.stock) <= 0}
              >
                {submittingReserve ? "Reserving..." : "Confirm 30-min hold"}
              </Button>
            </div>
          </form>
          )
        ) : null}
      </BottomSheet>
    </div>
  );
}
