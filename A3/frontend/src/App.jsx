/* Codex completed: route shell extended with a public business detail route. */

import { Navigate, Route, Routes } from "react-router-dom";
import ProtectedRoute from "./components/ProtectedRoute";
import AppLayout from "./layouts/AppLayout";
import {
  ActivatePage,
  ForgotPasswordPage,
  LoginPage,
  RegisterBusinessPage,
  RegisterPage,
  ResetPasswordPage,
} from "./features/auth/pages";
import HomePage from "./features/public/pages/HomePage";
import BusinessesPage from "./features/public/pages/BusinessesPage";
import BusinessDetailPage from "./features/public/pages/BusinessDetailPage";
import RoleDashboardPage from "./features/shared/pages/RoleDashboardPage";
import RoleNegotiationsPage from "./features/shared/pages/RoleNegotiationsPage";
import JobDetailPage from "./features/shared/pages/JobDetailPage";
import {
  RegularJobsPage,
  RegularProfilePage,
  RegularQualificationsPage,
} from "./features/regular/pages";
import {
  BusinessJobsPage,
  BusinessProfilePage,
} from "./features/business/pages";
import {
  AdminBusinessesPage,
  AdminPositionTypesPage,
  AdminQualificationsPage,
  AdminSystemPage,
  AdminUsersPage,
} from "./features/admin/pages";

export default function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        {/*
         * Public routes stay at the top because they define the unauthenticated
         * entry points into the system. Keeping them grouped here makes it easy
         * to audit what the app exposes before login.
         */}
        <Route index element={<HomePage />} />
        <Route path="businesses" element={<BusinessesPage />} />
        <Route path="businesses/:businessId" element={<BusinessDetailPage />} />
        <Route path="activate" element={<ActivatePage />} />
        <Route path="login" element={<LoginPage />} />
        <Route path="reset" element={<ForgotPasswordPage />} />
        <Route path="reset-complete" element={<ResetPasswordPage />} />
        <Route path="reset/:resetToken" element={<ResetPasswordPage />} />
        <Route path="register" element={<RegisterPage />} />
        <Route path="register/business" element={<RegisterBusinessPage />} />

        {/*
         * Shared authenticated routes are intentionally separated from
         * role-specific routes. This helps us see which pages are true
         * cross-role workflows and which pages belong to one role only.
         */}
        <Route
          path="dashboard"
          element={
            <ProtectedRoute>
              <RoleDashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="jobs/:jobId"
          element={
            <ProtectedRoute roles={["regular", "business"]}>
              <JobDetailPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="negotiations"
          element={
            <ProtectedRoute roles={["regular", "business"]}>
              <RoleNegotiationsPage />
            </ProtectedRoute>
          }
        />

        {/* Regular user workflows */}
        <Route
          path="profile"
          element={
            <ProtectedRoute roles={["regular"]}>
              <RegularProfilePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="jobs"
          element={
            <ProtectedRoute roles={["regular"]}>
              <RegularJobsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="qualifications"
          element={
            <ProtectedRoute roles={["regular"]}>
              <RegularQualificationsPage />
            </ProtectedRoute>
          }
        />

        {/* Business workflows */}
        <Route
          path="business/profile"
          element={
            <ProtectedRoute roles={["business"]}>
              <BusinessProfilePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="business/jobs"
          element={
            <ProtectedRoute roles={["business"]}>
              <BusinessJobsPage />
            </ProtectedRoute>
          }
        />

        {/* Administrator workflows */}
        <Route
          path="admin/users"
          element={
            <ProtectedRoute roles={["administrator"]}>
              <AdminUsersPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="admin/businesses"
          element={
            <ProtectedRoute roles={["administrator"]}>
              <AdminBusinessesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="admin/position-types"
          element={
            <ProtectedRoute roles={["administrator"]}>
              <AdminPositionTypesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="admin/qualifications"
          element={
            <ProtectedRoute roles={["administrator"]}>
              <AdminQualificationsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="admin/system"
          element={
            <ProtectedRoute roles={["administrator"]}>
              <AdminSystemPage />
            </ProtectedRoute>
          }
        />

        {/*
         * The catch-all redirect keeps the current shell forgiving while the
         * route map is still evolving. Once the app is more complete, this can
         * become a dedicated 404 page without changing the overall structure.
         */}
        <Route path="*" element={<Navigate replace to="/" />} />
      </Route>
    </Routes>
  );
}
