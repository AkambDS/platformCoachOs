// Feature switches read at build time (Vite). A switch is ON only when its env var is
// exactly "true" — so a production build that never sets it (Dockerfile.prod passes only
// VITE_API_BASE_URL) always ships with the feature OFF.

/** Scheduling v2 (design_coach_availability_v2.md): Schedule page with Calendar /
 *  Availability / Invitations tabs. UI-only preview on sample data until the backend lands. */
export const SCHEDULING_V2 = import.meta.env.VITE_SCHEDULING_V2 === 'true'

/** Where the sidebar / top nav / tour send people for the calendar. */
export const SCHEDULE_PATH = SCHEDULING_V2 ? '/schedule' : '/calendar'
