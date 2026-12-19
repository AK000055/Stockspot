// Admin and platform reviewer sign-in page with two-factor TOTP challenge and role-aware routing.
import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { KeyRound, ShieldCheck } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { getPostLoginPath } from "../lib/authRouting.js";
import { getUtf8ByteLength } from "../lib/format.js";
import Button from "../components/Button.jsx";
import Card from "../components/Card.jsx";
import Field from "../components/Field.jsx";
import Input from "../components/Input.jsx";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function LoginPage() {
  const { isAuthenticated, user, login, completeMfaLogin, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [mfaToken, setMfaToken] = useState("");
  const [useRecoveryMode, setUseRecoveryMode] = useState(false);
  const [otpInput, setOtpInput] = useState("");
  const [recoveryInput, setRecoveryInput] = useState("");

  const hasValidAdminRole = user?.role === "store_admin" || user?.role === "platform_reviewer";
  if (isAuthenticated && hasValidAdminRole) {
    return <Navigate to={getPostLoginPath(user.role, location.state?.from)} replace />;
  }

  function finishAuthenticatedNavigation(result) {
    const destination = getPostLoginPath(result?.user?.role, location.state?.from);
    if (destination === "/admin/login") {
      logout();
      setFormError("Your account role does not have access to an admin portal.");
      return;
    }
    navigate(destination, { replace: true });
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
      if (result?.mfaRequired && result?.mfaToken) {
        setMfaToken(result.mfaToken);
        setOtpInput("");
        setRecoveryInput("");
        setUseRecoveryMode(false);
        return;
      }
      finishAuthenticatedNavigation(result);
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

  async function handleMfaSubmit(event) {
    event.preventDefault();

    const nextErrors = {};
    if (useRecoveryMode) {
      const cleanRec = recoveryInput.trim();
      if (cleanRec.length < 6) {
        nextErrors.recoveryCode = "Enter one of your recovery codes.";
      }
    } else {
      const cleanOtp = otpInput.trim();
      if (!/^\d{6}$/.test(cleanOtp)) {
        nextErrors.code = "Enter the 6-digit code from your authenticator app.";
      }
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
      const result = await completeMfaLogin({
        mfaToken,
        code: useRecoveryMode ? undefined : otpInput.trim(),
        recoveryCode: useRecoveryMode ? recoveryInput.trim() : undefined,
      });
      finishAuthenticatedNavigation(result);
    } catch (err) {
      if (err.details?.length) {
        const mapped = {};
        for (const detail of err.details) {
          if (detail.field) mapped[detail.field] = detail.message;
        }
        setFieldErrors(mapped);
      }
      setFormError(err.message || "Invalid verification code");
    } finally {
      setSubmitting(false);
    }
  }

  if (mfaToken) {
    return (
      <div className="mx-auto max-w-md py-6">
        <Card className="p-6 sm:p-8 space-y-6">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-[#0F766E] dark:text-[#5EEAD4]">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>Two-factor verification</span>
            </div>
            <h1 className="text-[24px] font-bold tracking-tight text-[#1C1917] dark:text-[#F5F5F4]">
              Verify your authenticator code
            </h1>
            <p className="text-[15px] text-[#57534E] dark:text-[#A8A29E]">
              {useRecoveryMode
                ? "Enter a single-use recovery code saved when you enabled 2FA."
                : "Open your authenticator app and enter the current 6-digit code."}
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

          <form onSubmit={handleMfaSubmit} noValidate className="space-y-4">
            {useRecoveryMode ? (
              <Field
                label="Recovery code"
                htmlFor="totp-recovery"
                required
                error={fieldErrors.recoveryCode}
              >
                <Input
                  id="totp-recovery"
                  value={recoveryInput}
                  onChange={(e) => setRecoveryInput(e.target.value.toUpperCase())}
                  placeholder="XXXX-XXXX"
                  maxLength={24}
                />
              </Field>
            ) : (
              <Field
                label="6-digit authenticator code"
                htmlFor="totp-code"
                required
                error={fieldErrors.code}
              >
                <Input
                  id="totp-code"
                  inputMode="numeric"
                  maxLength={6}
                  autoComplete="one-time-code"
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ""))}
                  placeholder="123456"
                />
              </Field>
            )}

            <Button type="submit" variant="primary" disabled={submitting} className="w-full">
              {submitting ? "Verifying..." : "Verify & sign in"}
            </Button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
            <button
              type="button"
              onClick={() => {
                setUseRecoveryMode((prev) => !prev);
                setFieldErrors({});
                setFormError("");
              }}
              className="inline-flex items-center gap-1 font-medium text-[#0F766E] hover:underline cursor-pointer dark:text-[#5EEAD4]"
            >
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{useRecoveryMode ? "Use 6-digit app code instead" : "Use a recovery code"}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMfaToken("");
                setFormError("");
                setFieldErrors({});
              }}
              className="text-[#57534E] hover:underline cursor-pointer dark:text-[#A8A29E]"
            >
              Back to password
            </button>
          </div>
        </Card>
      </div>
    );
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

        <div className="space-y-2 text-center text-[14px] text-[#57534E] dark:text-[#A8A29E]">
          <p>
            New store on StockSpot?{" "}
            <Link
              to="/admin/register"
              className="font-medium text-[#0F766E] hover:underline dark:text-[#5EEAD4]"
            >
              Create store admin account
            </Link>
          </p>
          <p className="text-[13px]">
            Looking to track shopper holds?{" "}
            <Link
              to="/login"
              className="font-medium text-[#0F766E] hover:underline dark:text-[#5EEAD4]"
            >
              Customer sign in
            </Link>
          </p>
        </div>
      </Card>
    </div>
  );
}
