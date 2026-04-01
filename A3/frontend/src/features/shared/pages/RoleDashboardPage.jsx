import { Link } from "react-router-dom";
import { useAuth } from "../../../contexts/AuthContext";
import { navigationItemsForRole } from "../../../utils/navigation";

const DASHBOARD_CONTENT = {
  regular: {
    title: "Regular User Dashboard",
    summary:
      "Use this area to guide dental professionals through profile updates, qualification submission, job discovery, invitations, and negotiation status.",
  },
  business: {
    title: "Business Dashboard",
    summary:
      "Use this area to guide businesses through profile maintenance, job creation, candidate discovery, invitations, and negotiation follow-up.",
  },
  administrator: {
    title: "Administrator Dashboard",
    summary:
      "Use this area to manage user suspension, business verification, position type maintenance, qualification review, and system configuration values.",
  },
};

const cardGridStyle = {
  display: "grid",
  gap: "1rem",
  gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
};

const cardStyle = {
  display: "block",
  padding: "1rem",
  borderRadius: "14px",
  border: "1px solid #d7dbe0",
  textDecoration: "none",
  color: "inherit",
  backgroundColor: "#ffffff",
};

export default function RoleDashboardPage() {
  const { user } = useAuth();
  const roleConfig = DASHBOARD_CONTENT[user?.role] || {
    title: "Dashboard",
    summary: "Choose one of the available workflows below.",
  };

  const quickLinks = navigationItemsForRole(user?.role).filter(
    (item) => item.to !== "/" && item.to !== "/dashboard",
  );

  /*
   * The dashboard is intentionally role-aware.
   * Instead of one generic placeholder for every authenticated user, we
   * expose the most relevant next steps for the current role. This will
   * later become the natural place for stats, alerts, and time-sensitive
   * actions such as pending negotiations or qualification reviews.
   */
  return (
    <section style={{ display: "grid", gap: "1.5rem" }}>
      <div>
        <p style={{ margin: 0, color: "#4b6077", fontWeight: 600 }}>
          Signed in as {user?.role}
        </p>
        <h1 style={{ marginBottom: "0.5rem" }}>{roleConfig.title}</h1>
        <p style={{ lineHeight: 1.7, margin: 0 }}>{roleConfig.summary}</p>
      </div>

      <div>
        <h2 style={{ marginBottom: "0.75rem" }}>Quick links</h2>
        <div style={cardGridStyle}>
          {quickLinks.map((item) => (
            <Link key={item.to} style={cardStyle} to={item.to}>
              <strong>{item.label}</strong>
              <p style={{ marginBottom: 0, lineHeight: 1.6 }}>
                This route already exists in the app shell and is ready for the
                detailed A3 workflow to be implemented here.
              </p>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
