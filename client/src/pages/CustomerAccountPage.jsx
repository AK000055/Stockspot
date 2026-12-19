// Protected customer account page for inspecting profile details and updating display name.
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ClipboardList, Search, UserCheck } from "lucide-react";
import { toast } from "sonner";
import { getMyProfile, updateMyProfile } from "../api/endpoints.js";
import { useAuth } from "../context/AuthContext.jsx";
import Button from "../components/Button.jsx";
import Card from "../components/Card.jsx";
import ErrorState from "../components/ErrorState.jsx";
import Field from "../components/Field.jsx";
import Input from "../components/Input.jsx";
import PageHeader from "../components/PageHeader.jsx";
import Skeleton from "../components/Skeleton.jsx";

export default function CustomerAccountPage() {
  const { user, updateUser } = useAuth();

  const [profile, setProfile] = useState(user);
  const [nameInput, setNameInput] = useState(user?.name || "");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [fieldError, setFieldError] = useState("");
  const [saving, setSaving] = useState(false);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await getMyProfile();
      if (res?.user) {
        setProfile(res.user);
        setNameInput(res.user.name || "");
        updateUser(res.user);
      }
    } catch (err) {
      setLoadError(err);
    } finally {
      setLoading(false);
    }
  }, [updateUser]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  async function handleSave(event) {
    event.preventDefault();
    const trimmed = nameInput.trim();
    if (trimmed.length < 2 || trimmed.length > 80) {
      setFieldError("Name must be 2 to 80 characters.");
      return;
    }

    setFieldError("");
    setSaving(true);
    try {
      const res = await updateMyProfile({ name: trimmed });
      if (res?.user) {
        setProfile(res.user);
        setNameInput(res.user.name || trimmed);
        updateUser(res.user);
      }
      toast.success("Account updated");
    } catch (err) {
      setFieldError(err.message || "Could not update profile.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Shopper account"
        subtitle="Manage your profile details and review your store pickup holds."
        actions={
          <>
            <Link
              to="/reservations"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] border border-[#E7E5E4] bg-white px-4 text-[14px] font-medium text-[#1C1917] hover:bg-[#F5F5F4] dark:border-[#44403C] dark:bg-[#1C1917] dark:text-[#F5F5F4] dark:hover:bg-[#292524]"
            >
              <ClipboardList className="h-4 w-4" aria-hidden="true" />
              <span>My reservations</span>
            </Link>
            <Link
              to="/"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] bg-[#0F766E] px-4 text-[14px] font-medium text-white hover:bg-[#0D5D57]"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              <span>Browse stock</span>
            </Link>
          </>
        }
      />

      {loading ? <Skeleton count={2} variant="rows" /> : null}

      {!loading && loadError ? (
        <ErrorState
          title="Could not load account"
          message={loadError.message}
          code={loadError.code}
          onRetry={loadProfile}
        />
      ) : null}

      {!loading && !loadError && profile ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card className="space-y-4">
            <div className="flex items-center gap-2">
              <UserCheck className="h-5 w-5 text-[#0F766E] dark:text-[#5EEAD4]" aria-hidden="true" />
              <h2 className="text-[18px] font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
                Profile information
              </h2>
            </div>

            <dl className="space-y-2 rounded-[10px] border border-[#E7E5E4] bg-[#FAFAF7] p-3.5 text-[14px] dark:border-[#44403C] dark:bg-[#0C0A09]">
              <div className="flex justify-between gap-4">
                <dt className="text-[#57534E] dark:text-[#A8A29E]">Email</dt>
                <dd className="font-medium text-[#1C1917] dark:text-[#F5F5F4]">{profile.email}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[#57534E] dark:text-[#A8A29E]">Account role</dt>
                <dd className="font-medium text-[#0F766E] dark:text-[#5EEAD4]">Customer</dd>
              </div>
            </dl>

            <form onSubmit={handleSave} noValidate className="space-y-4">
              <Field label="Display name" htmlFor="account-name" required error={fieldError}>
                <Input
                  id="account-name"
                  maxLength={80}
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                />
              </Field>
              <Button type="submit" variant="primary" disabled={saving}>
                {saving ? "Saving..." : "Save profile"}
              </Button>
            </form>
          </Card>

          <Card className="space-y-3">
            <h2 className="text-[18px] font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
              Reservation privacy
            </h2>
            <p className="text-[15px] leading-relaxed text-[#57534E] dark:text-[#A8A29E]">
              When you reserve an item while signed in, it links directly to your account so you can
              inspect store contact details, get directions, or cancel your hold from any browser.
            </p>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
