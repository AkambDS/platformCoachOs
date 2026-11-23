import { useState } from 'react'

type Affiliation = { id: number; name: string; color: string }

// Multi-select for a client's affiliations (Settings → Affiliation list), used on New Client
// and the client edit form. A dropdown rather than one pill per option so it stays one row
// with 10+ affiliations; a search box appears once the list is long enough to need it.
export default function AffiliationPicker({ options, value, onChange, emptyHint }: {
  options: Affiliation[]
  value: number[]
  onChange: (ids: number[]) => void
  emptyHint?: string
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')

  if (options.length === 0) {
    return <div style={{ fontSize: 12, color: 'var(--muted)', paddingTop: 6 }}>{emptyHint || 'No affiliations set up yet.'}</div>
  }

  const byId = new Map(options.map(a => [a.id, a]))
  const selected = value.map(id => byId.get(id)).filter(Boolean) as Affiliation[]
  const toggle = (id: number) => onChange(value.includes(id) ? value.filter(x => x !== id) : [...value, id])
  const shown = options.filter(a => a.name.toLowerCase().includes(q.trim().toLowerCase()))

  return (
    <div style={{ position: 'relative' }}>
      <div className="finput" role="button" tabIndex={0} aria-haspopup="listbox" aria-expanded={open}
        onClick={() => setOpen(o => !o)}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(o => !o) } }}
        style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, cursor: 'pointer', minHeight: 40, height: 'auto' }}>
        {selected.length === 0 && <span style={{ color: 'var(--muted)' }}>Select affiliations…</span>}
        {selected.map(a => (
          <span key={a.id} style={{
            display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 600,
            padding: '2px 4px 2px 9px', borderRadius: 12, background: a.color + '1f', color: a.color,
            border: `1px solid ${a.color}55`,
          }}>
            {a.name}
            <button type="button" aria-label={`Remove ${a.name}`}
              onClick={e => { e.stopPropagation(); toggle(a.id) }}
              style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: 14, lineHeight: 1, padding: '0 3px' }}>×</button>
          </span>
        ))}
        <span style={{ marginLeft: 'auto', fontSize: 10, opacity: 0.6 }}>▾</span>
      </div>

      {open && (
        <>
          <div style={{ position: 'fixed', inset: 0, zIndex: 99 }} onClick={() => { setOpen(false); setQ('') }} />
          <div role="listbox" aria-multiselectable="true" style={{
            position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 100, marginTop: 4,
            background: 'var(--white)', border: '1px solid var(--border)', boxShadow: 'var(--shadow-lg)',
            borderRadius: 6, maxHeight: 280, overflowY: 'auto',
          }}>
            {options.length > 6 && (
              <div style={{ padding: 8, borderBottom: '1px solid var(--border)', position: 'sticky', top: 0, background: 'var(--white)' }}>
                <input className="finput" autoFocus placeholder="Search affiliations…" value={q}
                  onChange={e => setQ(e.target.value)} style={{ marginBottom: 0 }} />
              </div>
            )}
            {shown.length === 0 && <div style={{ padding: '10px 14px', fontSize: 12, color: 'var(--muted)' }}>No match</div>}
            {shown.map(a => {
              const on = value.includes(a.id)
              return (
                <label key={a.id} role="option" aria-selected={on} style={{
                  display: 'flex', alignItems: 'center', gap: 10, padding: '9px 14px', cursor: 'pointer', fontSize: 13,
                  background: on ? 'var(--paper)' : 'none', borderBottom: '1px solid var(--border)',
                }}>
                  <input type="checkbox" checked={on} onChange={() => toggle(a.id)} style={{ accentColor: 'var(--gold)' }} />
                  <span style={{ width: 9, height: 9, borderRadius: '50%', background: a.color, flexShrink: 0 }} />
                  {a.name}
                </label>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
