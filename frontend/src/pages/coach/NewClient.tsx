import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { clientsApi, settingsApi, authApi, pipelineApi } from '../../api/client'
import AppShell from '../../components/layout/AppShell'
import { useToast } from '../../components/ui'
import { apiErrorMessage } from '../../lib/apiError'
import MultiSelect from '../../components/MultiSelect'
import StepBar from '../../components/StepBar'
import ContactFields, { EMAIL_RE } from '../../components/ContactFields'
import { useAuthStore } from '../../store/auth'

const STEPS = [
  { name: 'Contact', sub: 'Required' },
  { name: 'Details', sub: 'Optional' },
  { name: 'Setup',   sub: 'Defaults set' },
]

const emptyForm = () => ({
  first_name: '', last_name: '', email: '', email_2: '',
  phone: '', phone_ext: '', phone_type: '',
  phone_2: '', phone_2_ext: '', phone_2_type: '',
  company: '', job_title: '', lead_source: '', referral_name: '', birth_date: '',
  website: '', linkedin_url: '', affiliations: [] as (string | number)[],
  notes: '', tags: [] as (string | number)[], communication_tags: [] as (string | number)[],
  status: 'Lead', create_deal: false,
  lead_source_other: '',
  address: '', address2: '', city: '', state: '', zip: '',
  coach: '',
})

// New Client as a 3-step wizard: ① Contact (the only required step) ② Details ③ Setup,
// with "Create now" from any step once ① is valid and a live summary beside the form.
// Every field of the old single-page form is here; lists managed in Settings (statuses,
// lead sources, tags, affiliations) are dropdowns so they scale as owners add entries.
export default function NewClient() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { show: showToast, el: toastEl } = useToast()
  const { user } = useAuthStore()
  const isOwner = user?.role === 'business_owner'

  const { data: statusConfigs = [] } = useQuery({
    queryKey: ['client-status-configs'],
    queryFn: () => settingsApi.getClientStatuses().then(r => r.data),
    staleTime: 0,
  })
  const { data: tagConfigs = [], refetch: refetchTags } = useQuery({
    queryKey: ['client-tag-configs'],
    queryFn: () => settingsApi.getClientTags().then(r => r.data),
    staleTime: 0,
  })
  const { data: commTagConfigs = [], refetch: refetchCommTags } = useQuery({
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
  const coaches = (teamMembers as any[]).filter((m: any) => m.role === 'coach')

  const [form, setForm] = useState(emptyForm)
  const [step, setStep] = useState(1)
  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [created, setCreated] = useState<{ id: string; name: string; email: string } | null>(null)
  const [inviting, setInviting] = useState(false)

  const set = (k: string, v: any) => setForm(f => ({ ...f, [k]: v }))

  const valid = {
    first: !!form.first_name.trim(),
    last: !!form.last_name.trim(),
    email: EMAIL_RE.test(form.email.trim()),
  }
  const contactOk = valid.first && valid.last && valid.email
  const goTo = (n: number) => {
    if (n > 1 && !contactOk) { setTried(true); setStep(1); return }
    setStep(n)
  }

  const createTag = (kind: 'tags' | 'communication_tags') => async (name: string) => {
    try {
      if (kind === 'tags') { await settingsApi.createClientTag({ name, color: '#1B3A6B' }); await refetchTags() }
      else { await settingsApi.createCommunicationTag({ name, color: '#7c4d9f' }); await refetchCommTags() }
      return name
    } catch (e) { showToast(apiErrorMessage(e, 'Could not create the tag'), 'error') }
  }

  const handleSave = async () => {
    if (!contactOk) { setTried(true); setStep(1); return }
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
      // The deal endpoint needs nothing beyond `client`: stage defaults to lead_new,
      // workspace/coach are injected server-side (DealSerializer.create).
      if (create_deal) {
        try {
          await pipelineApi.create({ client: res.data.id, ...(coach ? { coach } : {}) })
          qc.invalidateQueries({ queryKey: ['pipeline'] })
        } catch {
          showToast('Client created, but the pipeline deal failed to create — add it from the Pipeline tab', 'error')
        }
      }
      setCreated({ id: res.data.id, name: `${form.first_name.trim()} ${form.last_name.trim()}`, email: form.email.trim() })
    } catch (e: any) {
      setError(apiErrorMessage(e, 'Failed to create client'))
    } finally {
      setSaving(false)
    }
  }

  const invitePortal = async () => {
    if (!created) return
    setInviting(true)
    try {
      await clientsApi.invitePortal(created.id)
      showToast(`Portal invite sent to ${created.email}`)
    } catch (e) { showToast(apiErrorMessage(e, 'Could not send the portal invite'), 'error') }
    finally { setInviting(false) }
  }

  const startOver = () => {
    setForm(emptyForm()); setStep(1); setTried(false)
    setCreated(null); setError('')
  }

  const sectionTitle = (t: string) => (
    <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: '.15em', textTransform: 'uppercase', color: 'var(--muted)', margin: '4px 0 14px' }}>{t}</div>
  )
  const fieldError = (show: boolean, msg: string) =>
    show ? <div style={{ fontSize: 12, color: '#a33a2b', marginTop: 4 }}>{msg}</div> : null
  const opt = <span style={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0, color: 'var(--muted)' }}> (optional)</span>

  const statusOptions = (statusConfigs as any[]).length ? (statusConfigs as any[]).map((s: any) => s.label) : ['Lead']
  const tagOptions = (tagConfigs as any[]).map((t: any) => ({ value: t.name, label: t.name, color: t.color }))
  const commTagOptions = (commTagConfigs as any[]).map((t: any) => ({ value: t.name, label: t.name, color: t.color }))
  const affOptions = (affiliationConfigs as any[]).map((a: any) => ({ value: a.id, label: a.name, color: a.color }))
  const affNames = affOptions.filter(o => form.affiliations.includes(o.value)).map(o => o.label)
  const coachName = form.coach ? (coaches.find((c: any) => String(c.id) === String(form.coach))?.full_name || '—') : 'Me (default)'
  const fullName = `${form.first_name.trim()} ${form.last_name.trim()}`.trim()
  const initials = ((form.first_name.trim()[0] || '') + (form.last_name.trim()[0] || '')).toUpperCase() || '—'

  const summary = [
    ['Phone', [form.phone, form.phone_ext && `x${form.phone_ext}`].filter(Boolean).join(' ') || '—'],
    ['Company', [form.job_title, form.company].filter(Boolean).join(', ') || '—'],
    ['City', [form.city, form.state].filter(Boolean).join(', ') || '—'],
    ['Status', form.status],
    ['Coach', coachName],
    ['Affiliations', affNames.join(', ') || '—'],
    ['Tags', form.tags.join(', ') || '—'],
    ['Pipeline deal', form.create_deal ? 'Yes' : 'No'],
  ]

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
        <div style={{ fontFamily: 'Cormorant Garamond, serif', fontSize: 28, fontWeight: 300, marginBottom: 4 }}>New Client</div>
        <div style={{ fontSize: 12, color: 'var(--muted)' }}>Only the first step is required — add the rest now or later on the client's page.</div>
      </div>

      <div className="page-body" style={{ maxWidth: 1120 }}>
        {created ? (
          /* ── Created: next steps ── */
          <div className="card" style={{ maxWidth: 640, margin: '0 auto', padding: '40px 32px', textAlign: 'center' }}>
            <div style={{ width: 52, height: 52, borderRadius: '50%', background: '#e8f0e9', display: 'grid', placeItems: 'center', margin: '0 auto 14px' }}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#2f5a3b" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
            </div>
            <div style={{ fontFamily: 'Cormorant Garamond, serif', fontSize: 28, fontWeight: 400, marginBottom: 4 }}>{created.name} was added</div>
            <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 24 }}>What would you like to do next?</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10, textAlign: 'left' }}>
              {isOwner && (
                <button className="btn btn-outline" style={{ height: 'auto', padding: 14, textAlign: 'left', textTransform: 'none', letterSpacing: 0 }} onClick={invitePortal} disabled={inviting}>
                  <div style={{ fontWeight: 700 }}>{inviting ? 'Sending…' : 'Invite to client portal'}</div>
                  <div style={{ fontWeight: 400, fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>Email {created.email} a login link</div>
                </button>
              )}
              <button className="btn btn-outline" style={{ height: 'auto', padding: 14, textAlign: 'left', textTransform: 'none', letterSpacing: 0 }} onClick={() => navigate(`/clients/${created.id}?schedule=1`)}>
                <div style={{ fontWeight: 700 }}>Schedule first session</div>
                <div style={{ fontWeight: 400, fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>Opens the schedule form</div>
              </button>
              <button className="btn btn-outline" style={{ height: 'auto', padding: 14, textAlign: 'left', textTransform: 'none', letterSpacing: 0 }} onClick={() => navigate(`/clients/${created.id}`)}>
                <div style={{ fontWeight: 700 }}>Open client profile</div>
                <div style={{ fontWeight: 400, fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>Add notes, goals and files</div>
              </button>
              <button className="btn btn-outline" style={{ height: 'auto', padding: 14, textAlign: 'left', textTransform: 'none', letterSpacing: 0 }} onClick={startOver}>
                <div style={{ fontWeight: 700 }}>Add another client</div>
                <div style={{ fontWeight: 400, fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>Start a new form</div>
              </button>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'flex-start' }}>
            <div className="card" style={{ flex: '999 1 560px', minWidth: 0 }}>
              <StepBar step={step} onGo={goTo} steps={STEPS} />

              <div style={{ padding: '24px 24px 8px' }}>
                {error && (
                  <div style={{ background: '#fde8dc', color: '#a0400d', padding: '12px 16px', marginBottom: 20, fontSize: 13, border: '1px solid #f5c0a8' }}>{error}</div>
                )}

                {/* ① Contact */}
                {step === 1 && (
                  <>
                    <div style={{ fontFamily: 'Cormorant Garamond, serif', fontSize: 24, marginBottom: 2 }}>Contact</div>
                    <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 18 }}>Name and email are enough to create the client.</div>
                    <ContactFields values={form} set={set} showErrors={tried} idPrefix="nc" />
                  </>
                )}

                {/* ② Details */}
                {step === 2 && (
                  <>
                    <div style={{ fontFamily: 'Cormorant Garamond, serif', fontSize: 24, marginBottom: 2 }}>Details</div>
                    <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 18 }}>All optional — skip anything you don't know yet.</div>
                    {sectionTitle('Work')}
                    <div className="fgrid">
                      <div className="fgroup">
                        <label className="flabel" htmlFor="nc-title">Job Title</label>
                        <input id="nc-title" className="finput" value={form.job_title} onChange={e => set('job_title', e.target.value)} placeholder="e.g. Head of Operations" />
                      </div>
                      <div className="fgroup">
                        <label className="flabel" htmlFor="nc-company">Company</label>
                        <input id="nc-company" className="finput" value={form.company} onChange={e => set('company', e.target.value)} placeholder="e.g. Acme Inc." />
                      </div>
                      <div className="fgroup">
                        <label className="flabel" htmlFor="nc-web">Website</label>
                        <input id="nc-web" className="finput" value={form.website} onChange={e => set('website', e.target.value)} placeholder="company.com" />
                      </div>
                      <div className="fgroup">
                        <label className="flabel" htmlFor="nc-li">LinkedIn</label>
                        <input id="nc-li" className="finput" value={form.linkedin_url} onChange={e => set('linkedin_url', e.target.value)} placeholder="linkedin.com/in/…" />
                      </div>
                    </div>
                    {sectionTitle('Address')}
                    <div className="fgrid" style={{ gridTemplateColumns: '2fr 1fr' }}>
                      <div className="fgroup">
                        <label className="flabel" htmlFor="nc-street">Street Address</label>
                        <input id="nc-street" className="finput" value={form.address} onChange={e => set('address', e.target.value)} />
                      </div>
                      <div className="fgroup">
                        <label className="flabel" htmlFor="nc-street2">Apt / Suite</label>
                        <input id="nc-street2" className="finput" value={form.address2} onChange={e => set('address2', e.target.value)} />
                      </div>
                    </div>
                    <div className="fgrid" style={{ gridTemplateColumns: '2fr 1fr 1fr' }}>
                      <div className="fgroup">
                        <label className="flabel" htmlFor="nc-city">City</label>
                        <input id="nc-city" className="finput" value={form.city} onChange={e => set('city', e.target.value)} />
                      </div>
                      <div className="fgroup">
                        <label className="flabel" htmlFor="nc-state">State</label>
                        <input id="nc-state" className="finput" value={form.state} onChange={e => set('state', e.target.value)} />
                      </div>
                      <div className="fgroup">
                        <label className="flabel" htmlFor="nc-zip">Zip Code</label>
                        <input id="nc-zip" className="finput" value={form.zip} onChange={e => set('zip', e.target.value)} />
                      </div>
                    </div>
                    {sectionTitle('Personal')}
                    <div className="fgroup" style={{ maxWidth: 260 }}>
                      <label className="flabel" htmlFor="nc-birth">Birth Date</label>
                      <input id="nc-birth" className="finput" type="date" value={form.birth_date} onChange={e => set('birth_date', e.target.value)} />
                    </div>
                  </>
                )}

                {/* ③ Setup */}
                {step === 3 && (
                  <>
                    <div style={{ fontFamily: 'Cormorant Garamond, serif', fontSize: 24, marginBottom: 2 }}>Setup</div>
                    <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 18 }}>How this client fits your practice. Defaults are already chosen.</div>
                    <div className="fgrid">
                      <div className="fgroup">
                        <label className="flabel" htmlFor="nc-status">Client Status</label>
                        <select id="nc-status" className="fselect" value={form.status} onChange={e => set('status', e.target.value)}>
                          {statusOptions.map((l: string) => <option key={l} value={l}>{l}</option>)}
                        </select>
                      </div>
                      <div className="fgroup">
                        <label className="flabel" htmlFor="nc-coach">Assign Coach</label>
                        <select id="nc-coach" className="fselect" value={form.coach} onChange={e => set('coach', e.target.value)}>
                          <option value="">Me (default)</option>
                          {coaches.map((m: any) => <option key={m.id} value={m.id}>{m.full_name}</option>)}
                        </select>
                      </div>
                      <div className="fgroup">
                        <label className="flabel" htmlFor="nc-source">Lead Source</label>
                        <select id="nc-source" className="fselect" value={form.lead_source} onChange={e => set('lead_source', e.target.value)}>
                          <option value="">Select source…</option>
                          {(leadSourceConfigs as any[]).map((s: any) => (
                            <option key={s.label} value={s.label}>{s.label.charAt(0).toUpperCase() + s.label.slice(1)}</option>
                          ))}
                        </select>
                        {form.lead_source === 'other' && (
                          <input className="finput" style={{ marginTop: 6 }} aria-label="Other lead source" placeholder="Please specify…"
                            value={form.lead_source_other} onChange={e => set('lead_source_other', e.target.value)} />
                        )}
                        {form.lead_source === 'referral' && (
                          <input className="finput" style={{ marginTop: 6 }} aria-label="Referred by" placeholder="Referred by…"
                            value={form.referral_name} onChange={e => set('referral_name', e.target.value)} />
                        )}
                      </div>
                      <div className="fgroup">
                        <span className="flabel">Affiliations{opt}</span>
                        <MultiSelect ariaLabel="Affiliations" options={affOptions} value={form.affiliations}
                          onChange={v => set('affiliations', v)} placeholder="Select affiliations…"
                          emptyHint="None set up yet — the workspace owner adds them in Settings → Affiliation." />
                      </div>
                      <div className="fgroup">
                        <span className="flabel">Client Tags{opt}</span>
                        <MultiSelect ariaLabel="Client tags" options={tagOptions} value={form.tags}
                          onChange={v => set('tags', v)} placeholder="Select tags…"
                          onCreate={isOwner ? createTag('tags') : undefined}
                          emptyHint="No tags yet — the workspace owner adds them in Settings → Tags." />
                      </div>
                      <div className="fgroup">
                        <span className="flabel">Communication Tags{opt}</span>
                        <MultiSelect ariaLabel="Communication tags" options={commTagOptions} value={form.communication_tags}
                          onChange={v => set('communication_tags', v)} placeholder="Select tags…"
                          onCreate={isOwner ? createTag('communication_tags') : undefined}
                          emptyHint="No tags yet — the workspace owner adds them in Settings → Tags." />
                      </div>
                      <div className="fgroup" style={{ gridColumn: '1 / -1' }}>
                        <label className="flabel" htmlFor="nc-notes">Notes{opt}</label>
                        <textarea id="nc-notes" className="ftextarea" rows={3} value={form.notes} onChange={e => set('notes', e.target.value)}
                          placeholder="Initial context, referral details, coaching goals…" />
                      </div>
                    </div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', border: '1px solid var(--border)', background: 'var(--white)', cursor: 'pointer', marginBottom: 16 }}>
                      <input type="checkbox" checked={form.create_deal} onChange={e => set('create_deal', e.target.checked)} style={{ width: 16, height: 16, accentColor: 'var(--gold)' }} />
                      <span>
                        <span style={{ display: 'block', fontWeight: 600, fontSize: 13 }}>Also create a pipeline deal</span>
                        <span style={{ display: 'block', fontSize: 12, color: 'var(--muted)' }}>Opens at the <strong style={{ color: 'var(--ink)' }}>Lead – New</strong> stage on the Pipeline board</span>
                      </span>
                    </label>
                  </>
                )}
              </div>

              {/* Footer */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '14px 24px', borderTop: '1px solid var(--border)', background: 'var(--paper)' }}>
                {step > 1
                  ? <button className="btn btn-outline" onClick={() => setStep(step - 1)}>Back</button>
                  : <button className="btn btn-outline" onClick={() => navigate('/clients')}>Cancel</button>}
                <span style={{ flex: 1 }} />
                {step < 3 && (
                  <button className="btn btn-outline" onClick={handleSave} disabled={saving} title="Create the client with what's filled in so far">
                    {saving ? 'Creating…' : 'Create now'}
                  </button>
                )}
                {step < 3
                  ? <button className="btn btn-dark" onClick={() => goTo(step + 1)}>Next: {STEPS[step].name}</button>
                  : <button className="btn btn-dark" onClick={handleSave} disabled={saving}>{saving ? 'Creating…' : 'Create Client'}</button>}
              </div>
            </div>

            {/* Summary */}
            <aside className="card" aria-label="Summary" style={{ flex: '1 1 260px', minWidth: 0, padding: 20 }}>
              {sectionTitle('Summary')}
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
                <span style={{ width: 44, height: 44, borderRadius: '50%', background: '#e3eaf4', color: '#1a2f4e', display: 'grid', placeItems: 'center', fontWeight: 700, flexShrink: 0 }}>{initials}</span>
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: 'block', fontWeight: 600, overflowWrap: 'anywhere' }}>{fullName || 'New client'}</span>
                  <span style={{ display: 'block', fontSize: 12, color: 'var(--muted)', overflowWrap: 'anywhere' }}>{form.email || 'No email yet'}</span>
                </span>
              </div>
              <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '7px 12px', fontSize: 13 }}>
                {summary.map(([k, v]) => (
                  <div key={k} style={{ display: 'contents' }}>
                    <dt style={{ color: 'var(--muted)' }}>{k}</dt>
                    <dd style={{ margin: 0, overflowWrap: 'anywhere' }}>{v}</dd>
                  </div>
                ))}
              </dl>
              <div style={{ fontSize: 12, color: 'var(--muted)', borderTop: '1px solid var(--border)', marginTop: 14, paddingTop: 12 }}>
                Everything can be changed later on the client's page.
              </div>
            </aside>
          </div>
        )}
      </div>
      {toastEl}
    </AppShell>
  )
}
