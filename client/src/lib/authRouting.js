// Role-based home path resolution across customer, store admin, and platform reviewer portals.

export function getRoleHomePath(role) {
  if (role === "customer") {
    return "/reservations";
  }
  if (role === "store_admin") {
    return "/dashboard";
  }
  if (role === "platform_reviewer") {
    return "/reviewer";
  }
  return "/admin/login";
}

export function getRoleHomeLabel(role) {
  if (role === "customer") {
    return "Go to My Reservations";
  }
  if (role === "store_admin") {
    return "Go to Store Dashboard";
  }
  if (role === "platform_reviewer") {
    return "Go to Verification Queue";
  }
  return "Back to Sign In";
}

export function getPostLoginPath(role, fromLocation) {
  const defaultPath = getRoleHomePath(role);
  if (role !== "customer" && role !== "store_admin" && role !== "platform_reviewer") {
    return "/admin/login";
  }

  const fromPathname =
    typeof fromLocation?.pathname === "string" ? fromLocation.pathname : "";
  const fromSearch = typeof fromLocation?.search === "string" ? fromLocation.search : "";

  if (!fromPathname) {
    return defaultPath;
  }

  if (role === "customer") {
    if (
      fromPathname.startsWith("/reservations") ||
      fromPathname.startsWith("/account") ||
      fromPathname.startsWith("/holds/")
    ) {
      return `${fromPathname}${fromSearch}`;
    }
    return "/reservations";
  }

  if (role === "platform_reviewer") {
    return fromPathname.startsWith("/reviewer") || fromPathname.startsWith("/admin/verification")
      ? `${fromPathname}${fromSearch}`
      : "/reviewer";
  }

  if (
    fromPathname.startsWith("/dashboard") ||
    fromPathname.startsWith("/admin/dashboard") ||
    fromPathname.startsWith("/stores/")
  ) {
    return `${fromPathname}${fromSearch}`;
  }

  return "/dashboard";
}
