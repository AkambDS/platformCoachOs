// Pure rules for the Availability tab (design_coach_availability_v2.md §5.2, §7).
// No React, no API — so the same functions can back the real data later.

export type Range = { start: string; end: string }            // 'HH:MM', 24 h, coach's time zone
export type DayEntry = { ranges: Range[]; offeredAnyway?: boolean }
export type OpenTimes = Record<string, DayEntry>               // key: 'YYYY-MM-DD'
export type SessionItem = { date: string; start: string; end: string; clientName: string; kind: 'session' | 'request' }
export type BusyItem = { date: string; start: string; end: string; calendar: string }
export type UsualWeek = Record<number, Range[]>                // 0 = Mon … 6 = Sun

export const HORIZON_DAYS = 90       // §7.2: nothing after today + 90 days
export const STEP_MIN = 15           // D12: start-time steps
export const DAY_START = '06:00'
export const DAY_END = '22:00'

// ── Dates (local, no time-zone maths needed for date keys) ──────────────────────
export const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const parseIso = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d) }
export const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
export const todayIso = () => iso(new Date())
export const horizonIso = () => iso(addDays(new Date(), HORIZON_DAYS))
/** Monday-first weekday: 0 = Mon … 6 = Sun. */
export const weekday = (s: string) => (parseIso(s).getDay() + 6) % 7
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export const fmtDate = (s: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }) =>
  parseIso(s).toLocaleDateString('en-US', opts)

export function isEditableDate(s: string) {
  return s >= todayIso() && s <= horizonIso()
}

// ── Times ───────────────────────────────────────────────────────────────────────
export const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m }
export const fromMin = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`

/** '09:00' → '9:00 am' */
export function fmtTime(t: string) {
  const n = toMin(t); const h = Math.floor(n / 60); const m = n % 60
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}
/** Compact label for calendar cells: '9–11 am', '11:30 am–1 pm'. */
export function fmtRangeShort(r: Range) {
  const part = (t: string) => {
    const n = toMin(t); const h = Math.floor(n / 60); const m = n % 60
    const h12 = h % 12 === 0 ? 12 : h % 12
    return { txt: m ? `${h12}:${String(m).padStart(2, '0')}` : `${h12}`, ap: h < 12 ? 'am' : 'pm' }
  }
  const a = part(r.start), b = part(r.end)
  return a.ap === b.ap ? `${a.txt}–${b.txt} ${b.ap}` : `${a.txt} ${a.ap}–${b.txt} ${b.ap}`
}
export const fmtRange = (r: Range) => `${fmtTime(r.start)} – ${fmtTime(r.end)}`

/** Every selectable time between DAY_START and DAY_END in STEP_MIN steps. */
export const TIME_OPTIONS: string[] = (() => {
  const out: string[] = []
  for (let n = toMin(DAY_START); n <= toMin(DAY_END); n += STEP_MIN) out.push(fromMin(n))
  return out
})()

export const rangeValid = (r: Range) => toMin(r.end) > toMin(r.start)
export const overlaps = (a: Range, b: Range) => toMin(a.start) < toMin(b.end) && toMin(b.start) < toMin(a.end)

/** Sort and merge overlapping / touching ranges (§5.2: "overlaps are merged"). */
export function mergeRanges(ranges: Range[]): Range[] {
  const sorted = ranges.filter(rangeValid).slice().sort((a, b) => toMin(a.start) - toMin(b.start))
  const out: Range[] = []
  for (const r of sorted) {
    const last = out[out.length - 1]
    if (last && toMin(r.start) <= toMin(last.end)) {
      if (toMin(r.end) > toMin(last.end)) last.end = r.end
    } else out.push({ ...r })
  }
  return out
}

export const sameRanges = (a: Range[], b: Range[]) =>
  JSON.stringify(mergeRanges(a)) === JSON.stringify(mergeRanges(b))

/** A sensible next range to add: one hour after the last one ends (or 9–10 am). */
export function nextRange(ranges: Range[]): Range {
  if (!ranges.length) return { start: '09:00', end: '10:00' }
  const lastEnd = Math.max(...ranges.map(r => toMin(r.end)))
  const start = Math.min(lastEnd + 60, toMin(DAY_END) - 60)
  return { start: fromMin(start), end: fromMin(start + 60) }
}

// ── Conflicts shown in the editor (§5.2 "Warnings in the editor") ──────────────
export type Conflict =
  | { kind: 'busy'; date: string; range: Range; calendar: string }
  | { kind: 'session' | 'request'; date: string; range: Range; clientName: string }

export function conflictsFor(dates: string[], ranges: Range[], sessions: SessionItem[], busy: BusyItem[]): Conflict[] {
  const out: Conflict[] = []
  const valid = ranges.filter(rangeValid)
  for (const d of dates) {
    for (const b of busy.filter(x => x.date === d))
      if (valid.some(r => overlaps(r, b))) out.push({ kind: 'busy', date: d, range: { start: b.start, end: b.end }, calendar: b.calendar })
    for (const s of sessions.filter(x => x.date === d))
      if (valid.some(r => overlaps(r, s))) out.push({ kind: s.kind, date: d, range: { start: s.start, end: s.end }, clientName: s.clientName })
  }
  return out
}

// ── Repeat (D2: writes one dated entry per date, never a weekly rule) ───────────
/** Every date from the earliest selected date up to `until` whose weekday is one of the
 *  selected dates' weekdays — plus the selected dates themselves. Past / beyond-horizon dropped. */
export function repeatDates(selected: string[], until: string): string[] {
  if (!selected.length) return []
  const days = new Set(selected.map(weekday))
  const start = selected.slice().sort()[0]
  const out = new Set(selected)
  for (let d = parseIso(start); iso(d) <= until; d = addDays(d, 1)) {
    if (days.has(weekday(iso(d)))) out.add(iso(d))
  }
  return [...out].filter(isEditableDate).sort()
}

/** "Your usual week" filler: only dates with NO times yet get filled (one-off changes kept). */
export function fillDates(usual: UsualWeek, open: OpenTimes, from: string, until: string): string[] {
  const out: string[] = []
  for (let d = parseIso(from); iso(d) <= until; d = addDays(d, 1)) {
    const k = iso(d)
    if (!isEditableDate(k)) continue
    if ((usual[weekday(k)] || []).filter(rangeValid).length && !(open[k]?.ranges.length)) out.push(k)
  }
  return out
}

// ── Summary strip ───────────────────────────────────────────────────────────────
export function summary(open: OpenTimes, sessions: SessionItem[]) {
  const today = todayIso()
  const dates = Object.keys(open).filter(d => d >= today && open[d].ranges.length).sort()
  let next: { date: string; time: string } | null = null
  for (const d of dates) {
    const taken = sessions.filter(s => s.date === d)
    const free = open[d].ranges.find(r => !taken.some(s => overlaps(r, s) && toMin(s.start) <= toMin(r.start)))
    if (free) { next = { date: d, time: free.start }; break }
  }
  return { count: dates.length, until: dates[dates.length - 1] || null, next }
}

/** Month grid cells (Monday-first), with null for padding before day 1. */
export function monthCells(year: number, month: number): (string | null)[] {
  const first = new Date(year, month, 1)
  const lead = (first.getDay() + 6) % 7
  const days = new Date(year, month + 1, 0).getDate()
  const cells: (string | null)[] = Array(lead).fill(null)
  for (let d = 1; d <= days; d++) cells.push(iso(new Date(year, month, d)))
  while (cells.length % 7) cells.push(null)
  return cells
}
