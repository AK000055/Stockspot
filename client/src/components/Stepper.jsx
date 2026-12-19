// Bounded integer stepper with 44px touch targets for pickup quantity selection.
import { Minus, Plus } from "lucide-react";

export default function Stepper({
  value,
  onChange,
  min = 1,
  max = 10,
  label = "Quantity",
  id,
  disabled = false,
}) {
  const numericValue = Number.isFinite(Number(value)) ? Number(value) : min;
  const canDecrement = !disabled && numericValue > min;
  const canIncrement = !disabled && numericValue < max;

  return (
    <div className="inline-flex items-center rounded-[10px] border border-[#E7E5E4] bg-white dark:border-[#44403C] dark:bg-[#1C1917]">
      <button
        type="button"
        aria-label={`Decrease ${label}`}
        disabled={!canDecrement}
        onClick={() => canDecrement && onChange(numericValue - 1)}
        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-l-[10px] text-[#1C1917] hover:bg-[#F5F5F4] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer dark:text-[#F5F5F4] dark:hover:bg-[#292524]"
      >
        <Minus className="h-4 w-4" aria-hidden="true" />
      </button>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => {
          const next = e.target.value === "" ? "" : Number(e.target.value);
          onChange(next);
        }}
        className="w-14 min-h-[44px] border-x border-[#E7E5E4] bg-transparent text-center text-[15px] font-semibold tabular-nums text-[#1C1917] [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none dark:border-[#44403C] dark:text-[#F5F5F4]"
      />
      <button
        type="button"
        aria-label={`Increase ${label}`}
        disabled={!canIncrement}
        onClick={() => canIncrement && onChange(numericValue + 1)}
        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-r-[10px] text-[#1C1917] hover:bg-[#F5F5F4] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer dark:text-[#F5F5F4] dark:hover:bg-[#292524]"
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
