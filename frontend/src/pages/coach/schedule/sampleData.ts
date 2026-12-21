// SAMPLE DATA for the Scheduling v2 UI preview (VITE_SCHEDULING_V2). Nothing here is saved
// or sent anywhere — it is generated relative to today so the screens always look "live".
// When the backend lands, this file is replaced by API calls returning the same shapes.
import {
  addDays, iso, parseIso, weekday, type OpenTimes, type SessionItem, type BusyItem, type UsualWeek,
} from './availabilityLogic'

export type SampleCoach = { id: string; name: string }
export type CoachSchedule = {
  open: OpenTimes; sessions: SessionItem[]; busy: BusyItem[]; usualWeek: UsualWeek
}

export const SAMPLE_SESSION_RULES = '50 min · Zoom · notice 4 h · move / cancel until 24 h'
export const SAMPLE_OWN_TIMES_CLIENTS = ['Laura Treonze', 'Raj Patel', 'Mia Lopez']

/** Next date on/after `from` with the given Monday-first weekday. */
function nextWeekday(from: Date, wd: number) {
  let d = new Date(from)
  while (weekday(iso(d)) !== wd) d = addDays(d, 1)
  return d
}

function buildMine(): CoachSchedule {
  const today = new Date()
  const open: OpenTimes = {}
  // Tue 9–11 and Fri 9–10 + 4–5 for ~9 weeks; Wed 4–5 for the first 3 weeks.
  for (let w = 0; w < 9; w++) {
    const tue = iso(addDays(nextWeekday(today, 1), w * 7))
    const fri = iso(addDays(nextWeekday(today, 4), w * 7))
    open[tue] = { ranges: [{ start: '09:00', end: '11:00' }] }
    open[fri] = { ranges: [{ start: '09:00', end: '10:00' }, { start: '16:00', end: '17:00' }] }
    if (w < 3) open[iso(addDays(nextWeekday(today, 2), w * 7))] = { ranges: [{ start: '16:00', end: '17:00' }] }
  }
  const thu = iso(nextWeekday(addDays(today, 1), 3))
  open[thu] = { ranges: [{ start: '10:00', end: '11:00' }] }

  const mon = iso(nextWeekday(addDays(today, 1), 0))
  const fri0 = iso(nextWeekday(today, 4))
  const wed0 = iso(nextWeekday(today, 2))
  const nextMon = iso(addDays(parseIso(mon), 7))
  const sessions: SessionItem[] = [
    { date: mon,  start: '09:00', end: '09:50', clientName: 'Laura Treonze', kind: 'session' },
    { date: thu,  start: '10:00', end: '10:50', clientName: 'Raj Patel', kind: 'session' },
    { date: fri0, start: '09:00', end: '09:50', clientName: 'Sarah Chen', kind: 'session' },
    { date: nextMon, start: '11:00', end: '11:50', clientName: 'Raj Patel', kind: 'request' },
  ]
  const busy: BusyItem[] = [
    { date: fri0, start: '16:30', end: '17:00', calendar: 'Google' },
    { date: wed0, start: '16:30', end: '17:00', calendar: 'Work Outlook' },
    { date: iso(nextWeekday(today, 1)), start: '13:00', end: '15:00', calendar: 'Google' },
  ]
  const usualWeek: UsualWeek = {
    1: [{ start: '09:00', end: '11:00' }],
    4: [{ start: '09:00', end: '10:00' }, { start: '16:00', end: '17:00' }],
  }
  return { open, sessions, busy, usualWeek }
}

/** Second coach (owner view): no times yet, so the first-visit checklist shows. */
function buildEmpty(): CoachSchedule {
  return { open: {}, sessions: [], busy: [], usualWeek: {} }
}

export function sampleCoaches(me: { id?: string; full_name?: string } | null, isOwner: boolean): SampleCoach[] {
  const self = { id: me?.id || 'me', name: `${me?.full_name || 'You'} (you)` }
  return isOwner ? [self, { id: 'sample-coach-2', name: 'Maya Chen' }] : [self]
}

export function sampleScheduleFor(coachId: string, myId: string): CoachSchedule {
  return coachId === myId ? buildMine() : buildEmpty()
}
