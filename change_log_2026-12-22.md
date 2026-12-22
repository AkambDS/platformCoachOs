# Change Log — 2026-12-22

**Scheduling v2 preview switched ON in prod**, so it can be demoed on the live site. This is a frontend
build setting only: no backend change, no database change.

| Part | Change | Reaches prod users? |
|---|---|---|
| **A** | Prod frontend build sets `VITE_SCHEDULING_V2=true` | **Yes, every user, every workspace** |

## Decision
Requested 2026-12-22: show the preview to **everyone in prod** for demos. The backend comes next,
after the demo. Before deciding, the other options were offered: only chosen workspaces, or the
platform admin only.

## What users see once it's deployed
This is the same as the local preview. Full detail is in `design_coach_availability_v2.md` §14 and
`change_log_2026-12-18.md` Part E.
- The sidebar shows **Sessions › Schedule** instead of Calendar, and `/calendar` redirects to `/schedule`.
- The Schedule page has **Calendar / Availability / Invitations** tabs, an **Invite clients**
  button, and side panels (Needs your OK, Open invitations, Your calendars).
- Settings has a **Scheduling** tab (session types). Team → Permissions has a greyed
  **Scheduling** row.
- The client page has an **Availability** tab, and the Clients list shows an "Own times" tag.
- The existing calendar, sessions, reminders and emails work exactly as before. The real calendar
  is still the Calendar tab of the Schedule page.

## ⚠ Known limits while the backend isn't built
- Every new screen runs on **sample data**: made-up clients, invitations and availability.
  **Nothing is saved.** It all resets on reload, and no emails or invitations are sent.
- LMT's coaches will see this too. **Tell Laura before deploying** that the Schedule screens are
  a preview, so nobody enters real availability expecting it to stick.

## Change
- `frontend/Dockerfile.prod`: new `ARG VITE_SCHEDULING_V2`, passed to the build as an env var.
  Without it the switch stays off.
- `docker-compose.prod.yml` → frontend build args: `VITE_SCHEDULING_V2: "true"`, with a comment
  on how to turn it off.
- `frontend/src/constants/features.ts`: the comment now says where the switch is set.

## Tests (local, 2026-12-22)
I built the real prod image (`frontend/Dockerfile.prod`) twice:
- **with** `VITE_SCHEDULING_V2=true`: the bundle has 5 references to the `/schedule` route;
- **without** it: **0**. So the switch takes effect, and a build without it stays as it was.
- `docker compose -f docker-compose.prod.yml config` shows the new build arg.

The prod build hasn't been click-tested in a browser. The screens are the same code that was
click-tested locally with the switch on.

## Deploy
Frontend only:
```
make deploy-plan       # should list frontend/… + docker-compose.prod.yml, no migrations
make deploy-safe
```
`docker-compose.prod.yml` changed, so deploy-safe also runs `docker compose up -d`. Only the
frontend is rebuilt.

## Post-deploy checks
1. `make health` → HEALTHY.
2. Hard-refresh (Cmd+Shift+R). The sidebar shows **Schedule**, and the Schedule page opens with its
   three tabs.
3. Open the Calendar tab of Schedule and make sure real sessions are still listed.

## Turn it off again
Set `VITE_SCHEDULING_V2: "false"` in `docker-compose.prod.yml` (or delete the line), push, then
`make deploy-safe`. The frontend is rebuilt without the preview, and no data is affected.
