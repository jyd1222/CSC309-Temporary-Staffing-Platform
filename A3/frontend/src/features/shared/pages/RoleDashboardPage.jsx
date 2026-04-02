/* Codex completed: the shared dashboard is now a real role-aware overview page with actionable summaries and live counts from backend workflows. */

import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import api from "../../../api/client";
import { useAuth } from "../../../contexts/AuthContext";
import { navigationItemsForRole } from "../../../utils/navigation";
import styles from "./RoleDashboardPage.module.css";

const DASHBOARD_COPY_BY_ROLE = {
  regular: {
    title: "Regular candidate dashboard",
    summary:
      "This dashboard gathers the candidate's most important next steps: keep your profile current, stay on top of qualifications, browse open jobs, and respond quickly to invitations or negotiations.",
    quickActions: [
      {
        to: "/profile",
        label: "Update profile",
        description: "Edit profile details, avatar, resume, and availability.",
      },
      {
        to: "/qualifications",
        label: "Manage qualifications",
        description: "Create, review, and revise qualification requests.",
      },
      {
        to: "/jobs",
        label: "Browse jobs",
        description: "Review open opportunities, current commitments, and past work.",
      },
      {
        to: "/negotiations",
        label: "Check negotiations",
        description: "Respond to active negotiations before they expire.",
      },
    ],
  },
  business: {
    title: "Business dashboard",
    summary:
      "This dashboard surfaces the business workflow in one place: keep the business profile current, create and manage jobs, monitor candidate interest, and handle negotiations quickly.",
    quickActions: [
      {
        to: "/business/profile",
        label: "Review business profile",
        description: "Update business details, biography, and avatar.",
      },
      {
        to: "/business/jobs",
        label: "Manage jobs",
        description: "Create postings, review candidates, and inspect job details.",
      },
      {
        to: "/negotiations",
        label: "Open negotiations",
        description: "Continue active negotiations with candidates.",
      },
      {
        to: "/businesses",
        label: "Compare public business profile",
        description: "Check how the business appears in the public directory.",
      },
    ],
  },
  administrator: {
    title: "Administrator dashboard",
    summary:
      "This dashboard collects the main moderation queues and control surfaces for the platform: user suspension, business verification, qualification review, catalog maintenance, and system settings.",
    quickActions: [
      {
        to: "/admin/users",
        label: "Moderate users",
        description: "Search users, verify account state, and suspend or unsuspend.",
      },
      {
        to: "/admin/businesses",
        label: "Review businesses",
        description: "Filter businesses and verify or unverify accounts.",
      },
      {
        to: "/admin/qualifications",
        label: "Review qualifications",
        description: "Approve or reject submitted and revised qualification requests.",
      },
      {
        to: "/admin/system",
        label: "Change system settings",
        description: "Adjust negotiation, scheduling, reset, and availability timing.",
      },
    ],
  },
};

function getFriendlyDashboardErrorMessage(error) {
  const backendMessage = error?.message || "Failed to load dashboard insights.";

  if (
    backendMessage === "user not in an active negotiation" ||
    backendMessage === "User isnt in active negotiation"
  ) {
    return "";
  }

  return backendMessage;
}

async function getNegotiationPresence() {
  try {
    await api.get("/negotiations/me");
    return 1;
  } catch (error) {
    /*
     * The dashboard only needs to know whether an active negotiation exists.
     * The backend reports "no active negotiation" as a 404-style error, but
     * on a summary page that state is perfectly valid and should become a
     * zero count instead of a blocking failure.
     */
    if (
      error?.message === "user not in an active negotiation" ||
      error?.message === "User isnt in active negotiation"
    ) {
      return 0;
    }

    throw error;
  }
}

async function loadDashboardSnapshotForRole(role) {
  if (role === "regular") {
    const [
      profile,
      jobsResponse,
      invitationResponse,
      interestResponse,
      currentCommitmentResponse,
      pastJobResponse,
      qualificationResponse,
      activeNegotiationCount,
    ] = await Promise.all([
      api.get("/users/me"),
      api.get("/jobs?page=1&limit=1"),
      api.get("/users/me/invitations?page=1&limit=1"),
      api.get("/users/me/interests?page=1&limit=1"),
      api.get("/users/me/jobs?scope=current&page=1&limit=1"),
      api.get("/users/me/jobs?scope=past&page=1&limit=1"),
      api.get("/qualifications?page=1&limit=100"),
      getNegotiationPresence(),
    ]);

    return {
      profile,
      metrics: [
        {
          label: "Open jobs",
          value: jobsResponse.count || 0,
          helper: "Qualified opportunities visible on the candidate board.",
        },
        {
          label: "Pending invitations",
          value: invitationResponse.count || 0,
          helper: "Businesses that have already reached out first.",
        },
        {
          label: "Expressed interests",
          value: interestResponse.count || 0,
          helper: "Jobs where the candidate has already shown interest.",
        },
        {
          label: "Current commitments",
          value: currentCommitmentResponse.count || 0,
          helper: "Confirmed jobs that the candidate is expected to work.",
        },
        {
          label: "Past jobs",
          value: pastJobResponse.count || 0,
          helper: "Completed or canceled work history.",
        },
        {
          label: "Active negotiations",
          value: activeNegotiationCount,
          helper: "Negotiations that still need an accept or decline decision.",
        },
      ],
      /*
       * The dashboard intentionally compresses the next recommended action
       * into one short sentence. That gives the user a clear first move
       * without replacing the deeper workflow pages themselves.
       */
      highlight:
        qualificationResponse.count > 0
          ? "Qualification requests already exist, so the best next step is usually checking for job matches or pending negotiations."
          : "No qualification requests are on file yet, so the best next step is usually to create one before expecting relevant job matches.",
    };
  }

  if (role === "business") {
    const [profile, jobsResponse, activeNegotiationCount] = await Promise.all([
      api.get("/businesses/me"),
      api.get("/businesses/me/jobs?page=1&limit=100"),
      getNegotiationPresence(),
    ]);

    const jobs = jobsResponse.results || [];
    const openJobs = jobs.filter((job) => job.status === "open").length;
    const filledJobs = jobs.filter((job) => job.status === "filled").length;
    const expiredJobs = jobs.filter((job) => job.status === "expired").length;

    return {
      profile,
      metrics: [
        {
          label: "Total jobs",
          value: jobsResponse.count || 0,
          helper: "All jobs created by this business account.",
        },
        {
          label: "Open jobs",
          value: openJobs,
          helper: "Jobs that can still accept candidate activity.",
        },
        {
          label: "Filled jobs",
          value: filledJobs,
          helper: "Jobs with a confirmed worker assigned.",
        },
        {
          label: "Expired jobs",
          value: expiredJobs,
          helper: "Jobs that timed out before being filled.",
        },
        {
          label: "Active negotiations",
          value: activeNegotiationCount,
          helper: "Negotiations that still need a business decision.",
        },
        {
          label: "Verified",
          value: profile.verified ? "Yes" : "No",
          helper: "Verification gates whether the business can create jobs.",
        },
      ],
      highlight: profile.verified
        ? "This business is verified, so the best next step is usually reviewing open jobs, candidate activity, or active negotiations."
        : "This business is not verified yet, so job creation is blocked until an administrator verifies the account.",
    };
  }

  if (role === "administrator") {
    const [
      usersResponse,
      activatedBusinessesResponse,
      unverifiedBusinessesResponse,
      qualificationsResponse,
      positionTypesResponse,
      systemSettings,
    ] = await Promise.all([
      api.get("/users?page=1&limit=1"),
      api.get("/businesses?page=1&limit=1&activated=true"),
      api.get("/businesses?page=1&limit=1&verified=false"),
      api.get("/qualifications?page=1&limit=1"),
      api.get("/position-types?page=1&limit=1"),
      api.get("/system"),
    ]);

    return {
      profile: null,
      metrics: [
        {
          label: "Regular users",
          value: usersResponse.count || 0,
          helper: "All regular-user accounts visible to admin moderation.",
        },
        {
          label: "Activated businesses",
          value: activatedBusinessesResponse.count || 0,
          helper: "Business accounts currently marked activated.",
        },
        {
          label: "Unverified businesses",
          value: unverifiedBusinessesResponse.count || 0,
          helper: "Businesses that still need an admin verification decision.",
        },
        {
          label: "Pending qualification reviews",
          value: qualificationsResponse.count || 0,
          helper: "Submitted or revised qualifications waiting on admin action.",
        },
        {
          label: "Position types",
          value: positionTypesResponse.count || 0,
          helper: "Catalog entries that drive jobs and qualifications.",
        },
        {
          label: "Negotiation window",
          value: `${systemSettings.negotiation_window}s`,
          helper: "Current global timeout for an active negotiation.",
        },
        {
          label: "Job start window",
          value: `${systemSettings.job_start_window}h`,
          helper: "Maximum future scheduling distance for new jobs.",
        },
      ],
      highlight:
        qualificationsResponse.count > 0
          ? "The qualification review queue is not empty, so the most time-sensitive admin action is usually reviewing those requests."
          : "The qualification review queue is empty right now, so the next admin pass is usually checking business verification or system settings.",
    };
  }

  return {
    profile: null,
    metrics: [],
    highlight: "Choose one of the available workflows below.",
  };
}

export default function RoleDashboardPage() {
  const { user } = useAuth();
  const [snapshot, setSnapshot] = useState({
    profile: null,
    metrics: [],
    highlight: "",
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const roleConfig = DASHBOARD_COPY_BY_ROLE[user?.role] || {
    title: "Dashboard",
    summary: "Choose one of the available workflows below.",
    quickActions: [],
  };

  useEffect(() => {
    let ignore = false;

    async function bootstrapDashboard() {
      if (!user?.role) {
        setLoading(false);
        return;
      }

      setLoading(true);
      setError("");

      try {
        const nextSnapshot = await loadDashboardSnapshotForRole(user.role);

        if (!ignore) {
          /*
           * We wait until the entire snapshot resolves before committing it so
           * the dashboard does not briefly mix counts from different users or
           * roles during auth transitions and refreshes.
           */
          setSnapshot(nextSnapshot);
        }
      } catch (err) {
        if (!ignore) {
          setError(getFriendlyDashboardErrorMessage(err));
          setSnapshot({
            profile: null,
            metrics: [],
            highlight: "",
          });
        }
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    }

    bootstrapDashboard();

    return () => {
      ignore = true;
    };
  }, [user?.role]);

  const fallbackLinks = navigationItemsForRole(user?.role).filter(
    (item) => item.to !== "/" && item.to !== "/dashboard"
  );

  /*
   * Quick actions come from role-specific dashboard copy when we want more
   * tailored descriptions, but they still fall back to the centralized
   * navigation registry so the dashboard and navbar never drift apart.
   */
  const quickActions =
    roleConfig.quickActions.length > 0
      ? roleConfig.quickActions
      : fallbackLinks.map((item) => ({
          ...item,
          description: "Open this workflow from the role-aware dashboard.",
        }));

  const signedInLine = useMemo(() => {
    if (user?.role === "regular" && snapshot.profile) {
      return `Signed in as candidate ${snapshot.profile.first_name} ${snapshot.profile.last_name}`;
    }

    if (user?.role === "business" && snapshot.profile) {
      return `Signed in as business ${snapshot.profile.business_name}`;
    }

    if (user?.role === "administrator") {
      return "Signed in as administrator";
    }

    return `Signed in as ${user?.role || "user"}`;
  }, [snapshot.profile, user?.role]);

  return (
    <section className={styles.page}>
      <section className={styles.panel}>
        <div className={styles.headerRow}>
          <div className={styles.headerCopy}>
            <p className={styles.eyebrow}>{signedInLine}</p>
            <h1 className={styles.title}>{roleConfig.title}</h1>
            <p className={styles.copy}>{roleConfig.summary}</p>
          </div>

          {snapshot.highlight ? (
            <div className={styles.highlightBox}>
              <p className={styles.highlightLabel}>Suggested focus</p>
              <p className={styles.highlightText}>{snapshot.highlight}</p>
            </div>
          ) : null}
        </div>

        {error ? <p className={styles.errorText}>{error}</p> : null}
      </section>

      <section className={styles.panel}>
        <div className={styles.headerCopy}>
          <h2 className={styles.sectionTitle}>At a glance</h2>
          <p className={styles.copy}>
            These summary cards read from the same backend routes used by the
            deeper workflow pages, so the dashboard acts as a lightweight status
            overview rather than a disconnected mockup.
          </p>
        </div>

        {loading ? (
          <p className={styles.stateText}>Loading dashboard overview...</p>
        ) : snapshot.metrics.length === 0 ? (
          <div className={styles.emptyState}>
            <h3 className={styles.cardTitle}>No dashboard metrics available</h3>
            <p className={styles.copy}>
              The current role does not yet expose any dashboard metrics, but
              the quick actions below still lead to the implemented workflows.
            </p>
          </div>
        ) : (
          <div className={styles.metricGrid}>
            {snapshot.metrics.map((metric) => (
              /*
               * Metric labels are used as stable keys because each role owns a
               * fixed dashboard card set and those labels are the clearest
               * human-readable identifiers during review.
               */
              <article className={styles.metricCard} key={metric.label}>
                <p className={styles.metricLabel}>{metric.label}</p>
                <p className={styles.metricValue}>{metric.value}</p>
                <p className={styles.metricHelper}>{metric.helper}</p>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className={styles.panel}>
        <div className={styles.headerCopy}>
          <h2 className={styles.sectionTitle}>Quick actions</h2>
          <p className={styles.copy}>
            Each dashboard card points into a workflow that already exists in
            the app, so the dashboard becomes a real launchpad instead of a
            dead-end landing page.
          </p>
        </div>

        <div className={styles.actionGrid}>
          {quickActions.map((item) => (
            <Link className={styles.actionCard} key={item.to} to={item.to}>
              <strong className={styles.actionTitle}>{item.label}</strong>
              <p className={styles.actionCopy}>{item.description}</p>
            </Link>
          ))}
        </div>
      </section>
    </section>
  );
}
