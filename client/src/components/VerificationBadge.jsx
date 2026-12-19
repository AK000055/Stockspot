// Shared store verification status pill meeting WCAG AA contrast in light and dark themes.
import { AlertTriangle, Ban, Clock, ShieldCheck, ShieldOff } from "lucide-react";

const ADMIN_MAP = {
  verified: {
    label: "Verified",
    icon: ShieldCheck,
    className:
      "bg-[#CCFBF1] text-[#115E59] border border-[#99F6E4] dark:bg-[#042F2E] dark:text-[#5EEAD4] dark:border-[#115E59]",
  },
  pending: {
    label: "Pending review",
    icon: Clock,
    className:
      "bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A] dark:bg-[#451A03] dark:text-[#FDE68A] dark:border-[#92400E]",
  },
  rejected: {
    label: "Rejected",
    icon: AlertTriangle,
    className:
      "bg-[#FEE2E2] text-[#B91C1C] border border-[#FECACA] dark:bg-[#450A0A] dark:text-[#FECACA] dark:border-[#991B1B]",
  },
  suspended: {
    label: "Suspended",
    icon: Ban,
    className:
      "bg-[#FEE2E2] text-[#991B1B] border border-[#FCA5A5] dark:bg-[#450A0A] dark:text-[#FECACA] dark:border-[#B91C1C]",
  },
  unverified: {
    label: "Not verified",
    icon: ShieldOff,
    className:
      "bg-[#F5F5F4] text-[#57534E] border border-[#E7E5E4] dark:bg-[#292524] dark:text-[#D6D3D1] dark:border-[#44403C]",
  },
};

export function getVerificationMeta(status, audience = "shopper") {
  const normalized = typeof status === "string" ? status : "unverified";
  if (audience === "admin") {
    return ADMIN_MAP[normalized] || ADMIN_MAP.unverified;
  }

  if (normalized === "verified") {
    return ADMIN_MAP.verified;
  }

  return {
    label: "Not verified yet",
    icon: ShieldOff,
    className: ADMIN_MAP.unverified.className,
  };
}

export default function VerificationBadge({ status, audience = "shopper", className = "" }) {
  const meta = getVerificationMeta(status, audience);
  const Icon = meta.icon;

  return (
    <span
      data-verification-status={status || "unverified"}
      className={`inline-flex items-center gap-1.5 rounded-[999px] px-2.5 py-0.5 text-[12px] font-medium leading-tight ${meta.className} ${className}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}
