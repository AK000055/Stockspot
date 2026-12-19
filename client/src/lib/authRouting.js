// Role-based home path resolution for admin and platform reviewer portals.

export function getRoleHomePath(role) {
  if (role === "store_admin") {
    return "/dashboard";
  }
  if (role === "platform_reviewer") {
    return "/reviewer";
  }
  return "/admin/login";
}

export function getRoleHomeLabel(role) {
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
  if (role !== "store_admin" && role !== "platform_reviewer") {
    return "/admin/login";
  }

  const fromPathname =
    typeof fromLocation?.pathname === "string" ? fromLocation.pathname : "";
  const fromSearch = typeof fromLocation?.search === "string" ? fromLocation.search : "";

  if (!fromPathname) {
    return defaultPath;
  }

  if (role === "platform_reviewer") {
    return fromPathname.startsWith("/reviewer") ? `${fromPathname}${fromSearch}` : "/reviewer";
  }

  if (fromPathname.startsWith("/dashboard") || fromPathname.startsWith("/stores/")) {
    return `${fromPathname}${fromSearch}`;
  }

  return "/dashboard";
}
