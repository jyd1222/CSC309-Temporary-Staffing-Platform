/* Codex completed: the auth feature now includes a dedicated password-reset request page that calls the backend reset endpoint and explains the resulting token-based workflow. */

import { useState } from "react";
import { Link } from "react-router-dom";
import api from "../../../api/client";
import styles from "./AuthPage.module.css";

function getFriendlyResetRequestErrorMessage(error) {
  const backendMessage =
    error?.message || "Failed to request a password reset token.";

  if (backendMessage === "Please provide an email") {
    return "Enter the account email address before requesting a reset.";
  }

  if (backendMessage === "Email not found") {
    return "No account exists for that email address.";
  }

  if (backendMessage === "Too many requests") {
    return "A reset was requested recently. Please wait for the cooldown period before trying again.";
  }

  return backendMessage;
}

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  async function handleSubmit(event) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setResult(null);

    try {
      /*
       * The backend returns the reset token directly in this assignment build.
       * We surface it prominently here so the workflow is easy to test and
       * easy for reviewers to understand without relying on email delivery.
       */
      const response = await api.post("/auth/resets", { email });
      setResult(response);
    } catch (err) {
      setError(getFriendlyResetRequestErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className={styles.page}>
      <section className={styles.panel}>
        <p className={styles.eyebrow}>Account recovery</p>
        <h1 className={styles.title}>Request a password reset</h1>
        <p className={styles.copy}>
          Enter the account email address to request a reset token. In this
          course project build, the token is returned directly so the reset
          completion step can be tested without a mail service.
        </p>

        {error ? <p className={styles.errorText}>{error}</p> : null}
        {result ? (
          <div className={styles.tokenBox}>
            <p className={styles.successText}>
              Reset token issued successfully. Use the token below on the reset
              completion page before it expires.
            </p>
            <strong className={styles.tokenValue}>{result.resetToken}</strong>
            <p className={styles.copy}>
              Token expiry: {new Date(result.expiresAt).toLocaleString()}
            </p>
          </div>
        ) : null}

        <form className={styles.form} onSubmit={handleSubmit}>
          <label className={styles.field}>
            <span className={styles.label}>Email address</span>
            <input
              className={styles.input}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="regular1@csc309.utoronto.ca"
              required
              type="email"
              value={email}
            />
          </label>

          <button className={styles.button} disabled={loading} type="submit">
            {loading ? "Requesting reset..." : "Request reset token"}
          </button>
        </form>

        <p className={styles.linkRow}>
          Already have a token? <Link to="/reset-complete">Open the reset completion page</Link>
        </p>
        <p className={styles.linkRow}>
          Need to sign in instead? <Link to="/login">Return to login</Link>
        </p>
      </section>
    </section>
  );
}
