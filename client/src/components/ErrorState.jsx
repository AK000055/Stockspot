// Accessible error banner presenting safe API messages, optional code badge, and retry button.
import { AlertCircle } from "lucide-react";
import Button from "./Button.jsx";

export default function ErrorState({
  title = "Could not load data",
  message,
  code,
  onRetry,
  className = "",
}) {
  return (
    <div
      role="alert"
      className={`rounded-[14px] border border-[#FECACA] bg-[#FEE2E2]/60 p-5 text-[#1C1917] ${className}`}
    >
      <div className="flex items-start gap-3">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#B91C1C]" aria-hidden="true" />
        <div className="flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[15px] font-semibold text-[#B91C1C]">{title}</h2>
            {code ? (
              <span className="rounded-[999px] bg-white/80 px-2 py-0.5 text-[12px] font-mono text-[#B91C1C] border border-[#FECACA]">
                {code}
              </span>
            ) : null}
          </div>
          {message ? <p className="text-[15px] text-[#1C1917]">{message}</p> : null}
          {onRetry ? (
            <div className="pt-2">
              <Button variant="secondary" size="sm" onClick={onRetry}>
                Try again
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
