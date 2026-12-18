// Persistent top navigation bar displaying shopper search link and admin session controls.
import { startTransition } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { MapPin, LogOut, Store } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import Button from "./Button.jsx";

export default function Navbar() {
  const { isAuthenticated, user, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    navigate("/", { replace: true });
    startTransition(() => {
      logout();
    });
  }

  return (
    <nav
      aria-label="Primary navigation"
      className="sticky top-0 z-30 border-b border-[#E7E5E4] bg-white/95 backdrop-blur-sm"
    >
      <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-2 px-3 sm:gap-4 sm:px-8">
        <div className="flex items-center gap-2 sm:gap-6">
          <Link
            to="/"
            className="inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap text-[16px] sm:text-[17px] font-bold tracking-tight text-[#1C1917]"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[#0F766E] text-white">
              <MapPin className="h-4 w-4" aria-hidden="true" />
            </span>
            <span>StockSpot</span>
          </Link>

          <NavLink
            to="/"
            end
            className={({ isActive }) =>
              `inline-flex min-h-[44px] items-center whitespace-nowrap rounded-[10px] px-3 text-[14px] sm:text-[15px] font-medium transition-colors ${
                isActive
                  ? "bg-[#CCFBF1] text-[#115E59]"
                  : "text-[#57534E] hover:bg-[#F5F5F4] hover:text-[#1C1917]"
              }`
            }
          >
            Find stock
          </NavLink>

          {isAuthenticated ? (
            <NavLink
              to="/dashboard"
              className={({ isActive }) =>
                `hidden sm:inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-[15px] font-medium transition-colors ${
                  isActive
                    ? "bg-[#CCFBF1] text-[#115E59]"
                    : "text-[#57534E] hover:bg-[#F5F5F4] hover:text-[#1C1917]"
                }`
              }
            >
              <Store className="h-4 w-4" aria-hidden="true" />
              <span>Stores</span>
            </NavLink>
          ) : null}
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          {isAuthenticated ? (
            <>
              <span className="hidden md:inline text-[13px] text-[#57534E]">
                {user?.name}
              </span>
              <Button variant="secondary" size="sm" onClick={handleLogout} className="whitespace-nowrap">
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Sign out</span>
              </Button>
            </>
          ) : (
            <Link
              to="/login"
              className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded-[10px] border border-[#E7E5E4] bg-white px-3.5 sm:px-4 text-[14px] font-medium text-[#1C1917] hover:bg-[#F5F5F4]"
            >
              Store admin
            </Link>
          )}
        </div>
      </div>
    </nav>
  );
}
