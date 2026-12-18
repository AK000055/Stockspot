// Shared stock indicator combining threshold status text and StockSpot WCAG AA colours.
export function getStockStatus(stock) {
  const count = Number(stock);
  if (!Number.isFinite(count) || count <= 0) {
    return {
      tier: "out",
      label: "Out of stock",
      className: "bg-[#F5F5F4] text-[#57534E] border border-[#E7E5E4]",
    };
  }
  if (count <= 2) {
    return {
      tier: "low",
      label: `Only ${count} left`,
      className: "bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A]",
    };
  }
  return {
    tier: "in",
    label: `In stock (${count})`,
    className: "bg-[#DCFCE7] text-[#15803D] border border-[#BBF7D0]",
  };
}

export default function StockBadge({ stock, className = "" }) {
  const status = getStockStatus(stock);
  return (
    <span
      data-stock-tier={status.tier}
      className={`inline-flex items-center gap-1.5 rounded-[999px] px-2.5 py-0.5 text-[13px] font-medium leading-tight ${status.className} ${className}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      <span>{status.label}</span>
    </span>
  );
}
