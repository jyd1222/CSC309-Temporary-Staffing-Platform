/* Codex completed: the shared job detail route now renders a real detail page with business and regular-user workflow controls. */

import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import api from "../../../api/client";
import { useAuth } from "../../../contexts/AuthContext";
import styles from "./JobDetailPage.module.css";

const LIST_PAGE_SIZE = 5;

function formatDateTime(value) {
  return new Date(value).toLocaleString();
}

function getStatusClassName(status) {
  /*
   * The backend already computes the canonical job status, so the frontend only
   * needs to map that value into presentation-specific CSS classes. Keeping the
   * mapping in one helper prevents status styling rules from being duplicated
   * across multiple JSX branches.
   */
  const normalized = status?.[0]?.toUpperCase?.() + status?.slice?.(1);
  return styles[`status${normalized}`] || "";
}

function toDateTimeLocalValue(value) {
  const date = new Date(value);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function createEditFormState(job) {
  return {
    salary_min: job ? String(job.salary_min) : "",
    salary_max: job ? String(job.salary_max) : "",
    start_time: job ? toDateTimeLocalValue(job.start_time) : "",
    end_time: job ? toDateTimeLocalValue(job.end_time) : "",
    note: job?.note || "",
  };
}

function getFriendlyJobManagementErrorMessage(error) {
  const backendMessage = error?.message || "Failed to update the job.";

  if (backendMessage === "Invalid job times") {
    return (
      "Invalid job times. The start time must stay in the future, leave enough " +
      "time for a full negotiation window, and remain within the configured " +
      "job start window."
    );
  }

  if (backendMessage === "Invalid salary_min") {
    return "Minimum salary must be a valid non-negative number.";
  }

  if (backendMessage === "Invalid salary_max") {
    return "Maximum salary must be a valid number.";
  }

  if (backendMessage === "Invalid salary") {
    return "Invalid salary range. Maximum salary must be at least the minimum salary.";
  }

  if (backendMessage === "Invalid note") {
    return "Job note must be plain text.";
  }

  if (backendMessage === "Job is no longer open") {
    return "This job can no longer be edited because it is not open anymore.";
  }

  if (backendMessage === "There is an active negotiation") {
    return "This job cannot be changed right now because it is part of an active negotiation.";
  }

  if (backendMessage === "You are only allowed to delete open/expired jobs") {
    return "Only open or expired jobs can be deleted.";
  }

  return backendMessage;
}

function getFriendlyCandidateActionErrorMessage(error) {
  const backendMessage = error?.message || "Failed to update candidate interest.";

  if (backendMessage === "Job is not open") {
    return "Candidate interest can only be managed while the job is still open.";
  }

  if (backendMessage === "Forbidden") {
    return "This candidate is not currently discoverable for the selected job.";
  }

  if (backendMessage === "Nothing to withdraw") {
    return "There is no active business invitation to withdraw for this candidate.";
  }

  return backendMessage;
}

function getFriendlyCandidateDetailErrorMessage(error) {
  const backendMessage = error?.message || "Failed to load candidate detail.";

  if (backendMessage === "Forbidden") {
    return (
      "Candidate detail is unavailable because this user is not currently " +
      "qualified for the selected job."
    );
  }

  if (backendMessage === "User not found") {
    return "This candidate no longer exists in the system.";
  }

  if (backendMessage === "Job not found") {
    return "This job is no longer available for candidate detail lookup.";
  }

  return backendMessage;
}

function getFriendlyRegularInterestErrorMessage(error) {
  const backendMessage =
    error?.message || "Failed to update the candidate interest state.";

  if (backendMessage === "Job is no longer available") {
    return "This job is no longer open, so candidate interest can no longer be changed.";
  }

  if (backendMessage === "Nothing to withdraw") {
    return "There is no candidate-side interest to withdraw for this job.";
  }

  if (backendMessage === "user is currently in a negotiation for this job") {
    return "This user already has an active negotiation for the selected job.";
  }

  if (backendMessage === "Forbidden") {
    return "This user is not currently allowed to interact with the selected job.";
  }

  return backendMessage;
}

export default function JobDetailPage() {
  const { jobId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [job, setJob] = useState(null);
  const [editForm, setEditForm] = useState(createEditFormState(null));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [candidates, setCandidates] = useState([]);
  const [candidateCount, setCandidateCount] = useState(0);
  const [candidatePage, setCandidatePage] = useState(1);
  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [candidateDetail, setCandidateDetail] = useState(null);
  const [candidateDetailLoading, setCandidateDetailLoading] = useState(false);
  const [selectedCandidateId, setSelectedCandidateId] = useState(null);
  const [candidateDetailLoadingId, setCandidateDetailLoadingId] = useState(null);
  const [candidateActionLoadingId, setCandidateActionLoadingId] = useState(null);
  const [candidateActionError, setCandidateActionError] = useState("");
  const [candidateActionMessage, setCandidateActionMessage] = useState("");
  const [interests, setInterests] = useState([]);
  const [interestCount, setInterestCount] = useState(0);
  const [interestPage, setInterestPage] = useState(1);
  const [interestsLoading, setInterestsLoading] = useState(false);
  const [negotiationStartingInterestId, setNegotiationStartingInterestId] = useState(null);
  const [regularProfile, setRegularProfile] = useState(null);
  const [regularContextLoading, setRegularContextLoading] = useState(false);
  const [regularInterestState, setRegularInterestState] = useState({
    invited: false,
    userInterested: false,
    mutual: false,
    interestId: null,
  });
  const [regularActionLoading, setRegularActionLoading] = useState(false);
  const [regularActionMessage, setRegularActionMessage] = useState("");
  const [regularActionError, setRegularActionError] = useState("");
  const [regularNegotiationStarting, setRegularNegotiationStarting] = useState(false);

  async function loadJobDetail(options = {}) {
    const { silent = false } = options;

    if (!silent) {
      setLoading(true);
    }

    setError("");

    const data = await api.get(`/jobs/${jobId}`);
    setJob(data);
    setEditForm(createEditFormState(data));

    if (!silent) {
      setLoading(false);
    }

    return data;
  }

  async function loadCandidates(page = candidatePage) {
    setCandidatesLoading(true);

    try {
      const data = await api.get(
        `/jobs/${jobId}/candidates?page=${page}&limit=${LIST_PAGE_SIZE}`
      );
      setCandidates(data.results || []);
      setCandidateCount(data.count || 0);
    } finally {
      setCandidatesLoading(false);
    }
  }

  async function loadInterests(page = interestPage) {
    setInterestsLoading(true);

    try {
      const data = await api.get(
        `/jobs/${jobId}/interests?page=${page}&limit=${LIST_PAGE_SIZE}`
      );
      setInterests(data.results || []);
      setInterestCount(data.count || 0);
    } finally {
      setInterestsLoading(false);
    }
  }

  async function loadCandidateDetail(candidateId) {
    /*
     * We set the selected candidate immediately so the detail section becomes
     * visible right away with a loading state. This gives the user instant
     * feedback that the click was received even before the network request
     * finishes.
     */
    setSelectedCandidateId(candidateId);
    setCandidateDetailLoadingId(candidateId);
    setCandidateDetail(null);
    setCandidateDetailLoading(true);
    setCandidateActionError("");
    setCandidateActionMessage("");

    try {
      /*
       * Candidate detail is loaded on demand instead of up front for every
       * candidate card. That keeps the default job detail page responsive while
       * still giving the business access to richer candidate data when needed.
       */
      const data = await api.get(`/jobs/${jobId}/candidates/${candidateId}`);
      setCandidateDetail(data);
    } catch (err) {
      setCandidateDetail(null);
      setCandidateActionError(getFriendlyCandidateDetailErrorMessage(err));
    } finally {
      setCandidateDetailLoading(false);
      setCandidateDetailLoadingId(null);
    }
  }

  useEffect(() => {
    let ignore = false;

    async function bootstrapJobDetail() {
      try {
        /*
         * This route is intentionally shared between regular users and
         * businesses. The server remains the source of truth for access rules:
         * - businesses can only load their own jobs,
         * - regular users can only load jobs they are allowed to see.
         *
         * The frontend therefore treats the endpoint as role-aware and focuses
         * on presenting the returned state clearly instead of reproducing the
         * backend authorization logic in the browser.
         */
        const data = await api.get(`/jobs/${jobId}`);

        if (!ignore) {
          setJob(data);
          setEditForm(createEditFormState(data));
        }
      } catch (err) {
        if (!ignore) {
          setJob(null);
          setError(err.message || "Failed to load the job detail.");
        }
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    }

    bootstrapJobDetail();

    return () => {
      /*
       * Reusing the ignore flag pattern keeps our async page-loading logic
       * consistent throughout the codebase and avoids post-unmount state writes.
       */
      ignore = true;
    };
  }, [jobId]);

  const isBusinessOwner =
    user?.role === "business" && job?.business?.id === user?.id;
  const canEditBusinessJob = isBusinessOwner && job?.status === "open";
  const canDeleteBusinessJob =
    isBusinessOwner && ["open", "expired"].includes(job?.status);
  const candidateTotalPages = Math.max(1, Math.ceil(candidateCount / LIST_PAGE_SIZE));
  const interestTotalPages = Math.max(1, Math.ceil(interestCount / LIST_PAGE_SIZE));
  const candidateAssetsBaseUrl =
    import.meta.env.VITE_BACKEND_URL || "http://localhost:3000";

  function updateEditField(field) {
    /*
     * The edit form is kept separate from the fetched job object so the user
     * can safely make multiple draft changes before deciding whether to save or
     * cancel. This prevents partially edited values from mutating the displayed
     * canonical job detail state.
     */
    return (event) => {
      setEditForm((currentForm) => ({
        ...currentForm,
        [field]: event.target.value,
      }));
    };
  }

  function handleStartEditing() {
    setEditForm(createEditFormState(job));
    setActionError("");
    setActionMessage("");
    setIsEditing(true);
  }

  function handleCancelEditing() {
    setEditForm(createEditFormState(job));
    setActionError("");
    setActionMessage("");
    setIsEditing(false);
  }

  async function handleSaveJob(event) {
    event.preventDefault();
    setSaving(true);
    setActionError("");
    setActionMessage("");

    const parsedSalaryMin = Number(editForm.salary_min);
    const parsedSalaryMax = Number(editForm.salary_max);

    if (
      !editForm.salary_min ||
      !editForm.salary_max ||
      !editForm.start_time ||
      !editForm.end_time
    ) {
      setSaving(false);
      setActionError("Please complete all required editable job fields.");
      return;
    }

    if (
      Number.isNaN(parsedSalaryMin) ||
      Number.isNaN(parsedSalaryMax) ||
      parsedSalaryMin < 0 ||
      parsedSalaryMax < parsedSalaryMin
    ) {
      setSaving(false);
      setActionError("Salary values must be valid and max must be at least min.");
      return;
    }

    try {
      await api.patch(`/businesses/me/jobs/${jobId}`, {
        salary_min: parsedSalaryMin,
        salary_max: parsedSalaryMax,
        start_time: editForm.start_time,
        end_time: editForm.end_time,
        note: editForm.note,
      });

      /*
       * We re-fetch the shared job detail after saving because the backend is
       * the source of truth for derived fields such as status and updatedAt.
       * This guarantees the detail page re-renders using canonical server state.
       */
      await loadJobDetail({ silent: true });
      setIsEditing(false);
      setActionMessage("Job updated successfully.");
    } catch (err) {
      setActionError(getFriendlyJobManagementErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteJob() {
    /*
     * Deleting a job has an obvious destructive effect, so the UI adds a final
     * browser confirmation. This does not replace backend validation, but it
     * does reduce accidental deletion during demos or manual testing.
     */
    if (!window.confirm("Delete this job posting? This action cannot be undone.")) {
      return;
    }

    setDeleting(true);
    setActionError("");
    setActionMessage("");

    try {
      await api.delete(`/businesses/me/jobs/${jobId}`);
      navigate("/business/jobs");
    } catch (err) {
      setActionError(getFriendlyJobManagementErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  }

  useEffect(() => {
    if (!isBusinessOwner) {
      return;
    }

    /*
     * Candidate discovery and incoming interests are business-only concerns, so
     * this effect activates only when the signed-in business owns the job.
     * Keeping the business-only data loaders separate from the shared job
     * loader keeps the role boundary visible in code review.
     */
    loadCandidates(candidatePage).catch((err) => {
      setCandidateActionError(err.message || "Failed to load discoverable candidates.");
    });
  }, [candidatePage, isBusinessOwner, jobId]);

  useEffect(() => {
    if (!isBusinessOwner) {
      return;
    }

    loadInterests(interestPage).catch((err) => {
      setCandidateActionError(err.message || "Failed to load job interests.");
    });
  }, [interestPage, isBusinessOwner, jobId]);

  useEffect(() => {
    if (user?.role !== "regular" || !job) {
      return;
    }

    let ignore = false;

    async function loadRegularJobContext() {
      setRegularContextLoading(true);

      try {
        /*
         * Regular users need a small amount of relationship state around the
         * shared job detail:
         * - their own account availability/suspension state,
         * - whether the business has invited them,
         * - whether they already expressed interest,
         * - whether the interest is mutual and can therefore progress into
         *   negotiation.
         *
         * The backend does not bundle all of that into GET /jobs/:jobId, so we
         * assemble this role-specific context here while keeping the canonical
         * job detail itself shared across roles.
         */
        const [profileData, invitationData, interestData] = await Promise.all([
          api.get("/users/me"),
          api.get("/users/me/invitations?page=1&limit=100"),
          api.get("/users/me/interests?page=1&limit=100"),
        ]);

        if (ignore) {
          return;
        }

        const invited = (invitationData.results || []).some(
          (invitation) => invitation.id === Number(jobId)
        );
        const matchingInterest = (interestData.results || []).find(
          (interest) => interest.job.id === Number(jobId)
        );

        setRegularProfile(profileData);
        setRegularInterestState({
          invited,
          userInterested: Boolean(matchingInterest),
          mutual: Boolean(matchingInterest?.mutual),
          interestId: matchingInterest?.interest_id || null,
        });
      } catch (err) {
        if (!ignore) {
          setRegularActionError(
            err.message || "Failed to load candidate relationship state for this job."
          );
        }
      } finally {
        if (!ignore) {
          setRegularContextLoading(false);
        }
      }
    }

    loadRegularJobContext();

    return () => {
      ignore = true;
    };
  }, [job, jobId, user?.role]);

  async function handleCandidateInterest(candidateId, interested) {
    setCandidateActionLoadingId(candidateId);
    setCandidateActionError("");
    setCandidateActionMessage("");

    try {
      await api.patch(`/jobs/${jobId}/candidates/${candidateId}/interested`, {
        interested,
      });

      /*
       * After updating business interest, we refresh both candidate discovery
       * and the interest list so the business sees the new relationship state
       * reflected consistently across both business-facing views.
       */
      await Promise.all([loadCandidates(candidatePage), loadInterests(interestPage)]);
      setCandidateActionMessage(
        interested
          ? "Candidate interest recorded successfully."
          : "Candidate invitation withdrawn successfully."
      );
    } catch (err) {
      setCandidateActionError(getFriendlyCandidateActionErrorMessage(err));
    } finally {
      setCandidateActionLoadingId(null);
    }
  }

  async function handleStartNegotiation(interestId) {
    setNegotiationStartingInterestId(interestId);
    setCandidateActionError("");
    setCandidateActionMessage("");

    try {
      /*
       * Negotiation start belongs on the mutual-interest row because that row
       * already represents the exact pairing of one job and one interested
       * user. Starting from there avoids making the business mentally map
       * between separate candidate and interest lists.
       */
      await api.post("/negotiations", { interest_id: interestId });
      navigate("/negotiations");
    } catch (err) {
      setCandidateActionError(
        err.message || "Failed to start negotiation for this mutual interest."
      );
    } finally {
      setNegotiationStartingInterestId(null);
    }
  }

  async function handleRegularInterest(interested) {
    setRegularActionLoading(true);
    setRegularActionError("");
    setRegularActionMessage("");

    try {
      const response = await api.patch(`/jobs/${jobId}/interested`, {
        interested,
      });

      /*
       * After changing candidate interest, we refresh the regular-side context
       * from the source endpoints instead of inferring all state locally. That
       * keeps the shared detail page aligned with the backend's canonical
       * invitation and interest views, especially after the relationship
       * becomes mutual or a withdrawal removes the candidate-side interest.
       */
      const [profileData, invitationData, interestData] = await Promise.all([
        api.get("/users/me"),
        api.get("/users/me/invitations?page=1&limit=100"),
        api.get("/users/me/interests?page=1&limit=100"),
      ]);

      const invited = (invitationData.results || []).some(
        (invitation) => invitation.id === Number(jobId)
      );
      const matchingInterest = (interestData.results || []).find(
        (interest) => interest.job.id === Number(jobId)
      );

      setRegularProfile(profileData);
      setRegularInterestState({
        invited,
        userInterested: Boolean(matchingInterest),
        mutual: Boolean(matchingInterest?.mutual),
        interestId: matchingInterest?.interest_id || response.id || null,
      });

      setRegularActionMessage(
        interested
          ? response.business?.interested
            ? "Interest recorded. This job now has mutual interest."
            : "Interest recorded successfully."
          : "Your interest in this job was withdrawn."
      );
    } catch (err) {
      setRegularActionError(getFriendlyRegularInterestErrorMessage(err));
    } finally {
      setRegularActionLoading(false);
    }
  }

  async function handleRegularStartNegotiation() {
    if (!regularInterestState.interestId) {
      return;
    }

    setRegularNegotiationStarting(true);
    setRegularActionError("");
    setRegularActionMessage("");

    try {
      await api.post("/negotiations", {
        interest_id: regularInterestState.interestId,
      });
      navigate("/negotiations");
    } catch (err) {
      setRegularActionError(
        err.message || "Failed to start negotiation for the mutual interest."
      );
    } finally {
      setRegularNegotiationStarting(false);
    }
  }

  function renderCandidateDetailPanel() {
    /*
     * Candidate detail now expands inline inside the selected list card rather
     * than appearing in a separate section elsewhere on the page. That keeps
     * the interaction local to the button the business just clicked.
     */
    if (candidateDetailLoading) {
      return (
        <div className={styles.inlineDetailPanel}>
          <p className={styles.stateText}>Loading candidate detail...</p>
        </div>
      );
    }

    if (!candidateDetail) {
      return (
        <div className={styles.inlineDetailPanel}>
          <p className={styles.errorText}>
            {candidateActionError || "Candidate detail could not be loaded for the selected user."}
          </p>
        </div>
      );
    }

    return (
      <div className={styles.inlineDetailPanel}>
        <div className={styles.infoGrid}>
          <article className={styles.infoCard}>
            <h3 className={styles.cardTitle}>
              {candidateDetail.user.first_name} {candidateDetail.user.last_name}
            </h3>
            <p className={styles.metaItem}>
              <strong>Biography:</strong>{" "}
              {candidateDetail.user.biography || "No biography provided."}
            </p>
            <p className={styles.metaItem}>
              <strong>Qualification note:</strong>{" "}
              {candidateDetail.user.qualification.note || "No note provided."}
            </p>
            {candidateDetail.user.email && (
              <p className={styles.metaItem}>
                <strong>Email:</strong> {candidateDetail.user.email}
              </p>
            )}
            {candidateDetail.user.phone_number && (
              <p className={styles.metaItem}>
                <strong>Phone:</strong> {candidateDetail.user.phone_number}
              </p>
            )}
          </article>

          <article className={styles.infoCard}>
            <h3 className={styles.cardTitle}>Documents and qualification</h3>
            <p className={styles.metaItem}>
              <strong>Position type:</strong>{" "}
              {candidateDetail.job.position_type.name}
            </p>
            <p className={styles.metaItem}>
              <strong>Qualification updated:</strong>{" "}
              {formatDateTime(candidateDetail.user.qualification.updatedAt)}
            </p>
            <div className={styles.actionRow}>
              {candidateDetail.user.resume ? (
                <a
                  className={styles.linkButton}
                  href={`${candidateAssetsBaseUrl}${candidateDetail.user.resume}`}
                  rel="noreferrer"
                  target="_blank"
                >
                  Open resume
                </a>
              ) : (
                <span className={styles.copy}>No resume uploaded.</span>
              )}
              {candidateDetail.user.qualification.document ? (
                <a
                  className={styles.linkButton}
                  href={`${candidateAssetsBaseUrl}${candidateDetail.user.qualification.document}`}
                  rel="noreferrer"
                  target="_blank"
                >
                  Open qualification document
                </a>
              ) : (
                <span className={styles.copy}>
                  No qualification document uploaded.
                </span>
              )}
            </div>
          </article>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <section className={styles.panel}>
        <p className={styles.stateText}>Loading job details...</p>
      </section>
    );
  }

  if (error && !job) {
    return (
      <section className={styles.panel}>
        <h1 className={styles.title}>Job detail unavailable</h1>
        <p className={styles.errorText}>{error}</p>
        <p className={styles.copy}>
          This job may not exist anymore, or your current role may not be
          allowed to view it.
        </p>
      </section>
    );
  }

  if (!job) {
    return (
      <section className={styles.panel}>
        <h1 className={styles.title}>Job detail unavailable</h1>
        <p className={styles.copy}>
          The requested job could not be loaded from the backend.
        </p>
      </section>
    );
  }

  return (
    <section className={styles.page}>
      <section className={styles.panel}>
        <div className={styles.headerRow}>
          <div className={styles.headerCopy}>
            <p className={styles.eyebrow}>Shared Job Detail</p>
            <h1 className={styles.title}>
              {job.position_type?.name || "Job"} posting #{job.id}
            </h1>
            <p className={styles.copy}>
              This route is shared so both regular users and businesses can
              inspect the same canonical job state. Role-specific actions can be
              layered on top later without duplicating the entire detail layout.
            </p>
          </div>

          <span className={`${styles.badge} ${getStatusClassName(job.status)}`}>
            {job.status}
          </span>
        </div>
      </section>

      <section className={styles.panel}>
        <div className={styles.infoGrid}>
          <article className={styles.infoCard}>
            <h2 className={styles.sectionTitle}>Job summary</h2>
            <p className={styles.metaItem}>
              <strong>Position type:</strong> {job.position_type?.name}
            </p>
            <p className={styles.metaItem}>
              <strong>Business:</strong> {job.business?.business_name}
            </p>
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
          </article>

          <article className={styles.infoCard}>
            <h2 className={styles.sectionTitle}>Current assignment</h2>
            <p className={styles.metaItem}>
              <strong>Worker:</strong>{" "}
              {job.worker
                ? `${job.worker.first_name} ${job.worker.last_name}`
                : "No worker assigned"}
            </p>

            {/* 
             * The optional note field matters because it often contains the
             * business-side context for the shift. We render an explicit
             * fallback instead of leaving blank space so the absence of a note
             * is visually clear during review and testing.
             */}
            <p className={styles.metaItem}>
              <strong>Note:</strong> {job.note || "No additional note was provided."}
            </p>
          </article>
        </div>
      </section>

      {isBusinessOwner && (
        <section className={styles.panel}>
          <div className={styles.headerRow}>
            <div className={styles.headerCopy}>
              <h2 className={styles.sectionTitle}>Business management</h2>
              <p className={styles.copy}>
                Because you own this posting, the page can expose management
                actions that regular users must never see. The current job
                status controls which actions are available right now.
              </p>
            </div>
            <div className={styles.actionRow}>
              {!isEditing && (
                <button
                  className={styles.primaryButton}
                  disabled={!canEditBusinessJob || deleting}
                  onClick={handleStartEditing}
                  type="button"
                >
                  Edit job
                </button>
              )}
              <button
                className={styles.dangerButton}
                disabled={!canDeleteBusinessJob || deleting || saving}
                onClick={handleDeleteJob}
                type="button"
              >
                {deleting ? "Deleting..." : "Delete job"}
              </button>
              <Link className={styles.linkButton} to="/business/jobs">
                Back to business jobs
              </Link>
            </div>
          </div>

          <p className={styles.copy}>
            {canEditBusinessJob
              ? "This open job can still be edited."
              : "This job cannot be edited because only open jobs are editable."}
          </p>
          <p className={styles.copy}>
            {canDeleteBusinessJob
              ? "This job can still be deleted because it is open or expired."
              : "This job cannot be deleted because only open or expired jobs are deletable."}
          </p>

          {actionMessage && <p className={styles.successText}>{actionMessage}</p>}
          {actionError && <p className={styles.errorText}>{actionError}</p>}

          {isEditing && (
            <form className={styles.editForm} onSubmit={handleSaveJob}>
              <div className={styles.formGrid}>
                <label className={styles.formField}>
                  <span className={styles.fieldLabel}>Minimum salary</span>
                  <input
                    className={styles.input}
                    disabled={saving}
                    min="0"
                    onChange={updateEditField("salary_min")}
                    step="0.01"
                    type="number"
                    value={editForm.salary_min}
                  />
                </label>

                <label className={styles.formField}>
                  <span className={styles.fieldLabel}>Maximum salary</span>
                  <input
                    className={styles.input}
                    disabled={saving}
                    min="0"
                    onChange={updateEditField("salary_max")}
                    step="0.01"
                    type="number"
                    value={editForm.salary_max}
                  />
                </label>

                <label className={styles.formField}>
                  <span className={styles.fieldLabel}>Start time</span>
                  <input
                    className={styles.input}
                    disabled={saving}
                    onChange={updateEditField("start_time")}
                    type="datetime-local"
                    value={editForm.start_time}
                  />
                </label>

                <label className={styles.formField}>
                  <span className={styles.fieldLabel}>End time</span>
                  <input
                    className={styles.input}
                    disabled={saving}
                    onChange={updateEditField("end_time")}
                    type="datetime-local"
                    value={editForm.end_time}
                  />
                </label>
              </div>

              <label className={styles.formField}>
                <span className={styles.fieldLabel}>Note</span>
                <textarea
                  className={styles.textarea}
                  disabled={saving}
                  onChange={updateEditField("note")}
                  value={editForm.note}
                />
              </label>

              <div className={styles.actionRow}>
                <button
                  className={styles.primaryButton}
                  disabled={saving}
                  type="submit"
                >
                  {saving ? "Saving..." : "Save changes"}
                </button>
                <button
                  className={styles.secondaryButton}
                  disabled={saving}
                  onClick={handleCancelEditing}
                  type="button"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {isBusinessOwner && (
        <section className={styles.panel}>
          <div className={styles.headerRow}>
            <div className={styles.headerCopy}>
              <h2 className={styles.sectionTitle}>Discoverable candidates</h2>
              <p className={styles.copy}>
                This section shows the candidates currently discoverable for the
                selected job. The business can inspect richer profile details
                and express or withdraw interest directly from this workflow.
              </p>
            </div>
            <div className={styles.metrics}>
              <span>{candidateCount} candidates</span>
              <span>
                Page {candidatePage} of {candidateTotalPages}
              </span>
            </div>
          </div>

          {candidateActionMessage && (
            <p className={styles.successText}>{candidateActionMessage}</p>
          )}
          {candidateActionError && (
            <p className={styles.errorText}>{candidateActionError}</p>
          )}

          {candidatesLoading ? (
            <p className={styles.stateText}>Loading discoverable candidates...</p>
          ) : candidates.length === 0 ? (
            <p className={styles.copy}>
              No discoverable candidates are currently available for this job.
            </p>
          ) : (
            <div className={styles.listGrid}>
              {candidates.map((candidate) => (
                <article
                  className={`${styles.listCard} ${
                    selectedCandidateId === candidate.id ? styles.selectedCard : ""
                  }`}
                  key={candidate.id}
                >
                  <div className={styles.cardTopRow}>
                    <div>
                      <h3 className={styles.cardTitle}>
                        {candidate.first_name} {candidate.last_name}
                      </h3>
                      <p className={styles.cardCopy}>
                        Candidate #{candidate.id}
                      </p>
                    </div>
                    <span className={styles.badge}>
                      {candidate.invited ? "Invited" : "Not invited"}
                    </span>
                  </div>

                  <div className={styles.actionRow}>
                    <button
                      className={styles.secondaryButton}
                      onClick={() => loadCandidateDetail(candidate.id)}
                      type="button"
                    >
                      {candidateDetailLoadingId === candidate.id
                        ? "Loading detail..."
                        : "View candidate detail"}
                    </button>
                    <button
                      className={styles.primaryButton}
                      disabled={
                        candidateActionLoadingId === candidate.id || job.status !== "open"
                      }
                      onClick={() =>
                        handleCandidateInterest(candidate.id, !candidate.invited)
                      }
                      type="button"
                    >
                      {candidateActionLoadingId === candidate.id
                        ? "Saving..."
                        : candidate.invited
                          ? "Withdraw invitation"
                          : "Express interest"}
                    </button>
                  </div>

                  {selectedCandidateId === candidate.id &&
                    renderCandidateDetailPanel()}
                </article>
              ))}
            </div>
          )}

          <div className={styles.actionRow}>
            <button
              className={styles.secondaryButton}
              disabled={candidatePage === 1}
              onClick={() => setCandidatePage((page) => Math.max(1, page - 1))}
              type="button"
            >
              Previous candidates
            </button>
            <button
              className={styles.secondaryButton}
              disabled={candidatePage === candidateTotalPages}
              onClick={() =>
                setCandidatePage((page) => Math.min(candidateTotalPages, page + 1))
              }
              type="button"
            >
              Next candidates
            </button>
          </div>
        </section>
      )}

      {isBusinessOwner && (
        <section className={styles.panel}>
          <div className={styles.headerRow}>
            <div className={styles.headerCopy}>
              <h2 className={styles.sectionTitle}>Users who expressed interest</h2>
              <p className={styles.copy}>
                This list summarizes the users who have already expressed
                interest in the current job and whether the interest is mutual.
              </p>
            </div>
            <div className={styles.metrics}>
              <span>{interestCount} interests</span>
              <span>
                Page {interestPage} of {interestTotalPages}
              </span>
            </div>
          </div>

          {interestsLoading ? (
            <p className={styles.stateText}>Loading job interests...</p>
          ) : interests.length === 0 ? (
            <p className={styles.copy}>
              No users have expressed interest in this job yet.
            </p>
          ) : (
            <div className={styles.listGrid}>
              {interests.map((interest) => (
                <article
                  className={`${styles.listCard} ${
                    selectedCandidateId === interest.user.id ? styles.selectedCard : ""
                  }`}
                  key={interest.interest_id}
                >
                  <div className={styles.cardTopRow}>
                    <div>
                      <h3 className={styles.cardTitle}>
                        {interest.user.first_name} {interest.user.last_name}
                      </h3>
                      <p className={styles.cardCopy}>
                        Interest #{interest.interest_id}
                      </p>
                    </div>
                    <span
                      className={`${styles.badge} ${
                        interest.mutual ? styles.statusOpen : ""
                      }`}
                    >
                      {interest.mutual ? "Mutual interest" : "Not mutual yet"}
                    </span>
                  </div>

                  <div className={styles.actionRow}>
                    <button
                      className={styles.secondaryButton}
                      onClick={() => loadCandidateDetail(interest.user.id)}
                      type="button"
                    >
                      {candidateDetailLoadingId === interest.user.id
                        ? "Loading detail..."
                        : "View candidate detail"}
                    </button>
                    {interest.mutual && (
                      <button
                        className={styles.primaryButton}
                        disabled={negotiationStartingInterestId === interest.interest_id}
                        onClick={() => handleStartNegotiation(interest.interest_id)}
                        type="button"
                      >
                        {negotiationStartingInterestId === interest.interest_id
                          ? "Starting..."
                          : "Start negotiation"}
                      </button>
                    )}
                  </div>

                  {selectedCandidateId === interest.user.id &&
                    renderCandidateDetailPanel()}
                </article>
              ))}
            </div>
          )}

          <div className={styles.actionRow}>
            <button
              className={styles.secondaryButton}
              disabled={interestPage === 1}
              onClick={() => setInterestPage((page) => Math.max(1, page - 1))}
              type="button"
            >
              Previous interests
            </button>
            <button
              className={styles.secondaryButton}
              disabled={interestPage === interestTotalPages}
              onClick={() =>
                setInterestPage((page) => Math.min(interestTotalPages, page + 1))
              }
              type="button"
            >
              Next interests
            </button>
          </div>
        </section>
      )}

      {user?.role === "regular" && (
        <section className={styles.panel}>
          <div className={styles.headerRow}>
            <div className={styles.headerCopy}>
              <h2 className={styles.sectionTitle}>Candidate actions</h2>
              <p className={styles.copy}>
                This role-aware panel lets the regular user act on the current
                job without duplicating the entire job detail page. The shared
                page still shows the canonical posting data, while this section
                layers on candidate-specific relationship state and actions.
              </p>
            </div>
            <div className={styles.metrics}>
              <span>
                Available: {regularProfile?.available ? "Yes" : "No"}
              </span>
              <span>
                Suspended: {regularProfile?.suspended ? "Yes" : "No"}
              </span>
            </div>
          </div>

          {regularActionMessage && (
            <p className={styles.successText}>{regularActionMessage}</p>
          )}
          {regularActionError && (
            <p className={styles.errorText}>{regularActionError}</p>
          )}

          {regularContextLoading ? (
            <p className={styles.stateText}>
              Loading candidate relationship state...
            </p>
          ) : (
            <div className={styles.infoGrid}>
              <article className={styles.infoCard}>
                <h3 className={styles.cardTitle}>Current relationship</h3>
                <p className={styles.metaItem}>
                  <strong>Business invitation:</strong>{" "}
                  {regularInterestState.invited ? "Yes" : "No"}
                </p>
                <p className={styles.metaItem}>
                  <strong>Your interest:</strong>{" "}
                  {regularInterestState.userInterested ? "Expressed" : "Not expressed"}
                </p>
                <p className={styles.metaItem}>
                  <strong>Mutual interest:</strong>{" "}
                  {regularInterestState.mutual ? "Yes" : "Not yet"}
                </p>
              </article>

              <article className={styles.infoCard}>
                <h3 className={styles.cardTitle}>What you can do next</h3>
                <p className={styles.metaItem}>
                  If the business invited you, expressing interest can convert
                  the relationship into mutual interest. Once mutual interest
                  exists, either side can start the active negotiation.
                </p>

                <div className={styles.actionRow}>
                  <button
                    className={styles.primaryButton}
                    disabled={
                      regularActionLoading ||
                      regularInterestState.userInterested ||
                      job.status !== "open"
                    }
                    onClick={() => handleRegularInterest(true)}
                    type="button"
                  >
                    {regularActionLoading ? "Saving..." : "Express interest"}
                  </button>
                  <button
                    className={styles.secondaryButton}
                    disabled={
                      regularActionLoading ||
                      !regularInterestState.userInterested ||
                      job.status !== "open"
                    }
                    onClick={() => handleRegularInterest(false)}
                    type="button"
                  >
                    {regularActionLoading ? "Saving..." : "Withdraw interest"}
                  </button>
                  {regularInterestState.mutual && (
                    <button
                      className={styles.primaryButton}
                      disabled={regularNegotiationStarting}
                      onClick={handleRegularStartNegotiation}
                      type="button"
                    >
                      {regularNegotiationStarting
                        ? "Starting..."
                        : "Start negotiation"}
                    </button>
                  )}
                </div>
              </article>
            </div>
          )}
        </section>
      )}

      {!isBusinessOwner && (
        <section className={styles.panel}>
          <h2 className={styles.sectionTitle}>What comes next</h2>
          <p className={styles.copy}>
            This page now shows the canonical job detail for any allowed viewer.
            The next iterations can add role-specific actions such as expressing
            interest for regular users and management controls for businesses.
          </p>
        </section>
      )}
    </section>
  );
}
