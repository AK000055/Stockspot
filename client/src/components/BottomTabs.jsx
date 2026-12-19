// Fixed mobile bottom tab bar providing quick switching across authenticated customer, admin, or reviewer views.
import { NavLink, useMatch } from "react-router-dom";
import { ClipboardList, Package, Search, ShieldCheck, Store, User } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";

export default function BottomTabs() {
  const { isAuthenticated, user } = useAuth();
  const inventoryMatch = useMatch("/stores/:storeId/inventory");
  const reservationsMatch = useMatch("/stores/:storeId/reservations");
  const storeId = inventoryMatch?.params?.storeId || reservationsMatch?.params?.storeId;

  if (!isAuthenticated) {
    return null;
  }

  const tabs = [{ to: "/", label: "Search", icon: Search, end: true }];

  if (user?.role === "customer") {
    tabs.push(
      { to: "/reservations", label: "Holds", icon: ClipboardList, end: true },
      { to: "/account", label: "Account", icon: User, end: true }
    );
  } else if (user?.role === "platform_reviewer") {
    tabs.push({ to: "/reviewer", label: "Queue", icon: ShieldCheck, end: true });
  } else {
    tabs.push({ to: "/dashboard", label: "Stores", icon: Store, end: true });
    if (storeId) {
      tabs.push(
        { to: `/stores/${storeId}/inventory`, label: "Inventory", icon: Package },
        { to: `/stores/${storeId}/reservations`, label: "Holds", icon: ClipboardList }
      );
    }
  }

  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed bottom-0 inset-x-0 z-30 border-t border-[#E7E5E4] bg-white sm:hidden dark:border-[#44403C] dark:bg-[#1C1917]"
    >
      <div className="flex items-center justify-around px-2 py-1">
        {tabs.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 rounded-[10px] px-2 py-1 text-[12px] font-medium ${
                isActive
                  ? "text-[#0F766E] bg-[#CCFBF1]/60 dark:text-[#5EEAD4] dark:bg-[#042F2E]"
                  : "text-[#57534E] dark:text-[#A8A29E]"
              }`
            }
          >
            <Icon className="h-5 w-5" aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
