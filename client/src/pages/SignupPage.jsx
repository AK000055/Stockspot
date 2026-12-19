// Store admin signup page with UTF-8 password byte validation and server error mapping.
import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { getRoleHomePath } from "../lib/authRouting.js";
import { getUtf8ByteLength } from "../lib/format.js";
import Button from "../components/Button.jsx";
import Card from "../components/Card.jsx";
import Field from "../components/Field.jsx";
import Input from "../components/Input.jsx";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function SignupPage() {
  const { isAuthenticated, user, signup } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const hasValidRole = user?.role === "store_admin" || user?.role === "platform_reviewer";
  if (isAuthenticated && hasValidRole) {
    return <Navigate to={getRoleHomePath(user.role)} replace />;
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
      const result = await signup({ name: trimmedName, email: trimmedEmail, password });
      navigate(getRoleHomePath(result?.user?.role || "store_admin"), { replace: true });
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
        setFormError(err.message || "Could not create account.");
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
            Create store admin account
          </h1>
          <p className="text-[15px] text-[#57534E] dark:text-[#A8A29E]">
            Publish store inventory and let nearby shoppers hold items for pickup.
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
          <Field label="Full name" htmlFor="signup-name" required error={fieldErrors.name}>
            <Input
              id="signup-name"
              autoComplete="name"
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Priya Sharma"
            />
          </Field>

          <Field label="Email" htmlFor="signup-email" required error={fieldErrors.email}>
            <Input
              id="signup-email"
              type="email"
              autoComplete="email"
              maxLength={254}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@store.com"
            />
          </Field>

          <Field
            label="Password"
            htmlFor="signup-password"
            required
            hint={`8 to 72 UTF-8 bytes (${passwordBytes}/72 bytes used)`}
            error={fieldErrors.password}
          >
            <Input
              id="signup-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>

          <Button type="submit" variant="primary" disabled={submitting} className="w-full">
            {submitting ? "Creating account..." : "Create account"}
          </Button>
        </form>

        <p className="text-center text-[14px] text-[#57534E] dark:text-[#A8A29E]">
          Already registered?{" "}
          <Link
            to="/admin/login"
            className="font-medium text-[#0F766E] hover:underline dark:text-[#5EEAD4]"
          >
            Sign in
          </Link>
        </p>
      </Card>
    </div>
  );
}
