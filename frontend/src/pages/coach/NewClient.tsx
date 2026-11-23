import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { clientsApi, settingsApi, authApi, pipelineApi } from '../../api/client'
import AppShell from '../../components/layout/AppShell'
import { useToast } from '../../components/ui'
import { apiErrorMessage } from '../../lib/apiError'
import AffiliationPicker from '../../components/AffiliationPicker'

const PHONE_TYPES = ['Mobile', 'Work', 'Home', 'Other']

export default function NewClient() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { show: showToast, el: toastEl } = useToast()

  const { data: statusConfigs = [] } = useQuery({
    queryKey: ['client-status-configs'],
    queryFn: () => settingsApi.getClientStatuses().then(r => r.data),
    staleTime: 0,
  })

  const { data: tagConfigs = [] } = useQuery({
    queryKey: ['client-tag-configs'],
    queryFn: () => settingsApi.getClientTags().then(r => r.data),
    staleTime: 0,
  })

  const { data: commTagConfigs = [] } = useQuery({
    queryKey: ['communication-tag-configs'],
    queryFn: () => settingsApi.getCommunicationTags().then(r => r.data),
    staleTime: 0,
  })

  const { data: affiliationConfigs = [] } = useQuery({
    queryKey: ['affiliation-configs'],
    queryFn: () => settingsApi.getAffiliations().then(r => r.data),
  })
  const { data: leadSourceConfigs = [] } = useQuery({
    queryKey: ['lead-source-configs'],
    queryFn: () => settingsApi.getLeadSources().then(r => r.data),
    staleTime: 0,
  })

  const { data: teamMembers = [] } = useQuery({
    queryKey: ['team'],
    queryFn: () => authApi.team().then(r => r.data),
    staleTime: 60_000,
  })

  const [form, setForm] = useState({
    first_name: '', last_name: '', email: '', email_2: '',
    phone: '', phone_ext: '', phone_type: '',
    phone_2: '', phone_2_ext: '', phone_2_type: '',
    company: '', job_title: '', lead_source: '', referral_name: '', birth_date: '',
    website: '', linkedin_url: '', affiliations: [] as number[],
    notes: '', tags: [] as string[], communication_tags: [] as string[],
    status: 'Lead', create_deal: false,
    lead_source_other: '',
    address: '', address2: '', city: '', state: '', zip: '',
    coach: '',
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const set = (k: string, v: any) => setForm(f => ({ ...f, [k]: v }))
  const toggleTag = (t: string) =>
    set('tags', form.tags.includes(t) ? form.tags.filter(x => x !== t) : [...form.tags, t])
  const toggleCommTag = (t: string) =>
    set('communication_tags', form.communication_tags.includes(t) ? form.communication_tags.filter(x => x !== t) : [...form.communication_tags, t])

  const handleSave = async () => {
    if (!form.first_name || !form.email) { setError('First name and email are required'); return }
    setSaving(true); setError('')
    try {
      const { lead_source_other, address, address2, city, state, zip, coach, create_deal, ...rest } = form
      const merged: any = {
        ...rest,
        lead_source: form.lead_source === 'other' ? (lead_source_other.trim() || 'other') : form.lead_source,
        ...(form.lead_source !== 'referral' ? { referral_name: '' } : {}),
        ...(coach ? { coach } : {}),
      }
      if (address || address2 || city || state || zip) {
        merged.primary_address = { street: address, street2: address2, city, state, zip }
      }
      // Strip empty strings from optional fields so Django doesn't reject them
      const payload = Object.fromEntries(
        Object.entries(merged).filter(([, v]) => v !== '')
      )
      const res = await clientsApi.create(payload)
      qc.invalidateQueries({ queryKey: ['clients'] })
      // "Create deal" only set a checkbox in local form state — nothing actually called the
      // Pipeline API, so checking it silently created no deal at all. The endpoint itself
      // needs nothing beyond `client`: stage defaults to lead_new, workspace/coach are
      // injected server-side (DealSerializer.create).
      if (create_deal) {
        try {
          await pipelineApi.create({ client: res.data.id, ...(coach ? { coach } : {}) })
          qc.invalidateQueries({ queryKey: ['pipeline'] })
        } catch {
          showToast('Client created, but the pipeline deal failed to create — add it from the Pipeline tab', 'error')
          navigate(`/clients/${res.data.id}`)
          return
        }
      }
      showToast('Client created')
      navigate(`/clients/${res.data.id}`)
    } catch (e: any) {
      setError(apiErrorMessage(e, 'Failed to create client'))
      setSaving(false)
    }
  }

  return (
    <AppShell>
      {/* Page header */}
      <div style={{ background: '#f7f4ef', borderBottom: '1px solid var(--border)', padding: '22px 36px 20px' }}>
        <button
          onClick={() => navigate('/clients')}
          style={{ background: 'none', border: 'none', color: 'var(--muted)', cursor: 'pointer', fontSize: 12, marginBottom: 14, display: 'flex', alignItems: 'center', gap: 5, fontFamily: "'DM Sans', sans-serif" }}
        >
          ← Clients
        </button>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontFamily: 'Cormorant Garamond, serif', fontSize: 28, fontWeight: 300, marginBottom: 4 }}>New Client</div>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>All required fields marked *</div>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="btn btn-outline" onClick={() => navigate('/clients')}>Cancel</button>
            <button className="btn btn-dark" onClick={handleSave} disabled={saving}>
              {saving ? 'Creating…' : 'Create Client'}
            </button>
          </div>
        </div>
      </div>

      <div className="page-body" style={{ maxWidth: 780 }}>
        {error && (
          <div style={{ background: '#fde8dc', color: '#a0400d', padding: '12px 16px', marginBottom: 20, fontSize: 13, border: '1px solid #f5c0a8' }}>
            {error}
          </div>
        )}

        <div className="card">
          {/* Card title */}
          <div style={{ padding: '20px 28px', borderBottom: '1px solid var(--border)' }}>
            <div style={{ fontFamily: 'Cormorant Garamond, serif', fontSize: 22, fontWeight: 300 }}>Client Details</div>
          </div>

          {/* PERSONAL INFORMATION */}
          <div style={{ padding: '28px 28px 24px' }}>
            <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: '.15em', textTransform: 'uppercase', color: 'var(--muted)', marginBottom: 22 }}>
              Personal Information
            </div>
            <div className="fgrid">
              <div className="fgroup">
                <label className="flabel">First Name *</label>
                <input className="finput" value={form.first_name} onChange={e => set('first_name', e.target.value)} placeholder="Amara" />
              </div>
              <div className="fgroup">
                <label className="flabel">Last Name *</label>
                <input className="finput" value={form.last_name} onChange={e => set('last_name', e.target.value)} placeholder="Levi" />
              </div>
              <div className="fgroup">
                <label className="flabel">Email 1 *</label>
                <input className="finput" type="email" value={form.email} onChange={e => set('email', e.target.value)} placeholder="amara.levi@company.com" />
              </div>
              <div className="fgroup">
                <label className="flabel">Email 2</label>
                <input className="finput" type="email" value={form.email_2} onChange={e => set('email_2', e.target.value)} placeholder="Optional secondary email" />
              </div>
            </div>
            {/* Phone 1 / Phone 2 — each number+ext+type grouped on its own row instead
                of interleaved through the 2-col grid above, which scattered each
                phone's 3 fields across 2 separate rows out of order. */}
            <div className="fgrid" style={{ gridTemplateColumns: '1fr 92px 1fr' }}>
              <div className="fgroup">
                <label className="flabel">Phone 1</label>
                <input className="finput" value={form.phone} onChange={e => set('phone', e.target.value)} placeholder="+1 646 555 0192" />
              </div>
              <div className="fgroup">
                <label className="flabel">Phone 1 Ext</label>
                <input className="finput" value={form.phone_ext} onChange={e => set('phone_ext', e.target.value)} placeholder="Optional" />
              </div>
              <div className="fgroup">
                <label className="flabel">Phone 1 Type</label>
                <select className="fselect" value={form.phone_type} onChange={e => set('phone_type', e.target.value)}>
                  <option value="">Select type…</option>
                  {PHONE_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <div className="fgroup">
                <label className="flabel">Phone 2</label>
                <input className="finput" value={form.phone_2} onChange={e => set('phone_2', e.target.value)} placeholder="Optional" />
              </div>
              <div className="fgroup">
                <label className="flabel">Phone 2 Ext</label>
                <input className="finput" value={form.phone_2_ext} onChange={e => set('phone_2_ext', e.target.value)} placeholder="Optional" />
              </div>
              <div className="fgroup">
                <label className="flabel">Phone 2 Type</label>
                <select className="fselect" value={form.phone_2_type} onChange={e => set('phone_2_type', e.target.value)}>
                  <option value="">Select type…</option>
                  {PHONE_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
            </div>
            <div className="fgrid">
              <div className="fgroup">
                <label className="flabel">Job Title</label>
                <input className="finput" value={form.job_title} onChange={e => set('job_title', e.target.value)} placeholder="Chief Executive Officer" />
              </div>
              <div className="fgroup">
                <label className="flabel">Company</label>
                <input className="finput" value={form.company} onChange={e => set('company', e.target.value)} placeholder="NovaBridge Capital" />
              </div>
              <div className="fgroup">
                <label className="flabel">Client Status</label>
                <select className="fselect" value={form.status} onChange={e => set('status', e.target.value)}>
                  {(statusConfigs as any[]).map((s: any) => (
                    <option key={s.label} value={s.label}>{s.label}</option>
                  ))}
                  {(statusConfigs as any[]).length === 0 && (
                    <option value="Lead">Lead</option>
                  )}
                </select>
              </div>
              <div className="fgroup">
                <label className="flabel">Lead Source</label>
                <select className="fselect" value={form.lead_source} onChange={e => set('lead_source', e.target.value)}>
                  <option value="">Select source…</option>
                  {(leadSourceConfigs as any[]).map((s: any) => (
                    <option key={s.label} value={s.label}>{s.label.charAt(0).toUpperCase() + s.label.slice(1)}</option>
                  ))}
                </select>
                {form.lead_source === 'other' && (
                  <input
                    className="finput"
                    style={{ marginTop: 8 }}
                    placeholder="Please specify…"
                    value={form.lead_source_other}
                    onChange={e => set('lead_source_other', e.target.value)}
                  />
                )}
              </div>
              {form.lead_source === 'referral' && (
                <div className="fgroup">
                  <label className="flabel">Referred By</label>
                  <input className="finput" placeholder="Name of the person who referred them"
                    value={form.referral_name} onChange={e => set('referral_name', e.target.value)} />
                </div>
              )}
              <div className="fgroup">
                <label className="flabel">Birth Date</label>
                <input className="finput" type="date" value={form.birth_date} onChange={e => set('birth_date', e.target.value)} />
              </div>
              <div className="fgroup">
                <label className="flabel">Website</label>
                <input className="finput" placeholder="https://example.com" value={form.website} onChange={e => set('website', e.target.value)} />
              </div>
              <div className="fgroup">
                <label className="flabel">LinkedIn</label>
                <input className="finput" placeholder="https://linkedin.com/in/…" value={form.linkedin_url} onChange={e => set('linkedin_url', e.target.value)} />
              </div>
              <div className="fgroup">
                <label className="flabel">Affiliations</label>
                <AffiliationPicker
                  options={affiliationConfigs as any[]}
                  value={form.affiliations}
                  onChange={ids => set('affiliations', ids)}
                  emptyHint="None set up yet — the workspace owner adds them in Settings → Affiliation."
                />
              </div>
            </div>
          </div>

          {/* ADDRESS */}
          <div style={{ padding: '28px 28px 24px', borderTop: '1px solid var(--border)' }}>
            <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: '.15em', textTransform: 'uppercase', color: 'var(--muted)', marginBottom: 22 }}>
              Address
            </div>
            <div className="fgrid">
              <div className="fgroup" style={{ gridColumn: '1 / -1' }}>
                <label className="flabel">Street Address 1</label>
                <input className="finput" value={form.address} onChange={e => set('address', e.target.value)} placeholder="123 Main St" />
              </div>
              <div className="fgroup" style={{ gridColumn: '1 / -1' }}>
                <label className="flabel">Street Address 2</label>
                <input className="finput" value={form.address2} onChange={e => set('address2', e.target.value)} placeholder="Apt, suite, unit, etc. (optional)" />
              </div>
              <div className="fgroup">
                <label className="flabel">City</label>
                <input className="finput" value={form.city} onChange={e => set('city', e.target.value)} placeholder="New York" />
              </div>
              <div className="fgroup">
                <label className="flabel">State</label>
                <input className="finput" value={form.state} onChange={e => set('state', e.target.value)} placeholder="New York" />
              </div>
              <div className="fgroup">
                <label className="flabel">Zip Code</label>
                <input className="finput" value={form.zip} onChange={e => set('zip', e.target.value)} placeholder="10001" />
              </div>
            </div>
          </div>

          {/* COACH & TAGS */}
          <div style={{ padding: '28px 28px 24px', borderTop: '1px solid var(--border)' }}>
            <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: '.15em', textTransform: 'uppercase', color: 'var(--muted)', marginBottom: 22 }}>
              Coach & Tags
            </div>
            <div className="fgroup" style={{ marginBottom: 20 }}>
              <label className="flabel">Assign Coach</label>
              <select className="fselect" value={form.coach} onChange={e => set('coach', e.target.value)}>
                <option value="">— Assign to me (default) —</option>
                {(teamMembers as any[])
                  .filter((m: any) => m.role === 'coach')
                  .map((m: any) => (
                    <option key={m.id} value={m.id}>{m.full_name}</option>
                  ))}
              </select>
            </div>
            <div className="fgroup" style={{ marginBottom: 20 }}>
              <label className="flabel">Client Tags</label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                {(tagConfigs as any[]).map((tc: any) => {
                  const selected = form.tags.includes(tc.name)
                  return (
                    <button
                      key={tc.name}
                      type="button"
                      onClick={() => toggleTag(tc.name)}
                      style={{
                        padding: '5px 14px', fontSize: 12, cursor: 'pointer',
                        fontFamily: "'DM Sans', sans-serif", transition: 'all .15s',
                        border: `1px solid ${tc.color}60`,
                        background: selected ? tc.color : tc.color + '18',
                        color: selected ? '#fff' : tc.color,
                        fontWeight: selected ? 600 : 400,
                      }}
                    >{tc.name}</button>
                  )
                })}
                {(tagConfigs as any[]).length === 0 && (
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>No tags configured — add some in Settings → Tags</div>
                )}
              </div>
            </div>
            <div className="fgroup" style={{ marginBottom: 20 }}>
              <label className="flabel">Communication Tags</label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                {(commTagConfigs as any[]).map((tc: any) => {
                  const selected = form.communication_tags.includes(tc.name)
                  return (
                    <button
                      key={tc.name}
                      type="button"
                      onClick={() => toggleCommTag(tc.name)}
                      style={{
                        padding: '5px 14px', fontSize: 12, cursor: 'pointer',
                        fontFamily: "'DM Sans', sans-serif", transition: 'all .15s',
                        border: `1px solid ${tc.color}60`,
                        background: selected ? tc.color : tc.color + '18',
                        color: selected ? '#fff' : tc.color,
                        fontWeight: selected ? 600 : 400,
                      }}
                    >{tc.name}</button>
                  )
                })}
                {(commTagConfigs as any[]).length === 0 && (
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>No tags configured — add some in Settings → Tags</div>
                )}
              </div>
            </div>
            <div className="fgroup">
              <label className="flabel">Notes</label>
              <textarea
                className="ftextarea" rows={3}
                value={form.notes} onChange={e => set('notes', e.target.value)}
                placeholder="Initial context, referral source, coaching goals…"
              />
            </div>
          </div>

          {/* PIPELINE DEAL */}
          <div style={{ padding: '24px 28px 28px', borderTop: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
              <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: '.15em', textTransform: 'uppercase', color: 'var(--muted)' }}>
                Pipeline Deal — Optional
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                <input
                  type="checkbox" checked={form.create_deal}
                  onChange={e => set('create_deal', e.target.checked)}
                  style={{ width: 14, height: 14, accentColor: 'var(--gold)' }}
                />
                <span style={{ fontSize: 12, color: 'var(--muted)' }}>Create deal</span>
              </label>
            </div>
            {form.create_deal && (
              <div style={{ padding: '14px 18px', background: 'var(--paper)', border: '1px solid var(--border)', fontSize: 13, color: 'var(--muted)', lineHeight: 1.5 }}>
                A pipeline deal will be opened at the <strong style={{ color: 'var(--ink)' }}>Lead – New</strong> stage and tracked in the Pipeline board.
              </div>
            )}
          </div>
        </div>

        {/* Bottom actions */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 24 }}>
          <button className="btn btn-outline" onClick={() => navigate('/clients')}>Cancel</button>
          <button className="btn btn-dark" onClick={handleSave} disabled={saving}>
            {saving ? 'Creating…' : 'Create Client'}
          </button>
        </div>
      </div>
      {toastEl}
    </AppShell>
  )
}
