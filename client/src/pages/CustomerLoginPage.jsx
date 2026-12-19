// Customer sign-in page for managing saved pickup reservations.
import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { getPostLoginPath } from "../lib/authRouting.js";
import { getUtf8ByteLength } from "../lib/format.js";
import Button from "../components/Button.jsx";
import Card from "../components/Card.jsx";
import Field from "../components/Field.jsx";
import Input from "../components/Input.jsx";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function CustomerLoginPage() {
  const { isAuthenticated, user, customerLogin, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (isAuthenticated && user?.role === "customer") {
    return <Navigate to={getPostLoginPath("customer", location.state?.from)} replace />;
  }

  async function handleSubmit(event) {
    event.preventDefault();

    const trimmedEmail = email.trim();
    const nextErrors = {};
    if (!trimmedEmail || trimmedEmail.length > 254 || !EMAIL_REGEX.test(trimmedEmail)) {
      nextErrors.email = "Enter a valid email address.";
    }
    if (!password) {
      nextErrors.password = "Enter your password.";
    } else if (getUtf8ByteLength(password) > 72) {
      nextErrors.password = "Password must be at most 72 UTF-8 bytes.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setFormError("");
      return;
    }

    setFieldErrors({});
    setFormError("");
    setSubmitting(true);

    try {
      const result = await customerLogin({ email: trimmedEmail, password });
      if (result?.user?.role !== "customer") {
        logout();
        setFormError("Use the store portal to sign in with an administrator account.");
        return;
      }
      navigate(getPostLoginPath("customer", location.state?.from), { replace: true });
    } catch (err) {
      if (err.details?.length) {
        const mapped = {};
        for (const detail of err.details) {
          if (detail.field) mapped[detail.field] = detail.message;
        }
        setFieldErrors(mapped);
      }
      setFormError(err.message || "Invalid email or password");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-md py-6">
      <Card className="p-6 sm:p-8 space-y-6">
        <div className="space-y-1">
          <h1 className="text-[24px] font-bold tracking-tight text-[#1C1917] dark:text-[#F5F5F4]">
            Shopper sign in
          </h1>
          <p className="text-[15px] text-[#57534E] dark:text-[#A8A29E]">
            Sign in to view your pickup holds and manage reservations across devices.
          </p>
        </div>

        {formError ? (
          <div
            role="alert"
            className="rounded-[10px] border border-[#FECACA] bg-[#FEE2E2] px-3.5 py-2.5 text-[14px] font-medium text-[#B91C1C] dark:border-[#991B1B] dark:bg-[#450A0A] dark:text-[#FECACA]"
          >
            {formError}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <Field label="Email" htmlFor="customer-login-email" required error={fieldErrors.email}>
            <Input
              id="customer-login-email"
              type="email"
              autoComplete="email"
              maxLength={254}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
          </Field>

          <Field label="Password" htmlFor="customer-login-password" required error={fieldErrors.password}>
            <Input
              id="customer-login-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>

          <Button type="submit" variant="primary" disabled={submitting} className="w-full">
            {submitting ? "Signing in..." : "Sign in"}
          </Button>
        </form>

        <div className="space-y-2 text-center text-[14px] text-[#57534E] dark:text-[#A8A29E]">
          <p>
            New shopper?{" "}
            <Link
              to="/register"
              className="font-medium text-[#0F766E] hover:underline dark:text-[#5EEAD4]"
            >
              Create shopper account
            </Link>
          </p>
          <p className="text-[13px]">
            Managing a store?{" "}
            <Link
              to="/admin/login"
              className="font-medium text-[#0F766E] hover:underline dark:text-[#5EEAD4]"
            >
              Go to admin sign in
            </Link>
          </p>
        </div>
      </Card>
    </div>
  );
}
