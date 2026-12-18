// Styled text and number input preserving error state attributes for Field accessibility.
export default function Input({ className = "", hasError = false, ...props }) {
  return (
    <input
      aria-invalid={hasError ? "true" : undefined}
      className={`w-full min-h-[44px] rounded-[10px] border bg-white px-3.5 py-2 text-[15px] text-[#1C1917] placeholder:text-[#78716C] transition-colors duration-150 disabled:bg-[#F5F5F4] disabled:text-[#57534E] ${
        hasError ? "border-[#B91C1C]" : "border-[#E7E5E4] hover:border-[#D6D3D1]"
      } ${className}`}
      {...props}
    />
  );
}
