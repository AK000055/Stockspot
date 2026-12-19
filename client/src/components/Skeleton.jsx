// Shimmer loading placeholder sized to prevent layout shift across cards and tables.
export function SkeletonBlock({ className = "h-4 w-full rounded-[10px]" }) {
  return <div aria-hidden="true" className={`skeleton-shimmer ${className}`} />;
}

export default function Skeleton({ count = 6, variant = "card" }) {
  if (variant === "rows") {
    return (
      <div className="space-y-3" aria-busy="true" aria-label="Loading items">
        {Array.from({ length: count }).map((_, index) => (
          <div key={index} className="stockspot-card p-4 flex items-center justify-between gap-4">
            <div className="flex-1 space-y-2">
              <SkeletonBlock className="h-4 w-48 rounded-[6px]" />
              <SkeletonBlock className="h-3.5 w-32 rounded-[6px]" />
            </div>
            <SkeletonBlock className="h-9 w-28 rounded-[10px]" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
      aria-busy="true"
      aria-label="Loading results"
    >
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="stockspot-card p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-2 flex-1">
              <SkeletonBlock className="h-3.5 w-20 rounded-[6px]" />
              <SkeletonBlock className="h-5 w-4/5 rounded-[6px]" />
            </div>
            <SkeletonBlock className="h-6 w-24 rounded-[999px]" />
          </div>
          <div className="flex gap-2 pt-1">
            <SkeletonBlock className="h-5 w-16 rounded-[999px]" />
            <SkeletonBlock className="h-5 w-20 rounded-[999px]" />
          </div>
          <div className="pt-2 border-t border-[#E7E5E4] dark:border-[#44403C] flex items-center justify-between">
            <div className="space-y-1.5">
              <SkeletonBlock className="h-5 w-20 rounded-[6px]" />
              <SkeletonBlock className="h-3.5 w-36 rounded-[6px]" />
            </div>
            <SkeletonBlock className="h-11 w-24 rounded-[10px]" />
          </div>
        </div>
      ))}
    </div>
  );
}
