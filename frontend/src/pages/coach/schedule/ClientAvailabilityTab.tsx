import { useEffect, useMemo, useState } from 'react'
import { Modal } from '../../../components/ui'
import { useAuthStore } from '../../../store/auth'
import { DEMO_WORKSPACE_SLUG } from '../../../constants/demo'
import {
  type OpenTimes, addDays, fmtDate, fmtRange, fromMin, horizonIso, iso, monthCells,
  parseIso, summary, toMin, todayIso, WEEKDAYS,
} from './availabilityLogic'
import { DayEditor, ListView, MonthGrid, Segmented, monthStartIso, monthTitle } from './AvailabilityPage'
import { usePreviewStore, DEFAULT_CLIENT_SCHED } from './previewStore'
import { sampleScheduleFor } from './sampleData'

// Client page → Availability tab (design_coach_availability_v2.md §5.5, mock-up C4).
// Replaces the old "Coach Availability" weekly-rules panel when VITE_SCHEDULING_V2 is on.
// SAMPLE DATA preview: the choice, the client's own times and the booking switches live in
// the in-memory preview store — nothing is saved and the client is not told anything.

const capStyle: React.CSSProperties = {
  fontSize: 11, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--muted)',
}

/** Minutes east of UTC for a time zone, right now. */
function tzOffset(tz: string) {
  const now = new Date()
  const local = new Date(now.toLocaleString('en-US', { timeZone: tz }))
  const utc = new Date(now.toLocaleString('en-US', { timeZone: 'UTC' }))
  return Math.round((local.getTime() - utc.getTime()) / 60000)
}
const tzName = (tz: string) => tz.split('/').pop()?.replace(/_/g, ' ') || tz

/** Shift a coach-time slot into the client's zone: returns [date, HH:MM]. */
function shift(date: string, time: string, diffMin: number): [string, string] {
  let m = toMin(time) + diffMin
  let d = parseIso(date)
  while (m < 0) { m += 1440; d = addDays(d, -1) }
  while (m >= 1440) { m -= 1440; d = addDays(d, 1) }
  return [iso(d), fromMin(m)]
}

type Props = { clientId: string; firstName: string; fullName: string; portalAccess: boolean }

export default function ClientAvailabilityTab({ clientId, firstName, fullName, portalAccess }: Props) {
  const { user, workspace } = useAuthStore() as any
  const isOwner = user?.role === 'business_owner'
  const isDemo = workspace?.slug === DEMO_WORKSPACE_SLUG
  const canEdit = !isDemo && (isOwner || !!user?.tab_permissions?.activities?.edit)
  const showNames = isOwner || user?.role === 'coach'

  const myId = user?.id || 'me'
  const coachSched = useMemo(() => sampleScheduleFor(myId, myId), [myId])
  const standard = coachSched.open
  const sched = usePreviewStore(s => s.clientSched[clientId]) || DEFAULT_CLIENT_SCHED
  const setSched = usePreviewStore(s => s.setClientSched)
  const update = (fn: (c: typeof sched) => typeof sched) => setSched(clientId, fn)

  const coachTz = Intl.DateTimeFormat().resolvedOptions().timeZone
  const clientTz = sched.tz || coachTz
  const diff = tzOffset(clientTz) - tzOffset(coachTz)

  const own = sched.own
  const isOwn = sched.mode === 'own'
  const effective: OpenTimes = isOwn ? own : standard
  const stdSum = summary(standard, coachSched.sessions)
  const ownSum = summary(own, coachSched.sessions)

  const [view, setView] = useState<'month' | 'list'>('month')
  const [monthOffset, setMonthOffset] = useState(0)
  const [selected, setSelected] = useState<string[]>([])
  const [confirmStd, setConfirmStd] = useState(false)
  const [undo, setUndo] = useState<{ own: OpenTimes; label: string } | null>(null)
  const today = todayIso()
  const horizon = horizonIso()

  useEffect(() => {
    if (!undo) return
    const t = setTimeout(() => setUndo(null), 10000)
    return () => clearTimeout(t)
  }, [undo])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setSelected([]) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const commitOwn = (next: OpenTimes, label: string) => {
    setUndo({ own, label })
    update(c => ({ ...c, own: next }))
  }
  const chooseStandard = () => {
    if (!canEdit || !isOwn) return
    if (ownSum.count > 0) setConfirmStd(true)
    else update(c => ({ ...c, mode: 'standard' }))
  }
  const copyStandard = () => {
    const next = { ...own }
    let n = 0
    Object.keys(standard).filter(d => d >= today && d <= horizon && !next[d]).forEach(d => {
      next[d] = { ranges: standard[d].ranges.map(r => ({ ...r })) }; n++
    })
    commitOwn(next, n ? `Copied ${n} dates from your standard times` : 'Nothing new to copy')
  }

  const ownSessions = coachSched.sessions.filter(s => s.clientName === fullName)

  return (
    <div style={{ paddingBottom: undo ? 70 : undefined }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap', marginBottom: 4 }}>
        <div style={{ fontFamily: 'Cormorant Garamond, serif', fontSize: 22, fontWeight: 400 }}>Which times can {firstName} pick?</div>
        <span className="pill pill-gold" title="New scheduling screens — sample data, not saved yet">Preview</span>
      </div>
      <p style={{ margin: '0 0 16px', fontSize: 13.5, color: 'var(--muted)' }}>
        Used when {firstName} books, moves a session or answers an invitation. Times in <b style={{ color: 'var(--ink)' }}>{tzName(coachTz)}</b> time.
      </p>

      {isDemo && <Banner>Off in demo — these settings can be viewed but not changed in the shared demo workspace.</Banner>}
      {!isDemo && !canEdit && <Banner>You have view-only access to Scheduling. Ask the workspace owner for Edit access.</Banner>}

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 300px', gap: 20, alignItems: 'start' }}>
        {/* ── Left: choice + times ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
          <div role="radiogroup" aria-label={`Times ${firstName} can pick`} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <ChoiceCard checked={!isOwn} disabled={!canEdit} onPick={chooseStandard}
              title="Your standard availability"
              text={`Same as your other clients · ${stdSum.count} dates`} />
            <ChoiceCard checked={isOwn} disabled={!canEdit} onPick={() => update(c => ({ ...c, mode: 'own' }))}
              title="Only times you choose"
              text={`For ${firstName} only · ${ownSum.count} ${ownSum.count === 1 ? 'date' : 'dates'}`} />
          </div>

          <div style={{ background: '#eef3f8', color: '#1f4e78', borderRadius: 4, padding: '9px 12px', fontSize: 13, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <span>ⓘ</span>
            <span style={{ flex: 1, minWidth: 200 }}>
              {diff === 0
                ? <>{firstName} is in your time zone.</>
                : <>{firstName} is in <b>{tzName(clientTz)}</b> ({fmtDiff(diff)}) — clients always see times in their own zone.</>}
              {isOwn && ' Your other calendars and other clients’ sessions are still checked.'}
            </span>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              <span>Sample zone</span>
              <select value={clientTz} disabled={!canEdit} onChange={e => update(c => ({ ...c, tz: e.target.value }))}
                style={{ height: 28, border: '1px solid var(--border)', borderRadius: 4, fontSize: 12, background: '#fff' }}>
                {Array.from(new Set([coachTz, 'Europe/London', 'America/New_York', 'America/Los_Angeles', 'Asia/Kolkata', 'Australia/Sydney']))
                  .map(z => <option key={z} value={z}>{tzName(z)}</option>)}
              </select>
            </label>
          </div>

          {isOwn ? (
            <div className="card" style={{ overflow: 'hidden' }}>
              <div className="card-hdr" style={{ flexWrap: 'wrap', gap: 8 }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {view === 'month' ? <>
                    <button className="btn btn-outline btn-sm" aria-label="Previous month" disabled={monthOffset === 0}
                      onClick={() => setMonthOffset(m => m - 1)}>‹</button>
                    <span style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 20, fontWeight: 400, textTransform: 'none', letterSpacing: 0, minWidth: 150, textAlign: 'center' }}>
                      {monthTitle(monthOffset)}
                    </span>
                    <button className="btn btn-outline btn-sm" aria-label="Next month" disabled={monthStartIso(monthOffset + 1) > horizon}
                      onClick={() => setMonthOffset(m => m + 1)}>›</button>
                  </> : <span>{firstName}’s times</span>}
                </span>
                <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  {canEdit && <button className="btn btn-outline btn-sm" onClick={copyStandard}>Copy from my standard times</button>}
                  <Segmented value={view} onChange={setView} />
                </span>
              </div>
              {ownSum.count === 0 && (
                <div style={{ padding: '10px 18px', fontSize: 13, color: '#6e3d10', background: '#fbf1e6' }}>
                  {firstName} has no times yet, so {firstName} can’t book or move sessions. Click days below, or copy your standard times and edit them.
                </div>
              )}
              {view === 'month' ? (
                <MonthGrid offset={monthOffset} open={own} sessions={coachSched.sessions} busy={coachSched.busy} showNames={showNames}
                  selected={selected} setSelected={setSelected} canEdit={canEdit} today={today} horizon={horizon} />
              ) : (
                <ListView open={own} sessions={coachSched.sessions} busy={coachSched.busy} showNames={showNames} canEdit={canEdit}
                  onRemove={(date, idx) => {
                    const next = { ...own }
                    const ranges = (next[date]?.ranges || []).filter((_, i) => i !== idx)
                    if (ranges.length) next[date] = { ...next[date], ranges }; else delete next[date]
                    commitOwn(next, `Removed a time on ${fmtDate(date)}`)
                  }} />
              )}
            </div>
          ) : (
            <div className="card">
              <div className="card-body" style={{ fontSize: 13.5, color: 'var(--ink-soft)', lineHeight: 1.6 }}>
                {firstName} picks from your <b>standard availability</b> — {stdSum.count} dates
                {stdSum.until && <> until {fmtDate(stdSum.until, { month: 'short', day: 'numeric' })}</>}.
                {' '}<a href="/schedule/availability">Edit your availability</a>
                <br />Choose <b>Only times you choose</b> to give {firstName} different times — for example evenings for a client abroad.
              </div>
            </div>
          )}
        </div>

        {/* ── Right: editor / preview / booking ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {isOwn && selected.length > 0 && canEdit && (
            <DayEditor key={selected.join(',')}
              selected={selected} open={own} sessions={coachSched.sessions} busy={coachSched.busy} showNames={showNames}
              onClose={() => setSelected([])}
              onSave={(dates, ranges, offeredAnyway) => {
                const next = { ...own }
                for (const d of dates) next[d] = { ranges, ...(offeredAnyway.has(d) ? { offeredAnyway: true } : {}) }
                commitOwn(next, `Saved ${dates.length} ${dates.length === 1 ? 'date' : 'dates'} for ${firstName}`)
                setSelected([])
              }}
              onClear={dates => {
                const next = { ...own }
                dates.forEach(d => delete next[d])
                commitOwn(next, `Cleared ${dates.length} ${dates.length === 1 ? 'day' : 'days'}`)
                setSelected([])
              }} />
          )}

          <ClientSees firstName={firstName} open={effective} sessions={ownSessions.map(s => s.date)} diff={diff} tz={clientTz} today={today} />

          <div className="card">
            <div className="card-hdr">Booking</div>
            <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 13.5 }}>
              <Switch checked={sched.portalBook} disabled={!canEdit} onChange={v => update(c => ({ ...c, portalBook: v }))}
                label="Can book from the portal"
                hint={portalAccess ? `${firstName} can book from these times in the client portal.` : `${firstName} has no portal access yet — this applies once the owner invites ${firstName} to the portal. Email links still work.`} />
              <Switch checked={sched.selfMove} disabled={!canEdit} onChange={v => update(c => ({ ...c, selfMove: v }))}
                label="Can move sessions without asking"
                hint={sched.selfMove ? 'Until the cut-off of the session type (default 24 h before).' : 'Every move becomes a request you accept or decline.'} />
            </div>
          </div>
        </div>
      </div>

      {confirmStd && (
        <Modal title={`Remove ${firstName}’s own times?`} onClose={() => setConfirmStd(false)} footer={
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', width: '100%' }}>
            <button className="btn btn-outline btn-sm" onClick={() => setConfirmStd(false)}>Keep own times</button>
            <button className="btn btn-dark btn-sm" onClick={() => {
              setUndo({ own, label: `Switched ${firstName} to your standard availability` })
              update(c => ({ ...c, mode: 'standard', own: {} }))
              setConfirmStd(false); setSelected([])
            }}>Use standard availability</button>
          </div>
        }>
          <p style={{ fontSize: 14, lineHeight: 1.6, margin: 0 }}>
            {firstName}’s {ownSum.count} own {ownSum.count === 1 ? 'date' : 'dates'} will be removed and {firstName} will pick
            from your standard availability instead. <b>Sessions already booked are kept.</b>
          </p>
        </Modal>
      )}

      {undo && (
        <div role="status" style={{
          position: 'fixed', left: '50%', bottom: 24, transform: 'translateX(-50%)', zIndex: 200,
          background: '#1a1714', color: '#f7f4ef', borderRadius: 6, padding: '10px 14px 10px 18px',
          display: 'flex', alignItems: 'center', gap: 16, boxShadow: 'var(--shadow-lg)', fontSize: 13.5,
        }}>
          <span>{undo.label} · preview only, not saved</span>
          <button className="btn btn-sm" style={{ background: 'transparent', color: 'var(--gold-light)' }}
            onClick={() => { const prev = undo.own; update(c => ({ ...c, mode: Object.keys(prev).length ? 'own' : c.mode, own: prev })); setUndo(null) }}>Undo</button>
        </div>
      )}
    </div>
  )
}

// ── Pieces ──────────────────────────────────────────────────────────────────────

function fmtDiff(min: number) {
  const h = Math.abs(min) / 60
  const hs = Number.isInteger(h) ? `${h}` : h.toFixed(1)
  return `${hs} h ${min > 0 ? 'ahead of' : 'behind'} you`
}

function Banner({ children }: { children: React.ReactNode }) {
  return <div style={{ background: '#eeebe6', color: 'var(--muted)', padding: '10px 14px', borderRadius: 4, fontSize: 13, marginBottom: 16 }}>{children}</div>
}

function ChoiceCard({ checked, disabled, onPick, title, text }: {
  checked: boolean; disabled: boolean; onPick: () => void; title: string; text: string
}) {
  return (
    <button type="button" role="radio" aria-checked={checked} disabled={disabled && !checked} onClick={onPick} style={{
      textAlign: 'left', fontFamily: 'inherit', padding: '12px 14px', borderRadius: 6, background: '#fff',
      border: `1.5px solid ${checked ? 'var(--navy)' : 'var(--border)'}`,
      boxShadow: checked ? '0 0 0 1px var(--navy)' : 'none',
      cursor: disabled ? 'default' : 'pointer', display: 'flex', gap: 10, alignItems: 'flex-start',
    }}>
      <span aria-hidden style={{
        width: 16, height: 16, borderRadius: '50%', flexShrink: 0, marginTop: 2,
        border: `2px solid ${checked ? 'var(--navy)' : '#b9b2a8'}`,
        background: checked ? 'radial-gradient(var(--navy) 0 4px, #fff 4.5px)' : '#fff',
      }} />
      <span><b style={{ fontSize: 13.5, color: 'var(--ink)' }}>{title}</b><br />
        <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>{text}</span></span>
    </button>
  )
}

function Switch({ checked, disabled, onChange, label, hint }: {
  checked: boolean; disabled: boolean; onChange: (v: boolean) => void; label: string; hint: string
}) {
  return (
    <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: disabled ? 'default' : 'pointer' }}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} style={{ marginTop: 3 }} />
      <span><b>{label}</b><br /><span style={{ fontSize: 12.5, color: 'var(--muted)' }}>{hint}</span></span>
    </label>
  )
}

/** Small month in the CLIENT's zone: which days they can pick, and their booked sessions. */
function ClientSees({ firstName, open, sessions, diff, tz, today }: {
  firstName: string; open: OpenTimes; sessions: string[]; diff: number; tz: string; today: string
}) {
  const [offset, setOffset] = useState(0)
  // Shift every open range start into the client's zone.
  const slots = useMemo(() => Object.keys(open).filter(d => d >= today).sort().flatMap(d =>
    open[d].ranges.map(r => { const [cd, ct] = shift(d, r.start, diff); const [, ce] = shift(d, r.end, diff); return { date: cd, start: ct, end: ce } })
  ), [open, diff, today])
  const openDays = new Set(slots.map(s => s.date))
  const sessionDays = new Set(sessions)
  const start = parseIso(monthStartIso(offset))
  const cells = monthCells(start.getFullYear(), start.getMonth())
  const next = slots.slice(0, 3)

  return (
    <div className="card">
      <div className="card-hdr">What {firstName} sees</div>
      <div className="card-body" style={{ paddingTop: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <button className="btn btn-ghost btn-sm" aria-label="Previous month" disabled={offset === 0} onClick={() => setOffset(o => o - 1)}>‹</button>
          <span style={{ fontSize: 13, fontWeight: 600 }}>{monthTitle(offset)} <span style={{ fontWeight: 400, color: 'var(--muted)' }}>({tzName(tz)})</span></span>
          <button className="btn btn-ghost btn-sm" aria-label="Next month" disabled={offset >= 3} onClick={() => setOffset(o => o + 1)}>›</button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 3, textAlign: 'center', fontSize: 11.5 }}>
          {WEEKDAYS.map(w => <span key={w} style={{ ...capStyle, fontSize: 9.5 }}>{w[0]}</span>)}
          {cells.map((d, i) => {
            if (!d) return <span key={`p${i}`} />
            const isSession = sessionDays.has(d)
            const isOpen = openDays.has(d)
            return (
              <span key={d} title={isSession ? 'Booked session' : isOpen ? 'Can pick a time' : undefined} style={{
                padding: '4px 0', borderRadius: 4, fontWeight: isOpen || isSession ? 700 : 400,
                background: isSession ? 'var(--navy)' : isOpen ? '#e6f0e9' : 'transparent',
                color: isSession ? '#fff' : isOpen ? '#2a5c35' : d < today ? '#c4bdb3' : 'var(--ink-soft)',
              }}>{parseIso(d).getDate()}</span>
            )
          })}
        </div>
        <div style={{ marginTop: 10, fontSize: 12.5, color: 'var(--ink-soft)' }}>
          {next.length
            ? <>Next times {firstName} can pick:<br />{next.map((s, i) => <span key={i} style={{ display: 'block' }}>{fmtDate(s.date)}, {fmtRange({ start: s.start, end: s.end })}</span>)}</>
            : <span style={{ color: '#a93226' }}>No times to pick — {firstName} can’t book yet.</span>}
        </div>
        <button className="btn btn-outline btn-sm" disabled style={{ marginTop: 10, width: '100%' }}
          title="The client booking page is part of U2 — not built yet">Preview {firstName}’s page → <span style={{ fontSize: 11 }}>(U2)</span></button>
        <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 6 }}>
          Fully booked times and your busy times are hidden from {firstName}.
        </div>
      </div>
    </div>
  )
}
