/* Codex completed: public landing page updated with a direct entry into the business directory. */

import { Link } from "react-router-dom";
import { useAuth } from "../../../contexts/AuthContext";
import { dashboardPathForRole } from "../../../utils/navigation";

const wrapperStyle = {
  display: "grid",
  gap: "1.5rem",
};

const heroStyle = {
  padding: "2rem",
  borderRadius: "20px",
  background:
    "linear-gradient(135deg, rgba(240,246,255,1) 0%, rgba(255,255,255,1) 100%)",
  border: "1px solid #d8e3f1",
};

const actionRowStyle = {
  display: "flex",
  flexWrap: "wrap",
  gap: "0.75rem",
};

const actionStyle = {
  display: "inline-block",
  padding: "0.8rem 1rem",
  borderRadius: "12px",
  border: "1px solid #bfd0e6",
  textDecoration: "none",
  color: "#123457",
  backgroundColor: "#ffffff",
};

const secondaryPanelStyle = {
  padding: "1.5rem",
  borderRadius: "18px",
  border: "1px solid #d7dbe0",
  backgroundColor: "#ffffff",
};

export default function HomePage() {
  const { user } = useAuth();

  /*
   * The landing page is the public orientation point for the whole system.
   * Even before the full A3 experience is implemented, this page should
   * help visitors understand:
   * - what the platform is for,
   * - how different roles enter the system,
   * - where authenticated users should go next.
   */
  return (
    <section style={wrapperStyle}>
      <div style={heroStyle}>
        <p style={{ marginTop: 0, color: "#3f5c7d", fontWeight: 600 }}>
          Temporary Staffing Platform
        </p>
        <h1 style={{ marginBottom: "0.75rem" }}>
          Connect dental professionals, clinics, and administrators through one workflow.
        </h1>
        <p style={{ lineHeight: 1.7, marginBottom: "1.25rem" }}>
          This frontend is being organized around the three A3 roles so we can
          incrementally build profile management, qualification review, job
          discovery, candidate invitation, and negotiation workflows.
        </p>

        <div style={actionRowStyle}>
          {user ? (
            <Link style={actionStyle} to={dashboardPathForRole(user.role)}>
              Go to your dashboard
            </Link>
          ) : (
            <>
              <Link style={actionStyle} to="/login">
                Login
              </Link>
              <Link style={actionStyle} to="/reset">
                Reset password
              </Link>
              <Link style={actionStyle} to="/register">
                Register as a user
              </Link>
              <Link style={actionStyle} to="/register/business">
                Register as a business
              </Link>
            </>
          )}

          {/*
           * The business directory is a public discovery surface required by A3.
           * Giving it a prominent call-to-action on the landing page makes the
           * public experience feel intentional instead of hidden behind the navbar.
           */}
          <Link style={actionStyle} to="/businesses">
            Browse businesses
          </Link>
        </div>
      </div>

      <section style={secondaryPanelStyle}>
        <h2 style={{ marginTop: 0 }}>Current build status</h2>
        <p style={{ lineHeight: 1.7, marginBottom: 0 }}>
          The authentication flow is working, and the rest of the app now has a
          clearer feature-based structure. The public entry experience now also
          covers business discovery and password reset, which makes the site
          feel closer to a complete platform instead of just a login shell.
        </p>
      </section>
    </section>
  );
}
