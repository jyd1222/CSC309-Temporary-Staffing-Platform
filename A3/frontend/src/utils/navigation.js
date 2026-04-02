/* Codex completed: centralized navigation metadata extended with a public business directory link. */

/*
 * Navigation metadata lives in one shared module so the navbar, dashboards,
 * and redirect logic all read from the same source of truth.
 * This is especially important in A3 because every role sees a different
 * slice of the application, and those slices will keep changing as more
 * workflows are implemented.
 */
export const DASHBOARD_PATH_BY_ROLE = {
  regular: "/dashboard",
  business: "/dashboard",
  administrator: "/dashboard",
};

const PUBLIC_BUSINESS_DIRECTORY_LINK = {
  to: "/businesses",
  label: "Businesses",
};

export const NAV_ITEMS_BY_ROLE = {
  guest: [
    { to: "/", label: "Home" },
    PUBLIC_BUSINESS_DIRECTORY_LINK,
    { to: "/login", label: "Login" },
    { to: "/register", label: "Register" },
    { to: "/register/business", label: "Register Business" },
    { to: "/activate", label: "Activate" },
  ],
  regular: [
    { to: "/", label: "Home" },
    PUBLIC_BUSINESS_DIRECTORY_LINK,
    { to: "/dashboard", label: "Dashboard" },
    { to: "/profile", label: "Profile" },
    { to: "/jobs", label: "Jobs" },
    { to: "/qualifications", label: "Qualifications" },
    { to: "/negotiations", label: "Negotiations" },
  ],
  business: [
    { to: "/", label: "Home" },
    PUBLIC_BUSINESS_DIRECTORY_LINK,
    { to: "/dashboard", label: "Dashboard" },
    { to: "/business/profile", label: "Business Profile" },
    { to: "/business/jobs", label: "My Jobs" },
    { to: "/negotiations", label: "Negotiations" },
  ],
  administrator: [
    { to: "/", label: "Home" },
    PUBLIC_BUSINESS_DIRECTORY_LINK,
    { to: "/dashboard", label: "Dashboard" },
    { to: "/admin/users", label: "Users" },
    { to: "/admin/businesses", label: "Businesses" },
    { to: "/admin/position-types", label: "Position Types" },
    { to: "/admin/qualifications", label: "Qualifications" },
    { to: "/admin/system", label: "System" },
  ],
};

export function dashboardPathForRole(role) {
  return DASHBOARD_PATH_BY_ROLE[role] || "/";
}

export function navigationItemsForRole(role) {
  return NAV_ITEMS_BY_ROLE[role] || NAV_ITEMS_BY_ROLE.guest;
}
