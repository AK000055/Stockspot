import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { MotionConfig, motion, useReducedMotion } from "framer-motion";
import { Toaster } from "sonner";
import { AuthProvider, useAuth } from "./context/AuthContext.jsx";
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
      animate={{ opacity: 1, y: 0 }}
      transition={shouldReduceMotion ? { duration: 0 } : { duration: 0.22, ease: "easeOut" }}
    >
      {children}
    </motion.div>
  );
}

export function AppShell() {
  const isMobile = useMediaQuery("(max-width: 639px)");

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen flex flex-col bg-[#FAFAF7] text-[#1C1917]">
        <a href="#main-content" className="skip-link">
          Skip to content
        </a>
        <Navbar />
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1200px] flex-1 px-4 pt-6 pb-24 sm:px-8 sm:pt-8 sm:pb-12 focus:outline-none"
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
        <BottomTabs />
        <Toaster
          position={isMobile ? "top-center" : "bottom-right"}
          richColors
          closeButton
          containerAriaLabel="Notifications"
        />
      </div>
    </MotionConfig>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppShell />
      </BrowserRouter>
    </AuthProvider>
  );
}
