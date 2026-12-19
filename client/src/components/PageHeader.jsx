// Shared page heading block with optional back link, subtitle, and right-aligned actions.
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";

export default function PageHeader({
  title,
  subtitle,
  backTo,
  backLabel = "Back",
  actions,
  className = "",
}) {
  return (
    <header className={`mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between ${className}`}>
      <div className="space-y-1">
        {backTo ? (
          <Link
            to={backTo}
            className="inline-flex min-h-[44px] items-center gap-1.5 text-[13px] font-medium text-[#0F766E] hover:text-[#0D5D57] dark:text-[#5EEAD4] dark:hover:text-[#99F6E4]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{backLabel}</span>
          </Link>
        ) : null}
        <h1 className="text-[22px] sm:text-[30px] font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F5F4]">
          {title}
        </h1>
        {subtitle ? <p className="text-[15px] text-[#57534E] dark:text-[#A8A29E]">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2.5">{actions}</div> : null}
    </header>
  );
}
