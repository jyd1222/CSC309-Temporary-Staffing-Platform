/* Codex completed: protected-route loading state now uses a small structured shell so auth bootstrap looks intentional instead of a raw paragraph. */

import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { dashboardPathForRole } from "../utils/navigation";
import styles from "./ProtectedRoute.module.css";

export default function ProtectedRoute({ children, roles }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  /*
   * Route protection is centralized in one component so that every page
   * follows the same rules for:
   * 1. waiting for the auth bootstrap to finish,
   * 2. redirecting anonymous visitors to login,
   * 3. redirecting authenticated users away from unauthorized pages.
   *
   * This avoids scattering slightly different permission checks across
   * many route definitions as the A3 surface area grows.
   */
  if (loading) {
    return (
      <section className={styles.wrapper}>
        <div className={styles.card}>
          <p className={styles.eyebrow}>Session bootstrap</p>
          <h1 className={styles.title}>Loading your session...</h1>
          <p className={styles.copy}>
            We are restoring the saved token and current user profile before
            deciding whether this protected route should render or redirect.
          </p>
        </div>
      </section>
    );
  }

  if (!user) {
    return <Navigate replace state={{ from: location }} to="/login" />;
  }

  if (roles && !roles.includes(user.role)) {
    return <Navigate replace to={dashboardPathForRole(user.role)} />;
  }

  return children;
}
