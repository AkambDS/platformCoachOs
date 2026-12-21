// Shared SAMPLE state for the Scheduling v2 preview (VITE_SCHEDULING_V2), so the Calendar
// side panels, the Invite dialog and the Invitations tab show the same invitations /
// requests / calendars while you click around. In memory only: a reload resets it, and
// nothing here sends email or calls the backend. Replaced by API queries in the backend phase.
import { create } from 'zustand'
import { addDays, iso, type OpenTimes } from './availabilityLogic'

export type RecipientStatus = 'sent' | 'opened' | 'booked' | 'expired' | 'cancelled'
export type Recipient = {
  clientId: string; name: string; email: string; status: RecipientStatus
  bookedAt?: string; openedAt?: string; remindedAt?: string; ownTimes?: boolean
}
export type Invitation = {
  id: string; sessionType: string; sentAt: string; expiresAt: string
  timesSource: 'availability' | 'picked'; pickedTimes?: string[]
  message: string; reminderDays: number | null; cancelled?: boolean; recipients: Recipient[]
}
export type PendingRequest = {
  id: string; kind: 'move' | 'booking'; clientName: string; sessionType: string
  currentTime?: string; requestedTime: string; note?: string; via?: string; holdUntil: string
}
export type CalendarConn = {
  id: string; kind: 'google' | 'link'; name: string; detail: string
  hideBusy: boolean; addSessions: boolean; failing: boolean; lastSync: string
}

const d = (n: number) => iso(addDays(new Date(), n))
const fmt = (n: number, time: string) =>
  `${addDays(new Date(), n).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}, ${time}`

const SAMPLE_INVITATIONS: Invitation[] = [
  {
    id: 'inv-1', sessionType: 'One-on-One Coaching', sentAt: d(-1), expiresAt: d(13),
    timesSource: 'availability', message: 'Hi {first name}, please pick a time for our next session.', reminderDays: 3,
    recipients: [
      { clientId: 's1', name: 'Laura Treonze', email: 'laura@example.com', status: 'booked', bookedAt: fmt(4, '9:00 am'), ownTimes: true },
      { clientId: 's2', name: 'Sarah Chen', email: 'sarah@example.com', status: 'booked', bookedAt: fmt(8, '9:00 am') },
      { clientId: 's3', name: 'Raj Patel', email: 'raj@example.com', status: 'opened', openedAt: d(0) },
      { clientId: 's4', name: 'Mia Lopez', email: 'mia@example.com', status: 'sent' },
    ],
  },
  {
    id: 'inv-0', sessionType: 'Discovery Call', sentAt: d(-14), expiresAt: d(-7),
    timesSource: 'availability', message: '', reminderDays: null,
    recipients: [
      { clientId: 's5', name: 'Tom Reed', email: 'tom@example.com', status: 'booked', bookedAt: fmt(-9, '3:00 pm') },
      { clientId: 's6', name: 'Ana Diaz', email: 'ana@example.com', status: 'expired' },
    ],
  },
]

const SAMPLE_REQUESTS: PendingRequest[] = [
  { id: 'rq-1', kind: 'move', clientName: 'Raj Patel', sessionType: 'One-on-One Coaching',
    currentTime: fmt(3, '10:00 am'), requestedTime: fmt(4, '11:00 am'),
    note: 'Work trip moved — can we do Friday?', holdUntil: fmt(2, '9:40 am') },
  { id: 'rq-2', kind: 'booking', clientName: 'Mia Lopez', sessionType: 'Discovery Call',
    requestedTime: fmt(6, '4:00 pm'), via: 'Portal', holdUntil: fmt(2, '2:05 pm') },
]

const SAMPLE_CALENDARS: CalendarConn[] = [
  { id: 'cal-g', kind: 'google', name: 'Google', detail: 'your Google account', hideBusy: true, addSessions: true, failing: false, lastSync: '2 min ago' },
  { id: 'cal-1', kind: 'link', name: 'Work Outlook', detail: 'calendar link (read-only)', hideBusy: true, addSessions: false, failing: false, lastSync: '9 min ago' },
]

/** Per-client scheduling settings (client page → Availability tab, design §5.5). */
export type ClientSched = {
  mode: 'standard' | 'own'; own: OpenTimes
  portalBook: boolean; selfMove: boolean; tz?: string
}
export const DEFAULT_CLIENT_SCHED: ClientSched = { mode: 'standard', own: {}, portalBook: true, selfMove: true }

type State = {
  invitations: Invitation[]; requests: PendingRequest[]; calendars: CalendarConn[]
  clientSched: Record<string, ClientSched>
  setClientSched: (clientId: string, fn: (c: ClientSched) => ClientSched) => void
  addInvitation: (i: Invitation) => void
  updateInvitation: (id: string, fn: (i: Invitation) => Invitation) => void
  resolveRequest: (id: string) => void
  setCalendars: (fn: (c: CalendarConn[]) => CalendarConn[]) => void
}

export const usePreviewStore = create<State>(set => ({
  invitations: SAMPLE_INVITATIONS,
  requests: SAMPLE_REQUESTS,
  calendars: SAMPLE_CALENDARS,
  clientSched: {},
  setClientSched: (id, fn) => set(s => ({ clientSched: { ...s.clientSched, [id]: fn(s.clientSched[id] || DEFAULT_CLIENT_SCHED) } })),
  addInvitation: i => set(s => ({ invitations: [i, ...s.invitations] })),
  updateInvitation: (id, fn) => set(s => ({ invitations: s.invitations.map(i => i.id === id ? fn(i) : i) })),
  resolveRequest: id => set(s => ({ requests: s.requests.filter(r => r.id !== id) })),
  setCalendars: fn => set(s => ({ calendars: fn(s.calendars) })),
}))

/** An invitation is "open" while not cancelled and not past its expiry. */
export const isOpenInvitation = (i: Invitation) => !i.cancelled && i.expiresAt >= iso(new Date())
export const waitingCount = (i: Invitation) => i.recipients.filter(r => r.status === 'sent' || r.status === 'opened').length
export const bookedCount = (i: Invitation) => i.recipients.filter(r => r.status === 'booked').length

/** Sample "next open times" offered in a decline email (§5.9a). */
export const SAMPLE_NEXT_TIMES = [fmt(5, '9:00 am'), fmt(6, '9:30 am'), fmt(7, '4:00 pm')]
