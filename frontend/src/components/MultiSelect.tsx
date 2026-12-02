import { useState } from 'react'

export type MultiSelectOption = { value: string | number; label: string; color?: string }

// Searchable multi-select dropdown for lists the workspace owner manages in Settings
// (affiliations, client tags, communication tags). Options come straight from Settings, so
// new entries appear without code changes; the search box shows once the list is long. A
// selected value that's no longer in Settings stays visible (grey) so it can still be removed.
// `onCreate` (owner only) adds a new entry from the search text and selects it.
export default function MultiSelect({ options, value, onChange, placeholder = 'Select…', emptyHint, onCreate, ariaLabel }: {
  options: MultiSelectOption[]
  value: (string | number)[]
  onChange: (values: (string | number)[]) => void
  placeholder?: string
  emptyHint?: string
  onCreate?: (label: string) => Promise<string | number | void>
  ariaLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [creating, setCreating] = useState(false)

  if (options.length === 0 && value.length === 0 && !onCreate) {
    return <div style={{ fontSize: 12, color: 'var(--muted)', paddingTop: 6 }}>{emptyHint || 'Nothing set up yet.'}</div>
  }

  const byValue = new Map(options.map(o => [o.value, o]))
  const selected = value.map(v => byValue.get(v) || { value: v, label: String(v) })
  const toggle = (v: string | number) => onChange(value.includes(v) ? value.filter(x => x !== v) : [...value, v])
  const term = q.trim().toLowerCase()
  const shown = options.filter(o => o.label.toLowerCase().includes(term))
  const canCreate = !!onCreate && !!term && !options.some(o => o.label.toLowerCase() === term)
  const close = () => { setOpen(false); setQ('') }

  const create = async () => {
    if (!onCreate) return
    setCreating(true)
    try {
      const v = await onCreate(q.trim())
      if (v !== undefined && !value.includes(v)) onChange([...value, v])
      setQ('')
    } finally { setCreating(false) }
  }

  return (
    <div style={{ position: 'relative' }}>
      <div className="finput" role="button" tabIndex={0} aria-haspopup="listbox" aria-expanded={open} aria-label={ariaLabel}
        onClick={() => (open ? close() : setOpen(true))}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open ? close() : setOpen(true) } }}
        style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 5, cursor: 'pointer', minHeight: 41, height: 'auto', padding: '6px 10px 6px 13px' }}>
        {selected.length === 0 && <span style={{ color: 'var(--muted)' }}>{placeholder}</span>}
        {selected.map(o => {
          const c = o.color || '#8c8279'
          return (
            <span key={String(o.value)} style={{
              display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 11.5, fontWeight: 600, lineHeight: '18px',
              padding: '1px 2px 1px 8px', borderRadius: 10, background: c + '1a', color: c, border: `1px solid ${c}50`,
            }}>
              {o.label}
              <button type="button" aria-label={`Remove ${o.label}`}
                onClick={e => { e.stopPropagation(); toggle(o.value) }}
                style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: 13, lineHeight: 1, padding: '0 4px' }}>×</button>
            </span>
          )
        })}
        <span style={{ marginLeft: 'auto', fontSize: 10, opacity: 0.6 }}>▾</span>
      </div>

      {open && (
        <>
          <div style={{ position: 'fixed', inset: 0, zIndex: 99 }} onClick={close} />
          <div role="listbox" aria-multiselectable="true" style={{
            position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 100, marginTop: 4,
            background: 'var(--white)', border: '1px solid var(--border)', boxShadow: 'var(--shadow-lg)',
            borderRadius: 6, maxHeight: 300, overflowY: 'auto',
          }}>
            {(options.length > 6 || onCreate) && (
              <div style={{ padding: 8, borderBottom: '1px solid var(--border)', position: 'sticky', top: 0, background: 'var(--white)' }}>
                <input className="finput" autoFocus value={q} onChange={e => setQ(e.target.value)}
                  placeholder={onCreate ? 'Search or create…' : 'Search…'} style={{ marginBottom: 0 }}
                  onKeyDown={e => { if (e.key === 'Enter' && canCreate) { e.preventDefault(); create() } }} />
              </div>
            )}
            {shown.length === 0 && !canCreate && <div style={{ padding: '10px 14px', fontSize: 12, color: 'var(--muted)' }}>{options.length ? 'No match' : (emptyHint || 'Nothing set up yet.')}</div>}
            {shown.map(o => {
              const on = value.includes(o.value)
              return (
                <label key={String(o.value)} role="option" aria-selected={on} style={{
                  display: 'flex', alignItems: 'center', gap: 10, padding: '9px 14px', cursor: 'pointer', fontSize: 13,
                  background: on ? 'var(--paper)' : 'none', borderBottom: '1px solid var(--border)',
                }}>
                  <input type="checkbox" checked={on} onChange={() => toggle(o.value)} style={{ accentColor: 'var(--gold)' }} />
                  {o.color && <span style={{ width: 9, height: 9, borderRadius: '50%', background: o.color, flexShrink: 0 }} />}
                  {o.label}
                </label>
              )
            })}
            {canCreate && (
              <button type="button" onClick={create} disabled={creating} style={{
                width: '100%', textAlign: 'left', padding: '10px 14px', border: 'none', background: 'none',
                cursor: 'pointer', fontSize: 13, fontWeight: 600, color: 'var(--navy, #1a2f4e)', fontFamily: 'inherit',
              }}>{creating ? 'Creating…' : `+ Create "${q.trim()}"`}</button>
            )}
          </div>
        </>
      )}
    </div>
  )
}
