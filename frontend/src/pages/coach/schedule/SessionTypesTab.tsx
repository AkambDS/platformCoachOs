import { useState } from 'react'
import { create } from 'zustand'
import { Modal } from '../../../components/ui'
import { useAuthStore } from '../../../store/auth'
import { DEMO_WORKSPACE_SLUG } from '../../../constants/demo'

// Settings → Scheduling (design_coach_availability_v2.md §5.4, mock-up C6).
// UI preview on SAMPLE DATA — kept in component state, nothing is saved.

export type BookingMode = 'instant' | 'approve'
export type Cutoff = 'any' | '12' | '24' | '48' | 'ask'
export type Location = 'zoom' | 'phone' | 'in_person'
export type SessionType = {
  id: string; name: string; color: string; minutes: number; location: Location
  mode: BookingMode; noticeHours: number; gapMinutes: number
  rescheduleCutoff: Cutoff; cancelCutoff: Cutoff; isDefault: boolean; active: boolean
}

export const LENGTHS = [15, 30, 45, 50, 60, 75, 90, 120]
export const NOTICE_HOURS = [0, 1, 2, 4, 12, 24, 48]          // D3: default 24 h
export const GAP_MINUTES = [0, 5, 10, 15, 30]                 // D11: default 0
export const CUTOFFS: { v: Cutoff; label: string }[] = [      // D10: default 24 h
  { v: 'any', label: 'Any time' }, { v: '12', label: 'Until 12 h before' },
  { v: '24', label: 'Until 24 h before' }, { v: '48', label: 'Until 48 h before' },
  { v: 'ask', label: 'Always ask me' },
]
const COLORS = ['#1a2f4e', '#b8922e', '#3d6e4a', '#2d6a9f', '#a0522d', '#6e4a8a']
const LOCATION_LABEL: Record<Location, string> = { zoom: 'Zoom', phone: 'Phone', in_person: 'In person' }

/** A new workspace starts with exactly this type (§5.4). */
export const DEFAULT_TYPE: Omit<SessionType, 'id'> = {
  name: 'Coaching session', color: '#1a2f4e', minutes: 50, location: 'zoom', mode: 'instant',
  noticeHours: 24, gapMinutes: 0, rescheduleCutoff: '24', cancelCutoff: '24', isDefault: true, active: true,
}

export const SAMPLE_TYPES: SessionType[] = [
  // The current customer's type uses 4 h notice (D3).
  { ...DEFAULT_TYPE, id: 't1', name: 'One-on-One Coaching', noticeHours: 4 },
  { ...DEFAULT_TYPE, id: 't2', name: 'Discovery Call', color: '#b8922e', minutes: 30, location: 'phone',
    mode: 'approve', isDefault: false },
]

/** Shared preview state so Settings edits show up in the Invite dialog (sample data, in memory). */
export const useSessionTypes = create<{ types: SessionType[]; setTypes: (fn: (t: SessionType[]) => SessionType[]) => void }>(set => ({
  types: SAMPLE_TYPES,
  setTypes: fn => set(s => ({ types: fn(s.types) })),
}))

export const noticeLabel = (h: number) => h === 0 ? 'No notice' : `Notice ${h} h`
export const cutoffShort = (c: Cutoff) =>
  c === 'any' ? 'any time' : c === 'ask' ? 'always ask' : `≤ ${c} h`

export default function SessionTypesTab() {
  const { workspace } = useAuthStore() as any
  const isDemo = workspace?.slug === DEMO_WORKSPACE_SLUG
  const { types, setTypes } = useSessionTypes()
  const [editing, setEditing] = useState<SessionType | null>(null)
  const [confirmOff, setConfirmOff] = useState<SessionType | null>(null)

  const save = (t: SessionType) => {
    setTypes(prev => {
      let next = prev.some(x => x.id === t.id) ? prev.map(x => x.id === t.id ? t : x) : [...prev, t]
      // Exactly one default; a default must be active.
      if (t.isDefault) next = next.map(x => ({ ...x, isDefault: x.id === t.id }))
      if (!next.some(x => x.isDefault && x.active)) {
        const first = next.find(x => x.active); if (first) next = next.map(x => ({ ...x, isDefault: x.id === first.id }))
      }
      return next
    })
    setEditing(null)
  }

  const active = types.filter(t => t.active)
  const inactive = types.filter(t => !t.active)

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap', marginBottom: 18 }}>
        <div style={{ flex: 1, minWidth: 280 }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>
            Session types <span className="pill pill-gold" style={{ marginLeft: 6 }}>Preview · sample data</span>
          </div>
          <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 4, maxWidth: 640 }}>
            What clients can book from an invitation or the portal. These rules apply to <b>clients only</b> —
            you can always book any time from the Schedule page.
          </div>
        </div>
        <button className="btn btn-dark" disabled={isDemo}
          onClick={() => setEditing({ ...DEFAULT_TYPE, id: `new-${Date.now()}`, name: '', isDefault: types.length === 0 })}>
          + New session type
        </button>
      </div>

      {isDemo && (
        <div style={{ background: '#eeebe6', color: 'var(--muted)', padding: '10px 14px', borderRadius: 4, fontSize: 13, marginBottom: 16 }}>
          Off in demo — session types can be viewed but not changed.
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 16 }}>
        {active.map(t => (
          <TypeCard key={t.id} t={t} disabled={isDemo}
            onEdit={() => setEditing({ ...t })}
            onOff={() => setConfirmOff(t)} />
        ))}
      </div>

      {inactive.length > 0 && (
        <div style={{ marginTop: 22 }}>
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--muted)', marginBottom: 8 }}>Turned off</div>
          {inactive.map(t => (
            <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0', borderTop: '1px solid var(--border)', fontSize: 13.5 }}>
              <span style={{ flex: 1, color: 'var(--muted)' }}>{t.name} · {t.minutes} min</span>
              <button className="btn btn-outline btn-sm" disabled={isDemo}
                onClick={() => save({ ...t, active: true })}>Turn on</button>
            </div>
          ))}
        </div>
      )}

      {editing && <EditTypeModal value={editing} onClose={() => setEditing(null)} onSave={save}
        canUnsetDefault={types.filter(x => x.active).length > 1} />}

      {confirmOff && (
        <Modal title="Turn off this session type?" onClose={() => setConfirmOff(null)} footer={
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', width: '100%' }}>
            <button className="btn btn-outline btn-sm" onClick={() => setConfirmOff(null)}>Keep it</button>
            <button className="btn btn-dark btn-sm" onClick={() => { save({ ...confirmOff, active: false }); setConfirmOff(null) }}>Turn off</button>
          </div>
        }>
          <p style={{ fontSize: 14, margin: 0, lineHeight: 1.6 }}>
            Clients can no longer book <b>{confirmOff.name}</b>. Sessions already booked stay as they are,
            and open invitation links for it will say "no longer available". You can turn it back on any time.
          </p>
        </Modal>
      )}
    </div>
  )
}

function TypeCard({ t, onEdit, onOff, disabled }: { t: SessionType; onEdit: () => void; onOff: () => void; disabled: boolean }) {
  return (
    <div className="card" style={{ borderTop: `4px solid ${t.color}`, padding: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
        <b style={{ fontSize: 15 }}>{t.name}</b>
        {t.isDefault && <span className="pill pill-blue">Default</span>}
      </div>
      <div style={{ fontSize: 13, color: 'var(--muted)', margin: '4px 0 10px' }}>{t.minutes} min · {LOCATION_LABEL[t.location]}</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <span className={`pill ${t.mode === 'instant' ? 'pill-green' : 'pill-gold'}`}>{t.mode === 'instant' ? 'Instant' : 'I approve'}</span>
        <span className="pill pill-grey">{noticeLabel(t.noticeHours)}</span>
        {t.gapMinutes > 0 && <span className="pill pill-grey">Gap {t.gapMinutes} min</span>}
        <span className="pill pill-grey">Move {cutoffShort(t.rescheduleCutoff)}</span>
        <span className="pill pill-grey">Cancel {cutoffShort(t.cancelCutoff)}</span>
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 12, borderTop: '1px solid #ede9e1', paddingTop: 10 }}>
        <button className="btn btn-outline btn-sm" onClick={onEdit} disabled={disabled}>Edit</button>
        <a className="btn btn-outline btn-sm" href="/schedule" style={{ textDecoration: 'none' }}>Invite clients</a>
        {!t.isDefault && <button className="btn btn-ghost btn-sm" onClick={onOff} disabled={disabled} style={{ marginLeft: 'auto' }}>Turn off</button>}
      </div>
    </div>
  )
}

const lbl: React.CSSProperties = { fontSize: 13.5, color: 'var(--ink-soft)' }
const ctl: React.CSSProperties = { height: 36, border: '1px solid var(--border)', borderRadius: 4, padding: '0 10px', background: '#fff', fontSize: 13.5 }
const hint: React.CSSProperties = { fontSize: 12, color: 'var(--muted)' }
const section: React.CSSProperties = { fontSize: 11, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--muted)', margin: '16px 0 4px' }

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '200px minmax(0,1fr)', gap: 12, alignItems: 'center', padding: '7px 0' }}>
      <span style={lbl}>{label}</span>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>{children}</div>
    </div>
  )
}

function EditTypeModal({ value, onClose, onSave, canUnsetDefault }: {
  value: SessionType; onClose: () => void; onSave: (t: SessionType) => void; canUnsetDefault: boolean
}) {
  const [t, setT] = useState<SessionType>(value)
  const set = <K extends keyof SessionType>(k: K, v: SessionType[K]) => setT(p => ({ ...p, [k]: v }))
  const nameErr = !t.name.trim() ? 'Give this session type a name.' : ''
  const isNew = value.id.startsWith('new-')
  return (
    <Modal title={isNew ? 'New session type' : `Edit · ${value.name}`} onClose={onClose} size="lg" dismissible={false} footer={
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', width: '100%' }}>
        <button className="btn btn-outline btn-sm" onClick={onClose}>Cancel</button>
        <button className="btn btn-dark btn-sm" disabled={!!nameErr} onClick={() => onSave({ ...t, name: t.name.trim() })}>Save</button>
      </div>
    }>
      <Row label="Name">
        <input style={{ ...ctl, flex: 1, minWidth: 220 }} value={t.name} autoFocus placeholder="e.g. One-on-One Coaching"
          onChange={e => set('name', e.target.value)} aria-invalid={!!nameErr} />
        {nameErr && <span style={{ ...hint, color: '#a93226', width: '100%' }}>{nameErr}</span>}
      </Row>
      <Row label="Colour">
        {COLORS.map(c => (
          <button key={c} type="button" aria-label={`Colour ${c}`} aria-pressed={t.color === c} onClick={() => set('color', c)}
            style={{ width: 24, height: 24, borderRadius: '50%', background: c, cursor: 'pointer',
              border: t.color === c ? '3px solid #fff' : 'none', boxShadow: t.color === c ? `0 0 0 2px ${c}` : 'none' }} />
        ))}
      </Row>
      <Row label="Length">
        <select style={ctl} value={t.minutes} onChange={e => set('minutes', Number(e.target.value))}>
          {LENGTHS.map(m => <option key={m} value={m}>{m} min</option>)}
        </select>
      </Row>
      <Row label="Location">
        {(['zoom', 'phone', 'in_person'] as Location[]).map(l => (
          <label key={l} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13.5 }}>
            <input type="radio" name="loc" checked={t.location === l} onChange={() => set('location', l)} />
            {LOCATION_LABEL[l]}{l === 'zoom' && <span style={hint}>(link made automatically)</span>}
          </label>
        ))}
      </Row>

      <div style={section}>Booking</div>
      <Row label="When a client picks a time">
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13.5 }}>
          <input type="radio" name="mode" checked={t.mode === 'instant'} onChange={() => set('mode', 'instant')} /> <b>Confirm instantly</b>
        </label>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13.5 }}>
          <input type="radio" name="mode" checked={t.mode === 'approve'} onChange={() => set('mode', 'approve')} /> I approve each booking
          <span style={hint}>(the time is held 48 h)</span>
        </label>
      </Row>
      <Row label="Minimum notice">
        <select style={ctl} value={t.noticeHours} onChange={e => set('noticeHours', Number(e.target.value))}>
          {NOTICE_HOURS.map(h => <option key={h} value={h}>{h === 0 ? 'None' : `${h} hour${h > 1 ? 's' : ''}`}</option>)}
        </select>
        <span style={hint}>clients can’t book closer than this</span>
      </Row>
      <Row label="Gap after each session">
        <select style={ctl} value={t.gapMinutes} onChange={e => set('gapMinutes', Number(e.target.value))}>
          {GAP_MINUTES.map(m => <option key={m} value={m}>{m === 0 ? 'None' : `${m} min`}</option>)}
        </select>
      </Row>

      <div style={section}>Client changes</div>
      <Row label="Clients can reschedule">
        <select style={ctl} value={t.rescheduleCutoff} onChange={e => set('rescheduleCutoff', e.target.value as Cutoff)}>
          {CUTOFFS.map(c => <option key={c.v} value={c.v}>{c.label}</option>)}
        </select>
        <span style={hint}>after that → a request to you</span>
      </Row>
      <Row label="Clients can cancel">
        <select style={ctl} value={t.cancelCutoff} onChange={e => set('cancelCutoff', e.target.value as Cutoff)}>
          {CUTOFFS.map(c => <option key={c.v} value={c.v}>{c.label}</option>)}
        </select>
        <span style={hint}>after that → “contact your coach”</span>
      </Row>
      <Row label="Default">
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13.5 }}>
          <input type="checkbox" checked={t.isDefault} disabled={value.isDefault && !canUnsetDefault}
            onChange={e => set('isDefault', e.target.checked)} />
          Pre-selected when you invite clients or a client books from the portal
        </label>
      </Row>
    </Modal>
  )
}
