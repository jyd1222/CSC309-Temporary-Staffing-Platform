/* Codex completed: the shared navbar now uses a dedicated CSS module and clearer structure so role-aware navigation is easier to review and maintain. */

import { NavLink } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { navigationItemsForRole } from "../utils/navigation";
import styles from "./Navbar.module.css";

export default function Navbar() {
  const { user, logout } = useAuth();
  const role = user?.role || "guest";
  const items = navigationItemsForRole(role);

  /*
   * The navbar is driven by shared navigation metadata instead of hard-coded
   * role branches. That keeps the visible links, dashboard cards, and future
   * redirect logic aligned as we add or rename routes during A3.
   */
  return (
    <nav className={styles.nav}>
      {items.map((item) => (
        <NavLink
          className={({ isActive }) =>
            isActive ? `${styles.link} ${styles.linkActive}` : styles.link
          }
          key={item.to}
          to={item.to}
        >
          {item.label}
        </NavLink>
      ))}

      {user && (
        <button className={styles.logoutButton} onClick={logout}>
          Logout
        </button>
      )}
    </nav>
  );
}
