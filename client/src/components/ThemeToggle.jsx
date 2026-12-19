// Segmented color theme selector (Light, Dark, System) with accessible pressed state and compact labels.
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "../context/ThemeContext.jsx";

const THEME_OPTIONS = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

export default function ThemeToggle({ className = "" }) {
  const { theme, setTheme } = useTheme();

  return (
    <div
      role="group"
      aria-label="Color theme"
      className={`inline-flex items-center rounded-[10px] border border-[#E7E5E4] bg-[#F5F5F4] p-0.5 dark:border-[#44403C] dark:bg-[#292524] ${className}`}
    >
      {THEME_OPTIONS.map(({ value, label, icon: Icon }) => {
        const active = theme === value;
        return (
          <button
            key={value}
            type="button"
            aria-pressed={active}
            aria-label={label}
            title={`${label} theme`}
            onClick={() => setTheme(value)}
            className={`inline-flex min-h-[40px] items-center justify-center gap-1 rounded-[8px] px-2 sm:px-2.5 text-[12px] font-medium whitespace-nowrap transition-colors duration-150 cursor-pointer ${
              active
                ? "bg-white text-[#1C1917] shadow-xs dark:bg-[#1C1917] dark:text-[#F5F5F4]"
                : "text-[#57534E] hover:text-[#1C1917] dark:text-[#D6D3D1] dark:hover:text-white"
            }`}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">{label}</span>
          </button>
        );
      })}
    </div>
  );
}
