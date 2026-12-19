// Admin and platform reviewer sign-in page with role-aware destination routing and rate-limit wait display.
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

export default function LoginPage() {
  const { isAuthenticated, user, login, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const hasValidAdminRole = user?.role === "store_admin" || user?.role === "platform_reviewer";
  if (isAuthenticated && hasValidAdminRole) {
    return <Navigate to={getPostLoginPath(user.role, location.state?.from)} replace />;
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
      const result = await login({ email: trimmedEmail, password });
      const destination = getPostLoginPath(result?.user?.role, location.state?.from);
      if (destination === "/admin/login") {
        logout();
        setFormError("Your account role does not have access to an admin portal.");
        return;
      }
      navigate(destination, { replace: true });
    } catch (err) {
      if (err.details?.length) {
        const mapped = {};
        for (const detail of err.details) {
          if (detail.field) mapped[detail.field] = detail.message;
        }
        setFieldErrors(mapped);
      }
      if (err.status === 401) {
        setFormError(err.message || "Invalid email or password");
      } else {
        setFormError(err.message || "Invalid email or password");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-md py-6">
      <Card className="p-6 sm:p-8 space-y-6">
        <div className="space-y-1">
          <h1 className="text-[24px] font-bold tracking-tight text-[#1C1917] dark:text-[#F5F5F4]">
            Store admin sign in
          </h1>
          <p className="text-[15px] text-[#57534E] dark:text-[#A8A29E]">
            Sign in as a store admin or platform reviewer.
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
          <Field label="Email" htmlFor="login-email" required error={fieldErrors.email}>
            <Input
              id="login-email"
              type="email"
              autoComplete="email"
              maxLength={254}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@store.com"
            />
          </Field>

          <Field label="Password" htmlFor="login-password" required error={fieldErrors.password}>
            <Input
              id="login-password"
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

        <p className="text-center text-[14px] text-[#57534E] dark:text-[#A8A29E]">
          New store owner?{" "}
          <Link
            to="/admin/signup"
            className="font-medium text-[#0F766E] hover:underline dark:text-[#5EEAD4]"
          >
            Create a store admin account
          </Link>
        </p>
      </Card>
    </div>
  );
}
