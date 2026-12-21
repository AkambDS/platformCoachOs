# Change Log — 2026-12-18

Scheduling work after the 2026-11-22 log. **Not deployed yet. Not committed yet.** No database
changes (no migrations).

| Part | Change | Reaches prod users? |
|---|---|---|
| **A** | No session emails once a session's start time has passed (confirmation, reminder, reschedule, cancellation, Superadmin Resend) | Yes |
| **B** | Superadmin → Workspaces → Email Diagnostics: last 3 months (30 / 90 / 180 days), red count only flags real misses | Yes (platform admin only) |
| **C** | "Past sessions to update" prompt on Dashboard and Activities, with a review list and bulk Mark completed / Mark missed | Yes |
| **D** | New-session forms: a past date defaults to **Completed** with no email; back-dated series repeats saved as Completed | Yes |
| **E** | Scheduling v2 UI preview (B1–B5) on sample data, behind the build switch `VITE_SCHEDULING_V2` | **No** — switch is off in prod builds |

Why A–D: in prod (LMT), Kendra Hoefs's sessions were entered on 2026-11-10 for dates that had
already passed. Diagnostics showed them as "NOT SENT" with a red count of 50, and they stayed
"Scheduled" forever, skewing reports and looking like upcoming work.

---

# Part A — No session emails after the session has started

## What was wrong
Nothing stopped a confirmation, reminder, reschedule or cancellation email being sent for a
session whose date had already passed, e.g. when a coach logs past sessions, back-dates a weekly
series, or support presses **Resend** in Superadmin.

## Change
- `backend/tasks/email.py`: new `_session_already_started(activity, kind)`. If `start_at <= now`
  it logs "Skipping … email … session start … is in the past" and the task returns. Nothing is
  sent, so nothing is written to `EmailLog`.
  Called in `send_activity_confirmation_email`, `send_activity_reminder_email`,
  `send_activity_reschedule_email` and `send_activity_cancellation_email`, after the existing
  "client has no email" check.
- `backend/apps/superadmin/views.py` → `workspace_resend_email`: returns **400** for a past
  session: "This session has already taken place — session emails aren't sent after the start
  time."

---

# Part B — Email Diagnostics: last 3 months, honest red count

## Change
- **Backend** (`workspace_email_diagnostics`):
  - `?days=` (default **90**, clamped 1–365; anything invalid → 90). Sessions with
    `start_at >= now - days`, newest first, capped at 500 rows. Response adds `days`, `since`, `truncated`.
  - Each row adds `is_past`, `entered_after_start`, `is_series_repeat` and `needs_attention`.
    `needs_attention` is true only when **all** of these hold:
    - the client has an email;
    - the session isn't cancelled;
    - no confirmation was recorded;
    - the session was created **before** it started;
    - it isn't a series repeat. Repeats are covered by the first session's confirmation.
- **Frontend** (`pages/superadmin/AdminWorkspace.tsx`, `api/client.ts`):
  - a 30 / 90 / 180-day selector, and the header "N sessions scheduled in the last 3 months or
    upcoming…", plus a note when the list is cut off;
  - the red count uses `needs_attention`: "need a look: a confirmation was due but none was recorded";
  - the Confirmation cell explains the expected gaps: "Not needed · entered after session" or
    "Covered by first in series";
  - past rows show "Session over · no emails" instead of **Resend**; a refused Resend shows the
    server's message.

---

# Part C — "Past sessions to update" prompt

## What was wrong
Past sessions nobody marked Completed or Missed stay **Scheduled**, so reports undercount attended
sessions and the calendar looks like it has open work.

## Change
- **Backend** (`apps/activities/views.py`, `ActivityViewSet`):
  - `GET /api/activities/needs-update/` returns `{count, results}`: sessions with status
    `scheduled` and `start_at < now`, newest first, results capped at 200.
  - `POST /api/activities/bulk-status/` takes `{"ids": [...], "status": "completed"|"missed"}`:
    - it only changes the caller's own past `scheduled` sessions; other ids are skipped and the
      response is `{updated}`;
    - 1–200 ids; any other status → 400;
    - each change is recorded in the session's edit history; no email is sent and no calendar sync runs;
    - it needs **Activities → Edit**, like the other status changes.
  - Both use `get_queryset()`, so a coach only sees and changes their own sessions and the owner
    sees the whole workspace. Sessions with a pending client move request (`rescheduled`) are left
    to their own flow.
- **Frontend**: new `components/PastSessionsPrompt.tsx`, placed at the top of **Dashboard** and
  **Activities**:
  - amber bar: "**N past sessions are still marked Scheduled.** Mark them Completed or Missed so
    your reports stay accurate. [Review]". It is hidden when there are none, for view-only users,
    and in the demo workspace.
  - **Review** opens a list (When / Client / Session, plus Coach for the owner) with every row
    ticked. Untick any, then click **Mark completed** or **Mark missed**. The footer says "no email
    is sent to clients". Calendar, Activities and the client page refresh afterwards.

---

# Part D — Entering a session with a past date

## Change
- **All three new-session forms**: Calendar → + Activity (`Calendar.tsx`), Activities → Schedule
  (`Activities.tsx`) and client page → + Schedule Session (`ClientDetail.tsx`):
  - once the chosen start has passed, the confirmation-email box is replaced by the new
    `components/PastSessionNote.tsx`: "**This date has already passed.** Save it as
    [Completed ▾ / Missed / Scheduled]". It also says that no confirmation or reminder email is sent;
  - the session is saved with the chosen status and `send_confirmation: false`;
  - editing an existing session is unchanged.
- **Backend** (`apps/activities/serializers.py`):
  - creating a session as Completed or Missed with a **future** start → 400: "A session can only
    be saved as Completed or Missed if its start time has passed."
  - `_generate_series`: if the first session is saved Completed, repeats whose start has passed
    are also Completed, and later repeats stay Scheduled. Before this change every repeat was
    Scheduled.

## Known gap (not fixed here)
A series that starts in the past and continues into the future sends **no confirmation** for its
upcoming repeats, because confirmations go only with the first session. The upcoming repeats do
still get 24 h reminders. Same root cause as "repeats aren't confirmed or put on Google Calendar";
the fix is one recurring calendar invite per series, which is separate work.

---

# Part E — Scheduling v2 UI preview (B1–B5), switch-gated

Full detail, including behaviour, files and the 11-step click test, is in
**`design_coach_availability_v2.md` §14**. In short:

- **Build switch** `VITE_SCHEDULING_V2` (`frontend/src/constants/features.ts`):
  - **ON** only when it is exactly `"true"`, which is set only in `docker-compose.yml` for local dev;
  - `docker-compose.prod.yml` and `Dockerfile.prod` never set it, so **a prod build looks exactly
    like today**.
- **When ON:**
  - the sidebar reads Sessions › Schedule, and `/calendar` redirects to `/schedule`;
  - the Schedule page has Calendar / Availability / Invitations tabs, an Invite clients button,
    and side panels for Needs your OK, Open invitations and Your calendars;
  - Settings has a new **Scheduling** tab with session types;
  - Team → Permissions shows a greyed **Scheduling** preview row;
  - the client page gets an **Availability** tab (Standard or "Only times you choose", with a view
    of what the client sees), and the Clients list shows an "Own times" tag.
- **Sample data only, nothing saved.** Every new screen runs on in-page sample data and resets on reload.
- **New files**:
  - `frontend/src/pages/coach/schedule/*`: `ScheduleTabs`, `previewStore`, `SchedulePanels`,
    `InviteClientsDialog`, `InvitationsPage`, `availabilityLogic`, `sampleData`,
    `AvailabilityPage`, `SessionTypesTab`, `ClientAvailabilityTab`;
  - `frontend/src/constants/features.ts`.
- **Changed, switch-gated**: `App.tsx`, `Sidebar.tsx`, `TopNav.tsx`, `useTour.ts`, `Calendar.tsx`,
  `Activities.tsx` ("Calendar view" path), `Settings.tsx`, `Team.tsx`, `ClientDetail.tsx`,
  `Clients.tsx`, `docker-compose.yml`.
- **Next**: click-test B1–B5, then the U4 customer review, then U2 (client booking page) and U3
  (emails), then the backend.

---

## Tests (local, 2026-12-18)
- **Diagnostics**: default 90 days; 30 filters; invalid → 90; 9999 → 365.
- **Rows that need a look**: only the series root that was due is flagged; repeats, past-entered
  and confirmed rows are not.
- **Email guard**: a past session produced **0** `EmailLog` rows across all 4 email tasks, and a
  future session still sends. Resend on a past session → 400.
- **`needs-update`**: future sessions are excluded.
- **`bulk-status`**:
  - updated 2 sessions, sent 0 emails, and recorded edit history; a bad status → 400;
  - a coach sees only their own sessions;
  - marking the owner's session → `updated: 0`; marking their own works;
  - a view-only coach → 403.
- **Creating sessions**: a future session saved as Completed → 400. A weekly series starting 21
  days ago, saved Completed, gave past repeats Completed and future ones Scheduled, with 0 emails.
- **Tenant isolation**: `docker compose exec api pytest test_tenant_isolation.py -q` → **21 passed**.
- **Frontend**: `npx tsc --noEmit` clean; the dev server serves every changed file.
- **Not click-tested in a browser.** Run the checks below locally before deploying.

## Local click-test (http://localhost:5173)
1. **Dashboard**: with past Scheduled sessions, the amber bar shows. Click **Review**, then
   **Mark completed**, and the bar goes away.
2. **Calendar → + Activity**: pick yesterday. The amber note replaces the email box. Save, and the
   session shows Completed.
3. Repeat step 2 from **Activities → Schedule** and from a client page's **+ Schedule Session**.
4. **Superadmin → Workspaces → (workspace) → Email Diagnostics**: switch 30 / 90 / 180 days. Past
   rows show "Session over · no emails".
5. Scheduling preview: follow `design_coach_availability_v2.md` §14.5.

---

## Commit plan
Two commits, so the preview can be held back or reverted on its own:
1. **Parts A–D** (backend + frontend fixes). `Activities.tsx`, `Calendar.tsx` and `ClientDetail.tsx` also carry
   Part E lines, so those three files need splitting by hunk.
2. **Part E** (scheduling preview, switch-gated).

Design docs (`design_coach_availability_v2.md`, `design_auto_payment.md`, `email.md`) stay
uncommitted unless asked.

## Deploy
- Backend **and** frontend rebuild: `make deploy-plan`, then `make deploy-safe`. There are no
  migrations, so this change triggers no RDS snapshot prompt.
- The prod frontend build leaves `VITE_SCHEDULING_V2` unset, so Part E stays invisible.

## Post-deploy checks
1. `make health` → HEALTHY.
2. Superadmin → LMT → Email Diagnostics: the red 50 is gone. Kendra Hoefs's past rows read
   "Not needed · entered after session" or "Session over · no emails".
3. Log in as an LMT coach (or ask them): the "past sessions" bar appears on the Dashboard, and
   Review → Mark completed clears it.
4. The sidebar still shows **Schedule › Calendar**, which confirms the preview is off in prod.

## Rollback
`make rollback` restores the previous images. There are no schema changes, so no database step is needed.
