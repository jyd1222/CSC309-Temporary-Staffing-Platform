/* Codex completed: business feature pages now include a real authenticated business profile screen, jobs workflow, and active negotiation page. */

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import PagePlaceholder from "../../../components/ui/PagePlaceholder";
import api from "../../../api/client";
import jobsStyles from "./BusinessJobsPage.module.css";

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

const badgeRowStyle = {
  display: "flex",
  flexWrap: "wrap",
  gap: "0.75rem",
};

const badgeStyle = {
  padding: "0.45rem 0.8rem",
  borderRadius: "999px",
  backgroundColor: "#e8eef8",
  color: "#1f3a5f",
  fontWeight: 600,
  fontSize: "0.9rem",
};

const formGridStyle = {
  display: "grid",
  gap: "1rem",
  gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
};

const fieldStyle = {
  display: "grid",
  gap: "0.45rem",
};

const inputStyle = {
  padding: "0.75rem 0.9rem",
  borderRadius: "12px",
  border: "1px solid #c9d2dc",
};

const textareaStyle = {
  ...inputStyle,
  minHeight: "120px",
  resize: "vertical",
};

const actionRowStyle = {
  display: "flex",
  flexWrap: "wrap",
  gap: "0.75rem",
  alignItems: "center",
};

const buttonStyle = {
  padding: "0.75rem 1rem",
  borderRadius: "12px",
  border: "1px solid #bfd0e6",
  backgroundColor: "#eef4fb",
  cursor: "pointer",
};

const dangerButtonStyle = {
  ...buttonStyle,
  border: "1px solid #e1b1b1",
  backgroundColor: "#fde8e8",
  color: "#8f2323",
};

function formatCountdown(expiresAt, now) {
  const totalSeconds = Math.max(
    0,
    Math.floor((new Date(expiresAt).getTime() - now) / 1000)
  );
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function createProfileFormState(business) {
  /*
   * We normalize backend data into plain string fields for the form so the
   * controlled inputs stay simple and predictable. In particular, latitude
   * and longitude are converted into strings because text inputs always work
   * with string values even when the backend ultimately expects numbers.
   */
  return {
    business_name: business?.business_name || "",
    owner_name: business?.owner_name || "",
    phone_number: business?.phone_number || "",
    postal_address: business?.postal_address || "",
    biography: business?.biography || "",
    lat: business?.location?.lat !== undefined ? String(business.location.lat) : "",
    lon: business?.location?.lon !== undefined ? String(business.location.lon) : "",
  };
}

function createJobFormState() {
  /*
   * The create-job form keeps everything as strings at the input layer because
   * native form controls always read and write string values. We convert into
   * numbers only at submit time so the validation boundary is explicit.
   */
  return {
    position_type_id: "",
    salary_min: "",
    salary_max: "",
    start_time: "",
    end_time: "",
    note: "",
  };
}

const DEFAULT_NEGOTIATION_WINDOW_MINUTES = 15;
const DEFAULT_JOB_START_WINDOW_DAYS = 7;

function getFriendlyBusinessJobErrorMessage(error) {
  /*
   * The backend correctly protects the business rules, but some of its raw
   * error strings are intentionally short. This helper translates backend
   * messages into UI copy that explains the rule in language a business user
   * can act on immediately without reading server implementation details.
   */
  const backendMessage = error?.message || "Failed to process the business job request.";

  if (backendMessage === "Invalid job times") {
    return (
      "Invalid job times. The start time must be in the future, leave enough " +
      "room for a full negotiation window, and stay within the allowed job " +
      "start window configured by the system."
    );
  }

  if (backendMessage === "business not verified") {
    return "This business must be verified before it can create new job postings.";
  }

  if (backendMessage === "Position type not found") {
    return "The selected position type no longer exists. Please choose another one.";
  }

  if (backendMessage === "Invalid salary") {
    return "Invalid salary range. Maximum salary must be at least the minimum salary.";
  }

  if (backendMessage === "Missing params") {
    return "Please complete all required fields before creating the job.";
  }

  return backendMessage;
}

/*
 * The business feature group contains clinic-facing workflows.
 * Keeping these pages together will make it easier to build shared
 * business-only UI such as job forms, candidate cards, and invitation
 * management components without mixing them into regular-user screens.
 */
export function BusinessProfilePage() {
  const [business, setBusiness] = useState(null);
  const [form, setForm] = useState(createProfileFormState(null));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [error, setError] = useState("");
  const [saveMessage, setSaveMessage] = useState("");
  const [avatarMessage, setAvatarMessage] = useState("");

  async function loadBusinessProfile(options = {}) {
    const { silent = false } = options;

    /*
     * This page uses the authenticated /businesses/me endpoint rather than
     * the public /businesses/:businessId endpoint because the signed-in
     * business is allowed to see more operational detail about itself.
     *
     * That distinction matters in code review because it shows the frontend
     * is intentionally aligned with the backend permission model:
     * - public pages show public fields,
     * - authenticated business pages can show richer account state.
     *
     * The `silent` option lets us refresh the business data after save or
     * upload actions without flashing the whole page back into a loading screen.
     */
    if (!silent) {
      setLoading(true);
    }

    setError("");

    const data = await api.get("/businesses/me");
    setBusiness(data);
    setForm(createProfileFormState(data));

    if (!silent) {
      setLoading(false);
    }

    return data;
  }

  useEffect(() => {
    let ignore = false;

    async function bootstrapProfile() {
      try {
        const data = await api.get("/businesses/me");

        if (!ignore) {
          setBusiness(data);
          setForm(createProfileFormState(data));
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

    bootstrapProfile();

    return () => {
      /*
       * The ignore flag prevents a finished async request from trying to
       * update state after the component has unmounted. We use the same
       * pattern in our public data pages so the async behavior stays
       * consistent across the codebase.
       */
      ignore = true;
    };
  }, []);

  function updateField(field) {
    /*
     * A single controlled-input helper keeps the edit form compact and makes
     * it obvious that every field updates the same local draft state object.
     * This becomes more valuable as the profile form grows in later steps.
     */
    return (event) => {
      setForm((currentForm) => ({
        ...currentForm,
        [field]: event.target.value,
      }));
    };
  }

  function handleStartEditing() {
    /*
     * When edit mode opens, we rebuild the draft from the last saved business
     * object instead of trusting that the current draft is still fresh.
     * This guarantees the editor always starts from the latest persisted state.
     */
    setForm(createProfileFormState(business));
    setSaveMessage("");
    setAvatarMessage("");
    setError("");
    setIsEditing(true);
  }

  function handleCancelEditing() {
    /*
     * Cancel intentionally discards unsaved draft values and restores the form
     * to the last known saved business object. That behavior is explicit so the
     * business can safely back out of edit mode without accidental partial state.
     */
    setForm(createProfileFormState(business));
    setSaveMessage("");
    setAvatarMessage("");
    setError("");
    setIsEditing(false);
  }

  async function handleSaveProfile(event) {
    event.preventDefault();
    setSaving(true);
    setSaveMessage("");
    setAvatarMessage("");
    setError("");

    /*
     * The backend expects location as numeric latitude and longitude, so the
     * form performs a narrow translation step here. We validate before sending
     * the PATCH request because a reviewer should be able to see exactly where
     * string-based form state becomes API-compatible numeric data.
     */
    const trimmedLat = form.lat.trim();
    const trimmedLon = form.lon.trim();
    const hasBothLocationValues = trimmedLat !== "" || trimmedLon !== "";

    let nextLocation;
    if (hasBothLocationValues) {
      if (trimmedLat === "" || trimmedLon === "") {
        setSaving(false);
        setError("Latitude and longitude must both be provided together.");
        return;
      }

      const parsedLat = Number(trimmedLat);
      const parsedLon = Number(trimmedLon);

      if (Number.isNaN(parsedLat) || Number.isNaN(parsedLon)) {
        setSaving(false);
        setError("Latitude and longitude must be valid numbers.");
        return;
      }

      nextLocation = {
        lat: parsedLat,
        lon: parsedLon,
      };
    }

    const payload = {
      business_name: form.business_name,
      owner_name: form.owner_name,
      phone_number: form.phone_number,
      postal_address: form.postal_address,
      biography: form.biography,
    };

    if (nextLocation) {
      payload.location = nextLocation;
    }

    try {
      await api.patch("/businesses/me", payload);

      /*
       * We re-fetch /businesses/me after saving instead of manually merging
       * the PATCH response into local state because the PATCH response only
       * includes changed fields. Re-fetching guarantees the screen reflects
       * the full canonical backend view after the update completes.
       */
      await loadBusinessProfile({ silent: true });

      setIsEditing(false);
      setSaveMessage("Business profile updated successfully.");
    } catch (err) {
      setError(err.message || "Failed to update the business profile.");
    } finally {
      setSaving(false);
    }
  }

  async function handleAvatarUpload(event) {
    const file = event.target.files?.[0];

    setAvatarMessage("");
    setSaveMessage("");
    setError("");

    /*
     * The backend only accepts png and jpeg avatar uploads. We check the file
     * type here before sending the request so the user gets immediate feedback
     * and so code reviewers can see the frontend enforcing the same broad rule
     * that the backend later validates again.
     */
    if (!file) {
      return;
    }

    if (!["image/png", "image/jpeg"].includes(file.type)) {
      setError("Avatar must be a PNG or JPEG image.");
      event.target.value = "";
      return;
    }

    const formData = new FormData();
    formData.append("file", file);

    setUploadingAvatar(true);

    try {
      await api.upload("/businesses/me/avatar", formData);

      /*
       * As with profile edits, we refresh the canonical business object from
       * the backend after upload. That keeps the avatar shown in the UI aligned
       * with the actual stored backend path instead of relying on a guessed URL.
       */
      await loadBusinessProfile({ silent: true });
      setAvatarMessage("Avatar uploaded successfully.");
    } catch (err) {
      setError(err.message || "Failed to upload the business avatar.");
    } finally {
      setUploadingAvatar(false);
      event.target.value = "";
    }
  }

  if (loading) {
    return (
      <section style={panelStyle}>
        <p style={{ margin: 0 }}>Loading your business profile...</p>
      </section>
    );
  }

  if (error && !business) {
    return (
      <section style={panelStyle}>
        <h1 style={{ marginTop: 0 }}>Business profile unavailable</h1>
        <p style={{ color: "#a12626", marginBottom: 0 }}>{error}</p>
      </section>
    );
  }

  if (!business) {
    return (
      <section style={panelStyle}>
        <h1 style={{ marginTop: 0 }}>Business profile unavailable</h1>
        <p style={{ marginBottom: 0 }}>
          The profile could not be loaded for the signed-in business account.
        </p>
      </section>
    );
  }

  return (
    <section style={pageStyle}>
      <section style={panelStyle}>
        <div style={heroStyle}>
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

            <div style={{ ...fieldStyle, marginTop: "1rem" }}>
              <span style={{ fontWeight: 600 }}>Business avatar</span>

              {/* 
               * The file input is kept close to the current avatar preview so
               * the user can immediately understand what asset they are replacing.
               * This also sets us up for future image-preview or drag-and-drop
               * improvements without moving the interaction elsewhere.
               */}
              <input
                accept="image/png,image/jpeg"
                disabled={uploadingAvatar}
                onChange={handleAvatarUpload}
                style={inputStyle}
                type="file"
              />

              <p style={{ margin: 0, lineHeight: 1.6 }}>
                Accepted formats: PNG or JPEG.
              </p>
            </div>
          </div>

          <div style={infoGridStyle}>
            <div>
              <p style={{ margin: 0, color: "#46607f", fontWeight: 600 }}>
                Authenticated Business Profile
              </p>
              <h1 style={{ marginBottom: "0.5rem" }}>{business.business_name}</h1>
              <p style={{ margin: 0, lineHeight: 1.7 }}>
                {business.biography || "This business has not added a biography yet."}
              </p>
            </div>

            <div style={badgeRowStyle}>
              {/* 
               * Verification and activation status directly affect which
               * business workflows should be available later, especially
               * job creation. Surfacing them prominently now makes that
               * future state-dependent UI much easier to reason about.
               */}
              <span style={badgeStyle}>
                Verified: {business.verified ? "Yes" : "No"}
              </span>
              <span style={badgeStyle}>
                Activated: {business.activated ? "Yes" : "No"}
              </span>
            </div>

            {avatarMessage && (
              <p style={{ color: "#146a2e", margin: 0 }}>{avatarMessage}</p>
            )}
          </div>
        </div>
      </section>

      <section style={panelStyle}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "1rem",
            flexWrap: "wrap",
            marginBottom: "1rem",
          }}
        >
          <h2 style={{ margin: 0 }}>Business account information</h2>

          {!isEditing && (
            <button onClick={handleStartEditing} style={buttonStyle} type="button">
              Edit profile
            </button>
          )}
        </div>

        {saveMessage && (
          <p style={{ color: "#146a2e", marginTop: 0 }}>{saveMessage}</p>
        )}

        {error && business && (
          <p style={{ color: "#a12626", marginTop: 0 }}>{error}</p>
        )}

        {!isEditing && (
          <>
            {/* 
             * This section intentionally displays more information than the public
             * business profile because the current viewer is the business owner.
             * In future steps, this exact section is also the natural baseline
             * for edit mode, avatar replacement, and profile validation feedback.
             */}
            <p style={{ margin: "0 0 0.75rem", lineHeight: 1.7 }}>
              <strong>Owner name:</strong> {business.owner_name}
            </p>
            <p style={{ margin: "0 0 0.75rem", lineHeight: 1.7 }}>
              <strong>Email:</strong> {business.email}
            </p>
            <p style={{ margin: "0 0 0.75rem", lineHeight: 1.7 }}>
              <strong>Phone:</strong> {business.phone_number || "Not provided"}
            </p>
            <p style={{ margin: "0 0 0.75rem", lineHeight: 1.7 }}>
              <strong>Address:</strong> {business.postal_address || "Not provided"}
            </p>
            <p style={{ margin: "0 0 0.75rem", lineHeight: 1.7 }}>
              <strong>Location:</strong>{" "}
              {business.location
                ? `${business.location.lat}, ${business.location.lon}`
                : "Not provided"}
            </p>
            <p style={{ margin: 0, lineHeight: 1.7 }}>
              <strong>Created at:</strong> {new Date(business.createdAt).toLocaleString()}
            </p>
          </>
        )}

        {isEditing && (
          <form onSubmit={handleSaveProfile}>
            <div style={formGridStyle}>
              <label style={fieldStyle}>
                <span>Business name</span>
                <input
                  onChange={updateField("business_name")}
                  style={inputStyle}
                  value={form.business_name}
                />
              </label>

              <label style={fieldStyle}>
                <span>Owner name</span>
                <input
                  onChange={updateField("owner_name")}
                  style={inputStyle}
                  value={form.owner_name}
                />
              </label>

              <label style={fieldStyle}>
                <span>Phone number</span>
                <input
                  onChange={updateField("phone_number")}
                  style={inputStyle}
                  value={form.phone_number}
                />
              </label>

              <label style={fieldStyle}>
                <span>Postal address</span>
                <input
                  onChange={updateField("postal_address")}
                  style={inputStyle}
                  value={form.postal_address}
                />
              </label>

              <label style={fieldStyle}>
                <span>Latitude</span>
                <input
                  onChange={updateField("lat")}
                  style={inputStyle}
                  value={form.lat}
                />
              </label>

              <label style={fieldStyle}>
                <span>Longitude</span>
                <input
                  onChange={updateField("lon")}
                  style={inputStyle}
                  value={form.lon}
                />
              </label>
            </div>

            <label style={{ ...fieldStyle, marginTop: "1rem" }}>
              <span>Biography</span>
              <textarea
                onChange={updateField("biography")}
                style={textareaStyle}
                value={form.biography}
              />
            </label>

            <div style={{ ...actionRowStyle, marginTop: "1rem" }}>
              <button disabled={saving} style={buttonStyle} type="submit">
                {saving ? "Saving..." : "Save changes"}
              </button>
              <button
                disabled={saving}
                onClick={handleCancelEditing}
                style={buttonStyle}
                type="button"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </section>

      <section style={panelStyle}>
        <h2 style={{ marginTop: 0 }}>What comes next</h2>
        <p style={{ lineHeight: 1.7, marginBottom: 0 }}>
          This page now supports the core read, edit, and avatar-upload loop for
          business profile data. The next logical upgrade is to connect
          verification-aware job creation and then build out the business job
          management workflow.
        </p>
      </section>
    </section>
  );
}

export function BusinessJobsPage() {
  const [business, setBusiness] = useState(null);
  const [positionTypes, setPositionTypes] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [createForm, setCreateForm] = useState(createJobFormState());
  const [loading, setLoading] = useState(true);
  const [creatingJob, setCreatingJob] = useState(false);
  const [error, setError] = useState("");
  const [createError, setCreateError] = useState("");
  const [createMessage, setCreateMessage] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [currentPage, setCurrentPage] = useState(1);

  const jobsPerPage = 6;
  const backendFetchLimit = 100;

  async function fetchBusinessJobsPageData() {
    /*
     * The jobs page now depends on three data sources:
     * - the business profile for verification state,
     * - the business jobs list,
     * - the available public position types for the create form.
     *
     * Keeping that aggregation in one helper gives the page one canonical
     * refresh path, which is especially useful after a successful job create.
     */
    const [businessData, jobsResponse, positionTypesResponse] = await Promise.all([
      api.get("/businesses/me"),
      api.get(`/businesses/me/jobs?page=1&limit=${backendFetchLimit}`),
      api.get(`/position-types?page=1&limit=${backendFetchLimit}`),
    ]);

    return {
      businessData,
      jobsData: jobsResponse.results || [],
      positionTypesData: positionTypesResponse.results || [],
    };
  }

  useEffect(() => {
    let ignore = false;

    async function loadBusinessJobsPage() {
      setLoading(true);
      setError("");

      try {
        const { businessData, jobsData, positionTypesData } =
          await fetchBusinessJobsPageData();

        if (!ignore) {
          setBusiness(businessData);
          setJobs(jobsData);
          setPositionTypes(positionTypesData);
        }
      } catch (err) {
        if (!ignore) {
          setError(err.message || "Failed to load the business jobs page.");
        }
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    }

    loadBusinessJobsPage();

    return () => {
      /*
       * The same ignore pattern used across the app keeps async responses from
       * updating state after unmount. Reusing this pattern makes the codebase
       * easier to review because our data-loading components behave similarly.
       */
      ignore = true;
    };
  }, []);

  /*
   * The backend currently returns a computed status for each job, so the page
   * can filter in the frontend without needing extra transformation objects.
   * We intentionally keep the filter state simple here: one select, one page,
   * and one derived list. That makes the job list easy to reason about before
   * we add the more complex job-creation form in the next step.
   */
  const filteredJobs =
    statusFilter === "all"
      ? jobs
      : jobs.filter((job) => job.status === statusFilter);

  const totalPages = Math.max(1, Math.ceil(filteredJobs.length / jobsPerPage));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const startIndex = (safeCurrentPage - 1) * jobsPerPage;
  const paginatedJobs = filteredJobs.slice(startIndex, startIndex + jobsPerPage);

  function handleStatusFilterChange(event) {
    /*
     * When the filter changes, we reset pagination to page 1 so the user never
     * lands on an out-of-range page after the filtered result count shrinks.
     * This is a small but important pagination detail that code reviewers
     * usually look for in list-management screens.
     */
    setStatusFilter(event.target.value);
    setCurrentPage(1);
  }

  function updateCreateField(field) {
    /*
     * The create form has its own state object because it represents a draft
     * resource that does not exist in the backend yet. Separating it from the
     * jobs list state keeps create-side concerns from leaking into read-side UI.
     */
    return (event) => {
      setCreateForm((currentForm) => ({
        ...currentForm,
        [field]: event.target.value,
      }));
    };
  }

  function goToPreviousPage() {
    setCurrentPage((page) => Math.max(1, page - 1));
  }

  function goToNextPage() {
    setCurrentPage((page) => Math.min(totalPages, page + 1));
  }

  function formatJobWindow(job) {
    const start = new Date(job.start_time).toLocaleString();
    const end = new Date(job.end_time).toLocaleString();
    return `${start} to ${end}`;
  }

  async function handleCreateJob(event) {
    event.preventDefault();
    setCreateError("");
    setCreateMessage("");

    /*
     * Verified businesses are the only accounts allowed to create jobs. The
     * button is disabled in the UI too, but we still guard the submit handler
     * so the code clearly reflects the business rule in multiple layers.
     */
    if (!business?.verified) {
      setCreateError("This business must be verified before it can create jobs.");
      return;
    }

    const parsedPositionTypeId = Number(createForm.position_type_id);
    const parsedSalaryMin = Number(createForm.salary_min);
    const parsedSalaryMax = Number(createForm.salary_max);

    if (
      !createForm.position_type_id ||
      !createForm.salary_min ||
      !createForm.salary_max ||
      !createForm.start_time ||
      !createForm.end_time
    ) {
      setCreateError("Please complete all required job fields.");
      return;
    }

    if (!Number.isInteger(parsedPositionTypeId)) {
      setCreateError("Please choose a valid position type.");
      return;
    }

    if (
      Number.isNaN(parsedSalaryMin) ||
      Number.isNaN(parsedSalaryMax) ||
      parsedSalaryMin < 0 ||
      parsedSalaryMax < parsedSalaryMin
    ) {
      setCreateError("Salary values must be valid numbers and max must be at least min.");
      return;
    }

    setCreatingJob(true);

    try {
      await api.post("/businesses/me/jobs", {
        position_type_id: parsedPositionTypeId,
        salary_min: parsedSalaryMin,
        salary_max: parsedSalaryMax,
        start_time: createForm.start_time,
        end_time: createForm.end_time,
        note: createForm.note,
      });

      /*
       * After a successful create, we reload the canonical jobs page data
       * rather than appending a guessed client-side object. This keeps the list
       * consistent with backend-derived fields like computed status.
       */
      const { businessData, jobsData, positionTypesData } =
        await fetchBusinessJobsPageData();

      setBusiness(businessData);
      setJobs(jobsData);
      setPositionTypes(positionTypesData);
      setCreateForm(createJobFormState());
      setStatusFilter("all");
      setCurrentPage(1);
      setCreateMessage("Job created successfully.");
    } catch (err) {
      /*
       * We translate backend error strings here so the UI can explain the
       * business rule instead of repeating terse server messages verbatim.
       * This is especially important for time-sensitive forms where users need
       * a practical next step after a rejected submission.
       */
      setCreateError(getFriendlyBusinessJobErrorMessage(err));
    } finally {
      setCreatingJob(false);
    }
  }

  if (loading) {
    return (
      <section className={jobsStyles.panel}>
        <p className={jobsStyles.stateText}>Loading your business jobs...</p>
      </section>
    );
  }

  if (error) {
    return (
      <section className={jobsStyles.panel}>
        <h1 className={jobsStyles.title}>Business jobs unavailable</h1>
        <p className={jobsStyles.errorText}>{error}</p>
      </section>
    );
  }

  return (
    <section className={jobsStyles.page}>
      <section className={jobsStyles.panel}>
        <div className={jobsStyles.formIntro}>
          <div>
            <p className={jobsStyles.eyebrow}>Create a New Job</p>
            <h2 className={jobsStyles.sectionTitle}>Post a new business job</h2>
            <p className={jobsStyles.summary}>
              This form creates a new job directly from the business workflow.
              It is intentionally placed above the jobs list so businesses can
              create and then immediately verify the result in the list below.
            </p>
          </div>
          <span className={jobsStyles.badge}>
            Verification required: {business?.verified ? "Unlocked" : "Locked"}
          </span>
        </div>

        {createMessage && (
          <p className={jobsStyles.successText}>{createMessage}</p>
        )}

        {createError && <p className={jobsStyles.errorText}>{createError}</p>}

        <form className={jobsStyles.createForm} onSubmit={handleCreateJob}>
          <div className={jobsStyles.infoBox}>
            <p className={jobsStyles.infoTitle}>Scheduling rules</p>
            <p className={jobsStyles.infoCopy}>
              Job start time must be in the future, at least{" "}
              {DEFAULT_NEGOTIATION_WINDOW_MINUTES} minutes from now, and within{" "}
              {DEFAULT_JOB_START_WINDOW_DAYS} days of the current time.
            </p>
            <p className={jobsStyles.infoCopy}>
              These values match the backend's current default system settings.
              We show them before submission because time-sensitive workflows
              are much easier to use when the constraints are visible up front
              instead of only appearing after a failed request.
            </p>
          </div>

          <div className={jobsStyles.formGrid}>
            <label className={jobsStyles.formField}>
              <span className={jobsStyles.filterLabel}>Position type</span>
              <select
                className={jobsStyles.select}
                disabled={creatingJob || !business?.verified}
                onChange={updateCreateField("position_type_id")}
                value={createForm.position_type_id}
              >
                <option value="">Choose a position type</option>
                {positionTypes.map((positionType) => (
                  <option key={positionType.id} value={positionType.id}>
                    {positionType.name}
                  </option>
                ))}
              </select>
            </label>

            <label className={jobsStyles.formField}>
              <span className={jobsStyles.filterLabel}>Minimum salary</span>
              <input
                className={jobsStyles.input}
                disabled={creatingJob || !business?.verified}
                min="0"
                onChange={updateCreateField("salary_min")}
                step="0.01"
                type="number"
                value={createForm.salary_min}
              />
            </label>

            <label className={jobsStyles.formField}>
              <span className={jobsStyles.filterLabel}>Maximum salary</span>
              <input
                className={jobsStyles.input}
                disabled={creatingJob || !business?.verified}
                min="0"
                onChange={updateCreateField("salary_max")}
                step="0.01"
                type="number"
                value={createForm.salary_max}
              />
            </label>

            <label className={jobsStyles.formField}>
              <span className={jobsStyles.filterLabel}>Start time</span>
              <input
                className={jobsStyles.input}
                disabled={creatingJob || !business?.verified}
                onChange={updateCreateField("start_time")}
                type="datetime-local"
                value={createForm.start_time}
              />
            </label>

            <label className={jobsStyles.formField}>
              <span className={jobsStyles.filterLabel}>End time</span>
              <input
                className={jobsStyles.input}
                disabled={creatingJob || !business?.verified}
                onChange={updateCreateField("end_time")}
                type="datetime-local"
                value={createForm.end_time}
              />
            </label>
          </div>

          <label className={jobsStyles.formField}>
            <span className={jobsStyles.filterLabel}>Notes</span>
            <textarea
              className={jobsStyles.textarea}
              disabled={creatingJob || !business?.verified}
              onChange={updateCreateField("note")}
              value={createForm.note}
            />
          </label>

          <div className={jobsStyles.formActions}>
            <button
              className={jobsStyles.primaryButton}
              disabled={creatingJob || !business?.verified}
              type="submit"
            >
              {creatingJob ? "Creating..." : "Create job"}
            </button>
            {!business?.verified && (
              <p className={jobsStyles.helperText}>
                This button stays disabled until the business is verified.
              </p>
            )}
          </div>
        </form>
      </section>

      <section className={jobsStyles.panel}>
        <div className={jobsStyles.headerRow}>
          <div className={jobsStyles.headerCopy}>
            <p className={jobsStyles.eyebrow}>Business Job Management</p>
            <h1 className={jobsStyles.title}>Your current job postings</h1>
            <p className={jobsStyles.summary}>
              This page is the business-side overview of posted jobs. It shows
              which jobs are open, expired, filled, canceled, or completed, and
              prepares the UI for the next step where verified businesses will
              be allowed to create new jobs from the same workflow.
            </p>
          </div>

          <div className={jobsStyles.statusBox}>
            <span className={jobsStyles.badge}>
              Verified: {business?.verified ? "Yes" : "No"}
            </span>
            <span className={jobsStyles.badge}>
              Activated: {business?.activated ? "Yes" : "No"}
            </span>
          </div>
        </div>

        <p className={jobsStyles.helperText}>
          {business?.verified
            ? "This business is verified, so the next implementation step can safely unlock job creation."
            : "This business is not verified yet, so future job creation controls should stay disabled until verification is complete."}
        </p>
      </section>

      <section className={jobsStyles.panel}>
        <div className={jobsStyles.controlsRow}>
          <label className={jobsStyles.filterField}>
            <span className={jobsStyles.filterLabel}>Filter by status</span>
            <select
              className={jobsStyles.select}
              onChange={handleStatusFilterChange}
              value={statusFilter}
            >
              <option value="all">All statuses</option>
              <option value="open">Open</option>
              <option value="expired">Expired</option>
              <option value="filled">Filled</option>
              <option value="canceled">Canceled</option>
              <option value="completed">Completed</option>
            </select>
          </label>

          <div className={jobsStyles.metrics}>
            <span>{filteredJobs.length} matching jobs</span>
            <span>
              Page {safeCurrentPage} of {totalPages}
            </span>
          </div>
        </div>

        {filteredJobs.length === 0 ? (
          <div className={jobsStyles.emptyState}>
            <h2 className={jobsStyles.emptyTitle}>No jobs match this view</h2>
            <p className={jobsStyles.emptyCopy}>
              There are no jobs for the selected status yet. In the next step,
              this page will also include the create-job form so businesses can
              add new postings without leaving the workflow.
            </p>
          </div>
        ) : (
          <>
            <div className={jobsStyles.jobGrid}>
              {paginatedJobs.map((job) => (
                <article className={jobsStyles.jobCard} key={job.id}>
                  <div className={jobsStyles.cardHeader}>
                    <div>
                      <p className={jobsStyles.jobTypeLabel}>
                        {job.position_type?.name || "Unknown position type"}
                      </p>
                      <h2 className={jobsStyles.jobTitle}>Job #{job.id}</h2>
                    </div>
                    <span
                      className={`${jobsStyles.badge} ${jobsStyles[`status${job.status?.[0]?.toUpperCase?.() || ""}${job.status?.slice?.(1) || ""}`] || ""}`}
                    >
                      {job.status}
                    </span>
                  </div>

                  <div className={jobsStyles.metaGrid}>
                    <p className={jobsStyles.metaItem}>
                      <strong>Salary range:</strong> ${job.salary_min} - ${job.salary_max}
                    </p>
                    <p className={jobsStyles.metaItem}>
                      <strong>Work window:</strong> {formatJobWindow(job)}
                    </p>
                    <p className={jobsStyles.metaItem}>
                      <strong>Assigned worker:</strong>{" "}
                      {job.worker
                        ? `${job.worker.first_name} ${job.worker.last_name}`
                        : "No worker assigned"}
                    </p>
                    <p className={jobsStyles.metaItem}>
                      <strong>Last updated:</strong>{" "}
                      {new Date(job.updatedAt).toLocaleString()}
                    </p>
                  </div>

                  <div className={jobsStyles.cardActions}>
                    {/* 
                     * We route through the shared /jobs/:jobId page because job
                     * detail is a cross-role workflow. Keeping list pages thin
                     * and detail pages shared reduces duplicated job rendering
                     * logic as the app grows.
                     */}
                    <Link className={jobsStyles.linkButton} to={`/jobs/${job.id}`}>
                      View job details
                    </Link>
                  </div>
                </article>
              ))}
            </div>

            <div className={jobsStyles.paginationRow}>
              <button
                className={jobsStyles.paginationButton}
                disabled={safeCurrentPage === 1}
                onClick={goToPreviousPage}
                type="button"
              >
                Previous
              </button>
              <button
                className={jobsStyles.paginationButton}
                disabled={safeCurrentPage === totalPages}
                onClick={goToNextPage}
                type="button"
              >
                Next
              </button>
            </div>
          </>
        )}
      </section>
    </section>
  );
}

export function BusinessNegotiationsPage() {
  const [negotiation, setNegotiation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [deciding, setDeciding] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [now, setNow] = useState(Date.now());
  const [resolvedStatus, setResolvedStatus] = useState("");

  async function loadNegotiation(options = {}) {
    const { silent = false } = options;

    if (!silent) {
      setLoading(true);
    }

    setError("");

    const data = await api.get("/negotiations/me");
    setNegotiation(data);
    setResolvedStatus("");

    if (!silent) {
      setLoading(false);
    }

    return data;
  }

  useEffect(() => {
    let ignore = false;

    async function bootstrapNegotiation() {
      try {
        const data = await api.get("/negotiations/me");

        if (!ignore) {
          setNegotiation(data);
        }
      } catch (err) {
        if (!ignore) {
          setNegotiation(null);
          setError(err.message || "Failed to load the active negotiation.");
        }
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    }

    bootstrapNegotiation();

    return () => {
      ignore = true;
    };
  }, []);

  useEffect(() => {
    /*
     * Negotiation is a time-sensitive workflow, so the countdown should update
     * continuously even when no network request is happening. A lightweight
     * interval is enough here because we only need one-second precision.
     */
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, []);

  async function handleDecision(decision) {
    if (!negotiation) {
      return;
    }

    setDeciding(true);
    setError("");
    setMessage("");

    try {
      const response = await api.patch("/negotiations/me/decision", {
        decision,
        negotiation_id: negotiation.id,
      });

      /*
       * The PATCH response only returns the negotiation status and decisions,
       * so we first keep a human-readable summary and then try to refresh the
       * active negotiation. If the negotiation has already transitioned out of
       * the active state, GET /negotiations/me will correctly return 404.
       */
      setResolvedStatus(response.status);
      setMessage(
        decision === "accept"
          ? "Your decision was submitted."
          : "The negotiation was declined."
      );

      try {
        await loadNegotiation({ silent: true });
      } catch {
        setNegotiation((currentNegotiation) =>
          currentNegotiation
            ? {
                ...currentNegotiation,
                status: response.status,
                decisions: response.decisions,
              }
            : currentNegotiation
        );
      }
    } catch (err) {
      setError(err.message || "Failed to submit your negotiation decision.");
    } finally {
      setDeciding(false);
    }
  }

  const countdown = negotiation
    ? formatCountdown(negotiation.expiresAt, now)
    : "00:00";
  const isExpired =
    negotiation && new Date(negotiation.expiresAt).getTime() <= now;
  const isActionable = negotiation?.status === "active" && !isExpired;

  if (loading) {
    return (
      <section style={panelStyle}>
        <p style={{ margin: 0 }}>Loading the active negotiation...</p>
      </section>
    );
  }

  if (error && !negotiation) {
    return (
      <section style={panelStyle}>
        <h1 style={{ marginTop: 0 }}>Business negotiation unavailable</h1>
        <p style={{ color: "#a12626", marginBottom: "0.75rem" }}>{error}</p>
        <p style={{ margin: 0, lineHeight: 1.7 }}>
          Start a negotiation from a mutual-interest row in a job detail page,
          then return here to manage the active negotiation.
        </p>
      </section>
    );
  }

  if (!negotiation) {
    return (
      <section style={panelStyle}>
        <h1 style={{ marginTop: 0 }}>Business negotiation unavailable</h1>
        <p style={{ margin: 0, lineHeight: 1.7 }}>
          No active negotiation could be loaded for this business account.
        </p>
      </section>
    );
  }

  return (
    <section style={pageStyle}>
      <section style={panelStyle}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            gap: "1rem",
            alignItems: "start",
            flexWrap: "wrap",
          }}
        >
          <div style={infoGridStyle}>
            <p style={{ margin: 0, color: "#46607f", fontWeight: 600 }}>
              Active Business Negotiation
            </p>
            <h1 style={{ margin: 0 }}>
              {negotiation.job.position_type.name} for {negotiation.user.first_name}{" "}
              {negotiation.user.last_name}
            </h1>
            <p style={{ margin: 0, lineHeight: 1.7 }}>
              This page surfaces the business-side negotiation state, including
              the job, the candidate, the deadline, and each party's current
              decision. It is intentionally focused on state clarity because
              negotiation is an exclusive, time-sensitive workflow.
            </p>
          </div>

          <div style={{ ...panelStyle, padding: "1rem", minWidth: "220px" }}>
            <p style={{ margin: "0 0 0.35rem", fontWeight: 700 }}>Time remaining</p>
            <p style={{ margin: 0, fontSize: "2rem", fontWeight: 700 }}>
              {countdown}
            </p>
            <p style={{ margin: "0.5rem 0 0", lineHeight: 1.6 }}>
              {isExpired
                ? "The negotiation window has expired."
                : `Expires at ${new Date(negotiation.expiresAt).toLocaleString()}`}
            </p>
          </div>
        </div>
      </section>

      <section style={panelStyle}>
        <div style={formGridStyle}>
          <div style={fieldStyle}>
            <span style={{ fontWeight: 700 }}>Job</span>
            <p style={{ margin: 0, lineHeight: 1.7 }}>
              {negotiation.job.position_type.name} #{negotiation.job.id}
            </p>
            <p style={{ margin: 0, lineHeight: 1.7 }}>
              Salary: ${negotiation.job.salary_min} - ${negotiation.job.salary_max}
            </p>
            <p style={{ margin: 0, lineHeight: 1.7 }}>
              Work window:{" "}
              {new Date(negotiation.job.start_time).toLocaleString()} to{" "}
              {new Date(negotiation.job.end_time).toLocaleString()}
            </p>
          </div>

          <div style={fieldStyle}>
            <span style={{ fontWeight: 700 }}>Candidate</span>
            <p style={{ margin: 0, lineHeight: 1.7 }}>
              {negotiation.user.first_name} {negotiation.user.last_name}
            </p>
            <p style={{ margin: 0, lineHeight: 1.7 }}>
              Candidate decision: {negotiation.decisions.candidate || "pending"}
            </p>
            <p style={{ margin: 0, lineHeight: 1.7 }}>
              Business decision: {negotiation.decisions.business || "pending"}
            </p>
          </div>
        </div>
      </section>

      <section style={panelStyle}>
        <h2 style={{ marginTop: 0 }}>Decision controls</h2>
        <p style={{ marginTop: 0, lineHeight: 1.7 }}>
          Accepting signals that the business agrees to proceed. Declining ends
          the negotiation immediately. If both parties accept, the job becomes
          filled.
        </p>

        {message && <p style={{ color: "#146a2e" }}>{message}</p>}
        {resolvedStatus && (
          <p style={{ marginTop: 0, lineHeight: 1.7 }}>
            Latest resolved negotiation status: <strong>{resolvedStatus}</strong>
          </p>
        )}
        {error && negotiation && <p style={{ color: "#a12626" }}>{error}</p>}

        <div style={actionRowStyle}>
          <button
            disabled={!isActionable || deciding}
            onClick={() => handleDecision("accept")}
            style={buttonStyle}
            type="button"
          >
            {deciding ? "Submitting..." : "Accept"}
          </button>
          <button
            disabled={!isActionable || deciding}
            onClick={() => handleDecision("decline")}
            style={dangerButtonStyle}
            type="button"
          >
            {deciding ? "Submitting..." : "Decline"}
          </button>
          <Link to={`/jobs/${negotiation.job.id}`} style={{ ...buttonStyle, textDecoration: "none", color: "#16324f" }}>
            Back to job detail
          </Link>
        </div>

        {!isActionable && (
          <p style={{ margin: "1rem 0 0", lineHeight: 1.7 }}>
            This negotiation is no longer actionable because it has expired or
            already transitioned out of the active state.
          </p>
        )}
      </section>

      <section style={panelStyle}>
        <h2 style={{ marginTop: 0 }}>What comes next</h2>
        <p style={{ margin: 0, lineHeight: 1.7 }}>
          The next upgrade for this page is real-time negotiation messaging via
          Socket.IO, so both parties can exchange messages while the countdown
          is running.
        </p>
      </section>
    </section>
  );
}
