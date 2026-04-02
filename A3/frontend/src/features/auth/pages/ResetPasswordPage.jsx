/* Codex completed: the auth feature now includes a dedicated reset completion page that consumes reset tokens from either the route or the form and finalizes activation/password updates. */

import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import api from "../../../api/client";
import styles from "./AuthPage.module.css";

function getFriendlyResetCompletionErrorMessage(error) {
  const backendMessage =
    error?.message || "Failed to reset the password for this account.";

  if (backendMessage === "Bad request") {
    return "Enter the account email address before completing the reset.";
  }

  if (backendMessage === "Incorrect email format") {
    return "Enter a valid email address.";
  }

  if (backendMessage === "Reset token invalid") {
    return "The reset token is missing or invalid.";
  }

  if (backendMessage === "Reset token does not match") {
    return "The provided token does not match that email address.";
  }

  if (backendMessage === "token expired") {
    return "That reset token has already expired. Request a new one and try again.";
  }

  return backendMessage;
}

export default function ResetPasswordPage() {
  const { resetToken: routeToken = "" } = useParams();
  const [email, setEmail] = useState("");
  const [resetToken, setResetToken] = useState(routeToken);
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    /*
     * The route param is mirrored into local state so the page supports both
     * direct deep links like /reset/:token and manual token entry from the
     * reset-request page. That keeps the workflow flexible without splitting
     * it into multiple nearly-identical components.
     */
    setResetToken(routeToken);
  }, [routeToken]);

  async function handleSubmit(event) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setSuccess("");

    try {
      const payload = { email };

      /*
       * Password is optional on the backend because activation and reset share
       * the same endpoint contract. We still encourage the user to set one
       * here, but only send the field when they actually typed a value.
       */
      if (password) {
        payload.password = password;
      }

      await api.post(`/auth/resets/${resetToken}`, payload);
      setSuccess(
        "Password reset completed successfully. The account is now activated and ready to log in."
      );
    } catch (err) {
      setError(getFriendlyResetCompletionErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className={styles.page}>
      <section className={styles.panel}>
        <p className={styles.eyebrow}>Reset completion</p>
        <h1 className={styles.title}>Complete password reset</h1>
        <p className={styles.copy}>
          Submit the email address that requested the reset together with the
          reset token. This same flow also works for first-time activation when
          the user still has the original token from registration.
        </p>

        {error ? <p className={styles.errorText}>{error}</p> : null}
        {success ? <p className={styles.successText}>{success}</p> : null}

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

          <label className={styles.field}>
            <span className={styles.label}>Reset token</span>
            <input
              className={styles.input}
              onChange={(event) => setResetToken(event.target.value)}
              placeholder="Paste the reset token here"
              required
              value={resetToken}
            />
          </label>

          <label className={styles.field}>
            <span className={styles.label}>New password</span>
            <input
              className={styles.input}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Enter a new password"
              type="password"
              value={password}
            />
          </label>

          <button className={styles.button} disabled={loading} type="submit">
            {loading ? "Completing reset..." : "Complete reset"}
          </button>
        </form>

        <p className={styles.linkRow}>
          Need a new token? <Link to="/reset">Request another reset token</Link>
        </p>
        <p className={styles.linkRow}>
          Ready to sign in? <Link to="/login">Go to login</Link>
        </p>
      </section>
    </section>
  );
}
