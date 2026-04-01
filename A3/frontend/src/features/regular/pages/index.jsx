import PagePlaceholder from "../../../components/ui/PagePlaceholder";

/*
 * The regular-user feature group keeps candidate-facing screens together.
 * As these pages become real, shared hooks, loaders, and page-specific
 * components can live beside them without leaking regular-user concerns
 * into business or admin folders.
 */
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
  return (
    <PagePlaceholder
      title="Regular Jobs"
      summary="This page should list only the jobs the current user is qualified to work, with the sorting, filtering, travel, and pagination behavior required by A3."
      nextSteps={[
        "Fetch paginated jobs from /jobs using filters and sort values controlled by local UI state.",
        "Add a list or table layout that makes salary, business, timing, and travel distance easy to scan.",
        "Link each result row to the shared job detail route for interest actions.",
      ]}
      relatedEndpoints={[
        "GET /jobs",
        "GET /jobs/:jobId",
      ]}
    />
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
  return (
    <PagePlaceholder
      title="Regular Negotiations"
      summary="This page should become the candidate-facing negotiation center, including countdown timers, message history, and accept or decline controls."
      nextSteps={[
        "Fetch the active negotiation from /negotiations/me and display the current deadline prominently.",
        "Attach the Socket.IO client so the page can send and receive negotiation messages in real time.",
        "Disable conflicting actions when the user is already locked into an active negotiation.",
      ]}
      relatedEndpoints={[
        "GET /negotiations/me",
        "PATCH /negotiations/me/decision",
        "POST /negotiations",
      ]}
    />
  );
}
