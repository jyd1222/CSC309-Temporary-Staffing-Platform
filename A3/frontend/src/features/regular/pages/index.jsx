/* Codex completed: regular feature pages now include a real profile page, searchable jobs workflow, and an active negotiation center. */

import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import api from "../../../api/client";
import styles from "./RegularWorkflow.module.css";

const PAGE_SIZE = 6;
const SECONDARY_LIST_PAGE_SIZE = 3;

function formatDateTime(value) {
  return new Date(value).toLocaleString();
}

function getJobStatusClassName(status) {
  const normalized = status?.[0]?.toUpperCase?.() + status?.slice?.(1);
  return styles[`status${normalized}`] || "";
}

function formatCountdown(expiresAt, now) {
  const totalSeconds = Math.max(
    0,
    Math.floor((new Date(expiresAt).getTime() - now) / 1000)
  );
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function getFriendlyRegularJobsErrorMessage(error) {
  const backendMessage = error?.message || "Failed to load candidate jobs.";

  if (backendMessage === "You are not a regular user") {
    return "Only regular users can browse the candidate job board.";
  }

  if (backendMessage === "Invalid sort") {
    return "The selected sort option is not supported by the backend.";
  }

  if (backendMessage === "Invalid business_id") {
    return "The selected business filter is invalid. Please choose another business.";
  }

  if (backendMessage === "Invalid position_id") {
    return "The selected position type is invalid. Please choose another position type.";
  }

  return backendMessage;
}

function createRegularProfileFormState(profile) {
  /*
   * The regular profile editor keeps a separate form object instead of writing
   * directly into the fetched profile. That gives the user a safe draft area
   * where edits can be reviewed, saved, or cancelled without mutating the
   * canonical server-backed profile state shown elsewhere on the page.
   */
  return {
    first_name: profile?.first_name || "",
    last_name: profile?.last_name || "",
    phone_number: profile?.phone_number || "",
    postal_address: profile?.postal_address || "",
    birthday: profile?.birthday || "",
    biography: profile?.biography || "",
  };
}

function getFriendlyRegularProfileErrorMessage(error) {
  const backendMessage = error?.message || "Failed to update the regular profile.";

  if (backendMessage === "Not a regular user") {
    return "Only regular users can edit the candidate profile.";
  }

  if (backendMessage === "Birthday is in wrong format") {
    return "Birthday must use the YYYY-MM-DD format.";
  }

  if (backendMessage === "Birthday is invalid") {
    return "Birthday must be a valid calendar date.";
  }

  return backendMessage;
}

function getFriendlyAvailabilityErrorMessage(error) {
  const backendMessage = error?.message || "Failed to update availability.";

  if (backendMessage === "Bad request") {
    return (
      "This user cannot be marked available right now. Suspended users and users " +
      "without an approved qualification are not allowed to advertise availability."
    );
  }

  if (backendMessage === "User DNE") {
    return "The signed-in regular user profile could not be found.";
  }

  return backendMessage;
}

function getFriendlyAvatarErrorMessage(error) {
  const backendMessage = error?.message || "Failed to upload the avatar.";

  if (backendMessage === "Invalid file type") {
    return "Avatar uploads must be PNG or JPEG images.";
  }

  if (backendMessage === "No file uploaded") {
    return "Please choose an image before uploading an avatar.";
  }

  return backendMessage;
}

function getFriendlyResumeErrorMessage(error) {
  const backendMessage = error?.message || "Failed to upload the resume.";

  if (backendMessage === "Invalid file format") {
    return "Resume uploads must be PDF files.";
  }

  if (backendMessage === "No file given") {
    return "Please choose a PDF before uploading a resume.";
  }

  return backendMessage;
}

function getFriendlyQualificationErrorMessage(error) {
  const backendMessage =
    error?.message || "Failed to load or update qualification data.";

  if (backendMessage === "Missing pos type id") {
    return "Please choose a valid position type before creating a qualification.";
  }

  if (backendMessage === "Qualification already exists") {
    return "A qualification request for this position type already exists.";
  }

  if (backendMessage === "position hidden") {
    return "This position type is hidden and can no longer accept new qualification requests.";
  }

  if (backendMessage === "position DNE") {
    return "The selected position type no longer exists.";
  }

  if (backendMessage === "Wrong value. Only submitted or revised accepted") {
    return "Regular users can only move a qualification into the submitted or revised state.";
  }

  if (backendMessage === "Invalid state transition broski") {
    return "That qualification status transition is not allowed from the current state.";
  }

  if (backendMessage === "Qualification DNE") {
    return "The selected qualification no longer exists.";
  }

  if (backendMessage === "Invalid file format") {
    return "Qualification document uploads must use PDF format.";
  }

  if (backendMessage === "No file given") {
    return "Please choose a PDF before uploading a qualification document.";
  }

  return backendMessage;
}

function getQualificationStatusClassName(status) {
  const normalized = status?.[0]?.toUpperCase?.() + status?.slice?.(1);
  return styles[`status${normalized}`] || "";
}

export function RegularProfilePage() {
  const [profile, setProfile] = useState(null);
  const [form, setForm] = useState(createRegularProfileFormState(null));
  const [loading, setLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [togglingAvailability, setTogglingAvailability] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingResume, setUploadingResume] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function loadRegularProfile(options = {}) {
    const { silent = false } = options;

    if (!silent) {
      setLoading(true);
    }

    setError("");

    const data = await api.get("/users/me");
    setProfile(data);
    setForm(createRegularProfileFormState(data));

    if (!silent) {
      setLoading(false);
    }

    return data;
  }

  useEffect(() => {
    let ignore = false;

    async function bootstrapRegularProfile() {
      try {
        const data = await api.get("/users/me");

        if (!ignore) {
          setProfile(data);
          setForm(createRegularProfileFormState(data));
        }
      } catch (err) {
        if (!ignore) {
          setProfile(null);
          setError(err.message || "Failed to load the candidate profile.");
        }
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    }

    bootstrapRegularProfile();

    return () => {
      ignore = true;
    };
  }, []);

  function updateField(field) {
    /*
     * The profile form uses one shared updater so every field change is routed
     * through the same local draft object. This keeps the form readable and
     * makes it easy during review to see that all editable fields are managed
     * consistently.
     */
    return (event) => {
      setForm((currentForm) => ({
        ...currentForm,
        [field]: event.target.value,
      }));
    };
  }

  function handleStartEditing() {
    setForm(createRegularProfileFormState(profile));
    setError("");
    setMessage("");
    setIsEditing(true);
  }

  function handleCancelEditing() {
    setForm(createRegularProfileFormState(profile));
    setError("");
    setMessage("");
    setIsEditing(false);
  }

  async function handleSaveProfile(event) {
    event.preventDefault();
    setSavingProfile(true);
    setError("");
    setMessage("");

    try {
      await api.patch("/users/me", {
        first_name: form.first_name,
        last_name: form.last_name,
        phone_number: form.phone_number,
        postal_address: form.postal_address,
        birthday: form.birthday,
        biography: form.biography,
      });

      /*
       * We re-fetch /users/me after the PATCH request because that endpoint is
       * already the canonical source for derived flags such as availability,
       * activation, suspension, and the current media paths. Reloading keeps
       * the entire page synchronized with server truth after profile edits.
       */
      await loadRegularProfile({ silent: true });
      setIsEditing(false);
      setMessage("Candidate profile updated successfully.");
    } catch (err) {
      setError(getFriendlyRegularProfileErrorMessage(err));
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleAvailabilityToggle(nextAvailability) {
    setTogglingAvailability(true);
    setError("");
    setMessage("");

    try {
      await api.patch("/users/me/available", {
        available: nextAvailability,
      });
      await loadRegularProfile({ silent: true });
      setMessage(
        nextAvailability
          ? "You are now marked available for work."
          : "You are now marked unavailable."
      );
    } catch (err) {
      setError(getFriendlyAvailabilityErrorMessage(err));
    } finally {
      setTogglingAvailability(false);
    }
  }

  async function handleAvatarUpload(event) {
    const file = event.target.files?.[0];

    setError("");
    setMessage("");

    if (!file) {
      return;
    }

    if (!["image/png", "image/jpeg"].includes(file.type)) {
      setError("Avatar uploads must be PNG or JPEG images.");
      event.target.value = "";
      return;
    }

    const formData = new FormData();
    formData.append("file", file);
    setUploadingAvatar(true);

    try {
      await api.upload("/users/me/avatar", formData);
      await loadRegularProfile({ silent: true });
      setMessage("Avatar uploaded successfully.");
    } catch (err) {
      setError(getFriendlyAvatarErrorMessage(err));
    } finally {
      setUploadingAvatar(false);
      event.target.value = "";
    }
  }

  async function handleResumeUpload(event) {
    const file = event.target.files?.[0];

    setError("");
    setMessage("");

    if (!file) {
      return;
    }

    if (file.type !== "application/pdf") {
      setError("Resume uploads must be PDF files.");
      event.target.value = "";
      return;
    }

    const formData = new FormData();
    formData.append("file", file);
    setUploadingResume(true);

    try {
      await api.upload("/users/me/resume", formData);
      await loadRegularProfile({ silent: true });
      setMessage("Resume uploaded successfully.");
    } catch (err) {
      setError(getFriendlyResumeErrorMessage(err));
    } finally {
      setUploadingResume(false);
      event.target.value = "";
    }
  }

  if (loading) {
    return (
      <section className={styles.panel}>
        <p className={styles.stateText}>Loading the candidate profile...</p>
      </section>
    );
  }

  if (error && !profile) {
    return (
      <section className={styles.panel}>
        <h1 className={styles.title}>Candidate profile unavailable</h1>
        <p className={styles.errorText}>{error}</p>
      </section>
    );
  }

  if (!profile) {
    return (
      <section className={styles.panel}>
        <h1 className={styles.title}>Candidate profile unavailable</h1>
        <p className={styles.copy}>
          The authenticated regular profile could not be loaded from the backend.
        </p>
      </section>
    );
  }

  const backendBaseUrl =
    import.meta.env.VITE_BACKEND_URL || "http://localhost:3000";

  return (
    <section className={styles.page}>
      <section className={styles.panel}>
        <div className={styles.headerRow}>
          <div className={styles.headerCopy}>
            <p className={styles.eyebrow}>Authenticated Candidate Profile</p>
            <h1 className={styles.title}>
              {profile.first_name} {profile.last_name}
            </h1>
            <p className={styles.copy}>
              This page concentrates the regular user's editable personal
              information, media uploads, and work availability state into one
              candidate-facing profile workflow.
            </p>
          </div>

          <div className={styles.metricsBox}>
            <span className={styles.badge}>
              Activated: {profile.activated ? "Yes" : "No"}
            </span>
            <span className={styles.badge}>
              Suspended: {profile.suspended ? "Yes" : "No"}
            </span>
            <span className={styles.badge}>
              Available: {profile.available ? "Yes" : "No"}
            </span>
          </div>
        </div>

        {message && <p className={styles.successText}>{message}</p>}
        {error && profile && <p className={styles.errorText}>{error}</p>}

        <div className={styles.summaryGrid}>
          <article className={styles.infoCard}>
            <h2 className={styles.sectionTitle}>Avatar and resume</h2>
            {profile.avatar ? (
              <img
                alt={`${profile.first_name} ${profile.last_name} avatar`}
                className={styles.profileMedia}
                src={`${backendBaseUrl}${profile.avatar}`}
              />
            ) : (
              <div className={styles.profileMediaPlaceholder}>
                No avatar uploaded yet.
              </div>
            )}

            <div className={styles.formField}>
              <span className={styles.fieldLabel}>Replace avatar</span>
              <input
                accept="image/png,image/jpeg"
                className={styles.input}
                disabled={uploadingAvatar}
                onChange={handleAvatarUpload}
                type="file"
              />
              <p className={styles.helperText}>Accepted formats: PNG or JPEG.</p>
            </div>

            <div className={styles.formField}>
              <span className={styles.fieldLabel}>Replace resume</span>
              <input
                accept="application/pdf"
                className={styles.input}
                disabled={uploadingResume}
                onChange={handleResumeUpload}
                type="file"
              />
              <p className={styles.helperText}>Accepted format: PDF.</p>
            </div>

            <div className={styles.actionRow}>
              {profile.resume ? (
                <a
                  className={styles.linkButton}
                  href={`${backendBaseUrl}${profile.resume}`}
                  rel="noreferrer"
                  target="_blank"
                >
                  Open current resume
                </a>
              ) : (
                <span className={styles.copy}>No resume uploaded yet.</span>
              )}
            </div>
          </article>

          <article className={styles.infoCard}>
            <h2 className={styles.sectionTitle}>Availability controls</h2>
            <p className={styles.copy}>
              Availability is controlled by the backend. Suspended users and
              users without an approved qualification cannot mark themselves
              available, so this UI reflects the same server-side rule instead
              of trying to invent a separate browser-only interpretation.
            </p>

            <p className={styles.metaItem}>
              <strong>Current state:</strong>{" "}
              {profile.available ? "Available for work" : "Unavailable"}
            </p>
            <p className={styles.metaItem}>
              <strong>Suspended:</strong>{" "}
              {profile.suspended ? "Yes" : "No"}
            </p>

            <div className={styles.actionRow}>
              <button
                className={styles.primaryButton}
                disabled={togglingAvailability || profile.available}
                onClick={() => handleAvailabilityToggle(true)}
                type="button"
              >
                {togglingAvailability ? "Saving..." : "Mark available"}
              </button>
              <button
                className={styles.secondaryButton}
                disabled={togglingAvailability || !profile.available}
                onClick={() => handleAvailabilityToggle(false)}
                type="button"
              >
                {togglingAvailability ? "Saving..." : "Mark unavailable"}
              </button>
            </div>

            {profile.suspended && (
              <p className={styles.helperText}>
                Suspended users should expect the backend to reject attempts to
                become available until an administrator clears the suspension.
              </p>
            )}
          </article>
        </div>
      </section>

      <section className={styles.panel}>
        <div className={styles.headerRow}>
          <div className={styles.headerCopy}>
            <h2 className={styles.sectionTitle}>Candidate account information</h2>
            <p className={styles.copy}>
              The read view and edit view live in the same page so the user can
              immediately compare saved profile data with the current draft.
            </p>
          </div>

          {!isEditing && (
            <button
              className={styles.primaryButton}
              onClick={handleStartEditing}
              type="button"
            >
              Edit profile
            </button>
          )}
        </div>

        {!isEditing ? (
          <div className={styles.summaryGrid}>
            <article className={styles.infoCard}>
              <h3 className={styles.cardTitle}>Personal information</h3>
              <p className={styles.metaItem}>
                <strong>First name:</strong> {profile.first_name}
              </p>
              <p className={styles.metaItem}>
                <strong>Last name:</strong> {profile.last_name}
              </p>
              <p className={styles.metaItem}>
                <strong>Birthday:</strong> {profile.birthday}
              </p>
              <p className={styles.metaItem}>
                <strong>Created at:</strong> {formatDateTime(profile.createdAt)}
              </p>
            </article>

            <article className={styles.infoCard}>
              <h3 className={styles.cardTitle}>Contact and biography</h3>
              <p className={styles.metaItem}>
                <strong>Email:</strong> {profile.email}
              </p>
              <p className={styles.metaItem}>
                <strong>Phone:</strong> {profile.phone_number || "Not provided"}
              </p>
              <p className={styles.metaItem}>
                <strong>Address:</strong> {profile.postal_address || "Not provided"}
              </p>
              <p className={styles.metaItem}>
                <strong>Biography:</strong>{" "}
                {profile.biography || "No biography has been added yet."}
              </p>
            </article>
          </div>
        ) : (
          <form className={styles.editForm} onSubmit={handleSaveProfile}>
            <div className={styles.controlsRow}>
              <label className={styles.formField}>
                <span className={styles.fieldLabel}>First name</span>
                <input
                  className={styles.input}
                  disabled={savingProfile}
                  onChange={updateField("first_name")}
                  value={form.first_name}
                />
              </label>

              <label className={styles.formField}>
                <span className={styles.fieldLabel}>Last name</span>
                <input
                  className={styles.input}
                  disabled={savingProfile}
                  onChange={updateField("last_name")}
                  value={form.last_name}
                />
              </label>

              <label className={styles.formField}>
                <span className={styles.fieldLabel}>Phone number</span>
                <input
                  className={styles.input}
                  disabled={savingProfile}
                  onChange={updateField("phone_number")}
                  value={form.phone_number}
                />
              </label>

              <label className={styles.formField}>
                <span className={styles.fieldLabel}>Postal address</span>
                <input
                  className={styles.input}
                  disabled={savingProfile}
                  onChange={updateField("postal_address")}
                  value={form.postal_address}
                />
              </label>

              <label className={styles.formField}>
                <span className={styles.fieldLabel}>Birthday</span>
                <input
                  className={styles.input}
                  disabled={savingProfile}
                  onChange={updateField("birthday")}
                  type="date"
                  value={form.birthday}
                />
              </label>
            </div>

            <label className={styles.formField}>
              <span className={styles.fieldLabel}>Biography</span>
              <textarea
                className={styles.textarea}
                disabled={savingProfile}
                onChange={updateField("biography")}
                value={form.biography}
              />
            </label>

            <div className={styles.actionRow}>
              <button
                className={styles.primaryButton}
                disabled={savingProfile}
                type="submit"
              >
                {savingProfile ? "Saving..." : "Save profile"}
              </button>
              <button
                className={styles.secondaryButton}
                disabled={savingProfile}
                onClick={handleCancelEditing}
                type="button"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </section>
    </section>
  );
}

export function RegularJobsPage() {
  const [profile, setProfile] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [jobCount, setJobCount] = useState(0);
  const [currentCommitments, setCurrentCommitments] = useState([]);
  const [currentCommitmentCount, setCurrentCommitmentCount] = useState(0);
  const [pastJobs, setPastJobs] = useState([]);
  const [pastJobCount, setPastJobCount] = useState(0);
  const [positionTypes, setPositionTypes] = useState([]);
  const [businesses, setBusinesses] = useState([]);
  const [invitations, setInvitations] = useState([]);
  const [invitationCount, setInvitationCount] = useState(0);
  const [interests, setInterests] = useState([]);
  const [interestCount, setInterestCount] = useState(0);
  const [page, setPage] = useState(1);
  const [currentCommitmentPage, setCurrentCommitmentPage] = useState(1);
  const [pastJobPage, setPastJobPage] = useState(1);
  const [filters, setFilters] = useState({
    position_type_id: "",
    business_id: "",
    sort: "start_time",
    order: "asc",
  });
  const [loading, setLoading] = useState(true);
  const [jobsLoading, setJobsLoading] = useState(true);
  const [currentCommitmentsLoading, setCurrentCommitmentsLoading] =
    useState(true);
  const [pastJobsLoading, setPastJobsLoading] = useState(true);
  const [error, setError] = useState("");

  async function loadJobBoardMetadata() {
    /*
     * The regular jobs page depends on several small reference datasets:
     * - the signed-in user profile for availability state,
     * - visible position types for qualification-aware filtering,
     * - public business names for clinic filtering,
     * - invitation and interest summaries so the user can quickly see which
     *   jobs already have an existing relationship.
     *
     * Loading them together at bootstrap makes the page feel more like one
     * candidate workspace instead of several disconnected lists.
     */
    const [
      nextProfile,
      positionTypeResponse,
      businessResponse,
      invitationResponse,
      interestResponse,
    ] = await Promise.all([
      api.get("/users/me"),
      api.get("/position-types?page=1&limit=100"),
      api.get("/businesses?page=1&limit=100&sort=business_name"),
      api.get("/users/me/invitations?page=1&limit=3"),
      api.get("/users/me/interests?page=1&limit=3"),
    ]);

    setProfile(nextProfile);
    setPositionTypes(positionTypeResponse.results || []);
    setBusinesses(businessResponse.results || []);
    setInvitations(invitationResponse.results || []);
    setInvitationCount(invitationResponse.count || 0);
    setInterests(interestResponse.results || []);
    setInterestCount(interestResponse.count || 0);
  }

  async function loadJobs(nextPage = page, nextFilters = filters) {
    setJobsLoading(true);
    setError("");

    try {
      const params = new URLSearchParams({
        page: String(nextPage),
        limit: String(PAGE_SIZE),
        sort: nextFilters.sort,
        order: nextFilters.order,
      });

      if (nextFilters.position_type_id) {
        params.set("position_type_id", nextFilters.position_type_id);
      }

      if (nextFilters.business_id) {
        params.set("business_id", nextFilters.business_id);
      }

      const data = await api.get(`/jobs?${params.toString()}`);
      setJobs(data.results || []);
      setJobCount(data.count || 0);
    } catch (err) {
      setJobs([]);
      setJobCount(0);
      setError(getFriendlyRegularJobsErrorMessage(err));
    } finally {
      setJobsLoading(false);
    }
  }

  async function loadCurrentCommitments(nextPage = currentCommitmentPage) {
    /*
     * Confirmed work commitments are intentionally loaded from a separate
     * endpoint and paginated independently from the open jobs board. The
     * candidate asks a different question here: "What work have I already
     * committed to?" Splitting the request/state keeps that workflow readable
     * during review and avoids entangling active jobs with exploratory search.
     */
    setCurrentCommitmentsLoading(true);
    setError("");

    try {
      const data = await api.get(
        `/users/me/jobs?scope=current&page=${nextPage}&limit=${SECONDARY_LIST_PAGE_SIZE}`
      );
      setCurrentCommitments(data.results || []);
      setCurrentCommitmentCount(data.count || 0);
    } catch (err) {
      setCurrentCommitments([]);
      setCurrentCommitmentCount(0);
      setError(err.message || "Failed to load current work commitments.");
    } finally {
      setCurrentCommitmentsLoading(false);
    }
  }

  async function loadPastJobs(nextPage = pastJobPage) {
    /*
     * Historical work also deserves its own request path because this panel is
     * not about applying; it is about reviewing what has already happened.
     * Keeping it separate gives us a clean place to add richer history filters
     * later without distorting the open-job marketplace controls.
     */
    setPastJobsLoading(true);
    setError("");

    try {
      const data = await api.get(
        `/users/me/jobs?scope=past&page=${nextPage}&limit=${SECONDARY_LIST_PAGE_SIZE}`
      );
      setPastJobs(data.results || []);
      setPastJobCount(data.count || 0);
    } catch (err) {
      setPastJobs([]);
      setPastJobCount(0);
      setError(err.message || "Failed to load past job history.");
    } finally {
      setPastJobsLoading(false);
    }
  }

  useEffect(() => {
    let ignore = false;

    async function bootstrapRegularJobsPage() {
      try {
        await loadJobBoardMetadata();
      } catch (err) {
        if (!ignore) {
          setError(err.message || "Failed to load the regular jobs workspace.");
        }
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    }

    bootstrapRegularJobsPage();

    return () => {
      ignore = true;
    };
  }, []);

  useEffect(() => {
    if (loading) {
      return;
    }

    loadJobs(page, filters).catch((err) => {
      setError(getFriendlyRegularJobsErrorMessage(err));
    });
  }, [page, filters, loading]);

  useEffect(() => {
    if (loading) {
      return;
    }

    loadCurrentCommitments(currentCommitmentPage).catch((err) => {
      setError(err.message || "Failed to load current work commitments.");
    });
  }, [currentCommitmentPage, loading]);

  useEffect(() => {
    if (loading) {
      return;
    }

    loadPastJobs(pastJobPage).catch((err) => {
      setError(err.message || "Failed to load past job history.");
    });
  }, [pastJobPage, loading]);

  const totalPages = Math.max(1, Math.ceil(jobCount / PAGE_SIZE));
  const currentCommitmentTotalPages = Math.max(
    1,
    Math.ceil(currentCommitmentCount / SECONDARY_LIST_PAGE_SIZE)
  );
  const pastJobTotalPages = Math.max(
    1,
    Math.ceil(pastJobCount / SECONDARY_LIST_PAGE_SIZE)
  );

  const invitationSummary = useMemo(
    () => `${invitationCount} pending invitation${invitationCount === 1 ? "" : "s"}`,
    [invitationCount]
  );
  const interestSummary = useMemo(
    () => `${interestCount} expressed interest${interestCount === 1 ? "" : "s"}`,
    [interestCount]
  );
  const currentCommitmentSummary = useMemo(
    () =>
      `${currentCommitmentCount} current commitment${
        currentCommitmentCount === 1 ? "" : "s"
      }`,
    [currentCommitmentCount]
  );
  const pastJobSummary = useMemo(
    () => `${pastJobCount} historical job${pastJobCount === 1 ? "" : "s"}`,
    [pastJobCount]
  );

  function updateFilter(field) {
    return (event) => {
      const value = event.target.value;

      /*
       * Resetting pagination when filters change keeps the request model easy
       * to reason about. Otherwise the user could stay on a later page number
       * that no longer exists for the newly filtered result set.
       */
      setPage(1);
      setFilters((currentFilters) => ({
        ...currentFilters,
        [field]: value,
      }));
    };
  }

  if (loading) {
    return (
      <section className={styles.panel}>
        <p className={styles.stateText}>Loading the candidate job workspace...</p>
      </section>
    );
  }

  return (
    <section className={styles.page}>
      <section className={styles.panel}>
        <div className={styles.headerRow}>
          <div className={styles.headerCopy}>
            <p className={styles.eyebrow}>Regular Candidate Workspace</p>
            <h1 className={styles.title}>Browse jobs you are qualified to work</h1>
            <p className={styles.copy}>
              This page is the candidate-facing entry point into the job
              marketplace. It now separates open opportunities, already
              confirmed work, and historical work so the regular user can keep
              those three mental models distinct.
            </p>
          </div>

          <div className={styles.metricsBox}>
            <span className={styles.badge}>
              Available: {profile?.available ? "Yes" : "No"}
            </span>
            <span className={styles.badge}>
              Suspended: {profile?.suspended ? "Yes" : "No"}
            </span>
          </div>
        </div>

        <div className={styles.summaryGrid}>
          <article className={styles.infoCard}>
            <h2 className={styles.sectionTitle}>Candidate status</h2>
            <p className={styles.metaItem}>
              <strong>Name:</strong> {profile?.first_name} {profile?.last_name}
            </p>
            <p className={styles.metaItem}>
              <strong>Email:</strong> {profile?.email}
            </p>
            <p className={styles.metaItem}>
              <strong>Availability:</strong>{" "}
              {profile?.available
                ? "The backend currently considers you available for work."
                : "You are not currently marked as available."}
            </p>
          </article>

          <article className={styles.infoCard}>
            <h2 className={styles.sectionTitle}>Current relationship summary</h2>
            <p className={styles.metaItem}>{invitationSummary}</p>
            <p className={styles.metaItem}>{interestSummary}</p>
            <p className={styles.metaItem}>{currentCommitmentSummary}</p>
            <p className={styles.metaItem}>{pastJobSummary}</p>
            <div className={styles.actionRow}>
              <Link className={styles.linkButton} to="/negotiations">
                Go to negotiations
              </Link>
            </div>
          </article>
        </div>
      </section>

      <section className={styles.panel}>
        <div className={styles.controlsRow}>
          <label className={styles.formField}>
            <span className={styles.fieldLabel}>Position type</span>
            <select
              className={styles.select}
              onChange={updateFilter("position_type_id")}
              value={filters.position_type_id}
            >
              <option value="">All visible position types</option>
              {positionTypes.map((positionType) => (
                <option key={positionType.id} value={positionType.id}>
                  {positionType.name}
                </option>
              ))}
            </select>
          </label>

          <label className={styles.formField}>
            <span className={styles.fieldLabel}>Business</span>
            <select
              className={styles.select}
              onChange={updateFilter("business_id")}
              value={filters.business_id}
            >
              <option value="">All businesses</option>
              {businesses.map((business) => (
                <option key={business.id} value={business.id}>
                  {business.business_name}
                </option>
              ))}
            </select>
          </label>

          <label className={styles.formField}>
            <span className={styles.fieldLabel}>Sort by</span>
            <select
              className={styles.select}
              onChange={updateFilter("sort")}
              value={filters.sort}
            >
              <option value="start_time">Start time</option>
              <option value="updatedAt">Updated at</option>
              <option value="salary_min">Minimum salary</option>
              <option value="salary_max">Maximum salary</option>
            </select>
          </label>

          <label className={styles.formField}>
            <span className={styles.fieldLabel}>Order</span>
            <select
              className={styles.select}
              onChange={updateFilter("order")}
              value={filters.order}
            >
              <option value="asc">Ascending</option>
              <option value="desc">Descending</option>
            </select>
          </label>
        </div>

        <div className={styles.metrics}>
          <span>{jobCount} open jobs</span>
          <span>
            Page {page} of {totalPages}
          </span>
        </div>

        {error && <p className={styles.errorText}>{error}</p>}

        {jobsLoading ? (
          <p className={styles.stateText}>Loading qualified jobs...</p>
        ) : jobs.length === 0 ? (
          <div className={styles.emptyState}>
            <h2 className={styles.sectionTitle}>No jobs match this view</h2>
            <p className={styles.copy}>
              Either no open jobs match the current filters, or this user does
              not currently have any approved qualifications that map to open
              jobs in the system.
            </p>
          </div>
        ) : (
          <>
            <div className={styles.listGrid}>
              {jobs.map((job) => (
                <article className={styles.listCard} key={job.id}>
                  <div className={styles.cardTopRow}>
                    <div>
                      <p className={styles.eyebrow}>{job.position_type?.name}</p>
                      <h2 className={styles.cardTitle}>
                        {job.business?.business_name} job #{job.id}
                      </h2>
                    </div>
                    <span
                      className={`${styles.badge} ${getJobStatusClassName(job.status)}`}
                    >
                      {job.status}
                    </span>
                  </div>

                  <div className={styles.metaGrid}>
                    <p className={styles.metaItem}>
                      <strong>Salary range:</strong> ${job.salary_min} - ${job.salary_max}
                    </p>
                    <p className={styles.metaItem}>
                      <strong>Work window:</strong> {formatDateTime(job.start_time)} to{" "}
                      {formatDateTime(job.end_time)}
                    </p>
                    <p className={styles.metaItem}>
                      <strong>Last updated:</strong> {formatDateTime(job.updatedAt)}
                    </p>
                  </div>

                  <div className={styles.actionRow}>
                    <Link className={styles.linkButton} to={`/jobs/${job.id}`}>
                      View job detail
                    </Link>
                    <Link className={styles.secondaryLink} to={`/businesses/${job.business.id}`}>
                      View business
                    </Link>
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
                Previous jobs
              </button>
              <button
                className={styles.secondaryButton}
                disabled={page === totalPages}
                onClick={() =>
                  setPage((currentPage) => Math.min(totalPages, currentPage + 1))
                }
                type="button"
              >
                Next jobs
              </button>
            </div>
          </>
        )}
      </section>

      <section className={styles.panel}>
        <div className={styles.summaryGrid}>
          <article className={styles.infoCard}>
            <h2 className={styles.sectionTitle}>Current confirmed commitments</h2>
            <p className={styles.copy}>
              Once a negotiation succeeds and the candidate is assigned to a
              job, that work moves out of the open marketplace and into this
              commitment list. Showing it separately helps the user distinguish
              between jobs they can still pursue and jobs they are already
              expected to work.
            </p>

            <div className={styles.metrics}>
              <span>{currentCommitmentCount} current jobs</span>
              <span>
                Page {currentCommitmentPage} of {currentCommitmentTotalPages}
              </span>
            </div>

            {currentCommitmentsLoading ? (
              <p className={styles.stateText}>Loading current commitments...</p>
            ) : currentCommitments.length === 0 ? (
              <p className={styles.metaItem}>
                No current confirmed work commitments are assigned right now.
              </p>
            ) : (
              <>
                <div className={styles.compactList}>
                  {currentCommitments.map((job) => (
                    <article className={styles.listCard} key={`current-${job.id}`}>
                      <div className={styles.cardTopRow}>
                        <div>
                          <p className={styles.eyebrow}>{job.position_type?.name}</p>
                          <h3 className={styles.cardTitle}>
                            {job.business?.business_name} job #{job.id}
                          </h3>
                        </div>
                        <span
                          className={`${styles.badge} ${getJobStatusClassName(job.status)}`}
                        >
                          {job.status}
                        </span>
                      </div>

                      <div className={styles.metaGrid}>
                        <p className={styles.metaItem}>
                          <strong>Work window:</strong> {formatDateTime(job.start_time)} to{" "}
                          {formatDateTime(job.end_time)}
                        </p>
                        <p className={styles.metaItem}>
                          <strong>Salary range:</strong> ${job.salary_min} - $
                          {job.salary_max}
                        </p>
                      </div>

                      <div className={styles.actionRow}>
                        <Link className={styles.linkButton} to={`/jobs/${job.id}`}>
                          View commitment detail
                        </Link>
                        <Link
                          className={styles.secondaryLink}
                          to={`/businesses/${job.business.id}`}
                        >
                          View business
                        </Link>
                      </div>
                    </article>
                  ))}
                </div>

                <div className={styles.actionRow}>
                  <button
                    className={styles.secondaryButton}
                    disabled={currentCommitmentPage === 1}
                    onClick={() =>
                      setCurrentCommitmentPage((currentPage) =>
                        Math.max(1, currentPage - 1)
                      )
                    }
                    type="button"
                  >
                    Previous commitments
                  </button>
                  <button
                    className={styles.secondaryButton}
                    disabled={currentCommitmentPage === currentCommitmentTotalPages}
                    onClick={() =>
                      setCurrentCommitmentPage((currentPage) =>
                        Math.min(currentCommitmentTotalPages, currentPage + 1)
                      )
                    }
                    type="button"
                  >
                    Next commitments
                  </button>
                </div>
              </>
            )}
          </article>

          <article className={styles.infoCard}>
            <h2 className={styles.sectionTitle}>Past jobs</h2>
            <p className={styles.copy}>
              Historical jobs stay visible so the regular user can review what
              has already been completed or canceled without mixing that history
              into the active marketplace.
            </p>

            <div className={styles.metrics}>
              <span>{pastJobCount} historical jobs</span>
              <span>
                Page {pastJobPage} of {pastJobTotalPages}
              </span>
            </div>

            {pastJobsLoading ? (
              <p className={styles.stateText}>Loading past jobs...</p>
            ) : pastJobs.length === 0 ? (
              <p className={styles.metaItem}>
                No past filled, completed, or canceled jobs are recorded yet.
              </p>
            ) : (
              <>
                <div className={styles.compactList}>
                  {pastJobs.map((job) => (
                    <article className={styles.listCard} key={`past-${job.id}`}>
                      <div className={styles.cardTopRow}>
                        <div>
                          <p className={styles.eyebrow}>{job.position_type?.name}</p>
                          <h3 className={styles.cardTitle}>
                            {job.business?.business_name} job #{job.id}
                          </h3>
                        </div>
                        <span
                          className={`${styles.badge} ${getJobStatusClassName(job.status)}`}
                        >
                          {job.status}
                        </span>
                      </div>

                      <div className={styles.metaGrid}>
                        <p className={styles.metaItem}>
                          <strong>Work window:</strong> {formatDateTime(job.start_time)} to{" "}
                          {formatDateTime(job.end_time)}
                        </p>
                        <p className={styles.metaItem}>
                          <strong>Last updated:</strong> {formatDateTime(job.updatedAt)}
                        </p>
                      </div>

                      <div className={styles.actionRow}>
                        <Link className={styles.linkButton} to={`/jobs/${job.id}`}>
                          View historical detail
                        </Link>
                        <Link
                          className={styles.secondaryLink}
                          to={`/businesses/${job.business.id}`}
                        >
                          View business
                        </Link>
                      </div>
                    </article>
                  ))}
                </div>

                <div className={styles.actionRow}>
                  <button
                    className={styles.secondaryButton}
                    disabled={pastJobPage === 1}
                    onClick={() =>
                      setPastJobPage((currentPage) => Math.max(1, currentPage - 1))
                    }
                    type="button"
                  >
                    Previous history
                  </button>
                  <button
                    className={styles.secondaryButton}
                    disabled={pastJobPage === pastJobTotalPages}
                    onClick={() =>
                      setPastJobPage((currentPage) =>
                        Math.min(pastJobTotalPages, currentPage + 1)
                      )
                    }
                    type="button"
                  >
                    Next history
                  </button>
                </div>
              </>
            )}
          </article>
        </div>
      </section>

      <section className={styles.panel}>
        <div className={styles.summaryGrid}>
          <article className={styles.infoCard}>
            <h2 className={styles.sectionTitle}>Pending invitations</h2>
            <p className={styles.copy}>
              Businesses can invite the candidate to express interest. These
              invitations are separate from the candidate's own interest list so
              the user can quickly see where a business already took the first step.
            </p>

            {invitations.length === 0 ? (
              <p className={styles.metaItem}>No pending invitations right now.</p>
            ) : (
              <div className={styles.compactList}>
                {invitations.map((invitation) => (
                  <Link
                    className={styles.compactLink}
                    key={invitation.id}
                    to={`/jobs/${invitation.id}`}
                  >
                    {invitation.position_type?.name} at {invitation.business?.business_name}
                  </Link>
                ))}
              </div>
            )}
          </article>

          <article className={styles.infoCard}>
            <h2 className={styles.sectionTitle}>Expressed interests</h2>
            <p className={styles.copy}>
              These are jobs where the candidate has already expressed interest.
              Mutual interest can progress into negotiation directly from the
              shared job detail or negotiation center.
            </p>

            {interests.length === 0 ? (
              <p className={styles.metaItem}>No candidate interests recorded yet.</p>
            ) : (
              <div className={styles.compactList}>
                {interests.map((interest) => (
                  <Link
                    className={styles.compactLink}
                    key={interest.interest_id}
                    to={`/jobs/${interest.job.id}`}
                  >
                    {interest.job.position_type?.name} at {interest.job.business?.business_name}
                    {interest.mutual ? " (mutual)" : ""}
                  </Link>
                ))}
              </div>
            )}
          </article>
        </div>
      </section>
    </section>
  );
}

export function RegularQualificationsPage() {
  const [positionTypes, setPositionTypes] = useState([]);
  const [qualifications, setQualifications] = useState([]);
  const [selectedQualification, setSelectedQualification] = useState(null);
  const [selectedPositionTypeId, setSelectedPositionTypeId] = useState(null);
  const [createNotesByPositionType, setCreateNotesByPositionType] = useState({});
  const [qualificationForm, setQualificationForm] = useState({
    note: "",
    status: "",
  });
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [creatingPositionTypeId, setCreatingPositionTypeId] = useState(null);
  const [savingQualification, setSavingQualification] = useState(false);
  const [uploadingDocument, setUploadingDocument] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function loadQualificationWorkspace(options = {}) {
    const { silent = false } = options;

    if (!silent) {
      setLoading(true);
    }

    setError("");

    const [positionTypeResponse, qualificationResponse] = await Promise.all([
      api.get("/position-types?page=1&limit=100"),
      api.get("/qualifications?page=1&limit=100"),
    ]);

    setPositionTypes(positionTypeResponse.results || []);
    setQualifications(qualificationResponse.results || []);

    if (!silent) {
      setLoading(false);
    }

    return {
      positionTypes: positionTypeResponse.results || [],
      qualifications: qualificationResponse.results || [],
    };
  }

  async function loadQualificationDetail(qualificationId) {
    setDetailLoading(true);
    setError("");
    setMessage("");

    try {
      const data = await api.get(`/qualifications/${qualificationId}`);
      setSelectedQualification(data);
      setSelectedPositionTypeId(data.position_type.id);
      setQualificationForm({
        note: data.note || "",
        status: "",
      });
    } catch (err) {
      setError(getFriendlyQualificationErrorMessage(err));
    } finally {
      setDetailLoading(false);
    }
  }

  useEffect(() => {
    let ignore = false;

    async function bootstrapQualificationPage() {
      try {
        const data = await loadQualificationWorkspace();

        if (ignore) {
          return;
        }

        if (data.qualifications.length > 0) {
          const firstQualificationId = data.qualifications[0].id;
          await loadQualificationDetail(firstQualificationId);
        }
      } catch (err) {
        if (!ignore) {
          setError(
            getFriendlyQualificationErrorMessage(err) ||
              "Failed to load the qualification workspace."
          );
        }
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    }

    bootstrapQualificationPage();

    return () => {
      ignore = true;
    };
  }, []);

  const qualificationByPositionTypeId = useMemo(() => {
    return new Map(
      qualifications.map((qualification) => [qualification.position_type.id, qualification])
    );
  }, [qualifications]);

  function updateCreateNote(positionTypeId) {
    return (event) => {
      setCreateNotesByPositionType((currentNotes) => ({
        ...currentNotes,
        [positionTypeId]: event.target.value,
      }));
    };
  }

  function updateQualificationForm(field) {
    return (event) => {
      setQualificationForm((currentForm) => ({
        ...currentForm,
        [field]: event.target.value,
      }));
    };
  }

  async function handleCreateQualification(positionTypeId) {
    setCreatingPositionTypeId(positionTypeId);
    setError("");
    setMessage("");

    try {
      const response = await api.post("/qualifications", {
        position_type_id: positionTypeId,
        note: createNotesByPositionType[positionTypeId] || "",
      });

      await loadQualificationWorkspace({ silent: true });
      await loadQualificationDetail(response.id);
      setCreateNotesByPositionType((currentNotes) => ({
        ...currentNotes,
        [positionTypeId]: "",
      }));
      setMessage("Qualification request created successfully.");
    } catch (err) {
      setError(getFriendlyQualificationErrorMessage(err));
    } finally {
      setCreatingPositionTypeId(null);
    }
  }

  async function handleSaveQualification(event) {
    event.preventDefault();

    if (!selectedQualification) {
      return;
    }

    setSavingQualification(true);
    setError("");
    setMessage("");

    const payload = {
      note: qualificationForm.note,
    };

    /*
     * Status transitions are optional in a save action because the user may
     * want to update only the note. We only include `status` when the user has
     * actively selected a transition from the dropdown.
     */
    if (qualificationForm.status) {
      payload.status = qualificationForm.status;
    }

    try {
      await api.patch(`/qualifications/${selectedQualification.id}`, payload);
      await loadQualificationWorkspace({ silent: true });
      await loadQualificationDetail(selectedQualification.id);
      setMessage("Qualification updated successfully.");
    } catch (err) {
      setError(getFriendlyQualificationErrorMessage(err));
    } finally {
      setSavingQualification(false);
    }
  }

  async function handleQualificationDocumentUpload(event) {
    const file = event.target.files?.[0];

    setError("");
    setMessage("");

    if (!selectedQualification || !file) {
      return;
    }

    if (file.type !== "application/pdf") {
      setError("Qualification document uploads must use PDF format.");
      event.target.value = "";
      return;
    }

    const formData = new FormData();
    formData.append("file", file);
    setUploadingDocument(true);

    try {
      await api.upload(
        `/qualifications/${selectedQualification.id}/document`,
        formData
      );
      await loadQualificationWorkspace({ silent: true });
      await loadQualificationDetail(selectedQualification.id);
      setMessage("Qualification document uploaded successfully.");
    } catch (err) {
      setError(getFriendlyQualificationErrorMessage(err));
    } finally {
      setUploadingDocument(false);
      event.target.value = "";
    }
  }

  function availableTransitionsForStatus(status) {
    if (status === "created") {
      return [{ value: "submitted", label: "Submit for review" }];
    }

    if (status === "approved" || status === "rejected") {
      return [{ value: "revised", label: "Revise and resubmit" }];
    }

    return [];
  }

  if (loading) {
    return (
      <section className={styles.panel}>
        <p className={styles.stateText}>Loading qualification workspace...</p>
      </section>
    );
  }

  return (
    <section className={styles.page}>
      <section className={styles.panel}>
        <div className={styles.headerRow}>
          <div className={styles.headerCopy}>
            <p className={styles.eyebrow}>Candidate Qualifications</p>
            <h1 className={styles.title}>Visible position types and qualification requests</h1>
            <p className={styles.copy}>
              This page joins the visible position types with the current user's
              qualification requests so the candidate can create new requests,
              inspect status, revise them, and upload supporting documents.
            </p>
          </div>

          <div className={styles.metricsBox}>
            <span className={styles.badge}>
              Visible types: {positionTypes.length}
            </span>
            <span className={styles.badge}>
              My requests: {qualifications.length}
            </span>
          </div>
        </div>

        {message && <p className={styles.successText}>{message}</p>}
        {error && <p className={styles.errorText}>{error}</p>}

        <div className={styles.listGrid}>
          {positionTypes.map((positionType) => {
            const qualification = qualificationByPositionTypeId.get(positionType.id);

            return (
              <article className={styles.listCard} key={positionType.id}>
                <div className={styles.cardTopRow}>
                  <div>
                    <p className={styles.eyebrow}>Position type</p>
                    <h2 className={styles.cardTitle}>{positionType.name}</h2>
                    <p className={styles.cardCopy}>{positionType.description}</p>
                  </div>

                  <span
                    className={`${styles.badge} ${
                      qualification
                        ? getQualificationStatusClassName(qualification.status)
                        : ""
                    }`}
                  >
                    {qualification ? qualification.status : "No request yet"}
                  </span>
                </div>

                {qualification ? (
                  <>
                    <p className={styles.metaItem}>
                      <strong>Last updated:</strong>{" "}
                      {formatDateTime(qualification.updatedAt)}
                    </p>
                    <div className={styles.actionRow}>
                      <button
                        className={styles.secondaryButton}
                        onClick={() => loadQualificationDetail(qualification.id)}
                        type="button"
                      >
                        View qualification detail
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <label className={styles.formField}>
                      <span className={styles.fieldLabel}>Initial note</span>
                      <textarea
                        className={styles.textarea}
                        onChange={updateCreateNote(positionType.id)}
                        value={createNotesByPositionType[positionType.id] || ""}
                      />
                    </label>

                    <div className={styles.actionRow}>
                      <button
                        className={styles.primaryButton}
                        disabled={creatingPositionTypeId === positionType.id}
                        onClick={() => handleCreateQualification(positionType.id)}
                        type="button"
                      >
                        {creatingPositionTypeId === positionType.id
                          ? "Creating..."
                          : "Create qualification request"}
                      </button>
                    </div>
                  </>
                )}
              </article>
            );
          })}
        </div>
      </section>

      <section className={styles.panel}>
        <div className={styles.headerRow}>
          <div className={styles.headerCopy}>
            <h2 className={styles.sectionTitle}>Qualification detail</h2>
            <p className={styles.copy}>
              The detail panel shows the currently selected qualification
              request, including its note, optional document, and whichever
              next status transition is allowed by the backend state machine.
            </p>
          </div>
        </div>

        {detailLoading ? (
          <p className={styles.stateText}>Loading qualification detail...</p>
        ) : !selectedQualification ? (
          <p className={styles.copy}>
            Select or create a qualification request to inspect its detail here.
          </p>
        ) : (
          <form className={styles.editForm} onSubmit={handleSaveQualification}>
            <div className={styles.summaryGrid}>
              <article className={styles.infoCard}>
                <h3 className={styles.cardTitle}>
                  {selectedQualification.position_type.name}
                </h3>
                <p className={styles.metaItem}>
                  <strong>Status:</strong>{" "}
                  <span
                    className={`${styles.badge} ${getQualificationStatusClassName(
                      selectedQualification.status
                    )}`}
                  >
                    {selectedQualification.status}
                  </span>
                </p>
                <p className={styles.metaItem}>
                  <strong>Last updated:</strong>{" "}
                  {formatDateTime(selectedQualification.updatedAt)}
                </p>
                <p className={styles.metaItem}>
                  <strong>Description:</strong>{" "}
                  {selectedQualification.position_type.description}
                </p>
              </article>

              <article className={styles.infoCard}>
                <h3 className={styles.cardTitle}>Supporting document</h3>
                <div className={styles.formField}>
                  <span className={styles.fieldLabel}>Replace document</span>
                  <input
                    accept="application/pdf"
                    className={styles.input}
                    disabled={uploadingDocument}
                    onChange={handleQualificationDocumentUpload}
                    type="file"
                  />
                  <p className={styles.helperText}>Accepted format: PDF.</p>
                </div>
                <div className={styles.actionRow}>
                  {selectedQualification.document ? (
                    <a
                      className={styles.linkButton}
                      href={`${
                        import.meta.env.VITE_BACKEND_URL || "http://localhost:3000"
                      }${selectedQualification.document}`}
                      rel="noreferrer"
                      target="_blank"
                    >
                      Open current qualification document
                    </a>
                  ) : (
                    <span className={styles.copy}>No qualification document uploaded yet.</span>
                  )}
                </div>
              </article>
            </div>

            <label className={styles.formField}>
              <span className={styles.fieldLabel}>Qualification note</span>
              <textarea
                className={styles.textarea}
                disabled={savingQualification}
                onChange={updateQualificationForm("note")}
                value={qualificationForm.note}
              />
            </label>

            <label className={styles.formField}>
              <span className={styles.fieldLabel}>Next transition</span>
              <select
                className={styles.select}
                disabled={savingQualification}
                onChange={updateQualificationForm("status")}
                value={qualificationForm.status}
              >
                <option value="">Keep current status</option>
                {availableTransitionsForStatus(selectedQualification.status).map(
                  (transition) => (
                    <option key={transition.value} value={transition.value}>
                      {transition.label}
                    </option>
                  )
                )}
              </select>
            </label>

            <div className={styles.actionRow}>
              <button
                className={styles.primaryButton}
                disabled={savingQualification}
                type="submit"
              >
                {savingQualification ? "Saving..." : "Save qualification"}
              </button>
            </div>
          </form>
        )}
      </section>
    </section>
  );
}

export function RegularNegotiationsPage() {
  const [negotiation, setNegotiation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [deciding, setDeciding] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [resolvedStatus, setResolvedStatus] = useState("");
  const [now, setNow] = useState(Date.now());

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

      setResolvedStatus(response.status);
      setMessage(
        decision === "accept"
          ? "Your candidate decision was submitted."
          : "You declined the negotiation."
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
      <section className={styles.panel}>
        <p className={styles.stateText}>Loading the active negotiation...</p>
      </section>
    );
  }

  if (error && !negotiation) {
    return (
      <section className={styles.panel}>
        <h1 className={styles.title}>Candidate negotiation unavailable</h1>
        <p className={styles.errorText}>{error}</p>
        <p className={styles.copy}>
          Express interest from a job detail page or accept a business invitation,
          then return here when a mutual interest becomes an active negotiation.
        </p>
      </section>
    );
  }

  if (!negotiation) {
    return (
      <section className={styles.panel}>
        <h1 className={styles.title}>Candidate negotiation unavailable</h1>
        <p className={styles.copy}>
          No active negotiation is currently attached to this regular account.
        </p>
      </section>
    );
  }

  return (
    <section className={styles.page}>
      <section className={styles.panel}>
        <div className={styles.headerRow}>
          <div className={styles.headerCopy}>
            <p className={styles.eyebrow}>Active Candidate Negotiation</p>
            <h1 className={styles.title}>
              {negotiation.job.position_type.name} with{" "}
              {negotiation.job.business.business_name}
            </h1>
            <p className={styles.copy}>
              This page is the candidate-facing negotiation center. It highlights
              the active deadline, both parties' current decisions, and the job
              details that will be confirmed if both sides accept in time.
            </p>
          </div>

          <div className={styles.countdownBox}>
            <p className={styles.countdownLabel}>Time remaining</p>
            <p className={styles.countdownValue}>{countdown}</p>
            <p className={styles.copy}>
              {isExpired
                ? "The negotiation window has expired."
                : `Expires at ${formatDateTime(negotiation.expiresAt)}`}
            </p>
          </div>
        </div>
      </section>

      <section className={styles.panel}>
        <div className={styles.summaryGrid}>
          <article className={styles.infoCard}>
            <h2 className={styles.sectionTitle}>Job</h2>
            <p className={styles.metaItem}>
              <strong>Position type:</strong> {negotiation.job.position_type.name}
            </p>
            <p className={styles.metaItem}>
              <strong>Business:</strong> {negotiation.job.business.business_name}
            </p>
            <p className={styles.metaItem}>
              <strong>Salary:</strong> ${negotiation.job.salary_min} - $
              {negotiation.job.salary_max}
            </p>
            <p className={styles.metaItem}>
              <strong>Work window:</strong> {formatDateTime(negotiation.job.start_time)} to{" "}
              {formatDateTime(negotiation.job.end_time)}
            </p>
          </article>

          <article className={styles.infoCard}>
            <h2 className={styles.sectionTitle}>Decision state</h2>
            <p className={styles.metaItem}>
              <strong>Candidate decision:</strong>{" "}
              {negotiation.decisions.candidate || "pending"}
            </p>
            <p className={styles.metaItem}>
              <strong>Business decision:</strong>{" "}
              {negotiation.decisions.business || "pending"}
            </p>
            <p className={styles.metaItem}>
              <strong>Status:</strong> {resolvedStatus || negotiation.status}
            </p>
          </article>
        </div>
      </section>

      <section className={styles.panel}>
        <h2 className={styles.sectionTitle}>Candidate decision controls</h2>
        <p className={styles.copy}>
          Accept to confirm the candidate side of the negotiation. Declining
          ends the current negotiation immediately. If both parties accept
          before the timer expires, the job becomes filled.
        </p>

        {message && <p className={styles.successText}>{message}</p>}
        {error && negotiation && <p className={styles.errorText}>{error}</p>}

        <div className={styles.actionRow}>
          <button
            className={styles.primaryButton}
            disabled={!isActionable || deciding}
            onClick={() => handleDecision("accept")}
            type="button"
          >
            {deciding ? "Submitting..." : "Accept"}
          </button>
          <button
            className={styles.dangerButton}
            disabled={!isActionable || deciding}
            onClick={() => handleDecision("decline")}
            type="button"
          >
            {deciding ? "Submitting..." : "Decline"}
          </button>
          <Link className={styles.linkButton} to={`/jobs/${negotiation.job.id}`}>
            Back to job detail
          </Link>
        </div>

        {!isActionable && (
          <p className={styles.copy}>
            This negotiation can no longer be acted on because it already
            resolved or its deadline has passed.
          </p>
        )}
      </section>
    </section>
  );
}
