const wrapperStyle = {
  display: "grid",
  gap: "1rem",
  padding: "1.5rem",
  border: "1px solid #d7dbe0",
  borderRadius: "16px",
  backgroundColor: "#fafbfc",
};

const chipRowStyle = {
  display: "flex",
  flexWrap: "wrap",
  gap: "0.5rem",
};

const chipStyle = {
  padding: "0.35rem 0.75rem",
  borderRadius: "999px",
  backgroundColor: "#e8eef8",
  color: "#1f3a5f",
  fontSize: "0.9rem",
};

export default function PagePlaceholder({
  title,
  summary,
  nextSteps = [],
  relatedEndpoints = [],
}) {
  /*
   * A large portion of A3 still needs to be implemented.
   * Instead of leaving unfinished routes as bare <h1> tags, this shared
   * placeholder gives every route:
   * - a clear purpose,
   * - guidance for what belongs on the page,
   * - the backend endpoints most likely to be wired next.
   *
   * That makes the app easier to demo, easier to plan, and much easier
   * for teammates to continue building without reverse-engineering intent.
   */
  return (
    <section style={wrapperStyle}>
      <div>
        <p style={{ margin: 0, color: "#46607f", fontWeight: 600 }}>
          Implementation Scaffold
        </p>
        <h1 style={{ marginBottom: "0.5rem" }}>{title}</h1>
        <p style={{ margin: 0, lineHeight: 1.6 }}>{summary}</p>
      </div>

      {nextSteps.length > 0 && (
        <div>
          <h2 style={{ marginBottom: "0.75rem" }}>Recommended next steps</h2>
          <ul style={{ margin: 0, paddingLeft: "1.25rem", lineHeight: 1.8 }}>
            {nextSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ul>
        </div>
      )}

      {relatedEndpoints.length > 0 && (
        <div>
          <h2 style={{ marginBottom: "0.75rem" }}>Likely backend endpoints</h2>
          <div style={chipRowStyle}>
            {relatedEndpoints.map((endpoint) => (
              <code key={endpoint} style={chipStyle}>
                {endpoint}
              </code>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
