// Feature switches read at build time (Vite). A switch is ON only when its env var is
// exactly "true". Local: docker-compose.yml. Prod: the frontend build args in
// docker-compose.prod.yml (passed through frontend/Dockerfile.prod). A build that doesn't
// set it ships with the feature OFF.

/** Scheduling v2 (design_coach_availability_v2.md): Schedule page with Calendar /
 *  Availability / Invitations tabs. UI-only preview on sample data until the backend lands. */
export const SCHEDULING_V2 = import.meta.env.VITE_SCHEDULING_V2 === 'true'

/** Where the sidebar / top nav / tour send people for the calendar. */
export const SCHEDULE_PATH = SCHEDULING_V2 ? '/schedule' : '/calendar'
