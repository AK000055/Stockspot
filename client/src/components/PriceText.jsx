// Indian Rupee price display component using tabular numerals and shared INR formatting.
import { formatCurrency } from "../lib/format.js";

export default function PriceText({ value, className = "" }) {
  return (
    <span className={`font-semibold tabular-nums text-[#1C1917] ${className}`}>
      {formatCurrency(value)}
    </span>
  );
}
