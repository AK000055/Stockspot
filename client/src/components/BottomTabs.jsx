// Fixed mobile bottom tab bar providing quick switching across store admin views.
import { NavLink, useMatch } from "react-router-dom";
import { ClipboardList, Package, Search, Store } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";

export default function BottomTabs() {
  const { isAuthenticated } = useAuth();
  const inventoryMatch = useMatch("/stores/:storeId/inventory");
  const reservationsMatch = useMatch("/stores/:storeId/reservations");
  const storeId = inventoryMatch?.params?.storeId || reservationsMatch?.params?.storeId;

  if (!isAuthenticated) {
    return null;
  }

  const tabs = [
    { to: "/", label: "Search", icon: Search, end: true },
    { to: "/dashboard", label: "Stores", icon: Store, end: true },
  ];

  if (storeId) {
    tabs.push(
      { to: `/stores/${storeId}/inventory`, label: "Inventory", icon: Package },
      { to: `/stores/${storeId}/reservations`, label: "Holds", icon: ClipboardList }
    );
  }

  return (
    <nav
      aria-label="Mobile admin navigation"
      className="fixed bottom-0 inset-x-0 z-30 border-t border-[#E7E5E4] bg-white sm:hidden"
    >
      <div className="flex items-center justify-around px-2 py-1">
        {tabs.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 rounded-[10px] px-2 py-1 text-[12px] font-medium ${
                isActive ? "text-[#0F766E] bg-[#CCFBF1]/60" : "text-[#57534E]"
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
