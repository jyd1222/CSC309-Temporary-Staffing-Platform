/* AI CITATION Codex completed: public business directory page now links each business to its public detail page. */
// AI CITATION; ALL THE CODE IN THIS FILE WAS WRITTEN BY OpenAI Codex
import { Link } from "react-router-dom";
import { useEffect, useMemo, useState } from "react";
import api from "../../../api/client";

const PAGE_SIZE = 6;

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

const searchRowStyle = {
  display: "flex",
  flexWrap: "wrap",
  gap: "0.75rem",
  alignItems: "center",
};

const inputStyle = {
  flex: "1 1 260px",
  minWidth: "220px",
  padding: "0.75rem 0.9rem",
  borderRadius: "12px",
  border: "1px solid #c9d2dc",
};

const buttonStyle = {
  padding: "0.75rem 1rem",
  borderRadius: "12px",
  border: "1px solid #bfd0e6",
  backgroundColor: "#eef4fb",
  cursor: "pointer",
};

const cardGridStyle = {
  display: "grid",
  gap: "1rem",
  gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
};

const cardStyle = {
  display: "block",
  padding: "1rem",
  borderRadius: "14px",
  border: "1px solid #d7dbe0",
  backgroundColor: "#fafbfc",
  color: "inherit",
  textDecoration: "none",
};

const paginationStyle = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  gap: "1rem",
  flexWrap: "wrap",
};

export default function BusinessesPage() {
  const [businesses, setBusinesses] = useState([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [appliedKeyword, setAppliedKeyword] = useState("");
  const [page, setPage] = useState(1);

  const totalPages = Math.max(1, Math.ceil(count / PAGE_SIZE));

  useEffect(() => {
    let ignore = false;

    /*
     * This effect owns the business-directory fetch cycle.
     * It reruns whenever the committed search term or current page changes.
     *
     * We intentionally separate `searchInput` from `appliedKeyword` so typing
     * in the search box does not spam the backend on every keystroke. That
     * keeps the flow simpler for now and gives us a clean place to add
     * debouncing later if we want a more reactive search experience.
     */
    async function loadBusinesses() {
      setLoading(true);
      setError("");

      const params = new URLSearchParams({
        page: String(page),
        limit: String(PAGE_SIZE),
      });

      if (appliedKeyword.trim()) {
        params.set("keyword", appliedKeyword.trim());
      }

      try {
        const data = await api.get(`/businesses?${params.toString()}`);

        if (!ignore) {
          setBusinesses(data.results || []);
          setCount(data.count || 0);
        }
      } catch (err) {
        if (!ignore) {
          setBusinesses([]);
          setCount(0);
          setError(err.message || "Failed to load businesses.");
        }
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    }

    loadBusinesses();

    return () => {
      /*
       * The ignore flag prevents late async responses from updating state after
       * the component unmounts or after a newer request has already started.
       * This is a lightweight safeguard for route changes and fast pagination.
       */
      ignore = true;
    };
  }, [appliedKeyword, page]);

  const summaryText = useMemo(() => {
    if (!appliedKeyword) {
      return `Showing public business accounts. ${count} total result${count === 1 ? "" : "s"}.`;
    }

    return `Showing results for "${appliedKeyword}". ${count} match${count === 1 ? "" : "es"} found.`;
  }, [appliedKeyword, count]);

  function handleSearchSubmit(event) {
    event.preventDefault();

    /*
     * Every new search resets the page back to 1 because the previous page
     * number may not exist in the filtered result set. Resetting here avoids
     * empty-looking screens caused purely by stale pagination state.
     */
    setPage(1);
    setAppliedKeyword(searchInput);
  }

  function handleClearSearch() {
    setSearchInput("");
    setAppliedKeyword("");
    setPage(1);
  }

  return (
    <section style={pageStyle}>
      <header style={panelStyle}>
        <p style={{ marginTop: 0, color: "#3f5c7d", fontWeight: 600 }}>
          Public Directory
        </p>
        <h1 style={{ marginBottom: "0.5rem" }}>Browse businesses</h1>
        <p style={{ lineHeight: 1.7, marginBottom: "1.25rem" }}>
          This page is the public business listing required by A3. It currently
          supports a keyword search plus server-driven pagination, and it is set
          up to grow into the future public business detail workflow.
        </p>

        <form onSubmit={handleSearchSubmit} style={searchRowStyle}>
          <input
            aria-label="Search businesses"
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search by business name, email, address, or phone"
            style={inputStyle}
            value={searchInput}
          />
          <button style={buttonStyle} type="submit">
            Search
          </button>
          <button onClick={handleClearSearch} style={buttonStyle} type="button">
            Clear
          </button>
        </form>
      </header>

      <section style={panelStyle}>
        <p style={{ marginTop: 0, color: "#4b6077" }}>{summaryText}</p>

        {loading && (
          <p style={{ marginBottom: 0 }}>
            Loading businesses from the backend...
          </p>
        )}

        {!loading && error && (
          <p style={{ color: "#a12626", marginBottom: 0 }}>{error}</p>
        )}

        {!loading && !error && businesses.length === 0 && (
          <p style={{ marginBottom: 0 }}>
            No businesses matched the current search. Try a different keyword.
          </p>
        )}

        {!loading && !error && businesses.length > 0 && (
          <>
            <div style={cardGridStyle}>
              {businesses.map((business) => (
                <Link
                  key={business.id}
                  style={cardStyle}
                  to={`/businesses/${business.id}`}
                >
                  {/*
                   * Each card is now a route transition into the public detail page.
                   * This is preferable to a button with imperative navigation because:
                   * 1. it preserves normal link semantics,
                   * 2. it makes the card keyboard-accessible by default,
                   * 3. it clearly communicates that the card itself is the entry point.
                   */}
                  <article>
                    <h2 style={{ marginTop: 0, marginBottom: "0.5rem" }}>
                      {business.business_name}
                    </h2>
                    <p style={{ margin: "0 0 0.5rem", lineHeight: 1.6 }}>
                      <strong>Email:</strong> {business.email}
                    </p>
                    <p style={{ margin: "0 0 0.5rem", lineHeight: 1.6 }}>
                      <strong>Phone:</strong> {business.phone_number || "Not provided"}
                    </p>
                    <p style={{ margin: 0, lineHeight: 1.6 }}>
                      <strong>Address:</strong> {business.postal_address || "Not provided"}
                    </p>
                  </article>
                </Link>
              ))}
            </div>

            <div style={{ ...paginationStyle, marginTop: "1.5rem" }}>
              <span>
                Page {page} of {totalPages}
              </span>

              <div style={{ display: "flex", gap: "0.75rem" }}>
                <button
                  disabled={page <= 1}
                  onClick={() => setPage((currentPage) => currentPage - 1)}
                  style={buttonStyle}
                  type="button"
                >
                  Previous
                </button>
                <button
                  disabled={page >= totalPages}
                  onClick={() => setPage((currentPage) => currentPage + 1)}
                  style={buttonStyle}
                  type="button"
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </section>
  );
}
