// Square icon button with a mandatory accessible label and minimum 44px touch target.
export default function IconButton({
  children,
  label,
  variant = "ghost",
  type = "button",
  className = "",
  ...props
}) {
  const variants = {
    ghost: "bg-transparent text-[#57534E] hover:text-[#1C1917] hover:bg-[#F5F5F4] border border-transparent",
    outline: "bg-white text-[#1C1917] hover:bg-[#F5F5F4] border border-[#E7E5E4]",
    danger: "bg-[#FEE2E2] text-[#B91C1C] hover:bg-[#FECACA] border border-[#FECACA]",
  };

  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={`inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-[10px] transition-colors duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${variants[variant] || variants.ghost} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
