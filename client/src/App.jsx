import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { MotionConfig, motion, useReducedMotion } from "framer-motion";
import { Toaster } from "sonner";
import { AuthProvider, useAuth } from "./context/AuthContext.jsx";
import { ThemeProvider, useTheme } from "./context/ThemeContext.jsx";
import { useMediaQuery } from "./lib/media.js";
import BottomTabs from "./components/BottomTabs.jsx";
import Navbar from "./components/Navbar.jsx";
import DashboardPage from "./pages/DashboardPage.jsx";
import InventoryPage from "./pages/InventoryPage.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import NotFoundPage from "./pages/NotFoundPage.jsx";
import ReservationConfirmationPage from "./pages/ReservationConfirmationPage.jsx";
import ReservationsPage from "./pages/ReservationsPage.jsx";
import SearchPage from "./pages/SearchPage.jsx";
import SignupPage from "./pages/SignupPage.jsx";

function ProtectedRoute({ children }) {
  const { isAuthenticated } = useAuth();
  const location = useLocation();
  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }
  return children;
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
              <Route path="/login" element={<LoginPage />} />
              <Route path="/signup" element={<SignupPage />} />
              <Route
                path="/dashboard"
                element={
                  <ProtectedRoute>
                    <DashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/stores/:storeId/inventory"
                element={
                  <ProtectedRoute>
                    <InventoryPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/stores/:storeId/reservations"
                element={
                  <ProtectedRoute>
                    <ReservationsPage />
                  </ProtectedRoute>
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
