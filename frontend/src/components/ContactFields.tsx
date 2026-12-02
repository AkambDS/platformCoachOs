import { useState } from 'react'

const PHONE_TYPES = ['Mobile', 'Work', 'Home', 'Other']
export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

// Contact step shared by New Client and Edit client: name row, then emails (left) and phones
// (right) side by side. Phone 1 always shows its extension and type; a second email/phone is
// added with "+ Add…" and removed with × (which clears it). The client model holds two of each.
export default function ContactFields({ values, set, showErrors, idPrefix }: {
  values: any
  set: (key: string, value: any) => void
  showErrors: boolean
  idPrefix: string
}) {
  const v = values || {}
  const [email2, setEmail2] = useState(!!v.email_2)
  const [phone2, setPhone2] = useState(!!v.phone_2 || !!v.phone_2_ext || !!v.phone_2_type)
  const id = (k: string) => `${idPrefix}-${k}`
  const err = (show: boolean, msg: string) =>
    show ? <div style={{ fontSize: 12, color: '#a33a2b', marginTop: 4 }}>{msg}</div> : null
  const addLink: React.CSSProperties = {
    alignSelf: 'flex-start', background: 'none', border: 'none', padding: '4px 0', cursor: 'pointer',
    color: 'var(--navy, #1a2f4e)', fontSize: 13, fontWeight: 600, fontFamily: "'DM Sans', sans-serif",
  }
  const removeBtn = (label: string, onClick: () => void) => (
    <button type="button" aria-label={label} onClick={onClick}
      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted)', fontSize: 16, lineHeight: 1, padding: '0 2px' }}>×</button>
  )
  const labelRow = (htmlFor: string, text: string, extra?: React.ReactNode) => (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
      <label className="flabel" htmlFor={htmlFor} style={{ marginBottom: 0 }}>{text}</label>{extra}
    </div>
  )
  const phoneRow = (n: '' | '_2') => (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 72px 118px', gap: 8 }}>
      <input id={id(`phone${n}`)} className="finput" type="tel" placeholder="+1 555 000 0000"
        value={v[`phone${n}`] || ''} onChange={e => set(`phone${n}`, e.target.value)} />
      <input aria-label={n ? 'Second phone extension' : 'Phone extension'} className="finput" placeholder="Ext."
        value={v[`phone${n}_ext`] || ''} onChange={e => set(`phone${n}_ext`, e.target.value)} />
      <select aria-label={n ? 'Second phone type' : 'Phone type'} className="fselect"
        value={v[`phone${n}_type`] || ''} onChange={e => set(`phone${n}_type`, e.target.value)}>
        <option value="">Type…</option>
        {PHONE_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
      </select>
    </div>
  )

  return (
    <>
      <div className="fgrid">
        <div className="fgroup">
          <label className="flabel" htmlFor={id('first')}>First Name *</label>
          <input id={id('first')} className="finput" placeholder="e.g. Jane"
            value={v.first_name || ''} onChange={e => set('first_name', e.target.value)} />
          {err(showErrors && !(v.first_name || '').trim(), 'Enter a first name.')}
        </div>
        <div className="fgroup">
          <label className="flabel" htmlFor={id('last')}>Last Name *</label>
          <input id={id('last')} className="finput" placeholder="e.g. Smith"
            value={v.last_name || ''} onChange={e => set('last_name', e.target.value)} />
          {err(showErrors && !(v.last_name || '').trim(), 'Enter a last name.')}
        </div>
      </div>

      <div className="fgrid" style={{ alignItems: 'start' }}>
        {/* Emails */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
          <div className="fgroup" style={{ marginBottom: 6 }}>
            <label className="flabel" htmlFor={id('email')}>Email *</label>
            <input id={id('email')} className="finput" type="email" placeholder="name@company.com"
              value={v.email || ''} onChange={e => set('email', e.target.value)} />
            {err(showErrors && !EMAIL_RE.test((v.email || '').trim()), 'Enter a valid email address.')}
          </div>
          {email2 ? (
            <div className="fgroup" style={{ marginBottom: 6 }}>
              {labelRow(id('email2'), 'Second Email', removeBtn('Remove second email', () => { set('email_2', ''); setEmail2(false) }))}
              <input id={id('email2')} className="finput" type="email"
                value={v.email_2 || ''} onChange={e => set('email_2', e.target.value)} />
            </div>
          ) : (
            <button type="button" style={addLink} onClick={() => setEmail2(true)}>+ Add second email</button>
          )}
        </div>

        {/* Phones */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
          <div className="fgroup" style={{ marginBottom: 6 }}>
            <label className="flabel" htmlFor={id('phone')}>Phone</label>
            {phoneRow('')}
          </div>
          {phone2 ? (
            <div className="fgroup" style={{ marginBottom: 6 }}>
              {labelRow(id('phone_2'), 'Second Phone', removeBtn('Remove second phone', () => {
                set('phone_2', ''); set('phone_2_ext', ''); set('phone_2_type', ''); setPhone2(false)
              }))}
              {phoneRow('_2')}
            </div>
          ) : (
            <button type="button" style={addLink} onClick={() => setPhone2(true)}>+ Add second phone</button>
          )}
        </div>
      </div>
    </>
  )
}
