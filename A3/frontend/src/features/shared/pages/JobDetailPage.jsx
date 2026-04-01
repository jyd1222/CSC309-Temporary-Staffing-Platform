import PagePlaceholder from "../../../components/ui/PagePlaceholder";

export default function JobDetailPage() {
  return (
    <PagePlaceholder
      title="Job Detail"
      summary="This shared route will eventually show a single job posting with role-sensitive actions. Regular users should be able to express or withdraw interest, while businesses should be able to review and manage their own posting."
      nextSteps={[
        "Load job details from /jobs/:jobId and handle both regular-user and business access rules.",
        "Render the correct action buttons based on the signed-in role and current job status.",
        "Surface time-sensitive data such as work windows, negotiation eligibility, and current interest state.",
      ]}
      relatedEndpoints={[
        "GET /jobs/:jobId",
        "PATCH /jobs/:jobId/interested",
        "PATCH /businesses/me/jobs/:jobId",
        "DELETE /businesses/me/jobs/:jobId",
      ]}
    />
  );
}
