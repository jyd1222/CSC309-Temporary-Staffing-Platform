import PagePlaceholder from "../../../components/ui/PagePlaceholder";

/*
 * Admin pages are grouped separately because they mainly operate on
 * system-wide resources rather than the signed-in user's own profile.
 * This folder will eventually be a natural home for reusable table views,
 * moderation controls, and configuration forms.
 */
export function AdminUsersPage() {
  return (
    <PagePlaceholder
      title="Admin Users"
      summary="This page should list all regular users with filtering, pagination, and suspend or unsuspend controls."
      nextSteps={[
        "Fetch paginated users from /users and bind filter controls to the backend query parameters.",
        "Render suspension state clearly and place the suspend action where it cannot be triggered accidentally.",
        "Show access-denied or empty-state messaging in a polished way because this is a high-visibility admin page.",
      ]}
      relatedEndpoints={[
        "GET /users",
        "PATCH /users/:userId/suspended",
      ]}
    />
  );
}

export function AdminBusinessesPage() {
  return (
    <PagePlaceholder
      title="Admin Businesses"
      summary="This page should list all businesses with verification controls, search filters, and pagination."
      nextSteps={[
        "Load businesses with admin-only query parameters such as activated and verified.",
        "Show the current verification state prominently in each row or card.",
        "Add actions to verify or unverify businesses and refresh the list after updates.",
      ]}
      relatedEndpoints={[
        "GET /businesses",
        "PATCH /businesses/:businessId/verified",
      ]}
    />
  );
}

export function AdminPositionTypesPage() {
  return (
    <PagePlaceholder
      title="Admin Position Types"
      summary="This page should manage the position type catalog, including creation, editing, hiding, and deletion where allowed."
      nextSteps={[
        "Load paginated position types with hidden and qualification-count data for admins.",
        "Add forms for create and edit operations without leaving the page.",
        "Show why deletion is unavailable when approved qualifications still depend on a position type.",
      ]}
      relatedEndpoints={[
        "GET /position-types",
        "POST /position-types",
        "PATCH /position-types/:positionTypeId",
        "DELETE /position-types/:positionTypeId",
      ]}
    />
  );
}

export function AdminQualificationsPage() {
  return (
    <PagePlaceholder
      title="Admin Qualification Review"
      summary="This page should surface qualification requests that require admin attention and provide a review workflow for approval or rejection."
      nextSteps={[
        "Fetch only the qualification requests that are awaiting admin review.",
        "Add a detail view so the reviewer can inspect candidate context, uploaded documents, and notes.",
        "Support approval and rejection while keeping the request status obvious before and after the action.",
      ]}
      relatedEndpoints={[
        "GET /qualifications",
        "GET /qualifications/:qualificationId",
        "PATCH /qualifications/:qualificationId",
      ]}
    />
  );
}

export function AdminSystemPage() {
  return (
    <PagePlaceholder
      title="Admin System Configuration"
      summary="This page should become the control panel for system-wide timing rules such as reset cooldowns, negotiation windows, and availability timeouts."
      nextSteps={[
        "Create a clear form for each mutable system-wide setting.",
        "Explain each setting in plain language so the impact of changing it is easy to understand.",
        "After updates, show the saved values immediately to reinforce that the change was applied.",
      ]}
      relatedEndpoints={[
        "PATCH /system/reset-cooldown",
        "PATCH /system/negotiation-window",
        "PATCH /system/job-start-window",
        "PATCH /system/availability-timeout",
      ]}
    />
  );
}
