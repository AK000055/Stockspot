// Square icon button with a mandatory accessible label, press feedback, and 44px touch target.
import { motion, useReducedMotion } from "framer-motion";

export default function IconButton({
  children,
  label,
  variant = "ghost",
  type = "button",
  disabled = false,
  className = "",
  ...props
}) {
  const shouldReduceMotion = useReducedMotion();

  const variants = {
    ghost: "bg-transparent text-[#57534E] hover:text-[#1C1917] hover:bg-[#F5F5F4] border border-transparent",
    outline: "bg-white text-[#1C1917] hover:bg-[#F5F5F4] border border-[#E7E5E4]",
    danger: "bg-[#FEE2E2] text-[#B91C1C] hover:bg-[#FECACA] border border-[#FECACA]",
  };

  return (
    <motion.button
      type={type}
      disabled={disabled}
      aria-label={label}
      title={label}
      whileTap={!disabled && !shouldReduceMotion ? { scale: 0.96 } : undefined}
      transition={{ duration: 0.12 }}
      className={`inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-[10px] transition-colors duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${variants[variant] || variants.ghost} ${className}`}
      {...props}
    >
      {children}
    </motion.button>
  );
}
