// Customer registration page creating isolated customer accounts with UTF-8 password byte validation.
import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { getUtf8ByteLength } from "../lib/format.js";
import Button from "../components/Button.jsx";
import Card from "../components/Card.jsx";
import Field from "../components/Field.jsx";
import Input from "../components/Input.jsx";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function CustomerRegisterPage() {
  const { isAuthenticated, user, customerSignup } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (isAuthenticated && user?.role === "customer") {
    return <Navigate to="/reservations" replace />;
  }

  const passwordBytes = getUtf8ByteLength(password);

  async function handleSubmit(event) {
    event.preventDefault();

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const nextErrors = {};

    if (trimmedName.length < 2 || trimmedName.length > 80) {
      nextErrors.name = "Name must be 2 to 80 characters.";
    }
    if (!trimmedEmail || trimmedEmail.length > 254 || !EMAIL_REGEX.test(trimmedEmail)) {
      nextErrors.email = "Enter a valid email address.";
    }
    if (password.length < 8) {
      nextErrors.password = "Password must be at least 8 characters.";
    } else if (passwordBytes > 72) {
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
      await customerSignup({ name: trimmedName, email: trimmedEmail, password });
      navigate("/reservations", { replace: true });
    } catch (err) {
      if (err.details?.length) {
        const mapped = {};
        for (const detail of err.details) {
          if (detail.field) mapped[detail.field] = detail.message;
        }
        setFieldErrors(mapped);
      }
      if (err.status === 409) {
        setFormError("An account with this email already exists.");
      } else {
        setFormError(err.message || "Could not create shopper account.");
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
            Create shopper account
          </h1>
          <p className="text-[15px] text-[#57534E] dark:text-[#A8A29E]">
            Keep track of active 30-minute store holds and past pickups in one place.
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
          <Field label="Full name" htmlFor="customer-reg-name" required error={fieldErrors.name}>
            <Input
              id="customer-reg-name"
              autoComplete="name"
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Aarav Mehta"
            />
          </Field>

          <Field label="Email" htmlFor="customer-reg-email" required error={fieldErrors.email}>
            <Input
              id="customer-reg-email"
              type="email"
              autoComplete="email"
              maxLength={254}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
          </Field>

          <Field
            label="Password"
            htmlFor="customer-reg-password"
            required
            hint={`8 to 72 UTF-8 bytes (${passwordBytes}/72 bytes used)`}
            error={fieldErrors.password}
          >
            <Input
              id="customer-reg-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>

          <Button type="submit" variant="primary" disabled={submitting} className="w-full">
            {submitting ? "Creating account..." : "Create shopper account"}
          </Button>
        </form>

        <div className="space-y-2 text-center text-[14px] text-[#57534E] dark:text-[#A8A29E]">
          <p>
            Already have a shopper account?{" "}
            <Link
              to="/login"
              className="font-medium text-[#0F766E] hover:underline dark:text-[#5EEAD4]"
            >
              Sign in
            </Link>
          </p>
          <p className="text-[13px]">
            Want to list store stock instead?{" "}
            <Link
              to="/admin/register"
              className="font-medium text-[#0F766E] hover:underline dark:text-[#5EEAD4]"
            >
              Register a store admin account
            </Link>
          </p>
        </div>
      </Card>
    </div>
  );
}
