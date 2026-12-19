// Primary, secondary, ghost, and destructive action button with press feedback and accessible tap target.
import { motion, useReducedMotion } from "framer-motion";

export default function Button({
  children,
  variant = "primary",
  size = "md",
  type = "button",
  className = "",
  disabled = false,
  ...props
}) {
  const shouldReduceMotion = useReducedMotion();

  const variants = {
    primary:
      "bg-[#0F766E] text-white hover:bg-[#0D5D57] border border-transparent shadow-xs",
    secondary:
      "bg-[#FFFFFF] text-[#1C1917] hover:bg-[#F5F5F4] border border-[#E7E5E4] dark:bg-[#292524] dark:text-[#F5F5F4] dark:hover:bg-[#3F3A36] dark:border-[#44403C]",
    ghost:
      "bg-transparent text-[#1C1917] hover:bg-[#F5F5F4] border border-transparent dark:text-[#F5F5F4] dark:hover:bg-[#292524]",
    danger:
      "bg-[#FEE2E2] text-[#B91C1C] hover:bg-[#FECACA] border border-[#FECACA] dark:bg-[#450A0A] dark:text-[#FECACA] dark:border-[#991B1B] dark:hover:bg-[#7F1D1D]",
    dangerSolid:
      "bg-[#B91C1C] text-white hover:bg-[#991B1B] border border-transparent",
  };

  const sizes = {
    sm: "min-h-[44px] px-3 text-[13px]",
    md: "min-h-[44px] px-4 text-[15px]",
    lg: "min-h-[48px] px-5 text-[15px]",
  };

  return (
    <motion.button
      type={type}
      disabled={disabled}
      whileTap={!disabled && !shouldReduceMotion ? { scale: 0.98 } : undefined}
      transition={{ duration: 0.12 }}
      className={`inline-flex items-center justify-center gap-2 rounded-[10px] font-medium transition-colors duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${variants[variant] || variants.primary} ${sizes[size] || sizes.md} ${className}`}
      {...props}
    >
      {children}
    </motion.button>
  );
}
