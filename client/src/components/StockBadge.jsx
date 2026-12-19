// Shared stock indicator combining threshold status text, StockSpot colours, and 150ms number tween.
import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";

export function getStockStatus(stock) {
  const count = Number(stock);
  if (!Number.isFinite(count) || count <= 0) {
    return {
      tier: "out",
      label: "Out of stock",
      className:
        "bg-[#F5F5F4] text-[#57534E] border border-[#E7E5E4] dark:bg-[#292524] dark:text-[#D6D3D1] dark:border-[#44403C]",
    };
  }
  if (count <= 2) {
    return {
      tier: "low",
      label: `Only ${count} left`,
      className:
        "bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A] dark:bg-[#451A03] dark:text-[#FDE68A] dark:border-[#92400E]",
    };
  }
  return {
    tier: "in",
    label: `In stock (${count})`,
    className:
      "bg-[#DCFCE7] text-[#15803D] border border-[#BBF7D0] dark:bg-[#052E16] dark:text-[#86EFAC] dark:border-[#166534]",
  };
}

export default function StockBadge({ stock, className = "" }) {
  const shouldReduceMotion = useReducedMotion();
  const target = Number.isFinite(Number(stock)) ? Number(stock) : 0;
  const [displayCount, setDisplayCount] = useState(target);
  const previousRef = useRef(target);

  useEffect(() => {
    const startVal = previousRef.current;
    if (startVal === target) {
      return undefined;
    }
    previousRef.current = target;

    if (shouldReduceMotion || typeof window === "undefined") {
      setDisplayCount(target);
      return undefined;
    }

    const duration = 150;
    const startTime = performance.now();
    let frameId = 0;

    const tick = () => {
      const elapsed = performance.now() - startTime;
      const progress = Math.min(1, Math.max(0, elapsed / duration));
      const interpolated = Math.round(startVal + (target - startVal) * progress);
      setDisplayCount(interpolated);
      if (progress < 1) {
        frameId = window.requestAnimationFrame(tick);
      }
    };

    frameId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frameId);
  }, [target, shouldReduceMotion]);

  const status = getStockStatus(displayCount);

  return (
    <motion.span
      key={status.tier}
      data-stock-tier={status.tier}
      initial={shouldReduceMotion ? false : { opacity: 0.75, scale: 0.96 }}
      animate={shouldReduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1 }}
      transition={{ duration: shouldReduceMotion ? 0 : 0.15, ease: "easeOut" }}
      className={`inline-flex items-center gap-1.5 rounded-[999px] px-2.5 py-0.5 text-[13px] font-medium leading-tight tabular-nums ${status.className} ${className}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      <span>{status.label}</span>
    </motion.span>
  );
}
