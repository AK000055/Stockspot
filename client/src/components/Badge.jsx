// Compact pill badge for attribute chips and metadata labels.
export default function Badge({ children, tone = "neutral", className = "" }) {
  const tones = {
    neutral:
      "bg-[#F5F5F4] text-[#57534E] border border-[#E7E5E4] dark:bg-[#292524] dark:text-[#D6D3D1] dark:border-[#44403C]",
    accent:
      "bg-[#CCFBF1] text-[#115E59] border border-[#99F6E4] dark:bg-[#042F2E] dark:text-[#5EEAD4] dark:border-[#115E59]",
    danger:
      "bg-[#FEE2E2] text-[#B91C1C] border border-[#FECACA] dark:bg-[#450A0A] dark:text-[#FECACA] dark:border-[#991B1B]",
    in:
      "bg-[#DCFCE7] text-[#15803D] border border-[#BBF7D0] dark:bg-[#052E16] dark:text-[#86EFAC] dark:border-[#166534]",
    low:
      "bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A] dark:bg-[#451A03] dark:text-[#FDE68A] dark:border-[#92400E]",
  };

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-[999px] px-2.5 py-0.5 text-[13px] font-medium leading-tight ${tones[tone] || tones.neutral} ${className}`}
    >
      {children}
    </span>
  );
}
