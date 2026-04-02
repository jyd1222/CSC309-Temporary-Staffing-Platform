/* Codex completed: regular feature pages now include a searchable jobs workflow and an active negotiation center. */

import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import PagePlaceholder from "../../../components/ui/PagePlaceholder";
import api from "../../../api/client";
import styles from "./RegularWorkflow.module.css";

const PAGE_SIZE = 6;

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

export function RegularProfilePage() {
  return (
    <PagePlaceholder
      title="Regular Profile"
      summary="This page should become the main candidate profile surface, including editable personal information, biography, avatar, resume, and availability state."
      nextSteps={[
        "Load the authenticated user profile from /users/me when the page opens.",
        "Add separate edit flows for profile fields, avatar upload, resume upload, and availability toggling.",
        "Show clear feedback when a user cannot mark themselves available because they are suspended or unqualified.",
      ]}
      relatedEndpoints={[
        "GET /users/me",
        "PATCH /users/me",
        "PATCH /users/me/available",
        "PUT /users/me/avatar",
        "PUT /users/me/resume",
      ]}
    />
  );
}

export function RegularJobsPage() {
  const [profile, setProfile] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [jobCount, setJobCount] = useState(0);
  const [positionTypes, setPositionTypes] = useState([]);
  const [businesses, setBusinesses] = useState([]);
  const [invitations, setInvitations] = useState([]);
  const [invitationCount, setInvitationCount] = useState(0);
  const [interests, setInterests] = useState([]);
  const [interestCount, setInterestCount] = useState(0);
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({
    position_type_id: "",
    business_id: "",
    sort: "start_time",
    order: "asc",
  });
  const [loading, setLoading] = useState(true);
  const [jobsLoading, setJobsLoading] = useState(true);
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

  useEffect(() => {
    let ignore = false;

    async function bootstrapRegularJobsPage() {
      try {
        await loadJobBoardMetadata();
        if (!ignore) {
          await loadJobs(1, filters);
        }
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

  const totalPages = Math.max(1, Math.ceil(jobCount / PAGE_SIZE));

  const invitationSummary = useMemo(
    () => `${invitationCount} pending invitation${invitationCount === 1 ? "" : "s"}`,
    [invitationCount]
  );
  const interestSummary = useMemo(
    () => `${interestCount} expressed interest${interestCount === 1 ? "" : "s"}`,
    [interestCount]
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
              marketplace. It combines open jobs, invitation summaries, and
              existing interests so the regular user can understand both new
              opportunities and jobs that already have some relationship state.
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
  return (
    <PagePlaceholder
      title="Regular Qualifications"
      summary="This page should help the candidate create, track, revise, and resubmit qualification requests for visible position types."
      nextSteps={[
        "Combine visible position types with the user's qualification records so the page can show both available and already-started requests.",
        "Add create, submit, revise, and document upload actions with status-aware controls.",
        "Surface updated timestamps and admin decisions clearly so the current workflow state is obvious.",
      ]}
      relatedEndpoints={[
        "GET /position-types",
        "POST /qualifications",
        "GET /qualifications/:qualificationId",
        "PATCH /qualifications/:qualificationId",
        "PUT /qualifications/:qualificationId/document",
      ]}
    />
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
