// Surface container card using the StockSpot 14px radius and layered elevation.
export default function Card({ children, interactive = false, className = "", ...props }) {
  return (
    <div
      className={`stockspot-card p-5 ${interactive ? "stockspot-card-hover" : ""} ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}
