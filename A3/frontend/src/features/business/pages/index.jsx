import PagePlaceholder from "../../../components/ui/PagePlaceholder";

/*
 * The business feature group contains clinic-facing workflows.
 * Keeping these pages together will make it easier to build shared
 * business-only UI such as job forms, candidate cards, and invitation
 * management components without mixing them into regular-user screens.
 */
export function BusinessProfilePage() {
  return (
    <PagePlaceholder
      title="Business Profile"
      summary="This page should show the authenticated business profile and later support editing fields like business name, owner name, location, biography, and avatar."
      nextSteps={[
        "Load the business profile from /businesses/me.",
        "Add a read mode and an edit mode so businesses can safely update profile fields.",
        "Expose verification state clearly because it controls whether job creation should be available.",
      ]}
      relatedEndpoints={[
        "GET /businesses/me",
        "PATCH /businesses/me",
        "PUT /businesses/me/avatar",
      ]}
    />
  );
}

export function BusinessJobsPage() {
  return (
    <PagePlaceholder
      title="Business Jobs"
      summary="This page should become the business hub for creating jobs, filtering their postings, reviewing candidates, and launching negotiations."
      nextSteps={[
        "Load the business job list from /businesses/me/jobs with status-aware filters and pagination.",
        "Add a job creation form that is only enabled when the business is verified.",
        "Provide links into candidate discovery, interest management, and the shared job detail route.",
      ]}
      relatedEndpoints={[
        "GET /businesses/me/jobs",
        "POST /businesses/me/jobs",
        "GET /jobs/:jobId/candidates",
        "GET /jobs/:jobId/interests",
      ]}
    />
  );
}

export function BusinessNegotiationsPage() {
  return (
    <PagePlaceholder
      title="Business Negotiations"
      summary="This page should mirror the negotiation workflow from the business side, showing the active worker, deadline, decisions, and message stream."
      nextSteps={[
        "Display the current negotiation partner and the job tied to the negotiation.",
        "Wire accept and decline actions to the backend decision endpoint.",
        "Make countdown state and expiration messaging impossible to miss.",
      ]}
      relatedEndpoints={[
        "GET /negotiations/me",
        "PATCH /negotiations/me/decision",
        "POST /negotiations",
      ]}
    />
  );
}
