# Codex completed: this guide maps the current seeded demo accounts and deterministic scenarios to concrete frontend and backend test cases.

# A3 Test Case Data Guide

This document explains which seeded accounts and scenarios should be used for each major manual test case in the A3 project.

It is based on the deterministic seed data in:

- `A3/backend/prisma/seed.js`

## 1. Setup

Before using this guide, reseed the database so the deterministic demo scenarios are restored:

```powershell
cd C:\Users\admin\Desktop\uot\csc309\final_project\A3\backend
npm.cmd run seed
```

Then start both servers:

```powershell
cd C:\Users\admin\Desktop\uot\csc309\final_project\A3\backend
npm.cmd start
```

```powershell
cd C:\Users\admin\Desktop\uot\csc309\final_project\A3\frontend
npm.cmd run dev
```

Open:

- `http://localhost:5173`

All seeded accounts use the same password:

- `123123`

## 2. Core Seeded Accounts

### Administrator

- `admin1@csc309.utoronto.ca`
  - Main admin account for all moderation, review, catalog, and system-setting tests.

### Regular users

- `regular1@csc309.utoronto.ca`
  - Generic active regular user.
- `regular21@csc309.utoronto.ca`
  - Unactivated account.
  - Best for activation and password-reset edge cases.
- `regular22@csc309.utoronto.ca`
  - Suspended account.
  - Best for availability restrictions and admin suspend/unsuspend tests.
- `regular23@csc309.utoronto.ca`
  - Qualified deterministic demo candidate.
  - Best for candidate detail, mutual interest, regular interest summary, and filled-job tests.
- `regular24@csc309.utoronto.ca`
  - Invitation and active negotiation demo candidate.
  - Best for invitation, regular negotiation, and negotiation decision tests.

### Business users

- `business1@csc309.utoronto.ca`
  - Generic active business account.
- `business11@csc309.utoronto.ca`
  - Verified demo clinic.
  - Best for business profile, jobs, candidate detail, invitation, mutual interest, and business-side job management tests.
- `business12@csc309.utoronto.ca`
  - Unverified demo clinic.
  - Best for blocked create-job workflow and admin verify/unverify tests.
- `business13@csc309.utoronto.ca`
  - Active negotiation demo clinic.
  - Best for business negotiation and negotiation decision tests.

## 3. Deterministic Seeded Scenario Map

These stable seeded scenarios are intentionally easier to test than the random bulk data:

- `business11 + regular23`
  - Mutual interest demo.
  - Used for business-side candidate detail and “start negotiation” workflows.

- `business11 + regular24`
  - Invitation demo.
  - Used for invitation summary and business/regular invitation-related flows.

- `business11 + regular23`
  - Candidate-interest-only demo.
  - Used for regular interest summary and business interest-list testing.

- `business13 + regular24`
  - Active negotiation demo.
  - Used for both business and regular `/negotiations` testing.

- `business11 + regular23`
  - Future filled commitment demo.
  - Used for regular current commitments and business filled-job state testing.

## 4. Public Test Cases

### 4.1 Home page

Route:

- `/`

Recommended test data:

- No login required.

What to verify:

- Home page loads.
- Login, register, reset, and business directory entry points are visible.
- Logged-in users can still use the dashboard shortcut.

### 4.2 Public business directory

Route:

- `/businesses`

Recommended test data:

- No login required.

What to verify:

- Business list loads.
- Search works.
- Pagination works.
- Demo businesses appear, especially:
  - `business11`
  - `business12`
  - `business13`

### 4.3 Public business detail

Route:

- `/businesses/:businessId`

Recommended test data:

- No login required.
- Click into:
  - `Demo Verified Clinic`
  - `Demo Unverified Clinic`
  - `Negotiation Demo Clinic`

What to verify:

- Public business profile renders.
- Biography, location, and contact information display correctly.
- Missing optional data falls back cleanly.

## 5. Authentication Test Cases

### 5.1 Login

Route:

- `/login`

Recommended test data:

- `regular1@csc309.utoronto.ca`
- `business11@csc309.utoronto.ca`
- `admin1@csc309.utoronto.ca`

What to verify:

- Each role logs in successfully.
- Each role lands on the dashboard.

### 5.2 Unactivated account login rejection

Route:

- `/login`

Recommended test data:

- `regular21@csc309.utoronto.ca`

What to verify:

- Login fails because the account is not activated.

### 5.3 Password reset request

Route:

- `/reset`

Recommended test data:

- `regular21@csc309.utoronto.ca`
- `regular1@csc309.utoronto.ca`

What to verify:

- Reset token request succeeds.
- Expiry time is shown.
- Token is displayed to the user.

### 5.4 Password reset completion

Routes:

- `/reset-complete`
- `/reset/:resetToken`

Recommended test data:

- Any existing account, especially:
  - `regular21@csc309.utoronto.ca`
  - `regular1@csc309.utoronto.ca`

What to verify:

- Reset completion succeeds with matching email + token.
- A new password works on the login page.
- Activation is completed for previously unactivated accounts.

### 5.5 Activate legacy flow

Route:

- `/activate`

Recommended test data:

- `regular21@csc309.utoronto.ca`

What to verify:

- Activation still works through the legacy activation page.

## 6. Regular User Test Cases

### 6.1 Regular dashboard

Route:

- `/dashboard`

Recommended test data:

- `regular23@csc309.utoronto.ca`
- `regular24@csc309.utoronto.ca`

What to verify:

- Metrics load.
- Jobs, invitations, interests, commitments, and negotiation indicators are visible.

### 6.2 Regular profile

Route:

- `/profile`

Recommended test data:

- `regular23@csc309.utoronto.ca`

What to verify:

- Profile loads.
- Edit/save works.
- Avatar upload works.
- Resume upload works.
- Availability toggle works.

### 6.3 Suspended user profile restriction

Route:

- `/profile`

Recommended test data:

- `regular22@csc309.utoronto.ca`

What to verify:

- Suspended state is visible.
- Availability-related actions are blocked or error appropriately.

### 6.4 Regular jobs board

Route:

- `/jobs`

Recommended test data:

- `regular23@csc309.utoronto.ca`
- `regular24@csc309.utoronto.ca`

What to verify:

- Open jobs load.
- Filters and pagination work.
- Invitation summary appears for `regular24`.
- Interest summary appears for `regular23`.
- Current commitments and past jobs sections render.

### 6.5 Current commitments

Route:

- `/jobs`

Recommended test data:

- `regular23@csc309.utoronto.ca`

What to verify:

- `Current confirmed commitments` contains the deterministic future filled job.

### 6.6 Past jobs

Route:

- `/jobs`

Recommended test data:

- `regular23@csc309.utoronto.ca`
- Generic regular users like `regular1`

What to verify:

- Historical jobs section renders when applicable.
- Pagination works if enough records exist.

### 6.7 Express interest and withdraw interest

Route:

- `/jobs/:jobId`

Recommended test data:

- `regular23@csc309.utoronto.ca`

What to verify:

- A qualified open job can be opened.
- Express interest works.
- Withdraw interest works.

### 6.8 Invitation-based workflow

Routes:

- `/jobs`
- `/jobs/:jobId`

Recommended test data:

- `regular24@csc309.utoronto.ca`

What to verify:

- Invitation summary appears.
- Invited job is visible in the detail flow.

### 6.9 Regular active negotiation

Route:

- `/negotiations`

Recommended test data:

- `regular24@csc309.utoronto.ca`

What to verify:

- Active negotiation loads.
- Countdown is visible.
- Accept/decline actions work.

### 6.10 Qualifications workspace

Route:

- `/qualifications`

Recommended test data:

- `regular23@csc309.utoronto.ca`
- `regular21@csc309.utoronto.ca`

What to verify:

- Visible position types load.
- Existing qualification requests load.
- Create qualification works.
- Detail view loads.
- Note editing works.
- State transitions work.
- PDF upload works.

## 7. Business User Test Cases

### 7.1 Business dashboard

Route:

- `/dashboard`

Recommended test data:

- `business11@csc309.utoronto.ca`
- `business12@csc309.utoronto.ca`
- `business13@csc309.utoronto.ca`

What to verify:

- Business metrics load.
- Verified/unverified state is visible.
- Negotiation indicator is visible when applicable.

### 7.2 Business profile

Route:

- `/business/profile`

Recommended test data:

- `business11@csc309.utoronto.ca`

What to verify:

- Profile loads.
- Edit/save works.
- Avatar upload works.

### 7.3 Unverified business restriction

Routes:

- `/business/profile`
- `/business/jobs`

Recommended test data:

- `business12@csc309.utoronto.ca`

What to verify:

- Business shows `Verified: No`.
- Create-job controls are blocked or clearly disabled.

### 7.4 Business jobs list and create job

Route:

- `/business/jobs`

Recommended test data:

- `business11@csc309.utoronto.ca`

What to verify:

- Jobs list loads.
- Status filter works.
- Pagination works.
- Create job succeeds for a verified business.

### 7.5 Business job detail

Route:

- `/jobs/:jobId`

Recommended test data:

- `business11@csc309.utoronto.ca`

What to verify:

- Job detail loads.
- Edit works for editable jobs.
- Delete works for deletable jobs.

### 7.6 Candidate discovery

Route:

- `/jobs/:jobId`

Recommended test data:

- `business11@csc309.utoronto.ca`

What to verify:

- Discoverable candidates section loads.
- Candidate cards appear for qualified users.

### 7.7 Candidate detail

Route:

- `/jobs/:jobId`

Recommended test data:

- `business11@csc309.utoronto.ca`

Best deterministic scenario:

- Open the mutual-interest demo job linked to `regular23`.

What to verify:

- `View candidate detail` loads detail inline.
- Resume/document links render when available.

Note:

- Some interest-list users may appear in the list but fail detail loading if they are not currently qualified for that job. That is consistent with the current backend implementation.

### 7.8 Invitation and interest management

Route:

- `/jobs/:jobId`

Recommended test data:

- `business11@csc309.utoronto.ca`

What to verify:

- Business can express interest in a discoverable candidate.
- Business can withdraw invitation when applicable.
- Interest list updates after actions.

### 7.9 Business active negotiation

Route:

- `/negotiations`

Recommended test data:

- `business13@csc309.utoronto.ca`

What to verify:

- Active negotiation loads.
- Countdown is visible.
- Accept/decline actions work.

## 8. Administrator Test Cases

### 8.1 Admin dashboard

Route:

- `/dashboard`

Recommended test data:

- `admin1@csc309.utoronto.ca`

What to verify:

- User, business, qualification, and system summary metrics load.

### 8.2 User moderation

Route:

- `/admin/users`

Recommended test data:

- `admin1@csc309.utoronto.ca`

Best deterministic targets:

- `regular21@csc309.utoronto.ca`
- `regular22@csc309.utoronto.ca`

What to verify:

- Search works.
- Activated/suspended filters work.
- Suspend works.
- Unsuspend works.

### 8.3 Business moderation

Route:

- `/admin/businesses`

Recommended test data:

- `admin1@csc309.utoronto.ca`

Best deterministic targets:

- `business11@csc309.utoronto.ca`
- `business12@csc309.utoronto.ca`

What to verify:

- Search works.
- Activated/verified filters work.
- Verify works on `business12`.
- Unverify works on a verified business.

### 8.4 Qualification review

Route:

- `/admin/qualifications`

Recommended test data:

- `admin1@csc309.utoronto.ca`

Best deterministic targets:

- `regular21@csc309.utoronto.ca`
- `regular23@csc309.utoronto.ca`
- `regular24@csc309.utoronto.ca`

What to verify:

- Review queue loads.
- Search works.
- Detail pane loads.
- Resume/document links open when present.
- Note update works.
- Approve/reject works.

### 8.5 Position type management

Route:

- `/admin/position-types`

Recommended test data:

- `admin1@csc309.utoronto.ca`

What to verify:

- Create works.
- Edit works.
- Hidden/visible filters work.
- Sort options work.
- Delete is blocked when `num_qualified > 0`.
- Delete works when `num_qualified = 0`.

### 8.6 System settings

Route:

- `/admin/system`

Recommended test data:

- `admin1@csc309.utoronto.ca`

What to verify:

- Current values load.
- Each setting saves independently.
- New values are reflected after save.

## 9. Pagination-Focused Test Cases

Use these pages specifically to demonstrate that the seeded data is large enough for paginated views:

- `/businesses`
  - No login required.
- `/jobs`
  - `regular23@csc309.utoronto.ca`
- `/business/jobs`
  - `business11@csc309.utoronto.ca`
- `/admin/users`
  - `admin1@csc309.utoronto.ca`
- `/admin/businesses`
  - `admin1@csc309.utoronto.ca`
- `/admin/position-types`
  - `admin1@csc309.utoronto.ca`
- `/admin/qualifications`
  - `admin1@csc309.utoronto.ca`

## 10. Fast Demo Accounts

If you only want a short end-to-end demo, use these four accounts first:

- `business11@csc309.utoronto.ca`
  - Best overall business workflow account.
- `business13@csc309.utoronto.ca`
  - Best business negotiation account.
- `regular23@csc309.utoronto.ca`
  - Best overall regular-user workflow account.
- `regular24@csc309.utoronto.ca`
  - Best invitation and negotiation regular-user account.

## 11. Summary

If you need one-line mapping between the most important test cases and demo data:

- Activation / reset: `regular21`
- Suspended-user behavior: `regular22`
- Qualified regular user + mutual interest + filled job: `regular23`
- Invitation + active negotiation regular user: `regular24`
- Verified business workflow: `business11`
- Unverified business workflow: `business12`
- Active negotiation business workflow: `business13`
- Admin moderation and system control: `admin1`
