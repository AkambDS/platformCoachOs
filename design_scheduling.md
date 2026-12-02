# Design — Scheduling Module (booking, availability, rescheduling, connected calendars)

**Status:** draft for review. Nothing built. **Date:** 2026-11-22.
**Replaces the scope of:** `design_coach_availability.md` (v2: per-client availability for
reschedules only). v2's rules, picker page and permission are **reused** here (noted where);
its "no Google Calendar" and "no new bookings" decisions are **reversed** at the owner's request.
**Related:** `calendar.md` (existing session, reschedule and confirm flows).

**Why now:** a live customer coaches with **Calendly** today. To move them into CoachOS we must
offer what they use in Calendly, and then do better where Calendly is weak for coaches.

---

## 0. Summary

One scheduling module with five parts:

| Part | What it does | Calendly equivalent |
|---|---|---|
| **Session types** | "One-on-One Coaching, 50 min, Zoom": length, location, notice, booking and reschedule rules | Event types |
| **Availability** (date by date, 3 months) | **Standard availability** the coach offers to all their clients, plus **client-specific availability** for selected clients, which they see *instead* | Weekly hours + date-specific hours |
| **Connected calendars** (Google + up to 2 more) | Busy times on the coach's other calendars are hidden from clients. The coach can **override** a conflict | Calendar connections for conflict checking |
| **Booking**, 3 ways | Coach books directly (exists) · **invite one or many clients** to pick a time · client books from the **portal** | Share link / single-use links |
| **Rescheduling and cancelling** | Client moves a session **instantly** inside the policy window, or sends a **request** the coach approves outside it; coach can propose a new time | Reschedule/cancel links |

**Better than Calendly for coaches:** clients never type their name or email; every booking lands
in the client's CRM record with notes, goals and invoices; per-client availability for VIP or
special clients; a choice of instant booking **or** coach approval; reschedule and late-cancel
policies; and session **packages** (Phase 2) instead of Calendly's "#1–#6" event-type workaround.

**Decisions needed before building:** §17.

---

## 1. Who uses it and what they need

| Person | Needs |
|---|---|
| **Coach / workspace owner** | Offer times 3 months ahead without retyping them per client; show special times to some clients; never be double-booked against their other calendars; see who has and hasn't booked |
| **Assistant** | Manage availability and bookings for the coach (Team permission) |
| **Client** | Pick a time from a clear calendar in their own time zone; move or cancel without emailing back and forth; get invites and reminders |
| **CoachOS (platform)** | Must scale to many workspaces and coaches; strict workspace isolation; no double bookings, even with simultaneous clicks |

---

## 2. What Calendly offers (the bar to meet)

Based on Calendly's publicly documented features as of 2026. Plan limits change, so
**check current plans on calendly.com before quoting them to a customer.**

### 2.1 Scheduling
| Feature | How Calendly does it |
|---|---|
| Event types | One-on-one, group, collective (several hosts), round robin. Each has a name, length, location, questions and rules. Can be **secret** (link only) |
| Availability | A **schedule** = weekly hours + **date-specific hours** (overrides for chosen dates, several ranges per day). Several named schedules; each event type picks one, or a custom one |
| Booking window | "Invitees can schedule **N days** into the future", or a fixed date range, or indefinitely. **Minimum notice** (e.g. 4 hours) |
| Slots | Start-time increments, **buffers** before/after, **daily limit** on bookings |
| Calendars | Connect Google, Outlook/Office 365, Exchange, iCloud. **Conflicts are checked across several connected calendars** (more on paid plans); new bookings are added to one chosen calendar |
| Booking page | Month calendar → pick a day → pick a time → form (**name, email**, custom questions, add guests) → "**You are scheduled!**" page + calendar invite |
| Time zones | Detects the invitee's time zone; invitee can change it |
| Meeting links | Zoom, Google Meet, Teams links generated automatically |
| One-off sharing | **Single-use links**, **one-off meetings** (host picks specific times for one invitee), **meeting polls** |
| Notifications | Confirmation emails; **workflows** for reminders and follow-ups (email, SMS on higher plans) |
| Payments | Stripe / PayPal at booking |
| Other | Routing forms, embedding on websites, analytics, contacts, AI assistant ("Callie", beta in the customer's screenshot) |

### 2.2 Rescheduling and cancelling
- Every confirmation email has **Reschedule** and **Cancel** links.
- Reschedule: the invitee picks a new time from the same event type's availability; the move is
  **instant** (no host approval). The old booking is replaced.
- Cancel: the invitee can give a reason; the host is notified; the time reopens.
- The host can cancel from their dashboard, with a message.

### 2.3 What the customer actually uses (from their screenshots)
- Event types **"One-on-One Coaching #1 … #6"**, 50 min, Zoom. **Six copies of one event type is
  a workaround for a 6-session package**, which Calendly doesn't support natively.
- **Custom schedule** with only **date-specific hours** (weekly hours all "Unavailable"):
  e.g. Mon Dec 14 9–10 am and 11 am–12 pm, Wed Dec 16 4–5 pm, Fri Dec 18 9–10 am and 11 am–12 pm.
  **This is the date-by-date model CoachOS is choosing.**
- "Invitees can schedule **60 days** into the future with at least **4 hours** notice";
  another event uses a fixed date range (Sep 6 – Sep 12).
- Clients type their own name and email; the screenshot shows the email typed with a typo
  ("LauraTReonze@gmail"). In CoachOS, personal links remove this.

### 2.4 Where Calendly is weak for coaches
| Gap | Effect on a coach |
|---|---|
| No client record | Bookings aren't linked to notes, goals, invoices or history |
| No packages / session credits | Workarounds like "#1–#6" event types; nothing counts sessions used |
| No per-client availability | Special times for one client need a separate secret event type |
| No approve-before-confirm | Every booking is final; the coach can't vet a time first |
| Booker types their details | Typos, duplicates, the wrong person booking |
| Reschedules are unlimited | No policy such as "only up to 24 hours before" |
| Separate tool | The coach pays for and maintains a second system |

---

## 3. Other coaching and booking platforms

What each is known for, from public product information (high level; verify before
customer-facing use). The point is which ideas are worth borrowing.

| Platform | Known for | Idea for CoachOS |
|---|---|---|
| **Acuity Scheduling** (Squarespace) | Appointment types, **packages / memberships**, intake forms, limits on how close to the appointment a client can reschedule or cancel, two-way calendar sync | Reschedule/cancel **cut-off window**; packages |
| **Paperbell** | Coaching **packages sold with contract + payment**; client books sessions **inside** the package; client portal | Package → bookings count down; book after paying |
| **Practice (practice.do)** | Client portal, programs, scheduling tied to client records | Booking from the portal, in the client's own space |
| **CoachAccountable** | Appointments + session series tied to engagements, reminders, client accountability | Sessions linked to the coaching engagement and history |
| **SimplePractice** (therapy) | Clients send **appointment requests** from a portal; the practitioner accepts | **Approval mode** as an option |
| **HoneyBook / Bonsai** | Scheduler inside a business tool (invoices, contracts) | One system for booking + billing (CoachOS already has invoicing) |

**Common pattern among coaching tools (vs Calendly):** booking lives next to the client record,
packages and payments drive how many sessions can be booked, and there are policies for late
cancels and no-shows. CoachOS already has the CRM, invoices (and auto-pay design), portal and
session emails, so it can offer all of this in one place.

---

## 4. What CoachOS has today (code baseline)

| Piece | Where | State |
|---|---|---|
| Sessions | `apps/activities/models.py` → `Activity` (types incl. session; statuses scheduled / rescheduled / completed / missed / cancelled / late) | ✅ Built |
| **No double booking** | `ExclusionConstraint activity_no_overlapping_coach_bookings` (Postgres refuses overlapping active sessions for one coach) | ✅ Built. The safety net under every booking path |
| Coach books a session | Calendar tab → "+ New session" (one client, fixed time), Zoom button, confirmation email with Confirm / Reschedule / Cancel links | ✅ Built |
| Reschedule request + coach confirm/decline | `session/reschedule/<token>/`, `requested_start_at`, `confirm_reschedule` / `decline_reschedule` | ✅ Built |
| Availability | `CoachAvailabilityRule` (weekly, per client, 30 days) + `availability.py` slot maths (15-min steps, coach-wide conflicts) | ⚠ Test data only; v2 plans to delete it |
| Google Calendar | Per-coach OAuth, scope **`calendar.events`** (create/update events, client as attendee); push channel for client RSVPs | ✅ Writes events. **Does not read busy times.** App in Google "Testing" → **connections expire every 7 days** |
| Reminders | Celery, every 15 min; `SESSION_REMINDER_HOURS` (24 h) email + SMS | ✅ Built |
| Time zones | `Workspace.workspace_timezone`, `User.user_timezone` | ✅ Fields exist |
| Portal | Sessions list, reschedule request | ✅ Built |

---

## 5. Proposed module: concepts

```
Coach ──┬── Session types (1+)             "One-on-One Coaching · 50 min · Zoom"
        ├── Standard availability          dates + times, next 3 months   ─┐
        ├── Client-specific availability   for selected clients only       ├─► what a client can pick
        ├── Connected calendars (0–3)      busy times hidden (override)   ─┘
        └── Sessions (Activity)            booked by coach, invitation, portal; moved; cancelled
```

### 5.1 Session types
A short list per workspace (start with one default: "Coaching session, 50 min").

| Setting | Default | Notes |
|---|---|---|
| Name, length, activity type, colour | "Coaching session", 50 min, Session | |
| Location | Zoom (created on booking) / phone / in person (address) / custom link | Reuses the Zoom button logic |
| Booking window | **3 months** (90 days) | Fixed, as decided. Can't go beyond the availability horizon |
| Minimum notice | 24 h (v2) | The customer uses 4 h in Calendly → **decision D3** |
| Buffer after | 0 min | Optional gap between sessions |
| After a client books | **Confirmed instantly** · or *I approve each booking* | Decision D1 |
| Client may reschedule instantly until | 24 h before | Inside the window → request instead (§8.5) |
| Client may cancel until | 24 h before | Later → "contact your coach" (Phase 2: counts as used) |

### 5.2 Availability: date by date, 3 months, two levels
- **Standard availability** (per coach): the dates and times the coach is open for **all** of
  their clients. Set once, in the Calendar tab.
- **Client-specific availability** (per client): for **selected** clients (VIP, different time
  zone, a special arrangement). If a client has any client-specific times, they see **only**
  those; otherwise they see the coach's standard availability. Set on the client page
  (the v2 "Coach Availability" tab).
- **Entering times** (same component in both places, from v2): pick one or more dates on a
  3-month calendar → add one or more time ranges → **Add**. No weekly rules.
- **Speed-up without weekly rules:** "**Repeat on the same weekday until [date]**" in the Add
  form. It **creates dated entries**, which can then be removed one by one. It's a typing shortcut,
  not a weekly rule (decision D2). It matters at scale: 3 months of Tuesday 6–7 pm is 13 dates.
- **Running out:** "Open until Feb 10" summary + a reminder email to the coach 2 weeks before
  their last open date (Phase 2).

### 5.3 Connected calendars (conflicts + override)
- **Google Calendar** (already connected per coach) + **up to 2 more** calendars per coach.
- Busy times from those calendars are **hidden from clients** automatically.
- The coach sees them on the availability calendar as grey "Busy (Google)" blocks, with **no
  titles** (privacy, and not stored).
- **Override:** on any availability entry that overlaps a busy time, the coach can choose **"Offer
  anyway"**. That entry then ignores connected-calendar conflicts (CoachOS sessions still block).
  Each connected calendar can also be set to **"Show only, don't block"**.
- Details in §9.

### 5.4 Booking: three ways in
1. **Coach books** (exists): Calendar → Schedule → *Book a session*.
2. **Invite to pick a time** (new): Calendar → Schedule → *Let clients pick a time* → select one
   or many clients → each gets a **personal link**.
3. **Client books from the portal** (new): "Book a session" in the client portal, from the same
   availability. It's on for clients with portal access; the coach can switch it off per client.

All three create the same `Activity`, so the confirmation email, calendar invite, Zoom,
Google sync, reminders, portal and reports keep working unchanged.

---

## 6. Flows and screens

### 6.1 Coach: Calendar tab

```
Calendar                            [Schedule ▾]  [Availability]  [Invitations (2)]
                                     ├ Book a session            (existing form)
                                     └ Let clients pick a time   (new, §6.3)
```

### 6.2 Coach: Availability (standard)

```
Availability — Sanvi                  Open until Feb 10 · 18 open dates · next: Tue Nov 24, 6 pm
Connected: ● Google (sanvi@…)  ● Work Outlook (ICS)   [Manage calendars]

┌ ADD TIMES ─────────────────────────────────────────────────────────────────────────┐
│ Dates [Mon Dec 14 ✕] [Fri Dec 18 ✕]   [ 9:00 am ▾]–[10:00 am ▾] ✕                   │
│                                       [11:00 am ▾]–[12:00 pm ▾] ✕   [+ time]        │
│ ☐ Repeat on the same weekday until [Feb 10 ▾]                    [+ Add to 2 dates] │
│ ⚠ Fri Dec 18 11:00–11:30 am is busy in Google. That half hour won't be offered.    │
│   [Offer anyway]                                                                    │
└─────────────────────────────────────────────────────────────────────────────────────┘
┌ NEXT 3 MONTHS ───────────────────────────────────────────────── [‹] [›] ───────────┐
│      December 2026                  January 2027                 February 2027      │
│  14 ▢9–10a ▢11a–12p ● 9:00 Laura    …                                               │
│  16 ▢4–5p  ▒ Busy (Google) 4:30–5                                                   │
│ ▢ open  ● CoachOS session  ○ pending request  ▒ busy on a connected calendar        │
└─────────────────────────────────────────────────────────────────────────────────────┘
UPCOMING:  Mon Dec 14  9:00–10:00 am · 11:00 am–12:00 pm                      ✕ ✕
           Fri Dec 18  11:00 am–12:00 pm   ⚠ partly busy (Google) · Offer anyway ✕
```

### 6.3 Coach: invite clients to pick a time

```
Step 1  Session type   [One-on-One Coaching · 50 min · Zoom ▾]   (or a new one)
Step 2  Times          (•) Use my availability (18 open dates)
                       ( ) Only these times for this invitation → date/time picker as §6.2
Step 3  Clients        Search…  Filter [Status ▾] [Tag ▾] [☑ No upcoming session]
                       ☑ Laura Treonze  ☑ Sarah Chen  ☑ Raj Patel
                       ⓘ Raj has client-specific availability; he'll see those times.
        Message        [Please pick a time for our next session.]
        Expires        [in 14 days ▾]                       [Preview]  [Send to 3 clients]
```

- **"Only these times"** adds the times as **client-specific availability** for each invited
  client, tagged with the invitation. Cancelling the invitation removes the unbooked ones (D6).
- One session per client per invitation (Phase 2: "up to N" for packages).

### 6.4 Client: booking page (personal link or portal)

```
┌───────────────────────┬────────────────────────────────────┬──────────────────────┐
│ [logo] Sanvi B.       │  Select a Date & Time              │  Monday, Dec 14      │
│ One-on-One Coaching   │   ‹   December 2026   ›            │  2 times             │
│ ⏱ 50 min · Zoom       │  … 14 (15) 16 … 18 …               │  [ 9:00 am ]         │
│ Booking for:          │  open dates highlighted            │  [ 11:00 am | Book ] │
│ Laura Treonze         │  🌐 Eastern Time (auto) ▾          │                      │
└───────────────────────┴────────────────────────────────────┴──────────────────────┘
→ "Book Mon Dec 14, 11:00–11:50 am (Eastern)?"  Anything to prepare? [________]  [Book]
→ ✓ You're scheduled!  [Add to Google] [Add to Outlook] [Download .ics]
  (approval mode: "Request sent. Sanvi will confirm shortly.")
```

- **No name or email fields**: the link is personal; the portal knows the client.
- Same layout as the v2 reschedule page (v2 §5.3), with a "book" mode.

### 6.5 Rescheduling
| Who | How | Result |
|---|---|---|
| Client, **before** the cut-off (e.g. > 24 h ahead) | Email link or portal → same picker → pick a time | **Moved instantly**; old time freed; both notified |
| Client, **inside** the cut-off | Same picker | Becomes a **request**; the current session stays booked until the coach confirms or declines (existing flow) |
| Client, no open times | "Tell Sanvi when you're free" box (v2 §2.2) | Request with note (existing) |
| Coach | Session → **Reschedule** → pick a new time directly, *or* **Ask client to pick** (sends the picker link) | Direct: moved + client emailed. Ask: like an invitation for one session |

### 6.6 Cancelling
- Client cancels via the link or portal **before** the cut-off → cancelled, the time reopens,
  and the coach is emailed. **Inside** the cut-off → "Please contact Sanvi to cancel" (Phase 2:
  allowed, but marked "late cancel"; with packages it counts as used).
- Coach cancels (exists) with an optional message, and can offer "pick a new time" in the same email.

### 6.7 Tracking: Calendar → Invitations

```
One-on-One Coaching · sent Nov 22 to 3 · Booked 1 · Waiting 2 · expires Dec 6  [Remind 2] [Cancel]
  ✓ Laura Treonze — Mon Dec 14, 9:00 am   ⏳ Sarah Chen (opened link)   ⏳ Raj Patel (not opened)
```

The client page shows their sessions, any open invitation and which availability they see
("Standard" / "Client-specific: 6 dates until Jan 30").

---

## 7. Comparison: CoachOS design vs Calendly

| | Calendly | CoachOS (this design) |
|---|---|---|
| Availability model | Weekly hours + date overrides | **Date by date**, 3 months, with a repeat shortcut that writes dates |
| Per-client times | Workaround (secret event types) | **Built in**: client-specific availability |
| Send to many | One public link | **Personal link per client**, tracked (opened / booked) |
| Booker details | Typed by booker | **None to type**, linked to the CRM record |
| Calendar conflicts | Several calendars | Google + up to 2 more, **override per time** |
| Booking confirmation | Always instant | Instant **or** coach approval, per session type |
| Reschedule | Instant, any time | Instant before the cut-off, **request** after |
| Packages | Not native ("#1–#6") | Phase 2: package with session count, linked to invoice/auto-pay |
| Client portal | No | Yes: book, move, cancel, history |
| Payments at booking | Stripe/PayPal | Phase 3 (invoice/auto-pay already exist) |
| Group / round robin / routing / polls | Yes | Later (Phase 3), not needed by the current customer |

---

## 8. Rules engine (which times a client is offered)

### 8.1 Times offered on a date
```
offered(client, date):
    blocks = client-specific blocks for (client, date) if the client has ANY client-specific
             blocks in the horizon, else the coach's standard blocks for date
    return blocks
```
(Invitations with "only these times" are client-specific blocks tagged with the invitation.)

### 8.2 Busy times (removed from what's offered)
| Source | Blocks? |
|---|---|
| CoachOS sessions for this coach, **any client**, status scheduled/rescheduled (except the one being moved) | Always |
| Pending reschedule requests and pending approval-mode bookings (any client), while open | Always |
| Connected-calendar busy times | Yes, unless the calendar is "show only" **or** the block is "Offer anyway" |
| Buffer after sessions | Session type setting |
| Before now + minimum notice; after today + 90 days | Always |

### 8.3 Start times
15-minute steps inside each open block (existing `SLOT_STEP_MINUTES`); a start is offered only if
the whole session length fits and touches no busy time. Computed per month **on request**, never
stored.

### 8.4 Who gets a contested time
First come, first served. The booking is written in one transaction; the **existing Postgres
exclusion constraint** rejects a second overlapping session for the same coach. The loser sees
"That time was just taken" with fresh times. Pending requests are written as holds that the
picker treats as busy.

### 8.5 Instant vs request
| Session type setting | Client books | Client reschedules before cut-off | After cut-off |
|---|---|---|---|
| Instant (default) | Confirmed | Moved instantly | Request → coach confirms |
| Approval | Pending → coach confirms (hold expires after 48 h) | Request | Request |

---

## 9. Connected calendars

### 9.1 Options
| Option | How | Pros | Cons |
|---|---|---|---|
| **A. Google (OAuth)** | Already connected per coach; read busy times | Two-way; events created there already | Needs read access added to the Google scope (re-consent). **The Google app must leave "Testing"** or the connection drops every 7 days and conflicts silently stop being checked |
| **B. Calendar link (ICS feed)** | Coach pastes the "secret iCal address" from Google, Outlook or iCloud | Works with **any** calendar; no OAuth, no Google verification; simplest | Read-only; refresh every 15 min, so a just-added event can slip through for a few minutes |
| C. Microsoft 365 / Outlook (OAuth) | Microsoft Graph | Live busy times for Outlook users | New integration and app registration. Later |

**Recommendation:** Google (A) for the calendar CoachOS writes to, plus **up to 2 calendar
links (B)** for any other calendars. That covers the "1–2 extra calendars" need without new OAuth
integrations. Microsoft OAuth comes later if customers ask.

**Google scope:** the current `calendar.events` scope is for writing events. Reading busy times
needs `freeBusy` access (`calendar.freebusy` or `calendar.readonly`). **Verify the exact minimum
scope in Google's documentation** before building. Adding a scope means each coach must
reconnect once, and Google's verification must cover it.

### 9.2 How it works
- A sync job every **15 min** (and on Google push notifications) stores **busy intervals only**
  (start, end, calendar) for the next 90 days. **No titles, attendees or descriptions are stored.**
- The ICS link is stored **encrypted** (it's a secret URL), like the Stripe keys (`FIELD_ENCRYPTION_KEY`).
- The booking-page check uses stored intervals (fast). When a client clicks **Book**, the Google
  busy times for that one slot are re-checked live (cheap, and closes the 15-minute gap for Google).
- **All-day events:** "Busy" all-day events block the day; "Free/transparent" events don't
  (respects the calendar's own setting).

### 9.3 Failure handling (same pattern as Stripe problems)
| Problem | What happens |
|---|---|
| Google disconnected or token expired | Coach sees a red banner "Google Calendar disconnected: conflicts aren't being checked" + one email a day; ErrorLog for platform admins. **Offered times stay open** (choice D7: keep offering vs pause) |
| ICS link fails 3 syncs in a row | Same banner/email for that calendar |
| Sync succeeds again | Banner clears |

---

## 10. Data model

```
SessionType(WorkspaceModel)
  name, duration_minutes, activity_type, color
  location_kind (zoom|phone|in_person|link), location_value
  min_notice_hours=24, buffer_after_minutes=0, booking_mode (instant|approval)
  reschedule_cutoff_hours=24, cancel_cutoff_hours=24, is_active, is_default

AvailabilityBlock(WorkspaceModel)               # replaces v2 CoachAvailabilityBlock
  coach FK User
  client FK Client NULL                         # NULL = standard; set = client-specific
  invitation FK BookingInvitation NULL          # "only these times" for one invitation
  date, start_time, end_time                    # coach's time zone (User.user_timezone)
  offer_despite_calendar bool=False             # the override
  created_by FK User
  index (workspace, coach, date), (workspace, client, date)

CalendarConnection(WorkspaceModel)
  coach FK User, kind (google|ics), label, ics_url_encrypted
  blocks bool=True                              # False = "show only"
  status (ok|failing), last_synced_at, last_error
  max 1 google + 2 ics per coach

ExternalBusy(WorkspaceModel)
  connection FK, start_at, end_at               # no titles
  index (workspace, connection, start_at)

BookingInvitation(WorkspaceModel)
  coach, session_type, message, expires_at, created_by, cancelled_at
BookingInvitationRecipient(WorkspaceModel)
  invitation, client, token_hash, sent_at, opened_at, reminded_at
  activity FK Activity NULL, status (sent|opened|booked|expired|cancelled)

Activity  (+ fields)
  session_type FK NULL, booked_via (coach|invitation|portal|reschedule)
  invitation_recipient FK NULL
  approval_expires_at NULL                      # approval-mode holds

Client  (+ field)   portal_self_booking bool=True
```

- **Removed:** `CoachAvailabilityRule` (weekly, test data only), as v2 decided.
- **Phase 2:** `SessionPackage(client, session_type, total, used, expires_at, invoice FK)`.
- **Tokens:** signed, client- and purpose-bound (book vs reschedule vs cancel), expiring, single
  use for booking. The same scheme as `apps/activities/tokens.py`.

---

## 11. API (main endpoints)

| Endpoint | Auth | Purpose |
|---|---|---|
| `GET/POST/PATCH /api/scheduling/session-types/` | Coach | Manage session types |
| `GET /api/scheduling/availability/?coach=&client=&month=` | Coach | Blocks + CoachOS busy + external busy (no titles) + summary |
| `POST /api/scheduling/availability/` | Coach | `{dates[], ranges[], repeat_until?, client?, offer_despite_calendar?}` → blocks + overlaps |
| `PATCH/DELETE /api/scheduling/availability/<id>/` | Coach | Override toggle / remove |
| `GET/POST/DELETE /api/scheduling/calendars/` | Coach | Connected calendars (ICS link stored encrypted, never returned) |
| `POST /api/scheduling/invitations/` | Coach | `{session_type, client_ids[], times?, message, expires}` → emails |
| `POST /api/scheduling/invitations/<id>/remind|cancel/` | Coach | Remind waiting clients / cancel |
| `GET /book/<token>/slots/?month=` · `POST /book/<token>/` | Personal link | Client booking |
| `GET /api/portal/booking/slots/?month=` · `POST /api/portal/booking/` | Portal JWT | Portal booking |
| Existing reschedule/cancel token views + portal | Existing | Gain instant-move inside policy |

---

## 12. Emails and notifications

| Event | Client | Coach / owner |
|---|---|---|
| Invitation sent | **New** "Pick a time for {session}" + personal link + next 3 open dates as buttons | — |
| Invitation reminder (manual, or automatic after 3 days, D8) | **New** reminder | — |
| Booked (instant) | Existing confirmation + calendar invite + Zoom | **New** "{client} booked {date time}" |
| Booked (approval) | **New** "Request received" | **New** "{client} requests {time}: Confirm / Decline" |
| Moved instantly by client | Existing "rescheduled" email | **New** "{client} moved their session to …" |
| Reschedule request (inside cut-off) | Existing | Existing request email |
| Cancelled by client | **New** cancellation confirmation | **New** "{client} cancelled {date}" |
| Coach cancels / moves | Existing | — |
| Reminders | Existing 24 h (email + SMS) | Existing coach copy |
| Availability running out (Phase 2) | — | **New** "Your open times end on {date}" |
| Calendar connection failing | — | **New** banner + daily email |

All of these appear in **Settings → Emails** (wording editable) and **EmailLog**, like today's notices.

---

## 13. Permissions

The v2 **"Coach Availability"** Team permission is renamed **"Scheduling"** and covers availability,
invitations and connected calendars.

| Role | View | Edit (add times, invite) | Delete |
|---|---|---|---|
| Owner | ✓ | ✓ | ✓ |
| Coach | ✓ own | ✓ own | ✓ own |
| Assistant | ✓ | owner decides | owner decides |
| Limited | — | — | — |

- Coaches manage **their own** availability and calendars. The owner can manage any coach's.
- Connected calendars can only be added or removed by **that coach** (or the owner), because they
  expose the coach's busy times.
- Other clients' names on busy blocks: only the client's coach and the owner (v2 rule).

---

## 14. Scale, safety and reliability

| Concern | Design |
|---|---|
| Double booking | Postgres exclusion constraint (exists) + one transaction per booking; contested time → "just taken" |
| Fast pickers | Slots computed per month from indexed blocks + busy rows; cached in Redis per coach-month (`ws:{id}:coach:{id}:slots:{yyyy-mm}`), invalidated on any booking, block or busy change |
| External calendars | Background sync (Celery), busy intervals only; booking re-checks Google live for the chosen slot |
| Many workspaces/coaches | All queries workspace-scoped (PHASE2 rules); sync jobs batched per coach; per-coach rate limits to Google |
| Time zones and DST | Blocks entered in the coach's time zone, stored as local date+time, converted with `zoneinfo` per date (DST-safe); clients see their own zone |
| Public pages | Signed tokens, throttled; no client data beyond first name and the session; `<token>` never logged |
| Holds | Approval-mode and reschedule requests expire (48 h) so time isn't locked forever |
| Privacy | No external event titles stored; ICS URLs encrypted; client never sees why a time is missing |
| Errors | Same pattern as payments: ErrorLog (platform admin) + owner/coach banner + daily email |
| Demo workspace | Booking pages and calendar connections off (as other integrations) |
| Tests | Slot maths (DST, notice, buffer, overrides), race tests (two clients, one slot), tenant isolation, token misuse, ICS parsing |

---

## 15. Moving the customer off Calendly

1. Coach connects Google in CoachOS (once the Google app is verified). **Bookings still arriving
   from Calendly land on that Google calendar, so CoachOS sees them as busy**, and the two systems
   can run side by side with no double bookings.
2. Coach enters their date-by-date times (the same ones as their Calendly "date-specific hours").
3. Coach sends a CoachOS invitation to their clients instead of the Calendly link.
4. After the last Calendly booking, the coach turns off the Calendly event types.

No import needed. Existing future sessions are already on their calendar; the coach can add the
important ones to CoachOS with "Book a session".

---

## 16. Phases and TODO

### Phase 1: replace Calendly for the current customer
- [ ] **S1.1** Session types (model, Settings/Calendar UI, one default)
- [ ] **S1.2** `AvailabilityBlock` (standard + client-specific), delete `CoachAvailabilityRule`
- [ ] **S1.3** Availability screen in the Calendar tab (§6.2), reusing the v2 date/time component; repeat shortcut (D2)
- [ ] **S1.4** Client-specific availability on the client page (v2 tab, now "uses standard unless set")
- [ ] **S1.5** Slot engine (§8) with Redis cache + invalidation
- [ ] **S1.6** Booking page (personal link) + portal booking, instant/approval modes
- [ ] **S1.7** Invitations: create, send, remind, cancel, tracking list (§6.3, §6.7)
- [ ] **S1.8** Reschedule: instant before cut-off, request after; coach "Reschedule" / "Ask client to pick"
- [ ] **S1.9** Client cancel with cut-off
- [ ] **S1.10** Connected calendars: Google busy read (scope + reconnect) + up to 2 ICS links, sync job, override (§9)
- [ ] **S1.11** Calendar-failure banner + emails (§9.3)
- [ ] **S1.12** Emails (§12) in Settings → Emails
- [ ] **S1.13** "Scheduling" Team permission (§13)
- [ ] **S1.14** Tests: slot maths, DST, races, tenant isolation, tokens, ICS
- [ ] **S1.15** **Blocker outside code:** move the Google OAuth app out of "Testing" (verification for the Calendar scopes), or rely on ICS links until then

### Phase 2: better than Calendly
- [ ] **S2.1** Session packages (count down, expiry, linked to invoice / auto-pay)
- [ ] **S2.2** Late-cancel and no-show policy (counts against the package)
- [ ] **S2.3** "Availability running out" reminder; automatic invitation reminders
- [ ] **S2.4** Public booking link for new prospects (creates a Lead in the pipeline)
- [ ] **S2.5** Microsoft 365 / Outlook OAuth
- [ ] **S2.6** Daily booking limit per coach

### Phase 3: later
- [ ] **S3.1** Pay when booking (Stripe Checkout, per-workspace keys)
- [ ] **S3.2** Group sessions; several coaches (round robin / collective)
- [ ] **S3.3** Waitlist ("tell me if an earlier time opens")
- [ ] **S3.4** Intake questions per session type

---

## 17. Decisions needed

| # | Question | Recommendation |
|---|---|---|
| D1 | When a client books, is it confirmed instantly or does the coach approve? | **Instant by default** (as Calendly; the coach chose the times), with "approval" available per session type |
| D2 | Add "Repeat on the same weekday until…" (creates dated entries, not a weekly rule)? | **Yes**: 3 months by hand is a lot of clicking; entries stay date-by-date and individually removable |
| D3 | Minimum notice: 24 h (v2) or 4 h (what the customer uses in Calendly)? | **Per session type, default 24 h**; set the customer's to 4 h |
| D4 | Client-specific availability **replaces** standard (as designed) or **adds** to it? | **Replaces**: that's what "show selected availability to some clients" means |
| D5 | Connected calendars: Google + 2 ICS links now, Microsoft later? | **Yes** |
| D6 | Cancelling an invitation removes its "only these times" from unbooked clients? | **Yes** |
| D7 | If a connected calendar breaks, keep offering times (risk of clashes) or pause the booking page? | **Keep offering + alert the coach**; pausing would block every client because of one expired token |
| D8 | Automatic reminder to clients who haven't booked an invitation? | **Yes, once after 3 days** |
| D9 | Client self-booking in the portal: on for every portal client, or opt-in per client? | **On by default**, switchable per client |
| D10 | Reschedule/cancel cut-off: 24 h? | **24 h, per session type** |
