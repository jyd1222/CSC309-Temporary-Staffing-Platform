import { useAuth } from "../../../contexts/AuthContext";
import { BusinessNegotiationsPage } from "../../business/pages";
import { RegularNegotiationsPage } from "../../regular/pages";

export default function RoleNegotiationsPage() {
  const { user } = useAuth();

  /*
   * Negotiation uses one public route path for both regular users and
   * businesses, but the page content should still be role-specific.
   * This small dispatcher keeps the route map clean while preserving
   * a dedicated implementation surface for each role.
   */
  if (user?.role === "business") {
    return <BusinessNegotiationsPage />;
  }

  return <RegularNegotiationsPage />;
}
