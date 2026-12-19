// Persistent top navigation bar displaying role-isolated links, theme switcher, and session actions.
import { startTransition } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { ClipboardList, LogOut, MapPin, ShieldCheck, Store, User } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import Button from "./Button.jsx";
import ThemeToggle from "./ThemeToggle.jsx";

export default function Navbar() {
  const { isAuthenticated, user, logout } = useAuth();
  const navigate = useNavigate();
  const role = user?.role;

  function handleLogout() {
    navigate("/", { replace: true });
    startTransition(() => {
      logout();
    });
  }

  const navLinkClass = ({ isActive }) =>
    `min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-[10px] px-2.5 sm:px-3 text-[14px] sm:text-[15px] font-medium transition-colors ${
      isActive
        ? "bg-[#CCFBF1] text-[#115E59] dark:bg-[#042F2E] dark:text-[#5EEAD4]"
        : "text-[#57534E] hover:bg-[#F5F5F4] hover:text-[#1C1917] dark:text-[#D6D3D1] dark:hover:bg-[#292524] dark:hover:text-white"
    }`;

  return (
    <nav
      aria-label="Primary navigation"
      className="sticky top-0 z-30 border-b border-[#E7E5E4] bg-white/90 backdrop-blur-md dark:border-[#44403C] dark:bg-[#1C1917]/90"
    >
      <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-2 px-3 sm:gap-4 sm:px-8">
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-5">
          <Link
            to="/"
            className="inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap text-[16px] sm:text-[17px] font-bold tracking-tight text-[#1C1917] dark:text-[#F5F5F4]"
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
              `${isAuthenticated ? "hidden sm:inline-flex" : "inline-flex"} ${navLinkClass({ isActive })}`
            }
          >
            Find stock
          </NavLink>

          {isAuthenticated && role === "customer" ? (
            <>
              <NavLink
                to="/reservations"
                className={({ isActive }) => `hidden sm:inline-flex ${navLinkClass({ isActive })}`}
              >
                <ClipboardList className="h-4 w-4" aria-hidden="true" />
                <span>My reservations</span>
              </NavLink>
              <NavLink
                to="/account"
                className={({ isActive }) => `hidden sm:inline-flex ${navLinkClass({ isActive })}`}
              >
                <User className="h-4 w-4" aria-hidden="true" />
                <span>Account</span>
              </NavLink>
            </>
          ) : null}

          {isAuthenticated && role === "store_admin" ? (
            <NavLink
              to="/dashboard"
              className={({ isActive }) => `hidden sm:inline-flex ${navLinkClass({ isActive })}`}
            >
              <Store className="h-4 w-4" aria-hidden="true" />
              <span>Stores</span>
            </NavLink>
          ) : null}

          {isAuthenticated && role === "platform_reviewer" ? (
            <NavLink
              to="/reviewer"
              className={({ isActive }) => `hidden sm:inline-flex ${navLinkClass({ isActive })}`}
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>Verification queue</span>
            </NavLink>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
          <ThemeToggle />

          {isAuthenticated ? (
            <>
              <span className="hidden lg:inline text-[13px] text-[#57534E] dark:text-[#A8A29E]">
                {user?.name}
              </span>
              <Button variant="secondary" size="sm" onClick={handleLogout} className="whitespace-nowrap">
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Sign out</span>
              </Button>
            </>
          ) : (
            <div className="hidden sm:flex items-center gap-1.5">
              <NavLink
                to="/login"
                className={({ isActive }) => `inline-flex ${navLinkClass({ isActive })}`}
              >
                Sign in
              </NavLink>
              <Link
                to="/register"
                className="inline-flex min-h-[40px] items-center justify-center rounded-[10px] bg-[#0F766E] px-3 text-[14px] font-medium text-white hover:bg-[#0D5D57] whitespace-nowrap"
              >
                Register
              </Link>
            </div>
          )}
        </div>
      </div>
    </nav>
  );
}
