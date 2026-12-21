import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Modal, useToast } from '../../../components/ui'
import { useAuthStore } from '../../../store/auth'
import { DEMO_WORKSPACE_SLUG } from '../../../constants/demo'
import {
  usePreviewStore, isOpenInvitation, waitingCount, bookedCount, SAMPLE_NEXT_TIMES,
  type PendingRequest, type CalendarConn,
} from './previewStore'

// Calendar tab side panels + dialogs (design §5.1, §5.3, §5.9a; mock-ups C1, C7, C11).
// SAMPLE DATA preview — nothing is saved and no email is sent.

const panel: React.CSSProperties = { background: '#fff', border: '1px solid var(--border)', borderRadius: 8, padding: '14px 16px' }
const panelTitle: React.CSSProperties = { fontSize: 10, letterSpacing: '.12em', fontWeight: 700, color: 'var(--muted)', marginBottom: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }

export function useScheduleReadOnly() {
  const { user, workspace } = useAuthStore() as any
  const isDemo = workspace?.slug === DEMO_WORKSPACE_SLUG
  const canEdit = !isDemo && (user?.role === 'business_owner' || !!user?.tab_permissions?.activities?.edit)
  return { isDemo, canEdit }
}

/** Panels shown above the existing Mini calendar / Status / Upcoming panels. */
export function ScheduleSidePanels() {
  const { requests, invitations, calendars } = usePreviewStore()
  const [openReq, setOpenReq] = useState<PendingRequest | null>(null)
  const [showCals, setShowCals] = useState(false)
  const { show, el } = useToast()
  const openInv = invitations.filter(isOpenInvitation)
  const { canEdit } = useScheduleReadOnly()

  return (
    <>
      {requests.length > 0 && (
        <div style={{ ...panel, borderColor: '#e5cf96', background: '#fffaf0' }}>
          <div style={panelTitle}>NEEDS YOUR OK <span className="pill pill-gold">{requests.length}</span></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {requests.map(r => (
              <div key={r.id} style={{ fontSize: 12.5, lineHeight: 1.45 }}>
                <b>{r.clientName}</b> {r.kind === 'move' ? 'asked to move' : 'asked to book'}<br />
                {r.kind === 'move' && <span style={{ color: 'var(--muted)', textDecoration: 'line-through' }}>{r.currentTime}</span>}
                {r.kind === 'move' && <br />}
                <b>{r.requestedTime}</b><br />
                <span style={{ color: 'var(--muted)', fontSize: 11.5 }}>Held until {r.holdUntil}</span>
                <div style={{ marginTop: 6 }}>
                  <button className="btn btn-outline btn-sm" style={{ padding: '4px 10px' }} onClick={() => setOpenReq(r)}>Review</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={panel}>
        <div style={panelTitle}>OPEN INVITATIONS <Link to="/schedule/invitations" style={{ fontSize: 11, letterSpacing: 0, fontWeight: 500 }}>View all</Link></div>
        {openInv.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--muted)', fontStyle: 'italic' }}>None open</div>
        ) : openInv.slice(0, 2).map(i => {
          const total = i.recipients.length, booked = bookedCount(i)
          return (
            <div key={i.id} style={{ fontSize: 12.5, marginBottom: 8 }}>
              <b>{i.sessionType}</b> · {total} client{total > 1 ? 's' : ''}
              <div style={{ height: 5, background: '#eeebe6', borderRadius: 3, overflow: 'hidden', margin: '6px 0 4px' }}>
                <div style={{ width: `${(booked / total) * 100}%`, height: '100%', background: 'var(--success)' }} />
              </div>
              <span style={{ color: 'var(--muted)', fontSize: 11.5 }}>{booked} booked · {waitingCount(i)} waiting</span>
            </div>
          )
        })}
      </div>

      <div style={panel}>
        <div style={panelTitle}>YOUR CALENDARS</div>
        {calendars.map(c => (
          <div key={c.id} style={{ fontSize: 12.5, display: 'flex', gap: 6, alignItems: 'baseline', marginBottom: 4 }}>
            <span style={{ color: c.failing ? '#b3261e' : 'var(--success)' }}>●</span>
            <span><b>{c.name}</b> <span style={{ color: c.failing ? '#b3261e' : 'var(--muted)' }}>{c.failing ? 'disconnected' : c.lastSync}</span></span>
          </div>
        ))}
        {canEdit && <button className="btn btn-ghost btn-sm" style={{ paddingLeft: 0, marginTop: 4 }} onClick={() => setShowCals(true)}>Manage calendars</button>}
      </div>

      {openReq && <RequestDialog req={openReq} onClose={() => setOpenReq(null)} onDone={show} />}
      {el}
      {showCals && <CalendarsDialog onClose={() => setShowCals(false)} />}
    </>
  )
}

/** Red banner on all Schedule tabs while a connected calendar is failing (§5.3, D7). */
export function CalendarFailingBanner() {
  const { calendars, setCalendars } = usePreviewStore()
  const bad = calendars.filter(c => c.failing)
  if (!bad.length) return null
  return (
    <div role="alert" style={{
      background: '#fae8e1', color: '#8b3a1f', padding: '10px 28px', fontSize: 13.5, borderBottom: '1px solid #efc9c1',
      display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap', flexShrink: 0,
    }}>
      <b>{bad.map(c => c.name).join(' and ')} calendar disconnected</b>
      <span style={{ flex: 1, minWidth: 260 }}>Busy times there aren’t being checked, so clients may book times you’re busy. Your open times are still offered.</span>
      <button className="btn btn-dark btn-sm" onClick={() => setCalendars(cs => cs.map(c => ({ ...c, failing: false, lastSync: 'just now' })))}>Reconnect</button>
    </div>
  )
}

// ── Request: accept / decline (§5.9a, C11) ─────────────────────────────────────
export function RequestDialog({ req, onClose, onDone }: { req: PendingRequest; onClose: () => void; onDone: (text: string) => void }) {
  const resolve = usePreviewStore(s => s.resolveRequest)
  const { canEdit } = useScheduleReadOnly()
  const first = req.clientName.split(' ')[0]
  const [declining, setDeclining] = useState(false)
  const [msg, setMsg] = useState(`Hi ${first}, that time doesn't work for me. Could one of these suit you instead?`)
  const [addTimes, setAddTimes] = useState(true)

  const done = (text: string) => { resolve(req.id); onDone(text); onClose() }

  if (declining) return (
    <Modal title={`Decline ${first}’s request`} onClose={onClose} footer={
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', width: '100%' }}>
        <button className="btn btn-outline btn-sm" onClick={() => setDeclining(false)}>Back</button>
        <button className="btn btn-dark btn-sm" disabled={!msg.trim()} onClick={() => done('Preview — declined (no email sent)')}>Send &amp; decline</button>
      </div>
    }>
      <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }} htmlFor="decline-msg">Message to {first}</label>
      <textarea id="decline-msg" className="form-input" value={msg} onChange={e => setMsg(e.target.value)} rows={4}
        style={{ width: '100%', border: '1px solid var(--border)', borderRadius: 4, padding: 10, fontFamily: 'inherit', fontSize: 14, boxSizing: 'border-box' }} />
      <label style={{ display: 'flex', gap: 8, fontSize: 13.5, marginTop: 12, alignItems: 'center' }}>
        <input type="checkbox" checked={addTimes} onChange={e => setAddTimes(e.target.checked)} />
        Add my next open times to the email ({first} can tap one)
      </label>
      {addTimes && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
        {SAMPLE_NEXT_TIMES.map(t => <span key={t} className="pill pill-green">{t}</span>)}
      </div>}
      <p style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 12 }}>
        {req.kind === 'move' ? `${first}’s current session (${req.currentTime}) stays booked.` : 'The held time is released.'}
      </p>
    </Modal>
  )

  return (
    <Modal title={req.kind === 'move' ? `${first} asked to move a session` : 'New booking request'} onClose={onClose} footer={
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', width: '100%' }}>
        <button className="btn btn-outline btn-sm" disabled={!canEdit} onClick={() => setDeclining(true)}>Decline…</button>
        <button className="btn btn-dark btn-sm" disabled={!canEdit}
          onClick={() => done(`Preview — accepted, ${first} would be emailed (not sent)`)}>
          {req.kind === 'move' ? 'Accept · move it' : 'Accept booking'}
        </button>
      </div>
    }>
      <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: '8px 12px', fontSize: 14 }}>
        <span style={{ color: 'var(--muted)' }}>Client</span><b>{req.clientName}</b>
        <span style={{ color: 'var(--muted)' }}>Session</span><span>{req.sessionType}</span>
        {req.kind === 'move' && <><span style={{ color: 'var(--muted)' }}>Now</span><span style={{ textDecoration: 'line-through' }}>{req.currentTime}</span></>}
        <span style={{ color: 'var(--muted)' }}>{req.kind === 'move' ? 'Asked for' : 'Time'}</span><b>{req.requestedTime}</b>
        {req.via && <><span style={{ color: 'var(--muted)' }}>Via</span><span>{req.via}</span></>}
      </div>
      {req.note && <div style={{ background: 'var(--paper)', borderRadius: 4, padding: '10px 12px', marginTop: 14, fontSize: 13.5 }}>
        <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '.08em', color: 'var(--muted)' }}>{req.clientName.split(' ')[0].toUpperCase()}’S NOTE</div>“{req.note}”</div>}
      <div style={{ background: '#fbf1d6', color: '#5c4510', borderRadius: 4, padding: '10px 12px', marginTop: 12, fontSize: 13 }}>
        {req.kind === 'move' ? 'Asked inside the cut-off. ' : 'This session type needs your approval. '}
        The time is <b>held for {first} until {req.holdUntil}</b> (48 h). If you don’t answer, it’s released
        {req.kind === 'move' ? ' and the current time stays.' : '.'}
      </div>
    </Modal>
  )
}

// ── Connected calendars (§5.3, C7) ──────────────────────────────────────────────
const MAX_LINKS = 2
const linkOk = (u: string) => /^(https|webcal):\/\/\S+\.\S+/i.test(u.trim())

export function CalendarsDialog({ onClose }: { onClose: () => void }) {
  const { calendars, setCalendars } = usePreviewStore()
  const [adding, setAdding] = useState<null | 'google' | 'link'>(null)
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const [tried, setTried] = useState(false)
  const [removing, setRemoving] = useState<CalendarConn | null>(null)
  const hasGoogle = calendars.some(c => c.kind === 'google')
  const links = calendars.filter(c => c.kind === 'link').length
  const canAdd = !hasGoogle || links < MAX_LINKS
  const update = (id: string, patch: Partial<CalendarConn>) => setCalendars(cs => cs.map(c => c.id === id ? { ...c, ...patch } : c))

  const addLink = () => {
    setTried(true)
    if (!linkOk(url) || !name.trim()) return
    setCalendars(cs => [...cs, { id: `cal-${Date.now()}`, kind: 'link', name: name.trim(), detail: 'calendar link (read-only)', hideBusy: true, addSessions: false, failing: false, lastSync: 'reading busy times… (about a minute)' }])
    setAdding(null); setUrl(''); setName(''); setTried(false)
  }

  return (
    <Modal title="Your calendars" onClose={onClose} size="lg" footer={
      <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', width: '100%', alignItems: 'center' }}>
        <span style={{ fontSize: 12, color: 'var(--muted)' }}>Preview · sample data, nothing is connected</span>
        <button className="btn btn-dark btn-sm" onClick={onClose}>Done</button>
      </div>
    }>
      <p style={{ fontSize: 13, color: 'var(--muted)', marginTop: 0 }}>
        CoachOS reads only <b>when</b> you’re busy — never titles, guests or descriptions. Up to 1 Google + {MAX_LINKS} calendar links.
      </p>
      {calendars.map(c => (
        <div key={c.id} style={{ border: '1px solid var(--border)', borderRadius: 6, padding: '12px 14px', marginBottom: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ color: c.failing ? '#b3261e' : 'var(--success)' }}>●</span>
            <b>{c.name}</b>
            <span style={{ fontSize: 12.5, color: c.failing ? '#b3261e' : 'var(--muted)' }}>{c.failing ? 'disconnected' : `${c.detail} · ${c.lastSync}`}</span>
            <span style={{ flex: 1 }} />
            {c.failing && <button className="btn btn-dark btn-sm" onClick={() => update(c.id, { failing: false, lastSync: 'just now' })}>Reconnect</button>}
            <button className="btn btn-ghost btn-sm" onClick={() => setRemoving(c)}>Remove</button>
          </div>
          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginTop: 8, fontSize: 13 }}>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" checked={c.hideBusy} onChange={e => update(c.id, { hideBusy: e.target.checked })} />
              Hide my busy times from clients
            </label>
            {c.kind === 'google' && <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" checked={c.addSessions} onChange={e => update(c.id, { addSessions: e.target.checked })} />
              Add new sessions to this calendar
            </label>}
            <label style={{ display: 'flex', gap: 6, alignItems: 'center', color: 'var(--muted)' }} title="Preview only — to see the red banner">
              <input type="checkbox" checked={c.failing} onChange={e => update(c.id, { failing: e.target.checked })} />
              Preview: show as disconnected
            </label>
          </div>
        </div>
      ))}

      {removing && (
        <div style={{ background: '#fae8e1', color: '#8b3a1f', borderRadius: 4, padding: '10px 12px', fontSize: 13.5, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
          <span style={{ flex: 1 }}>Remove {removing.name}? Its busy times will no longer hide your open times.</span>
          <button className="btn btn-outline btn-sm" onClick={() => setRemoving(null)}>Keep</button>
          <button className="btn btn-danger btn-sm" onClick={() => { setCalendars(cs => cs.filter(x => x.id !== removing.id)); setRemoving(null) }}>Remove</button>
        </div>
      )}

      {!adding && canAdd && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {!hasGoogle && <button className="btn btn-outline btn-sm" onClick={() => setAdding('google')}>+ Connect Google</button>}
          {links < MAX_LINKS && <button className="btn btn-outline btn-sm" onClick={() => setAdding('link')}>+ Add a calendar link ({MAX_LINKS - links} left)</button>}
        </div>
      )}
      {!canAdd && !adding && <p style={{ fontSize: 12.5, color: 'var(--muted)' }}>You’ve connected the maximum (1 Google + {MAX_LINKS} links).</p>}

      {adding === 'google' && (
        <div style={{ border: '1px solid var(--border)', borderRadius: 6, padding: 14 }}>
          <p style={{ fontSize: 13.5, marginTop: 0 }}>You’d be sent to Google to sign in. CoachOS then reads your busy times and adds new sessions to this calendar.</p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-outline btn-sm" onClick={() => setAdding(null)}>Cancel</button>
            <button className="btn btn-dark btn-sm" onClick={() => {
              setCalendars(cs => [{ id: 'cal-g', kind: 'google', name: 'Google', detail: 'your Google account', hideBusy: true, addSessions: true, failing: false, lastSync: 'reading busy times…' }, ...cs])
              setAdding(null)
            }}>Continue (preview)</button>
          </div>
        </div>
      )}

      {adding === 'link' && (
        <div style={{ border: '1px solid var(--border)', borderRadius: 6, padding: 14 }}>
          <label style={{ display: 'block', fontSize: 13, fontWeight: 600 }} htmlFor="cal-url">Calendar link</label>
          <input id="cal-url" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://outlook.office365.com/owa/calendar/…/calendar.ics"
            style={{ width: '100%', height: 36, border: `1px solid ${tried && !linkOk(url) ? '#c0392b' : 'var(--border)'}`, borderRadius: 4, padding: '0 10px', margin: '6px 0 4px', boxSizing: 'border-box' }} />
          {tried && !linkOk(url) && <div style={{ color: '#a93226', fontSize: 12 }}>Paste the full link — it starts with https:// or webcal://</div>}
          <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginTop: 10 }} htmlFor="cal-name">Name</label>
          <input id="cal-name" value={name} onChange={e => setName(e.target.value)} placeholder="Work Outlook"
            style={{ width: '100%', height: 36, border: `1px solid ${tried && !name.trim() ? '#c0392b' : 'var(--border)'}`, borderRadius: 4, padding: '0 10px', marginTop: 6, boxSizing: 'border-box' }} />
          <div style={{ background: 'var(--paper)', borderRadius: 4, padding: '10px 12px', fontSize: 12.5, lineHeight: 1.6, marginTop: 10 }}>
            <b>How to find it</b><br />
            Outlook ▸ Settings ▸ Calendar ▸ Shared calendars ▸ Publish ▸ ICS link<br />
            Google ▸ Settings ▸ your calendar ▸ “Secret address in iCal format”<br />
            iCloud ▸ Share calendar ▸ Public calendar
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button className="btn btn-outline btn-sm" onClick={() => { setAdding(null); setTried(false) }}>Cancel</button>
            <button className="btn btn-dark btn-sm" onClick={addLink}>Connect</button>
          </div>
        </div>
      )}
    </Modal>
  )
}
