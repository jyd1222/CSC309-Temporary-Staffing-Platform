/* Codex completed: auth feature exports now include password-reset request and completion screens in addition to the legacy activation and registration pages. */

/*
 * This barrel file lets the rest of the app import authentication screens
 * from a feature-oriented location today, even though the current page
 * implementations still live in the legacy src/pages directory.
 *
 * That gives us a smooth migration path:
 * - route definitions can already be organized by feature,
 * - teammates can gradually move implementation details later,
 * - we avoid doing a risky all-at-once file move during active development.
 */
export { default as ActivatePage } from "../../../pages/Activate";
export { default as ForgotPasswordPage } from "./ForgotPasswordPage";
export { default as LoginPage } from "../../../pages/Login";
export { default as RegisterPage } from "../../../pages/Register";
export { default as RegisterBusinessPage } from "../../../pages/RegisterBusiness";
export { default as ResetPasswordPage } from "./ResetPasswordPage";
