import { useEffect, useMemo, useRef, useState } from 'react'
import AppShell from '../../../components/layout/AppShell'
import { useAuthStore } from '../../../store/auth'
import { DEMO_WORKSPACE_SLUG } from '../../../constants/demo'
import ScheduleTabs from './ScheduleTabs'
import {
  type Range, type OpenTimes, type SessionItem, type BusyItem, type UsualWeek, type Conflict,
  TIME_OPTIONS, WEEKDAYS, addDays, conflictsFor, fillDates, fmtDate, fmtRange, fmtRangeShort,
  fmtTime, horizonIso, iso, mergeRanges, monthCells, nextRange, overlaps,
  parseIso, rangeValid, repeatDates, sameRanges, summary, todayIso, weekday,
} from './availabilityLogic'
import { usePreviewStore } from './previewStore'
import { CalendarsDialog } from './SchedulePanels'
import {
  SAMPLE_OWN_TIMES_CLIENTS, SAMPLE_SESSION_RULES, sampleCoaches, sampleScheduleFor,
} from './sampleData'

// Schedule → Availability (design_coach_availability_v2.md §5.2, mock-up C2/C3).
// UI preview: everything lives in component state on SAMPLE DATA; nothing is saved.

export const C = {
  open:    { background: '#e6f0e9', color: '#2a5c35' },
  session: { background: '#1a2f4e', color: '#fff' },
  request: { background: '#fbf1d6', color: '#7a5c10' },
  busy:    { background: 'repeating-linear-gradient(135deg,#f1eee9 0 4px,#e6e1d9 4px 8px)', color: '#5e554b' },
}
export const chip = (extra: React.CSSProperties = {}): React.CSSProperties => ({
  display: 'block', borderRadius: 3, padding: '1px 5px', fontSize: 11, lineHeight: 1.45,
  whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', ...extra,
})
const capStyle: React.CSSProperties = {
  fontSize: 11, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--muted)',
}

type Snapshot = { open: OpenTimes; label: string }

export default function AvailabilityPage() {
  const { user, workspace } = useAuthStore() as any
  const isOwner = user?.role === 'business_owner'
  const isDemo = workspace?.slug === DEMO_WORKSPACE_SLUG
  // Until the backend adds a "scheduling" permission key (§9), edit follows Activities → edit.
  const canEdit = !isDemo && (isOwner || !!user?.tab_permissions?.activities?.edit)
  const showNames = isOwner || user?.role === 'coach'   // §9: assistants see "another session"

  const myId = user?.id || 'me'
  const coaches = useMemo(() => sampleCoaches(user, isOwner), [user, isOwner])
  const [coachId, setCoachId] = useState(myId)

  const initial = useMemo(() => sampleScheduleFor(coachId, myId), [coachId, myId])
  const [open, setOpen] = useState<OpenTimes>(initial.open)
  const [usual, setUsual] = useState<UsualWeek>(initial.usualWeek)
  const sessions: SessionItem[] = initial.sessions
  const busy: BusyItem[] = initial.busy
  const [view, setView] = useState<'month' | 'list'>('month')
  const [monthOffset, setMonthOffset] = useState(0)
  const [selected, setSelected] = useState<string[]>([])
  useEffect(() => { setOpen(initial.open); setUsual(initial.usualWeek); setSelected([]) }, [initial])
  const [undo, setUndo] = useState<Snapshot | null>(null)
  const [showCals, setShowCals] = useState(false)
  const calendars = usePreviewStore(s => s.calendars)

  const today = todayIso()
  const horizon = horizonIso()
  const sum = summary(open, sessions)
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
  const tzLabel = tz.split('/').pop()?.replace(/_/g, ' ') || tz

  // Undo bar disappears after 10 s (§5.2 "After save").
  useEffect(() => {
    if (!undo) return
    const t = setTimeout(() => setUndo(null), 10000)
    return () => clearTimeout(t)
  }, [undo])

  // Esc clears the day selection.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setSelected([]) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const commit = (next: OpenTimes, label: string) => {
    setUndo({ open, label })
    setOpen(next)
  }

  const removeRange = (date: string, idx: number) => {
    const next = { ...open }
    const ranges = (next[date]?.ranges || []).filter((_, i) => i !== idx)
    if (ranges.length) next[date] = { ...next[date], ranges }; else delete next[date]
    commit(next, `Removed a time on ${fmtDate(date)}`)
  }

  const empty = sum.count === 0

  return (
    <AppShell>
      <ScheduleTabs />
      <div className="page-body" style={{ paddingBottom: undo ? 90 : undefined }}>

        {/* ── Top row: coach picker (owner) + time zone ── */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', marginBottom: 16 }}>
          {coaches.length > 1 ? (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5 }}>
              <span style={{ color: 'var(--muted)' }}>Availability for</span>
              <select value={coachId} onChange={e => setCoachId(e.target.value)}
                style={{ height: 34, border: '1px solid var(--border)', borderRadius: 4, padding: '0 10px', background: '#fff', fontSize: 13.5 }}>
                {coaches.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          ) : (
            <span style={{ fontSize: 13.5, color: 'var(--muted)' }}>Your open times — clients book only inside these.</span>
          )}
          <span style={{ flex: 1 }} />
          <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>Times in <b style={{ color: 'var(--ink)' }}>{tzLabel}</b> time</span>
        </div>

        {isDemo && (
          <div style={{ background: '#eeebe6', color: 'var(--muted)', padding: '10px 14px', borderRadius: 4, fontSize: 13, marginBottom: 16 }}>
            Off in demo — availability can be viewed but not changed in the shared demo workspace.
          </div>
        )}
        {!isDemo && !canEdit && (
          <div style={{ background: '#eeebe6', color: 'var(--muted)', padding: '10px 14px', borderRadius: 4, fontSize: 13, marginBottom: 16 }}>
            You have view-only access to Scheduling. Ask the workspace owner for Edit access to change open times.
          </div>
        )}

        {/* ── Summary strip ── */}
        <div className="card" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', marginBottom: 18 }}>
          <StripCell title={empty ? 'Not set up yet' : `Open until ${fmtDate(sum.until!, { month: 'short', day: 'numeric' })}`}
            tone={empty ? 'grey' : 'green'}
            text={empty ? 'Clients can’t book or move sessions yet'
              : <>{sum.count} dates · next {sum.next ? <b>{fmtDate(sum.next.date)}, {fmtTime(sum.next.time)}</b> : 'none free'}</>} />
          <StripCell title="Calendars" text={<>
            {calendars.length ? calendars.map(c => `${c.name} ${c.failing ? '✕' : '✓'}`).join(' · ') : 'None connected'}
            {canEdit && <button className="btn btn-ghost btn-sm" style={{ padding: '0 6px', fontSize: 12 }} onClick={() => setShowCals(true)}>Manage</button>}
          </>} />
          <StripCell title="Session rules" text={<>{SAMPLE_SESSION_RULES} <a href="/settings?tab=scheduling" style={{ fontSize: 12 }}>Edit</a></>} />
          <StripCell title="Own times" text={<>{SAMPLE_OWN_TIMES_CLIENTS.join(' · ')}</>} last />
        </div>

        {empty && <SetupChecklist />}

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 340px', gap: 20, alignItems: 'start' }}>
          {/* ── Month / List ── */}
          <div className="card" style={{ overflow: 'hidden' }}>
            <div className="card-hdr">
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {view === 'month' && <>
                  <button className="btn btn-outline btn-sm" aria-label="Previous month" disabled={monthOffset === 0}
                    onClick={() => setMonthOffset(m => m - 1)}>‹</button>
                  <span style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 20, fontWeight: 400, textTransform: 'none', letterSpacing: 0, minWidth: 150, textAlign: 'center' }}>
                    {monthTitle(monthOffset)}
                  </span>
                  <button className="btn btn-outline btn-sm" aria-label="Next month"
                    disabled={monthStartIso(monthOffset + 1) > horizon}
                    onClick={() => setMonthOffset(m => m + 1)}>›</button>
                </>}
                {view === 'list' && <span>Upcoming open times</span>}
              </span>
              <Segmented value={view} onChange={setView} />
            </div>
            {view === 'month' ? (
              <MonthGrid
                offset={monthOffset} open={open} sessions={sessions} busy={busy} showNames={showNames}
                selected={selected} setSelected={setSelected} canEdit={canEdit} today={today} horizon={horizon} />
            ) : (
              <ListView open={open} sessions={sessions} busy={busy} showNames={showNames}
                canEdit={canEdit} onRemove={removeRange} />
            )}
          </div>

          {/* ── Right column ── */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {selected.length > 0 && canEdit ? (
              <DayEditor key={selected.join(',')}
                selected={selected} open={open} sessions={sessions} busy={busy} showNames={showNames}
                onClose={() => setSelected([])}
                onSave={(dates, ranges, offeredAnyway) => {
                  const next = { ...open }
                  for (const d of dates) next[d] = { ranges, ...(offeredAnyway.has(d) ? { offeredAnyway: true } : {}) }
                  commit(next, `Saved ${dates.length} ${dates.length === 1 ? 'date' : 'dates'}`)
                  setSelected([])
                }}
                onClear={(dates) => {
                  const next = { ...open }
                  dates.forEach(d => delete next[d])
                  commit(next, `Cleared ${dates.length} ${dates.length === 1 ? 'day' : 'days'}`)
                  setSelected([])
                }} />
            ) : (
              <div className="card">
                <div className="card-hdr">Edit days</div>
                <div className="card-body" style={{ fontSize: 13.5, color: 'var(--muted)', lineHeight: 1.6 }}>
                  {canEdit
                    ? <>Click a day on the month to set its open times. <b>Ctrl / ⌘-click</b> or <b>drag</b> across days to edit several at once.</>
                    : <>Select a day to see its times.</>}
                </div>
              </div>
            )}
            <UsualWeekCard usual={usual} setUsual={setUsual} open={open} canEdit={canEdit}
              onFill={(dates, until) => {
                const next = { ...open }
                dates.forEach(d => { next[d] = { ranges: mergeRanges(usual[weekday(d)] || []) } })
                commit(next, `Filled ${dates.length} days until ${fmtDate(until, { month: 'short', day: 'numeric' })}`)
              }} />
          </div>
        </div>
      </div>

      {showCals && <CalendarsDialog onClose={() => setShowCals(false)} />}

      {/* ── Undo bar ── */}
      {undo && (
        <div role="status" style={{
          position: 'fixed', left: '50%', bottom: 24, transform: 'translateX(-50%)', zIndex: 200,
          background: '#1a1714', color: '#f7f4ef', borderRadius: 6, padding: '10px 14px 10px 18px',
          display: 'flex', alignItems: 'center', gap: 16, boxShadow: 'var(--shadow-lg)', fontSize: 13.5,
        }}>
          <span>{undo.label} · preview only, not saved</span>
          <button className="btn btn-sm" style={{ background: 'transparent', color: 'var(--gold-light)' }}
            onClick={() => { setOpen(undo.open); setUndo(null) }}>Undo</button>
        </div>
      )}
    </AppShell>
  )
}

// ── Pieces ──────────────────────────────────────────────────────────────────────

export function monthStartIso(offset: number) {
  const t = new Date(); return iso(new Date(t.getFullYear(), t.getMonth() + offset, 1))
}
export function monthTitle(offset: number) {
  return parseIso(monthStartIso(offset)).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
}

function StripCell({ title, text, tone, last }: { title: string; text: React.ReactNode; tone?: 'green' | 'grey'; last?: boolean }) {
  return (
    <div style={{ padding: '12px 16px', borderRight: last ? 'none' : '1px solid #ede9e1', fontSize: 13 }}>
      {tone
        ? <span className={`pill ${tone === 'green' ? 'pill-green' : 'pill-grey'}`}>{title}</span>
        : <div style={capStyle}>{title}</div>}
      <div style={{ marginTop: 5, color: 'var(--ink-soft)' }}>{text}</div>
    </div>
  )
}

export function Segmented({ value, onChange }: { value: 'month' | 'list'; onChange: (v: 'month' | 'list') => void }) {
  return (
    <div role="tablist" aria-label="View" style={{ display: 'flex', border: '1px solid var(--border)', borderRadius: 6, overflow: 'hidden', textTransform: 'none', letterSpacing: 0 }}>
      {(['month', 'list'] as const).map(v => (
        <button key={v} role="tab" aria-selected={value === v} onClick={() => onChange(v)} style={{
          padding: '5px 14px', fontSize: 12, fontWeight: 500, border: 'none', cursor: 'pointer',
          background: value === v ? 'var(--ink)' : '#fff', color: value === v ? '#fff' : 'var(--muted)',
        }}>{v === 'month' ? 'Month' : 'List'}</button>
      ))}
    </div>
  )
}

function SetupChecklist() {
  const steps = [
    { t: 'Connect your calendar', d: 'Google (and up to 2 more) so your busy times are hidden from clients.', done: true },
    { t: 'Set your open times', d: 'Fill from "Your usual week" on the right, or click the days you’re free.', done: false },
    { t: 'Check your session rules', d: 'Length, notice and cut-offs in Settings → Scheduling.', done: false },
    { t: 'Invite clients to pick a time', d: 'Each client gets their own link.', done: false },
  ]
  const done = steps.filter(s => s.done).length
  return (
    <div className="card" style={{ marginBottom: 18 }}>
      <div className="card-hdr">Get ready for bookings <span className="pill pill-green">{done} of {steps.length} done</span></div>
      <div className="card-body" style={{ paddingTop: 8 }}>
        {steps.map((s, i) => (
          <div key={s.t} style={{ display: 'flex', gap: 14, alignItems: 'center', padding: '10px 0', borderBottom: i < steps.length - 1 ? '1px solid #ede9e1' : 'none' }}>
            <span style={{
              width: 28, height: 28, borderRadius: '50%', display: 'grid', placeItems: 'center', fontWeight: 700, fontSize: 13, flexShrink: 0,
              ...(s.done ? { background: 'var(--success)', color: '#fff' } : { border: '2px solid var(--navy)', color: 'var(--navy)' }),
            }}>{s.done ? '✓' : i + 1}</span>
            <span style={{ flex: 1 }}><b>{s.t}</b><br /><span style={{ fontSize: 13, color: 'var(--muted)' }}>{s.d}</span></span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function MonthGrid({ offset, open, sessions, busy, showNames, selected, setSelected, canEdit, today, horizon }: {
  offset: number; open: OpenTimes; sessions: SessionItem[]; busy: BusyItem[]; showNames: boolean
  selected: string[]; setSelected: React.Dispatch<React.SetStateAction<string[]>>
  canEdit: boolean; today: string; horizon: string
}) {
  const start = parseIso(monthStartIso(offset))
  const cells = monthCells(start.getFullYear(), start.getMonth())
  const dragging = useRef(false)

  useEffect(() => {
    const up = () => { dragging.current = false }
    window.addEventListener('mouseup', up)
    return () => window.removeEventListener('mouseup', up)
  }, [])

  const onDown = (d: string, e: React.MouseEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    if (e.ctrlKey || e.metaKey) {
      setSelected(s => s.includes(d) ? s.filter(x => x !== d) : [...s, d])
    } else {
      dragging.current = true
      setSelected([d])
    }
  }
  const onEnter = (d: string) => {
    if (dragging.current) setSelected(s => s.includes(d) ? s : [...s, d])
  }

  return (
    <div style={{ padding: 12, userSelect: 'none' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 5 }}>
        {WEEKDAYS.map(w => (
          <span key={w} style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '.08em', color: 'var(--muted)', padding: '0 4px' }}>{w.toUpperCase()}</span>
        ))}
        {cells.map((d, i) => {
          if (!d) return <span key={`pad-${i}`} />
          const disabled = d < today || d > horizon
          const isSel = selected.includes(d)
          const ranges = open[d]?.ranges || []
          const daySessions = sessions.filter(s => s.date === d)
          const dayBusy = busy.filter(b => b.date === d)
          const label = `${fmtDate(d, { weekday: 'long', month: 'long', day: 'numeric' })}: ` +
            (ranges.length ? `open ${ranges.map(fmtRange).join(', ')}` : 'no open times') +
            (daySessions.length ? `, ${daySessions.length} session${daySessions.length > 1 ? 's' : ''}` : '')
          return (
            <button key={d} type="button" aria-label={label} aria-pressed={isSel} disabled={disabled}
              onMouseDown={e => !disabled && onDown(d, e)}
              onMouseEnter={() => !disabled && onEnter(d)}
              onKeyDown={e => {
                if (disabled) return
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  setSelected(s => (e.ctrlKey || e.metaKey) ? (s.includes(d) ? s.filter(x => x !== d) : [...s, d]) : [d])
                }
              }}
              style={{
                minHeight: 86, border: '1px solid #ede9e1', borderRadius: 6, padding: '5px 6px',
                display: 'flex', flexDirection: 'column', gap: 3, textAlign: 'left', fontFamily: 'inherit',
                cursor: disabled ? 'default' : canEdit ? 'pointer' : 'default',
                background: disabled ? '#f3f0eb' : isSel ? '#f4f7fb' : '#fff',
                color: disabled ? '#9c948c' : 'var(--ink)',
                boxShadow: isSel ? '0 0 0 2.5px var(--navy)' : 'none',
              }}>
              <span style={{ fontSize: 12, fontWeight: 700 }}>
                {parseIso(d).getDate()}
                {d === today && <span style={{ fontSize: 9.5, color: '#8a6a1e', marginLeft: 5, letterSpacing: '.06em' }}>TODAY</span>}
              </span>
              {!disabled && ranges.map((r, k) => <span key={`o${k}`} style={chip({ ...C.open, fontWeight: 700 })}>{fmtRangeShort(r)}</span>)}
              {daySessions.map((s, k) => (
                <span key={`s${k}`} style={chip(s.kind === 'request' ? { ...C.request, fontWeight: 700 } : C.session)}>
                  {s.kind === 'request' ? `${showNames ? s.clientName.split(' ')[0] : 'Request'}? ${fmtTime(s.start)}` : `${showNames ? s.clientName.split(' ')[0] : 'Session'} ${fmtTime(s.start)}`}
                </span>
              ))}
              {!disabled && dayBusy.map((b, k) => <span key={`b${k}`} style={chip(C.busy)}>{b.calendar} {fmtTime(b.start)}</span>)}
            </button>
          )
        })}
      </div>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 12, fontSize: 11.5, color: 'var(--ink-soft)' }}>
        <Legend style={{ ...C.open, fontWeight: 700 }} text="open for clients" sample="9–11 am" />
        <Legend style={C.session} text="booked session" sample="Laura" />
        <Legend style={{ ...C.request, fontWeight: 700 }} text="waiting for your OK" sample="Raj?" />
        <Legend style={C.busy} text="busy on your other calendars (not offered)" sample="Google" />
      </div>
      <p style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--muted)' }}>
        Click a day to edit · Ctrl / ⌘-click or drag for several · up to 90 days ahead · Esc clears
      </p>
    </div>
  )
}

export function Legend({ style, text, sample }: { style: React.CSSProperties; text: string; sample: string }) {
  return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
    <span style={{ ...chip(style), display: 'inline-block' }}>{sample}</span>{text}
  </span>
}

export function ListView({ open, sessions, busy, showNames, canEdit, onRemove }: {
  open: OpenTimes; sessions: SessionItem[]; busy: BusyItem[]; showNames: boolean
  canEdit: boolean; onRemove: (date: string, idx: number) => void
}) {
  const dates = Object.keys(open).filter(d => d >= todayIso() && open[d].ranges.length).sort()
  if (!dates.length) return (
    <div className="card-body" style={{ color: 'var(--muted)', fontSize: 13.5 }}>
      No open times yet. Click the days you’re free on the Month view, or use “Your usual week”.
    </div>
  )
  return (
    <div>
      {dates.map(d => (
        <div key={d} style={{ display: 'flex', gap: 14, padding: '10px 18px', borderTop: '1px solid #ede9e1', alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <b style={{ width: 120, fontSize: 13.5 }}>{fmtDate(d)}</b>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
            {open[d].ranges.map((r, i) => {
              const booked = sessions.filter(s => s.date === d && overlaps(r, s))
              const bz = busy.filter(b => b.date === d && overlaps(r, b))
              return (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 13.5 }}>
                  <span>{fmtRange(r)}</span>
                  {booked.map((s, k) => <span key={k} className={`pill ${s.kind === 'request' ? 'pill-gold' : 'pill-blue'}`}>
                    {s.kind === 'request' ? 'Request' : 'Partly booked'} ({showNames ? s.clientName : 'another session'})</span>)}
                  {bz.length > 0 && (open[d].offeredAnyway
                    ? <span className="pill pill-green">Offered anyway</span>
                    : bz.map((b, k) => <span key={k} className="pill pill-grey">Partly busy ({b.calendar})</span>))}
                  {canEdit && <button className="btn btn-ghost btn-sm" aria-label={`Remove ${fmtRange(r)} on ${fmtDate(d)}`}
                    onClick={() => onRemove(d, i)} style={{ marginLeft: 'auto' }}>×</button>}
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

const selectStyle: React.CSSProperties = {
  height: 34, border: '1px solid var(--border)', borderRadius: 4, padding: '0 6px', background: '#fff', fontSize: 13.5,
}

function RangeRows({ ranges, setRanges, disabled }: { ranges: Range[]; setRanges: (r: Range[]) => void; disabled?: boolean }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {ranges.map((r, i) => {
        const bad = !rangeValid(r)
        return (
          <div key={i}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <select aria-label="From" value={r.start} disabled={disabled} style={{ ...selectStyle, borderColor: bad ? '#c0392b' : undefined }}
                onChange={e => setRanges(ranges.map((x, k) => k === i ? { ...x, start: e.target.value } : x))}>
                {TIME_OPTIONS.map(t => <option key={t} value={t}>{fmtTime(t)}</option>)}
              </select>
              <span>–</span>
              <select aria-label="To" value={r.end} disabled={disabled} style={{ ...selectStyle, borderColor: bad ? '#c0392b' : undefined }}
                onChange={e => setRanges(ranges.map((x, k) => k === i ? { ...x, end: e.target.value } : x))}>
                {TIME_OPTIONS.map(t => <option key={t} value={t}>{fmtTime(t)}</option>)}
              </select>
              {!disabled && <button className="btn btn-ghost btn-sm" aria-label="Remove this time"
                onClick={() => setRanges(ranges.filter((_, k) => k !== i))}>×</button>}
            </div>
            {bad && <div style={{ color: '#a93226', fontSize: 12, marginTop: 2 }}>End time must be after start time.</div>}
          </div>
        )
      })}
    </div>
  )
}

export function DayEditor({ selected, open, sessions, busy, showNames, onSave, onClear, onClose }: {
  selected: string[]; open: OpenTimes; sessions: SessionItem[]; busy: BusyItem[]; showNames: boolean
  onSave: (dates: string[], ranges: Range[], offeredAnyway: Set<string>) => void
  onClear: (dates: string[]) => void; onClose: () => void
}) {
  const dates = selected.slice().sort()
  const existing = dates.map(d => open[d]?.ranges || [])
  const allSame = existing.every(r => sameRanges(r, existing[0]))
  const anyTimes = existing.some(r => r.length)
  const [ranges, setRanges] = useState<Range[]>(() =>
    allSame && existing[0].length ? existing[0].map(r => ({ ...r })) : [{ start: '09:00', end: '10:00' }])
  const [repeat, setRepeat] = useState<'just' | 'weekly'>('just')
  const [until, setUntil] = useState(horizonIso())
  const [offered, setOffered] = useState<Set<string>>(() => new Set(dates.filter(d => open[d]?.offeredAnyway)))

  const targets = repeat === 'just' ? dates : repeatDates(dates, until)
  const conflicts = conflictsFor(targets, ranges, sessions, busy)
  const invalid = ranges.some(r => !rangeValid(r))
  const weekdayNames = [...new Set(dates.map(weekday))].sort().map(w => WEEKDAYS[w])

  const title = dates.length === 1
    ? fmtDate(dates[0], { weekday: 'long', month: 'short', day: 'numeric' })
    : dates.length <= 3 ? dates.map(d => fmtDate(d)).join(' · ') : `${dates.length} days selected`

  return (
    <div className="card" style={{ boxShadow: '0 0 0 2px #e8f0f8, var(--shadow-sm)' }}>
      <div className="card-hdr">
        Editing {dates.length} {dates.length === 1 ? 'day' : 'days'}
        <button className="btn btn-ghost btn-sm" aria-label="Close editor" onClick={onClose} style={{ fontSize: 16 }}>×</button>
      </div>
      <div className="card-body">
        <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 22, marginBottom: 12, lineHeight: 1.2 }}>{title}</div>

        <div style={{ ...capStyle, marginBottom: 6 }}>Open times</div>
        <RangeRows ranges={ranges} setRanges={setRanges} />
        <button className="btn btn-outline btn-sm" style={{ marginTop: 8 }}
          onClick={() => setRanges([...ranges, nextRange(ranges)])}>+ Add a time</button>

        {!allSame && anyTimes && (
          <Note tone="blue">These days have different times now — saving gives them all exactly the times above.</Note>
        )}
        {allSame && anyTimes && !sameRanges(existing[0], ranges) && (
          <Note tone="blue">Replaces {existing[0].map(fmtRangeShort).join(', ')} on {dates.length === 1 ? 'this day' : 'these days'}.</Note>
        )}

        <ConflictNotes conflicts={conflicts} showNames={showNames} offered={offered} setOffered={setOffered} />

        <div style={{ ...capStyle, margin: '16px 0 6px' }}>Repeat</div>
        <label style={{ display: 'flex', gap: 8, fontSize: 13.5, padding: '2px 0', alignItems: 'center' }}>
          <input type="radio" name="repeat" checked={repeat === 'just'} onChange={() => setRepeat('just')} />
          Just {dates.length === 1 ? 'this date' : `these ${dates.length} dates`}
        </label>
        <label style={{ display: 'flex', gap: 8, fontSize: 13.5, padding: '2px 0', alignItems: 'center', flexWrap: 'wrap' }}>
          <input type="radio" name="repeat" checked={repeat === 'weekly'} onChange={() => setRepeat('weekly')} />
          Every {weekdayNames.join(' & ')} until
          <input type="date" value={until} min={dates[dates.length - 1]} max={horizonIso()}
            onChange={e => { setUntil(e.target.value || horizonIso()); setRepeat('weekly') }}
            style={{ ...selectStyle, padding: '0 6px' }} aria-label="Repeat until" />
        </label>

        <div style={{ display: 'flex', gap: 8, marginTop: 16, flexWrap: 'wrap', alignItems: 'center' }}>
          {anyTimes && <button className="btn btn-outline btn-sm" onClick={() => onClear(dates)}>Clear {dates.length === 1 ? 'day' : 'days'}</button>}
          <span style={{ flex: 1 }} />
          <button className="btn btn-dark btn-sm" disabled={invalid || !ranges.length || !targets.length}
            onClick={() => onSave(targets, mergeRanges(ranges), offered)}>
            Save · {targets.length} {targets.length === 1 ? 'date' : 'dates'}
          </button>
        </div>
        {!ranges.length && <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>Add a time, or use “Clear” to remove all times.</div>}
      </div>
    </div>
  )
}

function ConflictNotes({ conflicts, showNames, offered, setOffered }: {
  conflicts: Conflict[]; showNames: boolean; offered: Set<string>; setOffered: (s: Set<string>) => void
}) {
  if (!conflicts.length) return null
  const shown = conflicts.slice(0, 4)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 12 }}>
      {shown.map((c, i) => {
        if (c.kind === 'busy') {
          const isOffered = offered.has(c.date)
          return (
            <Note key={i} tone={isOffered ? 'green' : 'amber'}>
              <span style={{ flex: 1 }}>
                {fmtDate(c.date)} {fmtRangeShort(c.range)} is busy in <b>{c.calendar}</b> — {isOffered ? 'offered anyway.' : 'not offered.'}
              </span>
              <button className="btn btn-ghost btn-sm" style={{ padding: '2px 6px' }} onClick={() => {
                const next = new Set(offered); isOffered ? next.delete(c.date) : next.add(c.date); setOffered(next)
              }}>{isOffered ? 'Undo' : 'Offer anyway'}</button>
            </Note>
          )
        }
        return (
          <Note key={i} tone={c.kind === 'request' ? 'amber' : 'navy'}>
            {fmtDate(c.date)} {fmtRangeShort(c.range)} — {c.kind === 'request' ? 'pending request' : 'booked'}
            {' '}({showNames ? c.clientName : 'another session'}). That time isn’t offered.
          </Note>
        )
      })}
      {conflicts.length > shown.length && <span style={{ fontSize: 12, color: 'var(--muted)' }}>+ {conflicts.length - shown.length} more overlaps</span>}
    </div>
  )
}

function Note({ tone, children }: { tone: 'amber' | 'blue' | 'navy' | 'green'; children: React.ReactNode }) {
  const t = {
    amber: { background: '#fbf1e6', color: '#6e3d10' },
    blue:  { background: '#eef3f8', color: '#1f4e78' },
    navy:  { background: '#e8f0f8', color: '#1a2f4e' },
    green: { background: '#e6f0e9', color: '#2a5c35' },
  }[tone]
  return <div style={{ ...t, borderRadius: 4, padding: '7px 10px', fontSize: 12.5, marginTop: 8, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>{children}</div>
}

function UsualWeekCard({ usual, setUsual, open, canEdit, onFill }: {
  usual: UsualWeek; setUsual: (u: UsualWeek) => void; open: OpenTimes; canEdit: boolean
  onFill: (dates: string[], until: string) => void
}) {
  const [until, setUntil] = useState(horizonIso())
  const dates = fillDates(usual, open, todayIso(), until)
  const weeks = Math.max(1, Math.round((parseIso(until).getTime() - Date.now()) / (7 * 864e5)))
  return (
    <div className="card">
      <div className="card-hdr">Your usual week <span style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 400, fontSize: 11.5, color: 'var(--muted)' }}>shortcut</span></div>
      <div className="card-body" style={{ padding: '10px 16px 16px' }}>
        {WEEKDAYS.map((w, i) => {
          const rs = usual[i] || []
          const on = rs.length > 0
          return (
            <div key={w} style={{ display: 'grid', gridTemplateColumns: '64px minmax(0,1fr)', gap: 6, padding: '6px 0', borderBottom: '1px solid #f1ece3', alignItems: 'start' }}>
              <label style={{ display: 'flex', gap: 6, fontWeight: 600, fontSize: 13, alignItems: 'center', height: 34 }}>
                <input type="checkbox" checked={on} disabled={!canEdit}
                  onChange={e => setUsual({ ...usual, [i]: e.target.checked ? [{ start: '09:00', end: '10:00' }] : [] })} />
                {w}
              </label>
              {on ? (
                <div>
                  <RangeRows ranges={rs} disabled={!canEdit} setRanges={r => setUsual({ ...usual, [i]: r })} />
                  {canEdit && <button className="btn btn-ghost btn-sm" style={{ paddingLeft: 0 }}
                    onClick={() => setUsual({ ...usual, [i]: [...rs, nextRange(rs)] })}>+ Add a time</button>}
                </div>
              ) : <span style={{ color: 'var(--muted-faint)', fontSize: 13, height: 34, display: 'flex', alignItems: 'center' }}>Unavailable</span>}
            </div>
          )
        })}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12, fontSize: 13, flexWrap: 'wrap' }}>
          Fill until
          <input type="date" value={until} min={iso(addDays(new Date(), 7))} max={horizonIso()} disabled={!canEdit}
            onChange={e => setUntil(e.target.value || horizonIso())} style={{ ...selectStyle }} aria-label="Fill until" />
        </div>
        <p style={{ fontSize: 12, color: 'var(--muted)', margin: '8px 0 10px' }}>
          Only fills days that have no times yet — one-off changes are kept.
        </p>
        <button className="btn btn-dark" style={{ width: '100%', justifyContent: 'center' }}
          disabled={!canEdit || !dates.length || Object.values(usual).some(rs => rs.some(r => !rangeValid(r)))}
          onClick={() => onFill(dates, until)}>
          {dates.length ? `Fill ${dates.length} days (~${weeks} weeks)` : 'Nothing to fill'}
        </button>
      </div>
    </div>
  )
}
