import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Modal } from '../../../components/ui'
import { clientsApi } from '../../../api/client'
import { useAuthStore } from '../../../store/auth'
import { useSessionTypes } from './SessionTypesTab'
import { usePreviewStore, isOpenInvitation, type Invitation } from './previewStore'
import { TIME_OPTIONS, addDays, fmtDate, fmtTime, horizonIso, iso, todayIso } from './availabilityLogic'

// "Invite clients to pick a time" (design §5.6, mock-up C8).
// Reads your REAL client list (read-only). Sending only records a SAMPLE invitation in the
// preview store — no email is sent and nothing is saved.

const EXPIRY_DAYS = [3, 7, 14, 30]          // default 14
const REMINDER_DAYS = [1, 2, 3, 5, 7]       // D8: default 3
const MAX_RECIPIENTS = 200
const fld: React.CSSProperties = { height: 36, border: '1px solid var(--border)', borderRadius: 4, padding: '0 10px', background: '#fff', fontSize: 13.5 }
const cap: React.CSSProperties = { fontSize: 11, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--muted)', marginBottom: 6, display: 'block' }

type ClientRow = { id: string; name: string; email: string }

export default function InviteClientsDialog({ onClose, onSent }: { onClose: () => void; onSent: (text: string) => void }) {
  const { user } = useAuthStore() as any
  const { invitations, addInvitation } = usePreviewStore()
  const activeTypes = useSessionTypes(s => s.types).filter(t => t.active)
  const [typeId, setTypeId] = useState(activeTypes.find(t => t.isDefault)?.id || activeTypes[0]?.id)
  const [source, setSource] = useState<'availability' | 'picked'>('availability')
  const [picked, setPicked] = useState<string[]>([])
  const [pickDate, setPickDate] = useState(iso(addDays(new Date(), 2)))
  const [pickTime, setPickTime] = useState('09:00')
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<Record<string, ClientRow>>({})
  const [message, setMessage] = useState('Hi {first name}, please pick a time for our next session.')
  const [expiry, setExpiry] = useState(14)
  const [remind, setRemind] = useState(true)
  const [remindDays, setRemindDays] = useState(3)
  const [preview, setPreview] = useState(false)
  const [tried, setTried] = useState(false)

  const { data, isLoading, isError } = useQuery({
    queryKey: ['schedule-invite-clients', search],
    queryFn: () => clientsApi.list({ search: search || undefined }).then(r => r.data),
  })
  const rows: ClientRow[] = useMemo(() => {
    const list: any[] = data?.results || data || []
    return list.map(c => ({ id: String(c.id), name: `${c.first_name || ''} ${c.last_name || ''}`.trim() || '(no name)', email: c.email || '' }))
  }, [data])
  const total: number | undefined = data?.count

  // Names already waiting in an open invitation (sample data) — shown as a tag (§5.6).
  const waitingNames = new Set(invitations.filter(isOpenInvitation)
    .flatMap(i => i.recipients.filter(r => r.status === 'sent' || r.status === 'opened').map(r => r.name)))

  const chosen = Object.values(selected)
  const type = activeTypes.find(t => t.id === typeId)
  const errors: string[] = []
  if (!chosen.length) errors.push('Pick at least one client.')
  if (chosen.length > MAX_RECIPIENTS) errors.push(`At most ${MAX_RECIPIENTS} clients per invitation.`)
  if (source === 'picked' && !picked.length) errors.push('Add at least one time, or use your availability.')
  if (!message.trim()) errors.push('Write a short message.')

  const toggle = (c: ClientRow) => setSelected(s => {
    const n = { ...s }; if (n[c.id]) delete n[c.id]; else n[c.id] = c; return n
  })
  const selectable = rows.filter(r => r.email)
  const allVisible = selectable.length > 0 && selectable.every(r => selected[r.id])

  const addPicked = () => {
    const key = `${pickDate}T${pickTime}`
    if (pickDate < todayIso() || picked.includes(key)) return
    setPicked(p => [...p, key].sort())
  }

  const send = () => {
    setTried(true)
    if (errors.length || !type) return
    const inv: Invitation = {
      id: `inv-${Date.now()}`, sessionType: type.name, sentAt: todayIso(), expiresAt: iso(addDays(new Date(), expiry)),
      timesSource: source, pickedTimes: source === 'picked' ? picked : undefined,
      message, reminderDays: remind ? remindDays : null,
      recipients: chosen.map(c => ({ clientId: c.id, name: c.name, email: c.email, status: 'sent' as const })),
    }
    addInvitation(inv)
    onSent(`Preview — invitation recorded for ${chosen.length} client${chosen.length > 1 ? 's' : ''} (no emails sent)`)
    onClose()
  }

  const firstName = (chosen[0]?.name || 'Laura').split(' ')[0]

  return (
    <Modal title="Invite clients to pick a time" onClose={onClose} size="lg" dismissible={false} footer={
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', width: '100%', flexWrap: 'wrap' }}>
        <span style={{ flex: 1, minWidth: 220, fontSize: 12.5, color: 'var(--muted)' }}>
          Each client gets their own email and link — they never type their name or email.
        </span>
        <button className="btn btn-outline btn-sm" onClick={() => setPreview(p => !p)}>{preview ? 'Hide preview' : 'Preview email'}</button>
        <button className="btn btn-dark btn-sm" onClick={send}>
          Send to {chosen.length || 0} client{chosen.length === 1 ? '' : 's'}
        </button>
      </div>
    }>
      {/* 1 · Session */}
      <span style={cap}>1 · Session</span>
      <select style={{ ...fld, width: '100%' }} value={typeId} onChange={e => setTypeId(e.target.value)} aria-label="Session type">
        {activeTypes.map(t => <option key={t.id} value={t.id}>{t.name} · {t.minutes} min{t.isDefault ? ' (default)' : ''}</option>)}
      </select>

      {/* 2 · Times */}
      <span style={{ ...cap, marginTop: 18 }}>2 · Which times can they pick from?</span>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
        {([['availability', 'My availability', 'Each client sees the times you’ve opened (or their own times).'],
           ['picked', 'Only times I pick now', 'Just for this invitation — doesn’t change your availability.']] as const).map(([v, t, d]) => (
          <label key={v} style={{ display: 'flex', gap: 10, padding: '10px 12px', borderRadius: 6, cursor: 'pointer',
            border: `1.5px solid ${source === v ? 'var(--navy)' : 'var(--border)'}`, background: source === v ? '#f4f7fb' : '#fff' }}>
            <input type="radio" name="inv-src" checked={source === v} onChange={() => setSource(v)} />
            <span><b style={{ fontSize: 13.5 }}>{t}</b><br /><span style={{ fontSize: 12.5, color: 'var(--muted)' }}>{d}</span></span>
          </label>
        ))}
      </div>
      {source === 'picked' && (
        <div style={{ marginTop: 10, padding: 12, border: '1px solid var(--border)', borderRadius: 6 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <input type="date" style={fld} value={pickDate} min={todayIso()} max={horizonIso()} onChange={e => setPickDate(e.target.value)} aria-label="Date" />
            <select style={fld} value={pickTime} onChange={e => setPickTime(e.target.value)} aria-label="Start time">
              {TIME_OPTIONS.map(t => <option key={t} value={t}>{fmtTime(t)}</option>)}
            </select>
            <button className="btn btn-outline btn-sm" onClick={addPicked}>+ Add time</button>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
            {picked.length === 0 && <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>No times yet.</span>}
            {picked.map(k => (
              <span key={k} className="pill pill-green" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                {fmtDate(k.slice(0, 10))} · {fmtTime(k.slice(11))}
                <button aria-label="Remove time" onClick={() => setPicked(p => p.filter(x => x !== k))}
                  style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'inherit', padding: 0 }}>×</button>
              </span>
            ))}
          </div>
          <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 8 }}>The first client to confirm a time gets it; the others see the rest.</div>
        </div>
      )}

      {/* 3 · Clients */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 18, flexWrap: 'wrap', gap: 8 }}>
        <span style={cap}>3 · Clients</span>
        <span style={{ fontSize: 12.5 }}><b>{chosen.length} selected</b> · each gets their own email</span>
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input style={{ ...fld, flex: 1 }} placeholder="Search clients by name or email…" value={search}
          onChange={e => setSearch(e.target.value)} aria-label="Search clients" />
        <button className="btn btn-ghost btn-sm" disabled={!selectable.length}
          onClick={() => setSelected(s => {
            const n = { ...s }
            if (allVisible) selectable.forEach(r => delete n[r.id]); else selectable.forEach(r => { n[r.id] = r })
            return n
          })}>{allVisible ? 'Clear shown' : 'Select all shown'}</button>
      </div>
      <div style={{ border: '1px solid var(--border)', borderRadius: 6, marginTop: 8, maxHeight: 240, overflowY: 'auto' }}>
        {isLoading && <div style={{ padding: 14, fontSize: 13, color: 'var(--muted)' }}>Loading clients…</div>}
        {isError && <div style={{ padding: 14, fontSize: 13, color: '#a93226' }}>Couldn’t load clients.</div>}
        {!isLoading && !isError && rows.length === 0 && <div style={{ padding: 14, fontSize: 13, color: 'var(--muted)' }}>No clients match.</div>}
        {rows.map(c => {
          const noEmail = !c.email
          return (
            <label key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderBottom: '1px solid #f1ece3',
              cursor: noEmail ? 'not-allowed' : 'pointer', opacity: noEmail ? 0.55 : 1 }}>
              <input type="checkbox" checked={!!selected[c.id]} disabled={noEmail} onChange={() => toggle(c)} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <b style={{ fontSize: 13.5 }}>{c.name}</b>
                <span style={{ fontSize: 12.5, color: 'var(--muted)', marginLeft: 8 }}>{c.email || 'no email'}</span>
              </span>
              {noEmail && <span className="pill pill-grey">No email — can’t invite</span>}
              {!noEmail && waitingNames.has(c.name) && <span className="pill pill-gold">Already invited · waiting</span>}
            </label>
          )
        })}
        {total !== undefined && total > rows.length && (
          <div style={{ padding: '8px 12px', fontSize: 12, color: 'var(--muted)' }}>Showing {rows.length} of {total} — search to find others.</div>
        )}
      </div>

      {/* 4 · Message */}
      <label style={{ ...cap, marginTop: 18 }} htmlFor="inv-msg">4 · Message</label>
      <textarea id="inv-msg" rows={3} value={message} onChange={e => setMessage(e.target.value)}
        style={{ width: '100%', border: '1px solid var(--border)', borderRadius: 4, padding: 10, fontFamily: 'inherit', fontSize: 14, boxSizing: 'border-box' }} />
      <div style={{ fontSize: 12, color: 'var(--muted)' }}>{'{first name}'} is replaced with each client’s first name.</div>
      <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginTop: 10, fontSize: 13.5, alignItems: 'center' }}>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>Link works for
          <select style={fld} value={expiry} onChange={e => setExpiry(Number(e.target.value))}>
            {EXPIRY_DAYS.map(n => <option key={n} value={n}>{n} days</option>)}
          </select>
        </label>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input type="checkbox" checked={remind} onChange={e => setRemind(e.target.checked)} />
          Remind anyone who hasn’t booked after
          <select style={fld} value={remindDays} disabled={!remind} onChange={e => setRemindDays(Number(e.target.value))}>
            {REMINDER_DAYS.filter(n => n < expiry).map(n => <option key={n} value={n}>{n} day{n > 1 ? 's' : ''}</option>)}
          </select>
        </label>
      </div>

      {tried && errors.length > 0 && (
        <div role="alert" style={{ background: '#fae8e1', color: '#8b3a1f', borderRadius: 4, padding: '8px 12px', fontSize: 13, marginTop: 14 }}>
          {errors.map(e => <div key={e}>{e}</div>)}
        </div>
      )}

      {preview && (
        <div style={{ marginTop: 16, background: '#ece7df', padding: 16, borderRadius: 6 }}>
          <div style={{ ...cap, marginBottom: 8 }}>Email preview · {chosen[0] ? chosen[0].name : 'sample client'}</div>
          <div style={{ background: '#fff', borderRadius: 8, overflow: 'hidden', boxShadow: 'var(--shadow-sm)' }}>
            <div style={{ padding: '14px 20px', borderBottom: '1px solid #eee', fontFamily: "'Cormorant Garamond', serif", fontSize: 20, color: 'var(--navy)' }}>
              {(user as any)?.workspace_name || 'Your workspace'}
            </div>
            <div style={{ padding: '16px 20px', fontSize: 14, lineHeight: 1.6 }}>
              <p style={{ margin: '0 0 10px', whiteSpace: 'pre-wrap' }}>{message.replace(/\{first name\}/g, firstName)}</p>
              <p style={{ margin: '0 0 12px' }}>{type?.name} · {type?.minutes} minutes with {user?.full_name || 'your coach'}.</p>
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Tap a time to book it</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
                {(source === 'picked' && picked.length ? picked.slice(0, 3).map(k => `${fmtDate(k.slice(0, 10))} · ${fmtTime(k.slice(11))}`)
                  : ['Tue · 9:00 am', 'Tue · 9:30 am', 'Fri · 4:00 pm']).map(t =>
                  <span key={t} style={{ border: '1px solid var(--border)', borderRadius: 4, padding: '5px 9px', fontSize: 12, fontWeight: 700, color: 'var(--navy)' }}>{t}</span>)}
              </div>
              <span style={{ display: 'inline-block', background: 'var(--navy)', color: '#fff', padding: '10px 16px', borderRadius: 4, fontSize: 12, fontWeight: 700, letterSpacing: '.07em' }}>PICK A TIME</span>
              <p style={{ margin: '12px 0 0', fontSize: 12.5, color: 'var(--muted)' }}>
                This link is just for {firstName} and works until {fmtDate(iso(addDays(new Date(), expiry)), { month: 'short', day: 'numeric' })}.
              </p>
            </div>
          </div>
        </div>
      )}
    </Modal>
  )
}
