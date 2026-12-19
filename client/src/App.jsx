import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { MotionConfig, motion, useReducedMotion } from "framer-motion";
import { Toaster } from "sonner";
import { AuthProvider, useAuth } from "./context/AuthContext.jsx";
import { ThemeProvider, useTheme } from "./context/ThemeContext.jsx";
import { getRoleHomeLabel, getRoleHomePath } from "./lib/authRouting.js";
import { useMediaQuery } from "./lib/media.js";
import BottomTabs from "./components/BottomTabs.jsx";
import Card from "./components/Card.jsx";
import Navbar from "./components/Navbar.jsx";
import DashboardPage from "./pages/DashboardPage.jsx";
import InventoryPage from "./pages/InventoryPage.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import NotFoundPage from "./pages/NotFoundPage.jsx";
import ReservationConfirmationPage from "./pages/ReservationConfirmationPage.jsx";
import ReservationsPage from "./pages/ReservationsPage.jsx";
import ReviewerQueuePage from "./pages/ReviewerQueuePage.jsx";
import SearchPage from "./pages/SearchPage.jsx";
import SignupPage from "./pages/SignupPage.jsx";

function RoleRoute({ allowedRoles, children }) {
  const { isAuthenticated, user } = useAuth();
  const location = useLocation();

  if (!isAuthenticated) {
    return <Navigate to="/admin/login" state={{ from: location }} replace />;
  }

  if (Array.isArray(allowedRoles) && !allowedRoles.includes(user?.role)) {
    const homePath = getRoleHomePath(user?.role);
    const homeLabel = getRoleHomeLabel(user?.role);
    return (
      <div className="mx-auto max-w-lg py-12">
        <Card className="p-8 text-center space-y-4">
          <p className="text-[13px] font-semibold uppercase tracking-wide text-[#B91C1C] dark:text-[#FCA5A5]">
            Access denied
          </p>
          <h1 className="text-[22px] font-bold text-[#1C1917] dark:text-[#F5F5F4]">
            You don&apos;t have access to this page
          </h1>
          <div className="pt-2">
            <Link
              to={homePath}
              className="inline-flex min-h-[44px] items-center justify-center rounded-[10px] bg-[#0F766E] px-5 text-[15px] font-medium text-white hover:bg-[#0D5D57]"
            >
              {homeLabel}
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  return children;
}

function LegacyLoginRedirect() {
  const location = useLocation();
  return <Navigate to="/admin/login" state={location.state} replace />;
}

function LegacySignupRedirect() {
  return <Navigate to="/admin/signup" replace />;
}

function PageTransition({ children }) {
  const location = useLocation();
  const shouldReduceMotion = useReducedMotion();

  return (
    <motion.div
      key={location.pathname}
      initial={shouldReduceMotion ? false : { opacity: 0, y: 8 }}
      animate={shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
      transition={shouldReduceMotion ? { duration: 0 } : { duration: 0.22, ease: "easeOut" }}
    >
      {children}
    </motion.div>
  );
}

function AppShellInner() {
  const isMobile = useMediaQuery("(max-width: 639px)");
  const { resolvedTheme } = useTheme();
  const { isAuthenticated } = useAuth();

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen flex flex-col bg-[#FAFAF7] text-[#1C1917] dark:bg-[#0C0A09] dark:text-[#F5F5F4]">
        <a href="#main-content" className="skip-link">
          Skip to content
        </a>
        <Navbar />
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1200px] flex-1 px-4 pt-6 pb-10 sm:px-8 sm:pt-8 sm:pb-12 focus:outline-none"
        >
          <PageTransition>
            <Routes>
              <Route path="/" element={<SearchPage />} />
              <Route path="/holds/:reservationId" element={<ReservationConfirmationPage />} />
              <Route path="/admin/login" element={<LoginPage />} />
              <Route path="/admin/signup" element={<SignupPage />} />
              <Route path="/login" element={<LegacyLoginRedirect />} />
              <Route path="/signup" element={<LegacySignupRedirect />} />
              <Route
                path="/dashboard"
                element={
                  <RoleRoute allowedRoles={["store_admin"]}>
                    <DashboardPage />
                  </RoleRoute>
                }
              />
              <Route
                path="/stores/:storeId/inventory"
                element={
                  <RoleRoute allowedRoles={["store_admin"]}>
                    <InventoryPage />
                  </RoleRoute>
                }
              />
              <Route
                path="/stores/:storeId/reservations"
                element={
                  <RoleRoute allowedRoles={["store_admin"]}>
                    <ReservationsPage />
                  </RoleRoute>
                }
              />
              <Route
                path="/reviewer"
                element={
                  <RoleRoute allowedRoles={["platform_reviewer"]}>
                    <ReviewerQueuePage />
                  </RoleRoute>
                }
              />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </PageTransition>
        </main>
        <footer
          className={`border-t border-[#E7E5E4] bg-white/70 px-4 py-5 text-[13px] text-[#57534E] sm:px-8 dark:border-[#44403C] dark:bg-[#1C1917]/70 dark:text-[#A8A29E] ${
            isAuthenticated ? "pb-24 sm:pb-5" : ""
          }`}
        >
          <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-3">
            <span>StockSpot — Live local inventory for pickup</span>
            <Link
              to="/admin/login"
              className="inline-flex min-h-[44px] items-center text-[13px] font-medium text-[#57534E] underline-offset-4 hover:text-[#0F766E] hover:underline dark:text-[#A8A29E] dark:hover:text-[#5EEAD4]"
            >
              Store and reviewer sign-in
            </Link>
          </div>
        </footer>
        <BottomTabs />
        <Toaster
          theme={resolvedTheme}
          position={isMobile ? "top-center" : "bottom-right"}
          richColors
          closeButton
          containerAriaLabel="Notifications"
        />
      </div>
    </MotionConfig>
  );
}

export function AppShell() {
  return (
    <ThemeProvider>
      <AppShellInner />
    </ThemeProvider>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <AppShell />
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}
