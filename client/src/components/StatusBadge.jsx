// Reservation status pill combining accessible colour contrast and clear status text.
import Badge from "./Badge.jsx";

const STATUS_MAP = {
  active: { label: "Active hold", tone: "in" },
  picked_up: { label: "Picked up", tone: "accent" },
  expired: { label: "Expired", tone: "low" },
  cancelled: { label: "Cancelled", tone: "danger" },
};

export default function StatusBadge({ status, className = "" }) {
  const info = STATUS_MAP[status] || { label: String(status || "Unknown"), tone: "neutral" };
  return (
    <Badge tone={info.tone} className={className}>
      {info.label}
    </Badge>
  );
}
