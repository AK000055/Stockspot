// Centered empty-state panel with descriptive message and optional recovery action.
import Button from "./Button.jsx";

export default function EmptyState({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
  className = "",
}) {
  return (
    <div
      className={`stockspot-card flex flex-col items-center justify-center px-6 py-12 text-center ${className}`}
    >
      {Icon ? (
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#F5F5F4] text-[#57534E] dark:bg-[#292524] dark:text-[#D6D3D1]">
          <Icon className="h-6 w-6" aria-hidden="true" />
        </div>
      ) : null}
      <h2 className="text-[17px] font-semibold text-[#1C1917] dark:text-[#F5F5F4]">{title}</h2>
      {description ? (
        <p className="mt-1.5 max-w-md text-[15px] text-[#57534E] dark:text-[#A8A29E]">{description}</p>
      ) : null}
      {actionLabel && onAction ? (
        <div className="mt-5">
          <Button variant="secondary" onClick={onAction}>
            {actionLabel}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
