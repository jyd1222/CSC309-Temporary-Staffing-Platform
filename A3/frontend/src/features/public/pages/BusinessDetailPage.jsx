/* Codex completed: public business detail page added with explicit loading, error, and not-found handling. */

import { Link, useParams } from "react-router-dom";
import { useEffect, useState } from "react";
import api from "../../../api/client";

const pageStyle = {
  display: "grid",
  gap: "1.5rem",
};

const panelStyle = {
  padding: "1.5rem",
  borderRadius: "18px",
  border: "1px solid #d7dbe0",
  backgroundColor: "#ffffff",
};

const heroStyle = {
  display: "grid",
  gap: "1rem",
  gridTemplateColumns: "minmax(0, 180px) minmax(0, 1fr)",
  alignItems: "start",
};

const avatarStyle = {
  width: "100%",
  maxWidth: "180px",
  aspectRatio: "1 / 1",
  objectFit: "cover",
  borderRadius: "18px",
  border: "1px solid #d7dbe0",
  backgroundColor: "#f3f6f9",
};

const infoGridStyle = {
  display: "grid",
  gap: "0.9rem",
};

const backLinkStyle = {
  color: "#1f4d7a",
  textDecoration: "none",
  fontWeight: 600,
};

export default function BusinessDetailPage() {
  const { businessId } = useParams();
  const [business, setBusiness] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let ignore = false;

    /*
     * The detail page is driven by the route parameter because the business id
     * is the stable identifier already used by the backend API.
     * Reading it directly from the URL means this page works for:
     * - card clicks from the directory,
     * - bookmarked URLs,
     * - manual refreshes on the detail route.
     */
    async function loadBusiness() {
      setLoading(true);
      setError("");

      try {
        const data = await api.get(`/businesses/${businessId}`);

        if (!ignore) {
          setBusiness(data);
        }
      } catch (err) {
        if (!ignore) {
          setBusiness(null);
          setError(err.message || "Failed to load the business profile.");
        }
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    }

    loadBusiness();

    return () => {
      /*
       * As with the directory page, the ignore flag protects us from late
       * async updates after unmounting or quick route changes.
       */
      ignore = true;
    };
  }, [businessId]);

  return (
    <section style={pageStyle}>
      <div>
        <Link style={backLinkStyle} to="/businesses">
          Back to business directory
        </Link>
      </div>

      {loading && (
        <section style={panelStyle}>
          <p style={{ margin: 0 }}>Loading business profile...</p>
        </section>
      )}

      {!loading && error && (
        <section style={panelStyle}>
          <h1 style={{ marginTop: 0 }}>Business profile unavailable</h1>
          <p style={{ color: "#a12626", marginBottom: 0 }}>{error}</p>
        </section>
      )}

      {!loading && !error && !business && (
        <section style={panelStyle}>
          <h1 style={{ marginTop: 0 }}>Business not found</h1>
          <p style={{ marginBottom: 0 }}>
            The requested business profile could not be loaded.
          </p>
        </section>
      )}

      {!loading && !error && business && (
        <>
          <section style={panelStyle}>
            <div style={heroStyle}>
              {/*
               * The public detail endpoint already exposes avatar and biography,
               * so this layout is intentionally organized to highlight identity
               * and narrative first, rather than treating the page as only a
               * dense contact-information dump.
               */}
              <div>
                {business.avatar ? (
                  <img
                    alt={`${business.business_name} avatar`}
                    src={`${import.meta.env.VITE_BACKEND_URL || "http://localhost:3000"}${business.avatar}`}
                    style={avatarStyle}
                  />
                ) : (
                  <div style={avatarStyle} />
                )}
              </div>

              <div style={infoGridStyle}>
                <div>
                  <p style={{ margin: 0, color: "#46607f", fontWeight: 600 }}>
                    Public Business Profile
                  </p>
                  <h1 style={{ marginBottom: "0.5rem" }}>{business.business_name}</h1>
                  <p style={{ margin: 0, lineHeight: 1.7 }}>
                    {business.biography || "This business has not added a biography yet."}
                  </p>
                </div>
              </div>
            </div>
          </section>

          <section style={panelStyle}>
            <h2 style={{ marginTop: 0 }}>Contact and location</h2>

            {/*
             * This section intentionally renders only the fields that are public
             * in the backend response for unauthenticated visitors. That keeps
             * the UI honest with respect to backend authorization rules and makes
             * code review easier because reviewers can map visible fields directly
             * to the API contract.
             */}
            <p style={{ margin: "0 0 0.75rem", lineHeight: 1.7 }}>
              <strong>Email:</strong> {business.email}
            </p>
            <p style={{ margin: "0 0 0.75rem", lineHeight: 1.7 }}>
              <strong>Phone:</strong> {business.phone_number || "Not provided"}
            </p>
            <p style={{ margin: "0 0 0.75rem", lineHeight: 1.7 }}>
              <strong>Address:</strong> {business.postal_address || "Not provided"}
            </p>
            <p style={{ margin: 0, lineHeight: 1.7 }}>
              <strong>Location:</strong>{" "}
              {business.location
                ? `${business.location.lat}, ${business.location.lon}`
                : "Not provided"}
            </p>
          </section>
        </>
      )}
    </section>
  );
}
