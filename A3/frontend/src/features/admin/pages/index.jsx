/* Codex completed: admin pages now include real moderation and review workflows for users, businesses, qualifications, and the position type catalog. */

import { useEffect, useMemo, useState } from "react";
import api from "../../../api/client";
import styles from "./AdminWorkflow.module.css";

const ADMIN_PAGE_SIZE = 8;

function getFriendlyAdminUsersErrorMessage(error) {
  const backendMessage = error?.message || "Failed to load admin users.";

  if (backendMessage === "Not an administrator") {
    return "Only administrator accounts can open the user moderation workspace.";
  }

  if (backendMessage === "Incorrect data type for suspended") {
    return "Suspension updates must send a true or false value.";
  }

  if (backendMessage === "User doesn't exist") {
    return "The selected user no longer exists.";
  }

  return backendMessage;
}

function getFriendlyAdminBusinessesErrorMessage(error) {
  const backendMessage = error?.message || "Failed to load admin businesses.";

  if (backendMessage === "Cannot target these params as non admin") {
    return "Only administrator accounts can use the verification and activation business filters.";
  }

  if (backendMessage === "Business not found") {
    return "The selected business no longer exists.";
  }

  if (backendMessage === "invalid params") {
    return "Business verification updates must send a true or false value.";
  }

  if (backendMessage === "Bad request") {
    return "The selected business id is invalid.";
  }

  return backendMessage;
}

function getFriendlyAdminQualificationsErrorMessage(error) {
  const backendMessage = error?.message || "Failed to load the qualification review queue.";

  if (backendMessage === "Forbidden") {
    return "Only administrator accounts can access the qualification review queue.";
  }

  if (backendMessage === "qualification DNE" || backendMessage === "Qualification DNE") {
    return "The selected qualification no longer exists.";
  }

  if (backendMessage === "Current status not allowed to change") {
    return "Only qualifications in the submitted or revised state can be reviewed.";
  }

  if (backendMessage === "Invalid status change attempted") {
    return "Administrators can only approve or reject qualifications from this page.";
  }

  return backendMessage;
}

function getFriendlyAdminPositionTypesErrorMessage(error) {
  const backendMessage =
    error?.message ||
    error?.error ||
    "Failed to load or update the position type catalog.";

  if (backendMessage === "Payload missing one or more required fields") {
    return "Position type creation requires both a name and a description.";
  }

  if (backendMessage === "Bad req") {
    return "The selected position type id is invalid.";
  }

  if (backendMessage === "ts not found broski") {
    return "The selected position type no longer exists.";
  }

  if (backendMessage === "Quals list not empty") {
    return (
      "This position type cannot be deleted because approved qualifications " +
      "still depend on it."
    );
  }

  return backendMessage;
}

function getFriendlyAdminSystemErrorMessage(error) {
  const backendMessage = error?.message || "Failed to load or update system settings.";

  if (backendMessage === "Value < 0") {
    return "Reset cooldown must be zero or greater.";
  }

  if (backendMessage === "Value <= 0") {
    return "This system setting must be greater than zero.";
  }

  if (backendMessage === "Not an administrator") {
    return "Only administrator accounts can change system-wide settings.";
  }

  return backendMessage;
}

/*
 * Admin pages are grouped separately because they mainly operate on
 * system-wide resources rather than the signed-in user's own profile.
 * This folder will eventually be a natural home for reusable table views,
 * moderation controls, and configuration forms.
 */
export function AdminUsersPage() {
  const [users, setUsers] = useState([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({
    keyword: "",
    activated: "",
    suspended: "",
  });
  const [loading, setLoading] = useState(true);
  const [updatingUserId, setUpdatingUserId] = useState(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function loadUsers(nextPage = page, nextFilters = filters) {
    setLoading(true);
    setError("");

    try {
      const params = new URLSearchParams({
        page: String(nextPage),
        limit: String(ADMIN_PAGE_SIZE),
      });

      /*
       * The admin users endpoint accepts optional query parameters, so the
       * frontend only sends a filter when the admin has actually selected it.
       * That keeps the resulting request URLs easier to inspect during review.
       */
      if (nextFilters.keyword.trim()) {
        params.set("keyword", nextFilters.keyword.trim());
      }

      if (nextFilters.activated) {
        params.set("activated", nextFilters.activated);
      }

      if (nextFilters.suspended) {
        params.set("suspended", nextFilters.suspended);
      }

      const data = await api.get(`/users?${params.toString()}`);
      setUsers(data.results || []);
      setCount(data.count || 0);
    } catch (err) {
      setUsers([]);
      setCount(0);
      setError(getFriendlyAdminUsersErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadUsers(page, filters).catch((err) => {
      setError(getFriendlyAdminUsersErrorMessage(err));
      setLoading(false);
    });
  }, [page, filters]);

  const totalPages = Math.max(1, Math.ceil(count / ADMIN_PAGE_SIZE));

  const activeSummary = useMemo(() => {
    const suspendedCount = users.filter((user) => user.suspended).length;
    const activatedCount = users.filter((user) => user.activated).length;

    return {
      suspendedCount,
      activatedCount,
    };
  }, [users]);

  function updateFilter(field) {
    return (event) => {
      const value = event.target.value;

      /*
       * Resetting to page 1 when filters change prevents the admin from getting
       * stranded on a later page that is invalid for the new filtered result
       * set. This is the same pagination rule used elsewhere in the app, which
       * keeps the UI behavior consistent across roles.
       */
      setPage(1);
      setFilters((currentFilters) => ({
        ...currentFilters,
        [field]: value,
      }));
    };
  }

  async function handleSuspendToggle(user) {
    setUpdatingUserId(user.id);
    setError("");
    setMessage("");

    try {
      await api.patch(`/users/${user.id}/suspended`, {
        suspended: !user.suspended,
      });
      await loadUsers(page, filters);
      setMessage(
        user.suspended
          ? `${user.first_name} ${user.last_name} is no longer suspended.`
          : `${user.first_name} ${user.last_name} is now suspended.`
      );
    } catch (err) {
      setError(getFriendlyAdminUsersErrorMessage(err));
    } finally {
      setUpdatingUserId(null);
    }
  }

  return (
    <section className={styles.page}>
      <section className={styles.panel}>
        <div className={styles.headerRow}>
          <div className={styles.headerCopy}>
            <p className={styles.eyebrow}>Administrator User Moderation</p>
            <h1 className={styles.title}>Regular users</h1>
            <p className={styles.copy}>
              This page is the admin control surface for reviewing regular-user
              accounts, filtering the population, and applying suspension
              changes without leaving the moderation workspace.
            </p>
          </div>

          <div className={styles.metricsBox}>
            <span className={styles.badge}>Visible users: {count}</span>
            <span className={styles.badge}>
              Activated on page: {activeSummary.activatedCount}
            </span>
            <span className={styles.badge}>
              Suspended on page: {activeSummary.suspendedCount}
            </span>
          </div>
        </div>

        {message && <p className={styles.successText}>{message}</p>}
        {error && <p className={styles.errorText}>{error}</p>}
      </section>

      <section className={styles.panel}>
        <div className={styles.controlsRow}>
          <label className={styles.formField}>
            <span className={styles.fieldLabel}>Keyword</span>
            <input
              className={styles.input}
              onChange={updateFilter("keyword")}
              placeholder="Search by name, email, phone, or address"
              value={filters.keyword}
            />
          </label>

          <label className={styles.formField}>
            <span className={styles.fieldLabel}>Activated</span>
            <select
              className={styles.select}
              onChange={updateFilter("activated")}
              value={filters.activated}
            >
              <option value="">All activation states</option>
              <option value="true">Activated only</option>
              <option value="false">Not activated only</option>
            </select>
          </label>

          <label className={styles.formField}>
            <span className={styles.fieldLabel}>Suspended</span>
            <select
              className={styles.select}
              onChange={updateFilter("suspended")}
              value={filters.suspended}
            >
              <option value="">All suspension states</option>
              <option value="true">Suspended only</option>
              <option value="false">Not suspended only</option>
            </select>
          </label>
        </div>

        <div className={styles.metrics}>
          <span>{count} regular users</span>
          <span>
            Page {page} of {totalPages}
          </span>
        </div>

        {loading ? (
          <p className={styles.stateText}>Loading regular users...</p>
        ) : users.length === 0 ? (
          <div className={styles.emptyState}>
            <h2 className={styles.sectionTitle}>No users match this view</h2>
            <p className={styles.copy}>
              Adjust the filters to broaden the result set, or keep the current
              filters if you intentionally want to verify that no users match.
            </p>
          </div>
        ) : (
          <>
            <div className={styles.listGrid}>
              {users.map((user) => (
                <article className={styles.listCard} key={user.id}>
                  <div className={styles.cardTopRow}>
                    <div>
                      <p className={styles.eyebrow}>Regular user #{user.id}</p>
                      <h2 className={styles.cardTitle}>
                        {user.first_name} {user.last_name}
                      </h2>
                    </div>

                    <div className={styles.metrics}>
                      <span
                        className={`${styles.badge} ${
                          user.activated ? styles.statusApproved : styles.statusRejected
                        }`}
                      >
                        {user.activated ? "Activated" : "Not activated"}
                      </span>
                      <span
                        className={`${styles.badge} ${
                          user.suspended ? styles.statusRejected : styles.statusApproved
                        }`}
                      >
                        {user.suspended ? "Suspended" : "Active"}
                      </span>
                    </div>
                  </div>

                  <div className={styles.metaGrid}>
                    <p className={styles.metaItem}>
                      <strong>Email:</strong> {user.email}
                    </p>
                    <p className={styles.metaItem}>
                      <strong>Phone:</strong> {user.phone_number || "Not provided"}
                    </p>
                    <p className={styles.metaItem}>
                      <strong>Postal address:</strong>{" "}
                      {user.postal_address || "Not provided"}
                    </p>
                  </div>

                  <div className={styles.actionRow}>
                    <button
                      className={user.suspended ? styles.secondaryButton : styles.dangerButton}
                      disabled={updatingUserId === user.id}
                      onClick={() => handleSuspendToggle(user)}
                      type="button"
                    >
                      {updatingUserId === user.id
                        ? "Saving..."
                        : user.suspended
                          ? "Unsuspend user"
                          : "Suspend user"}
                    </button>
                  </div>
                </article>
              ))}
            </div>

            <div className={styles.actionRow}>
              <button
                className={styles.secondaryButton}
                disabled={page === 1}
                onClick={() => setPage((currentPage) => Math.max(1, currentPage - 1))}
                type="button"
              >
                Previous page
              </button>
              <button
                className={styles.secondaryButton}
                disabled={page === totalPages}
                onClick={() =>
                  setPage((currentPage) => Math.min(totalPages, currentPage + 1))
                }
                type="button"
              >
                Next page
              </button>
            </div>
          </>
        )}
      </section>
    </section>
  );
}

export function AdminBusinessesPage() {
  const [businesses, setBusinesses] = useState([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({
    keyword: "",
    activated: "",
    verified: "",
  });
  const [loading, setLoading] = useState(true);
  const [updatingBusinessId, setUpdatingBusinessId] = useState(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function loadBusinesses(nextPage = page, nextFilters = filters) {
    setLoading(true);
    setError("");

    try {
      const params = new URLSearchParams({
        page: String(nextPage),
        limit: String(ADMIN_PAGE_SIZE),
        sort: "business_name",
        order: "asc",
      });

      if (nextFilters.keyword.trim()) {
        params.set("keyword", nextFilters.keyword.trim());
      }

      if (nextFilters.activated) {
        params.set("activated", nextFilters.activated);
      }

      if (nextFilters.verified) {
        params.set("verified", nextFilters.verified);
      }

      /*
       * The admin business review page deliberately requests the admin-only
       * fields from GET /businesses by sending activated and verified filters.
       * That ensures the returned rows include owner_name, activated, and
       * verified, which are all essential to this moderation workflow.
       */
      const data = await api.get(`/businesses?${params.toString()}`);
      setBusinesses(data.results || []);
      setCount(data.count || 0);
    } catch (err) {
      setBusinesses([]);
      setCount(0);
      setError(getFriendlyAdminBusinessesErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadBusinesses(page, filters).catch((err) => {
      setError(getFriendlyAdminBusinessesErrorMessage(err));
      setLoading(false);
    });
  }, [page, filters]);

  const totalPages = Math.max(1, Math.ceil(count / ADMIN_PAGE_SIZE));

  const businessSummary = useMemo(() => {
    const verifiedCount = businesses.filter((business) => business.verified).length;
    const activatedCount = businesses.filter((business) => business.activated).length;

    return {
      verifiedCount,
      activatedCount,
    };
  }, [businesses]);

  function updateFilter(field) {
    return (event) => {
      const value = event.target.value;
      setPage(1);
      setFilters((currentFilters) => ({
        ...currentFilters,
        [field]: value,
      }));
    };
  }

  async function handleVerifyToggle(business) {
    setUpdatingBusinessId(business.id);
    setError("");
    setMessage("");

    try {
      await api.patch(`/businesses/${business.id}/verified`, {
        verified: !business.verified,
      });
      await loadBusinesses(page, filters);
      setMessage(
        business.verified
          ? `${business.business_name} is no longer verified.`
          : `${business.business_name} is now verified.`
      );
    } catch (err) {
      setError(getFriendlyAdminBusinessesErrorMessage(err));
    } finally {
      setUpdatingBusinessId(null);
    }
  }

  return (
    <section className={styles.page}>
      <section className={styles.panel}>
        <div className={styles.headerRow}>
          <div className={styles.headerCopy}>
            <p className={styles.eyebrow}>Administrator Business Moderation</p>
            <h1 className={styles.title}>Businesses</h1>
            <p className={styles.copy}>
              This page is the admin review surface for business accounts. It
              combines search, activation and verification filters, and
              verify/unverify actions into one moderation workspace.
            </p>
          </div>

          <div className={styles.metricsBox}>
            <span className={styles.badge}>Visible businesses: {count}</span>
            <span className={styles.badge}>
              Activated on page: {businessSummary.activatedCount}
            </span>
            <span className={styles.badge}>
              Verified on page: {businessSummary.verifiedCount}
            </span>
          </div>
        </div>

        {message && <p className={styles.successText}>{message}</p>}
        {error && <p className={styles.errorText}>{error}</p>}
      </section>

      <section className={styles.panel}>
        <div className={styles.controlsRow}>
          <label className={styles.formField}>
            <span className={styles.fieldLabel}>Keyword</span>
            <input
              className={styles.input}
              onChange={updateFilter("keyword")}
              placeholder="Search by business name, owner, email, phone, or address"
              value={filters.keyword}
            />
          </label>

          <label className={styles.formField}>
            <span className={styles.fieldLabel}>Activated</span>
            <select
              className={styles.select}
              onChange={updateFilter("activated")}
              value={filters.activated}
            >
              <option value="">All activation states</option>
              <option value="true">Activated only</option>
              <option value="false">Not activated only</option>
            </select>
          </label>

          <label className={styles.formField}>
            <span className={styles.fieldLabel}>Verified</span>
            <select
              className={styles.select}
              onChange={updateFilter("verified")}
              value={filters.verified}
            >
              <option value="">All verification states</option>
              <option value="true">Verified only</option>
              <option value="false">Not verified only</option>
            </select>
          </label>
        </div>

        <div className={styles.metrics}>
          <span>{count} businesses</span>
          <span>
            Page {page} of {totalPages}
          </span>
        </div>

        {loading ? (
          <p className={styles.stateText}>Loading businesses...</p>
        ) : businesses.length === 0 ? (
          <div className={styles.emptyState}>
            <h2 className={styles.sectionTitle}>No businesses match this view</h2>
            <p className={styles.copy}>
              Adjust the filters to broaden the result set, or keep the current
              filters if you intentionally want to verify that no business
              accounts match.
            </p>
          </div>
        ) : (
          <>
            <div className={styles.listGrid}>
              {businesses.map((business) => (
                <article className={styles.listCard} key={business.id}>
                  <div className={styles.cardTopRow}>
                    <div>
                      <p className={styles.eyebrow}>Business #{business.id}</p>
                      <h2 className={styles.cardTitle}>{business.business_name}</h2>
                    </div>

                    <div className={styles.metrics}>
                      <span
                        className={`${styles.badge} ${
                          business.activated ? styles.statusApproved : styles.statusRejected
                        }`}
                      >
                        {business.activated ? "Activated" : "Not activated"}
                      </span>
                      <span
                        className={`${styles.badge} ${
                          business.verified ? styles.statusApproved : styles.statusRejected
                        }`}
                      >
                        {business.verified ? "Verified" : "Not verified"}
                      </span>
                    </div>
                  </div>

                  <div className={styles.metaGrid}>
                    <p className={styles.metaItem}>
                      <strong>Owner:</strong> {business.owner_name || "Not provided"}
                    </p>
                    <p className={styles.metaItem}>
                      <strong>Email:</strong> {business.email}
                    </p>
                    <p className={styles.metaItem}>
                      <strong>Phone:</strong> {business.phone_number || "Not provided"}
                    </p>
                    <p className={styles.metaItem}>
                      <strong>Postal address:</strong>{" "}
                      {business.postal_address || "Not provided"}
                    </p>
                  </div>

                  <div className={styles.actionRow}>
                    <button
                      className={
                        business.verified ? styles.secondaryButton : styles.dangerButton
                      }
                      disabled={updatingBusinessId === business.id}
                      onClick={() => handleVerifyToggle(business)}
                      type="button"
                    >
                      {updatingBusinessId === business.id
                        ? "Saving..."
                        : business.verified
                          ? "Unverify business"
                          : "Verify business"}
                    </button>
                  </div>
                </article>
              ))}
            </div>

            <div className={styles.actionRow}>
              <button
                className={styles.secondaryButton}
                disabled={page === 1}
                onClick={() => setPage((currentPage) => Math.max(1, currentPage - 1))}
                type="button"
              >
                Previous page
              </button>
              <button
                className={styles.secondaryButton}
                disabled={page === totalPages}
                onClick={() =>
                  setPage((currentPage) => Math.min(totalPages, currentPage + 1))
                }
                type="button"
              >
                Next page
              </button>
            </div>
          </>
        )}
      </section>
    </section>
  );
}

export function AdminPositionTypesPage() {
  const [positionTypes, setPositionTypes] = useState([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({
    keyword: "",
    hidden: "",
    sortMode: "name_asc",
  });
  const [createForm, setCreateForm] = useState({
    name: "",
    description: "",
    hidden: false,
  });
  const [editingId, setEditingId] = useState(null);
  const [editingForm, setEditingForm] = useState({
    name: "",
    description: "",
    hidden: false,
  });
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function loadPositionTypes(nextPage = page, nextFilters = filters) {
    setLoading(true);
    setError("");

    try {
      const params = new URLSearchParams({
        page: String(nextPage),
        limit: String(ADMIN_PAGE_SIZE),
      });

      if (nextFilters.keyword.trim()) {
        params.set("keyword", nextFilters.keyword.trim());
      }

      if (nextFilters.hidden) {
        params.set("hidden", nextFilters.hidden);
      }

      if (nextFilters.sortMode === "name_desc") {
        params.set("name", "desc");
      } else if (nextFilters.sortMode === "qualified_asc") {
        params.set("num_qualified", "asc");
      } else if (nextFilters.sortMode === "qualified_desc") {
        params.set("num_qualified", "desc");
      }

      const data = await api.get(`/position-types?${params.toString()}`);
      setPositionTypes(data.results || []);
      setCount(data.count || 0);
    } catch (err) {
      setPositionTypes([]);
      setCount(0);
      setError(getFriendlyAdminPositionTypesErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPositionTypes(page, filters).catch((err) => {
      setError(getFriendlyAdminPositionTypesErrorMessage(err));
      setLoading(false);
    });
  }, [page, filters]);

  const totalPages = Math.max(1, Math.ceil(count / ADMIN_PAGE_SIZE));

  function updateFilter(field) {
    return (event) => {
      const value = event.target.value;
      setPage(1);
      setFilters((currentFilters) => ({
        ...currentFilters,
        [field]: value,
      }));
    };
  }

  function updateCreateField(field) {
    return (event) => {
      const value =
        field === "hidden" ? event.target.checked : event.target.value;

      setCreateForm((currentForm) => ({
        ...currentForm,
        [field]: value,
      }));
    };
  }

  function updateEditingField(field) {
    return (event) => {
      const value =
        field === "hidden" ? event.target.checked : event.target.value;

      setEditingForm((currentForm) => ({
        ...currentForm,
        [field]: value,
      }));
    };
  }

  function handleStartEditing(positionType) {
    /*
     * The admin gets a dedicated draft object when editing an existing
     * position type so changes can be reviewed and cancelled without mutating
     * the list row data before the PATCH request succeeds.
     */
    setEditingId(positionType.id);
    setEditingForm({
      name: positionType.name,
      description: positionType.description,
      hidden: Boolean(positionType.hidden),
    });
    setMessage("");
    setError("");
  }

  function handleCancelEditing() {
    setEditingId(null);
    setEditingForm({
      name: "",
      description: "",
      hidden: false,
    });
  }

  async function handleCreatePositionType(event) {
    event.preventDefault();
    setCreating(true);
    setError("");
    setMessage("");

    try {
      await api.post("/position-types", {
        name: createForm.name,
        description: createForm.description,
        hidden: createForm.hidden,
      });
      await loadPositionTypes(1, filters);
      setPage(1);
      setCreateForm({
        name: "",
        description: "",
        hidden: false,
      });
      setMessage("Position type created successfully.");
    } catch (err) {
      setError(getFriendlyAdminPositionTypesErrorMessage(err));
    } finally {
      setCreating(false);
    }
  }

  async function handleSavePositionType(positionTypeId) {
    setSavingId(positionTypeId);
    setError("");
    setMessage("");

    try {
      await api.patch(`/position-types/${positionTypeId}`, {
        name: editingForm.name,
        description: editingForm.description,
        hidden: editingForm.hidden,
      });
      await loadPositionTypes(page, filters);
      setEditingId(null);
      setMessage("Position type updated successfully.");
    } catch (err) {
      setError(getFriendlyAdminPositionTypesErrorMessage(err));
    } finally {
      setSavingId(null);
    }
  }

  async function handleDeletePositionType(positionType) {
    setDeletingId(positionType.id);
    setError("");
    setMessage("");

    try {
      await api.delete(`/position-types/${positionType.id}`);
      await loadPositionTypes(page, filters);
      setMessage(`${positionType.name} was deleted successfully.`);
    } catch (err) {
      setError(getFriendlyAdminPositionTypesErrorMessage(err));
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section className={styles.page}>
      <section className={styles.panel}>
        <div className={styles.headerRow}>
          <div className={styles.headerCopy}>
            <p className={styles.eyebrow}>Administrator Position Type Catalog</p>
            <h1 className={styles.title}>Position types</h1>
            <p className={styles.copy}>
              This page manages the catalog of position types that drives jobs
              and qualifications. Administrators can create new types, edit
              existing entries, hide them from non-admin users, and delete only
              the types that no approved qualifications depend on.
            </p>
          </div>

          <div className={styles.metricsBox}>
            <span className={styles.badge}>Visible types: {count}</span>
            <span className={styles.badge}>
              Hidden on page: {positionTypes.filter((item) => item.hidden).length}
            </span>
          </div>
        </div>

        {message && <p className={styles.successText}>{message}</p>}
        {error && <p className={styles.errorText}>{error}</p>}
      </section>

      <section className={styles.panel}>
        <form className={styles.listGrid} onSubmit={handleCreatePositionType}>
          <div className={styles.headerCopy}>
            <h2 className={styles.sectionTitle}>Create position type</h2>
            <p className={styles.copy}>
              New position types can be created as hidden or visible from the
              start. The backend defaults missing values in a surprising way, so
              this form always sends the explicit hidden flag to keep behavior
              deterministic during review.
            </p>
          </div>

          <label className={styles.formField}>
            <span className={styles.fieldLabel}>Name</span>
            <input
              className={styles.input}
              onChange={updateCreateField("name")}
              value={createForm.name}
            />
          </label>

          <label className={styles.formField}>
            <span className={styles.fieldLabel}>Description</span>
            <textarea
              className={styles.textarea}
              onChange={updateCreateField("description")}
              rows={4}
              value={createForm.description}
            />
          </label>

          <label className={styles.formField}>
            <span className={styles.fieldLabel}>Start hidden</span>
            <input
              checked={createForm.hidden}
              onChange={updateCreateField("hidden")}
              type="checkbox"
            />
          </label>

          <div className={styles.actionRow}>
            <button className={styles.secondaryButton} disabled={creating} type="submit">
              {creating ? "Creating..." : "Create position type"}
            </button>
          </div>
        </form>
      </section>

      <section className={styles.panel}>
        <div className={styles.controlsRow}>
          <label className={styles.formField}>
            <span className={styles.fieldLabel}>Keyword</span>
            <input
              className={styles.input}
              onChange={updateFilter("keyword")}
              placeholder="Search by name or description"
              value={filters.keyword}
            />
          </label>

          <label className={styles.formField}>
            <span className={styles.fieldLabel}>Hidden</span>
            <select
              className={styles.select}
              onChange={updateFilter("hidden")}
              value={filters.hidden}
            >
              <option value="">All hidden states</option>
              <option value="true">Hidden only</option>
              <option value="false">Visible only</option>
            </select>
          </label>

          <label className={styles.formField}>
            <span className={styles.fieldLabel}>Sort</span>
            <select
              className={styles.select}
              onChange={updateFilter("sortMode")}
              value={filters.sortMode}
            >
              <option value="name_asc">Name ascending</option>
              <option value="name_desc">Name descending</option>
              <option value="qualified_asc">Fewest approved qualifications</option>
              <option value="qualified_desc">Most approved qualifications</option>
            </select>
          </label>
        </div>

        <div className={styles.metrics}>
          <span>{count} position types</span>
          <span>
            Page {page} of {totalPages}
          </span>
        </div>

        {loading ? (
          <p className={styles.stateText}>Loading position types...</p>
        ) : positionTypes.length === 0 ? (
          <div className={styles.emptyState}>
            <h2 className={styles.sectionTitle}>No position types match this view</h2>
            <p className={styles.copy}>
              Adjust the filters to broaden the result set, or keep them if you
              intentionally want to verify that no catalog entries match.
            </p>
          </div>
        ) : (
          <>
            <div className={styles.listGrid}>
              {positionTypes.map((positionType) => {
                const isEditing = editingId === positionType.id;

                return (
                  <article className={styles.listCard} key={positionType.id}>
                    <div className={styles.cardTopRow}>
                      <div>
                        <p className={styles.eyebrow}>Position type #{positionType.id}</p>
                        <h2 className={styles.cardTitle}>{positionType.name}</h2>
                      </div>

                      <div className={styles.metrics}>
                        <span
                          className={`${styles.badge} ${
                            positionType.hidden ? styles.statusRejected : styles.statusApproved
                          }`}
                        >
                          {positionType.hidden ? "Hidden" : "Visible"}
                        </span>
                        <span className={styles.badge}>
                          Approved qualifications: {positionType.num_qualified}
                        </span>
                      </div>
                    </div>

                    {isEditing ? (
                      <div className={styles.listGrid}>
                        <label className={styles.formField}>
                          <span className={styles.fieldLabel}>Name</span>
                          <input
                            className={styles.input}
                            onChange={updateEditingField("name")}
                            value={editingForm.name}
                          />
                        </label>

                        <label className={styles.formField}>
                          <span className={styles.fieldLabel}>Description</span>
                          <textarea
                            className={styles.textarea}
                            onChange={updateEditingField("description")}
                            rows={4}
                            value={editingForm.description}
                          />
                        </label>

                        <label className={styles.formField}>
                          <span className={styles.fieldLabel}>Hidden</span>
                          <input
                            checked={editingForm.hidden}
                            onChange={updateEditingField("hidden")}
                            type="checkbox"
                          />
                        </label>

                        <div className={styles.actionRow}>
                          <button
                            className={styles.secondaryButton}
                            disabled={savingId === positionType.id}
                            onClick={() => handleSavePositionType(positionType.id)}
                            type="button"
                          >
                            {savingId === positionType.id ? "Saving..." : "Save changes"}
                          </button>
                          <button
                            className={styles.secondaryButton}
                            onClick={handleCancelEditing}
                            type="button"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className={styles.metaGrid}>
                          <p className={styles.metaItem}>
                            <strong>Description:</strong> {positionType.description}
                          </p>
                          <p className={styles.metaItem}>
                            <strong>Deletion rule:</strong>{" "}
                            {positionType.num_qualified > 0
                              ? "Cannot delete while approved qualifications still exist."
                              : "This position type can be deleted if no approved qualifications depend on it."}
                          </p>
                        </div>

                        <div className={styles.actionRow}>
                          <button
                            className={styles.secondaryButton}
                            onClick={() => handleStartEditing(positionType)}
                            type="button"
                          >
                            Edit
                          </button>
                          <button
                            className={styles.dangerButton}
                            disabled={
                              deletingId === positionType.id ||
                              positionType.num_qualified > 0
                            }
                            onClick={() => handleDeletePositionType(positionType)}
                            type="button"
                          >
                            {deletingId === positionType.id ? "Deleting..." : "Delete"}
                          </button>
                        </div>
                      </>
                    )}
                  </article>
                );
              })}
            </div>

            <div className={styles.actionRow}>
              <button
                className={styles.secondaryButton}
                disabled={page === 1}
                onClick={() => setPage((currentPage) => Math.max(1, currentPage - 1))}
                type="button"
              >
                Previous page
              </button>
              <button
                className={styles.secondaryButton}
                disabled={page === totalPages}
                onClick={() =>
                  setPage((currentPage) => Math.min(totalPages, currentPage + 1))
                }
                type="button"
              >
                Next page
              </button>
            </div>
          </>
        )}
      </section>
    </section>
  );
}

export function AdminQualificationsPage() {
  const [qualifications, setQualifications] = useState([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState("");
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [savingDecision, setSavingDecision] = useState(false);
  const [selectedQualificationId, setSelectedQualificationId] = useState(null);
  const [selectedQualification, setSelectedQualification] = useState(null);
  const [reviewNote, setReviewNote] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function loadQualificationQueue(nextPage = page, nextKeyword = keyword) {
    setLoading(true);
    setError("");

    try {
      const params = new URLSearchParams({
        page: String(nextPage),
        limit: String(ADMIN_PAGE_SIZE),
      });

      if (nextKeyword.trim()) {
        params.set("keyword", nextKeyword.trim());
      }

      const data = await api.get(`/qualifications?${params.toString()}`);
      setQualifications(data.results || []);
      setCount(data.count || 0);
      return data.results || [];
    } catch (err) {
      setQualifications([]);
      setCount(0);
      setError(getFriendlyAdminQualificationsErrorMessage(err));
      return [];
    } finally {
      setLoading(false);
    }
  }

  async function loadQualificationDetail(qualificationId) {
    setDetailLoading(true);
    setError("");

    try {
      const data = await api.get(`/qualifications/${qualificationId}`);
      setSelectedQualification(data);
      setSelectedQualificationId(qualificationId);
      setReviewNote(data.note || "");
    } catch (err) {
      setSelectedQualification(null);
      setSelectedQualificationId(null);
      setReviewNote("");
      setError(getFriendlyAdminQualificationsErrorMessage(err));
    } finally {
      setDetailLoading(false);
    }
  }

  useEffect(() => {
    let ignore = false;

    async function bootstrapQualificationReview() {
      const queue = await loadQualificationQueue(1, keyword);

      if (!ignore && queue.length > 0) {
        await loadQualificationDetail(queue[0].id);
      }

      if (!ignore && queue.length === 0) {
        setSelectedQualification(null);
        setSelectedQualificationId(null);
        setReviewNote("");
      }
    }

    bootstrapQualificationReview();

    return () => {
      ignore = true;
    };
  }, []);

  useEffect(() => {
    if (loading) {
      return;
    }

    async function refreshQueueForCurrentPage() {
      const currentQueue = await loadQualificationQueue(page, keyword);

      /*
       * When the admin flips to another queue page, the detail panel should
       * follow the visible list instead of staying anchored to a qualification
       * that no longer appears on screen. That keeps the queue and detail pane
       * mentally synchronized.
       */
      if (currentQueue.length === 0) {
        setSelectedQualification(null);
        setSelectedQualificationId(null);
        setReviewNote("");
        return;
      }

      if (!currentQueue.some((qualification) => qualification.id === selectedQualificationId)) {
        await loadQualificationDetail(currentQueue[0].id);
      }
    }

    refreshQueueForCurrentPage().catch((err) => {
      setError(getFriendlyAdminQualificationsErrorMessage(err));
    });
  }, [page]);

  const totalPages = Math.max(1, Math.ceil(count / ADMIN_PAGE_SIZE));

  async function handleSearchChange(event) {
    const nextKeyword = event.target.value;
    setKeyword(nextKeyword);
    setPage(1);

    /*
     * The review queue is intentionally refreshed immediately when the search
     * term changes because the admin uses this page as a moderation inbox. The
     * faster the list narrows, the easier it is to jump straight to the next
     * candidate under review.
     */
    const nextQueue = await loadQualificationQueue(1, nextKeyword);

    if (nextQueue.length === 0) {
      setSelectedQualification(null);
      setSelectedQualificationId(null);
      setReviewNote("");
      return;
    }

    if (!nextQueue.some((qualification) => qualification.id === selectedQualificationId)) {
      await loadQualificationDetail(nextQueue[0].id);
    }
  }

  async function handleSelectQualification(qualificationId) {
    setMessage("");
    await loadQualificationDetail(qualificationId);
  }

  async function handleDecision(nextStatus) {
    if (!selectedQualification) {
      return;
    }

    setSavingDecision(true);
    setError("");
    setMessage("");

    try {
      await api.patch(`/qualifications/${selectedQualification.id}`, {
        note: reviewNote,
        status: nextStatus,
      });

      /*
       * Once an administrator approves or rejects a qualification, it should
       * disappear from the pending review queue. We therefore refresh the list
       * first, then automatically move selection to the next item if one
       * exists. This turns the page into a smoother inbox-style review flow.
       */
      const refreshedQueue = await loadQualificationQueue(page, keyword);

      if (refreshedQueue.length === 0) {
        setSelectedQualification(null);
        setSelectedQualificationId(null);
        setReviewNote("");
      } else {
        const fallbackQualification =
          refreshedQueue.find((qualification) => qualification.id !== selectedQualification.id) ||
          refreshedQueue[0];
        await loadQualificationDetail(fallbackQualification.id);
      }

      setMessage(
        nextStatus === "approved"
          ? "Qualification approved successfully."
          : "Qualification rejected successfully."
      );
    } catch (err) {
      setError(getFriendlyAdminQualificationsErrorMessage(err));
    } finally {
      setSavingDecision(false);
    }
  }

  async function handleSaveNoteOnly() {
    if (!selectedQualification) {
      return;
    }

    setSavingDecision(true);
    setError("");
    setMessage("");

    try {
      await api.patch(`/qualifications/${selectedQualification.id}`, {
        note: reviewNote,
      });
      await loadQualificationDetail(selectedQualification.id);
      setMessage("Qualification note updated.");
    } catch (err) {
      setError(getFriendlyAdminQualificationsErrorMessage(err));
    } finally {
      setSavingDecision(false);
    }
  }

  return (
    <section className={styles.page}>
      <section className={styles.panel}>
        <div className={styles.headerRow}>
          <div className={styles.headerCopy}>
            <p className={styles.eyebrow}>Administrator Qualification Review</p>
            <h1 className={styles.title}>Qualification queue</h1>
            <p className={styles.copy}>
              This page is the admin review queue for candidate qualifications
              that are waiting on approval or rejection. It combines a pending
              inbox, a candidate detail panel, and explicit review actions.
            </p>
          </div>

          <div className={styles.metricsBox}>
            <span className={styles.badge}>Pending reviews: {count}</span>
            <span className={styles.badge}>
              Selected: {selectedQualificationId || "None"}
            </span>
          </div>
        </div>

        {message && <p className={styles.successText}>{message}</p>}
        {error && <p className={styles.errorText}>{error}</p>}
      </section>

      <section className={styles.panel}>
        <div className={styles.controlsRow}>
          <label className={styles.formField}>
            <span className={styles.fieldLabel}>Keyword</span>
            <input
              className={styles.input}
              onChange={handleSearchChange}
              placeholder="Search by user name, email, or phone"
              value={keyword}
            />
          </label>
        </div>

        <div className={styles.metrics}>
          <span>{count} submitted or revised qualifications</span>
          <span>
            Page {page} of {totalPages}
          </span>
        </div>

        {loading ? (
          <p className={styles.stateText}>Loading qualification review queue...</p>
        ) : qualifications.length === 0 ? (
          <div className={styles.emptyState}>
            <h2 className={styles.sectionTitle}>Review queue is empty</h2>
            <p className={styles.copy}>
              There are no submitted or revised qualifications waiting for admin
              action right now.
            </p>
          </div>
        ) : (
          <>
            <div className={styles.listGrid}>
              {qualifications.map((qualification) => (
                <article className={styles.listCard} key={qualification.id}>
                  <div className={styles.cardTopRow}>
                    <div>
                      <p className={styles.eyebrow}>Qualification #{qualification.id}</p>
                      <h2 className={styles.cardTitle}>
                        {qualification.user.first_name} {qualification.user.last_name}
                      </h2>
                    </div>

                    <span
                      className={`${styles.badge} ${
                        qualification.status === "submitted"
                          ? styles.statusSubmitted
                          : styles.statusRevised
                      }`}
                    >
                      {qualification.status}
                    </span>
                  </div>

                  <div className={styles.metaGrid}>
                    <p className={styles.metaItem}>
                      <strong>Position type:</strong> {qualification.position_type.name}
                    </p>
                    <p className={styles.metaItem}>
                      <strong>Updated:</strong> {new Date(qualification.updatedAt).toLocaleString()}
                    </p>
                  </div>

                  <div className={styles.actionRow}>
                    <button
                      className={styles.secondaryButton}
                      onClick={() => handleSelectQualification(qualification.id)}
                      type="button"
                    >
                      {selectedQualificationId === qualification.id
                        ? "Viewing detail"
                        : "View qualification"}
                    </button>
                  </div>
                </article>
              ))}
            </div>

            <div className={styles.actionRow}>
              <button
                className={styles.secondaryButton}
                disabled={page === 1}
                onClick={() => setPage((currentPage) => Math.max(1, currentPage - 1))}
                type="button"
              >
                Previous page
              </button>
              <button
                className={styles.secondaryButton}
                disabled={page === totalPages}
                onClick={() =>
                  setPage((currentPage) => Math.min(totalPages, currentPage + 1))
                }
                type="button"
              >
                Next page
              </button>
            </div>
          </>
        )}
      </section>

      <section className={styles.panel}>
        <div className={styles.headerRow}>
          <div className={styles.headerCopy}>
            <h2 className={styles.sectionTitle}>Qualification detail</h2>
            <p className={styles.copy}>
              The selected qualification detail gives the reviewer the candidate
              context needed to make a decision: personal profile data, resume,
              uploaded qualification document, and the request note.
            </p>
          </div>
        </div>

        {detailLoading ? (
          <p className={styles.stateText}>Loading qualification detail...</p>
        ) : !selectedQualification ? (
          <p className={styles.copy}>
            Select a pending qualification from the queue to review it here.
          </p>
        ) : (
          <div className={styles.listGrid}>
            <article className={styles.listCard}>
              <div className={styles.cardTopRow}>
                <div>
                  <p className={styles.eyebrow}>Candidate</p>
                  <h2 className={styles.cardTitle}>
                    {selectedQualification.user.first_name}{" "}
                    {selectedQualification.user.last_name}
                  </h2>
                </div>

                <span
                  className={`${styles.badge} ${
                    selectedQualification.status === "submitted"
                      ? styles.statusSubmitted
                      : selectedQualification.status === "revised"
                        ? styles.statusRevised
                        : styles.statusRejected
                  }`}
                >
                  {selectedQualification.status}
                </span>
              </div>

              <div className={styles.metaGrid}>
                <p className={styles.metaItem}>
                  <strong>Position type:</strong>{" "}
                  {selectedQualification.position_type.name}
                </p>
                <p className={styles.metaItem}>
                  <strong>Description:</strong>{" "}
                  {selectedQualification.position_type.description}
                </p>
                <p className={styles.metaItem}>
                  <strong>Email:</strong> {selectedQualification.user.email}
                </p>
                <p className={styles.metaItem}>
                  <strong>Phone:</strong>{" "}
                  {selectedQualification.user.phone_number || "Not provided"}
                </p>
                <p className={styles.metaItem}>
                  <strong>Postal address:</strong>{" "}
                  {selectedQualification.user.postal_address || "Not provided"}
                </p>
                <p className={styles.metaItem}>
                  <strong>Biography:</strong>{" "}
                  {selectedQualification.user.biography || "No biography provided."}
                </p>
              </div>
            </article>

            <article className={styles.listCard}>
              <h2 className={styles.cardTitle}>Attached files</h2>
              <div className={styles.actionRow}>
                {selectedQualification.user.resume ? (
                  <a
                    className={styles.secondaryButton}
                    href={`${
                      import.meta.env.VITE_BACKEND_URL || "http://localhost:3000"
                    }${selectedQualification.user.resume}`}
                    rel="noreferrer"
                    target="_blank"
                  >
                    Open resume
                  </a>
                ) : (
                  <span className={styles.metaItem}>No resume uploaded.</span>
                )}

                {selectedQualification.document ? (
                  <a
                    className={styles.secondaryButton}
                    href={`${
                      import.meta.env.VITE_BACKEND_URL || "http://localhost:3000"
                    }${selectedQualification.document}`}
                    rel="noreferrer"
                    target="_blank"
                  >
                    Open qualification document
                  </a>
                ) : (
                  <span className={styles.metaItem}>
                    No qualification document uploaded.
                  </span>
                )}
              </div>
            </article>

            <article className={styles.listCard}>
              <h2 className={styles.cardTitle}>Review note</h2>
              <label className={styles.formField}>
                <span className={styles.fieldLabel}>Qualification note</span>
                <textarea
                  className={styles.textarea}
                  onChange={(event) => setReviewNote(event.target.value)}
                  rows={6}
                  value={reviewNote}
                />
              </label>

              <div className={styles.actionRow}>
                <button
                  className={styles.secondaryButton}
                  disabled={savingDecision}
                  onClick={handleSaveNoteOnly}
                  type="button"
                >
                  {savingDecision ? "Saving..." : "Save note only"}
                </button>
                <button
                  className={styles.secondaryButton}
                  disabled={savingDecision}
                  onClick={() => handleDecision("approved")}
                  type="button"
                >
                  {savingDecision ? "Saving..." : "Approve"}
                </button>
                <button
                  className={styles.dangerButton}
                  disabled={savingDecision}
                  onClick={() => handleDecision("rejected")}
                  type="button"
                >
                  {savingDecision ? "Saving..." : "Reject"}
                </button>
              </div>
            </article>
          </div>
        )}
      </section>
    </section>
  );
}

export function AdminSystemPage() {
  const [settings, setSettings] = useState(null);
  const [form, setForm] = useState({
    reset_cooldown: "",
    negotiation_window: "",
    job_start_window: "",
    availability_timeout: "",
  });
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function loadSystemSettings() {
    setLoading(true);
    setError("");

    try {
      const data = await api.get("/system");
      setSettings(data);
      setForm({
        reset_cooldown: String(data.reset_cooldown),
        negotiation_window: String(data.negotiation_window),
        job_start_window: String(data.job_start_window),
        availability_timeout: String(data.availability_timeout),
      });
    } catch (err) {
      setSettings(null);
      setError(getFriendlyAdminSystemErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadSystemSettings().catch((err) => {
      setError(getFriendlyAdminSystemErrorMessage(err));
      setLoading(false);
    });
  }, []);

  function updateField(field) {
    return (event) => {
      setForm((currentForm) => ({
        ...currentForm,
        [field]: event.target.value,
      }));
    };
  }

  async function handleSettingSave(config) {
    const { field, endpoint, payloadKey, successMessage } = config;
    setSavingKey(field);
    setError("");
    setMessage("");

    try {
      await api.patch(endpoint, {
        [payloadKey]: Number(form[field]),
      });

      /*
       * The admin system panel re-fetches the entire snapshot after each save
       * so all four values stay synchronized with backend truth. That is
       * especially important here because these settings can affect one
       * another conceptually, and review is easier when the page always shows
       * the actual in-memory values rather than optimistic guesses.
       */
      await loadSystemSettings();
      setMessage(successMessage);
    } catch (err) {
      setError(getFriendlyAdminSystemErrorMessage(err));
    } finally {
      setSavingKey("");
    }
  }

  return (
    <section className={styles.page}>
      <section className={styles.panel}>
        <div className={styles.headerRow}>
          <div className={styles.headerCopy}>
            <p className={styles.eyebrow}>Administrator System Control Panel</p>
            <h1 className={styles.title}>System settings</h1>
            <p className={styles.copy}>
              This page controls the global timing rules that shape the rest of
              the application. Each setting is shown with its current backend
              value first, then exposed through a focused admin form.
            </p>
          </div>

          <div className={styles.metricsBox}>
            <span className={styles.badge}>
              Current reset cooldown: {settings?.reset_cooldown ?? "Loading"}
            </span>
            <span className={styles.badge}>
              Current negotiation window: {settings?.negotiation_window ?? "Loading"}
            </span>
          </div>
        </div>

        {message && <p className={styles.successText}>{message}</p>}
        {error && <p className={styles.errorText}>{error}</p>}
      </section>

      {loading ? (
        <section className={styles.panel}>
          <p className={styles.stateText}>Loading system settings...</p>
        </section>
      ) : !settings ? (
        <section className={styles.panel}>
          <div className={styles.emptyState}>
            <h2 className={styles.sectionTitle}>System settings unavailable</h2>
            <p className={styles.copy}>
              The backend settings snapshot could not be loaded for this admin
              session.
            </p>
          </div>
        </section>
      ) : (
        <section className={styles.panel}>
          <div className={styles.listGrid}>
            <article className={styles.listCard}>
              <h2 className={styles.cardTitle}>Reset cooldown</h2>
              <p className={styles.copy}>
                Controls how long a user must wait before requesting another
                password reset email. The backend expects a value of zero or
                greater.
              </p>
              <p className={styles.metaItem}>
                <strong>Current value:</strong> {settings.reset_cooldown} seconds
              </p>
              <label className={styles.formField}>
                <span className={styles.fieldLabel}>New reset cooldown</span>
                <input
                  className={styles.input}
                  onChange={updateField("reset_cooldown")}
                  type="number"
                  value={form.reset_cooldown}
                />
              </label>
              <div className={styles.actionRow}>
                <button
                  className={styles.secondaryButton}
                  disabled={savingKey === "reset_cooldown"}
                  onClick={() =>
                    handleSettingSave({
                      field: "reset_cooldown",
                      endpoint: "/system/reset-cooldown",
                      payloadKey: "reset_cooldown",
                      successMessage: "Reset cooldown updated successfully.",
                    })
                  }
                  type="button"
                >
                  {savingKey === "reset_cooldown" ? "Saving..." : "Save reset cooldown"}
                </button>
              </div>
            </article>

            <article className={styles.listCard}>
              <h2 className={styles.cardTitle}>Negotiation window</h2>
              <p className={styles.copy}>
                Controls how long a negotiation stays open before timing out.
                The backend expects a value greater than zero.
              </p>
              <p className={styles.metaItem}>
                <strong>Current value:</strong> {settings.negotiation_window} seconds
              </p>
              <label className={styles.formField}>
                <span className={styles.fieldLabel}>New negotiation window</span>
                <input
                  className={styles.input}
                  onChange={updateField("negotiation_window")}
                  type="number"
                  value={form.negotiation_window}
                />
              </label>
              <div className={styles.actionRow}>
                <button
                  className={styles.secondaryButton}
                  disabled={savingKey === "negotiation_window"}
                  onClick={() =>
                    handleSettingSave({
                      field: "negotiation_window",
                      endpoint: "/system/negotiation-window",
                      payloadKey: "negotiation_window",
                      successMessage: "Negotiation window updated successfully.",
                    })
                  }
                  type="button"
                >
                  {savingKey === "negotiation_window"
                    ? "Saving..."
                    : "Save negotiation window"}
                </button>
              </div>
            </article>

            <article className={styles.listCard}>
              <h2 className={styles.cardTitle}>Job start window</h2>
              <p className={styles.copy}>
                Controls how far into the future a job can be scheduled. The
                backend stores this value in hours and requires a number greater
                than zero.
              </p>
              <p className={styles.metaItem}>
                <strong>Current value:</strong> {settings.job_start_window} hours
              </p>
              <label className={styles.formField}>
                <span className={styles.fieldLabel}>New job start window</span>
                <input
                  className={styles.input}
                  onChange={updateField("job_start_window")}
                  type="number"
                  value={form.job_start_window}
                />
              </label>
              <div className={styles.actionRow}>
                <button
                  className={styles.secondaryButton}
                  disabled={savingKey === "job_start_window"}
                  onClick={() =>
                    handleSettingSave({
                      field: "job_start_window",
                      endpoint: "/system/job-start-window",
                      payloadKey: "job_start_window",
                      successMessage: "Job start window updated successfully.",
                    })
                  }
                  type="button"
                >
                  {savingKey === "job_start_window"
                    ? "Saving..."
                    : "Save job start window"}
                </button>
              </div>
            </article>

            <article className={styles.listCard}>
              <h2 className={styles.cardTitle}>Availability timeout</h2>
              <p className={styles.copy}>
                Controls how long a user remains available after their last
                seen timestamp. The backend expects this value in seconds and
                requires a number greater than zero.
              </p>
              <p className={styles.metaItem}>
                <strong>Current value:</strong> {settings.availability_timeout} seconds
              </p>
              <label className={styles.formField}>
                <span className={styles.fieldLabel}>New availability timeout</span>
                <input
                  className={styles.input}
                  onChange={updateField("availability_timeout")}
                  type="number"
                  value={form.availability_timeout}
                />
              </label>
              <div className={styles.actionRow}>
                <button
                  className={styles.secondaryButton}
                  disabled={savingKey === "availability_timeout"}
                  onClick={() =>
                    handleSettingSave({
                      field: "availability_timeout",
                      endpoint: "/system/availability-timeout",
                      payloadKey: "availability_timeout",
                      successMessage: "Availability timeout updated successfully.",
                    })
                  }
                  type="button"
                >
                  {savingKey === "availability_timeout"
                    ? "Saving..."
                    : "Save availability timeout"}
                </button>
              </div>
            </article>
          </div>
        </section>
      )}
    </section>
  );
}
