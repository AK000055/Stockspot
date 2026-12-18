// Compact pill badge for attribute chips and metadata labels.
export default function Badge({ children, tone = "neutral", className = "" }) {
  const tones = {
    neutral: "bg-[#F5F5F4] text-[#57534E] border border-[#E7E5E4]",
    accent: "bg-[#CCFBF1] text-[#115E59] border border-[#99F6E4]",
    danger: "bg-[#FEE2E2] text-[#B91C1C] border border-[#FECACA]",
    in: "bg-[#DCFCE7] text-[#15803D] border border-[#BBF7D0]",
    low: "bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A]",
  };

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-[999px] px-2.5 py-0.5 text-[13px] font-medium leading-tight ${tones[tone] || tones.neutral} ${className}`}
    >
      {children}
    </span>
  );
}
